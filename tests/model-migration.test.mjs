import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MODEL_VERSION } from "../heatwave-model.js";
import { assembleSite, collectSiteFiles } from "../scripts/assemble-site.mjs";
import { buildHeatlensAssets } from "../scripts/build-heatlens-assets.mjs";
import { validateSavedSnapshot } from "../scripts/check-live-freshness.mjs";
import { restoreLastRelease } from "../scripts/last-release.mjs";
import { guardPublication, reusePublishedData } from "../scripts/reuse-published-data.mjs";
import { verifyLiveSite } from "../scripts/verify-live-site.mjs";

const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = async path => JSON.parse(await readFile(path, "utf8"));

// A four-file production archive may be replayed locally. CI uses the checked-in
// weather snapshot with synthetic metadata for the previous successful release.
async function previousArchive(dir = process.env.HEATLENS_MIGRATION_ARCHIVE) {
  if (dir) {
    const files = ["build-info.json", "manifest.json", "forecast.json", "live-site-verification.json"];
    return Object.fromEntries(await Promise.all(files.map(async file => [file, await readJson(join(dir, file))])));
  }
  const dataset = await readJson(join(source, "assets/live/forecast.json"));
  const states = await readJson(join(source, "assets/nuts1-de.geojson"));
  const verifiedStates = states.features.filter(f => f.properties.CNTR_CODE === "DE").map(f => f.properties.NUTS_ID);
  const { generatedAt } = dataset;
  const snapshotId = generatedAt.replace(/\D/g, "").slice(0, 14) + "-000000000000";
  const identity = { snapshotId, modelVersion: "0.8.1-local-coverage" };
  const commit = "previous-commit";
  return {
    "forecast.json": dataset,
    "build-info.json": { schema: "heatlens-site-build/v1", ...identity, commit, snapshotGeneratedAt: generatedAt },
    "manifest.json": { schema: "heatlens-manifest/v1", ...identity, generatedAt, basinCount: dataset.basins.length,
      forecastDates: dataset.forecast.dates, states: Object.fromEntries(verifiedStates.map(id => [id, {}])) },
    "live-site-verification.json": { schema: "heatlens-live-verification/v1", status: "success", commit, snapshotId,
      generatedAt, verifiedStates, forecastSha256: createHash("sha256").update(JSON.stringify(dataset)).digest("hex") }
  };
}

function offlineGithub(files) {
  const { commit, builtAt, snapshotGeneratedAt } = files["build-info.json"];
  const run = { id: 1, head_branch: "main", head_sha: commit, repository_id: 1, head_repository_id: 1 };
  return async ([command, path, ...args]) => {
    if (command === "run" && path === "download") {
      for (const [file, value] of Object.entries(files)) await writeFile(join(args.at(-1), file), JSON.stringify(value));
    } else if (path.includes("artifacts?")) {
      return JSON.stringify([{ artifacts: [{ name: "heatlens-release-archive", id: 2, workflow_run: run,
        expired: false, created_at: builtAt ?? snapshotGeneratedAt }] }]);
    } else if (path.endsWith("runs/1")) {
      return JSON.stringify({ ...run, path: ".github/workflows/pages.yml", run_attempt: 1, event: "push",
        status: "completed", conclusion: "success" });
    } else if (path.endsWith("artifacts/2")) return JSON.stringify({ id: 2, expired: false });
    else throw new Error("Unexpected GitHub request: " + path);
  };
}

test("saved publication restores verified pre-upgrade weather and rebuilds every region for the current model offline", async t => {
  const prefix = resolve(tmpdir(), "heatlens-model-migration-");
  const root = await mkdtemp(prefix);
  t.after(async () => {
    assert.ok(resolve(root).startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const previous = await previousArchive();
  const old = previous["build-info.json"];
  assert.notEqual(old.modelVersion, MODEL_VERSION);
  const restored = await restoreLastRelease({ root, repository: "owner/portfolio", gh: offlineGithub(previous) });
  assert.equal(restored.commit, old.commit);
  const now = Date.parse(restored.generatedAt) + 72 * 3_600_000;
  const outputDirectory = join(root, "assets/live");
  const outputPath = join(outputDirectory, "forecast.json");
  const options = { eventName: "push", now, outputPath, siteDir: join(root, "_site"),
    archiveDir: join(root, ".cache/last-release"), reportPath: join(root, "artifacts/reuse-status.json"),
    waitImpl: async () => {}, fetchImpl: async () => { throw new Error("offline"); } };
  const reused = await reusePublishedData(options);
  assert.equal(reused.origin, "verified-archive");
  const dataset = await readJson(outputPath);
  assert.deepEqual(dataset, previous["forecast.json"]);
  const publication = await validateSavedSnapshot(dataset, now);
  assert.equal(publication.status, "ready");
  await writeFile(join(root, "artifacts/publication-status.json"), JSON.stringify(publication));
  for (const file of await collectSiteFiles(source)) {
    if (file.startsWith("assets/live/")) continue;
    await mkdir(dirname(join(root, file)), { recursive: true });
    await copyFile(join(source, file), join(root, file));
  }
  const manifest = await buildHeatlensAssets({ root, snapshotPath: outputPath, outputDirectory });
  assert.equal(manifest.modelVersion, MODEL_VERSION);
  assert.notEqual(manifest.snapshotId, old.snapshotId);
  assert.equal(manifest.generatedAt, restored.generatedAt);
  const expectedCommit = "upgraded-model";
  const expectedSnapshotId = manifest.snapshotId;
  const { outputDir, buildInfo } = await assembleSite({ root, commit: expectedCommit, now });
  assert.equal(buildInfo.modelVersion, MODEL_VERSION);
  assert.equal(buildInfo.savedDataFreshness, "stale");
  const guard = await guardPublication({ ...options, expectedCommit, expectedSnapshotId,
    reportPath: join(root, "artifacts/release-guard.json") });
  assert.equal(guard.status, "success");
  const archiveDir = join(root, "artifacts/verified-release");
  const report = await verifyLiveSite({ root, now, expectedCommit, expectedSnapshotId, candidateDir: outputDir,
    archiveDir, allStates: true, attempts: 1, baseUrl: "https://heatlens.test/",
    fetchImpl: async url => new Response(await readFile(join(outputDir, new URL(url).pathname.slice(1)))) });
  assert.equal(report.status, "success", report.error?.message);
  assert.equal(report.verifiedStates.length, 16);
  assert.equal(report.publicationMode, "saved");
  assert.equal(report.freshnessStatus, "stale");
  assert.equal(report.generatedAt, restored.generatedAt);
  assert.equal(report.forecastSha256, previous["live-site-verification.json"].forecastSha256);
  assert.deepEqual(await readJson(join(archiveDir, "manifest.json")), manifest);
  t.diagnostic(`${old.modelVersion} ${old.snapshotId} → ${MODEL_VERSION} ${manifest.snapshotId} (${report.verifiedStates.length} states)`);
});
