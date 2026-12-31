import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { validateCandidate } from "./validate-candidate.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateSavedSnapshot } from "./check-live-freshness.mjs";
import { MODEL_VERSION } from "../heatwave-model.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const PUBLISHED_SNAPSHOT_URL = "https://yuting-he.github.io/yuting-he-portfolio/assets/live/forecast.json";
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

function validateIdentity(info, manifest) {
  if (info?.schema !== "heatlens-site-build/v1" || manifest?.schema !== "heatlens-manifest/v1" ||
      typeof info.snapshotId !== "string" || !info.snapshotId || info.snapshotId !== manifest.snapshotId ||
      typeof info.modelVersion !== "string" || !info.modelVersion || info.modelVersion !== manifest.modelVersion ||
      typeof info.snapshotGeneratedAt !== "string" ||
      !Number.isFinite(Date.parse(info.snapshotGeneratedAt)) || info.snapshotGeneratedAt !== manifest.generatedAt) {
    throw new Error("build-info and manifest must identify the same snapshot, model and generation time");
  }
}

async function validateForecast(dataset, now, manifest) {
  const publication = await validateSavedSnapshot(dataset, now);
  if (publication.status !== "ready") throw new Error(publication.issues.join(" "));
  if (manifest && (dataset.generatedAt !== manifest.generatedAt || dataset.basins.length !== manifest.basinCount ||
      JSON.stringify(dataset.forecast.dates) !== JSON.stringify(manifest.forecastDates))) {
    throw new Error("forecast and manifest disagree about the snapshot time, basin count or forecast dates");
  }
  return { dataset, publication };
}

async function readRelease(dir, liveDir, now) {
  const [info, manifest, dataset] = await Promise.all([
    readJson(resolve(dir, "build-info.json")), readJson(resolve(liveDir, "manifest.json")),
    readJson(resolve(liveDir, "forecast.json"))
  ]);
  validateIdentity(info, manifest);
  return { ...await validateForecast(dataset, now, manifest), info };
}

// Absence is expected before the first verified archive. A broken or partial
// download must never be treated as permission to forget an existing release.
async function readArchive(dir, now) {
  try {
    await stat(dir);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    return await readRelease(dir, dir, now);
  } catch (error) {
    throw new Error(`Invalid last verified archive: ${error.message}`, { cause: error });
  }
}

function checkRegression(generatedAt, report) {
  for (const baseline of [report.archiveGeneratedAt, report.publishedGeneratedAt]) {
    // Code changes can legitimately regenerate a different asset hash at the
    // same upstream timestamp. Never compare builtAt or the hash for ordering.
    if (baseline && Date.parse(generatedAt) < Date.parse(baseline)) {
      throw new Error(`Snapshot rollback blocked: ${generatedAt} is older than ${baseline}`);
    }
  }
}

async function fetchPublished(report, { fetchImpl, publishedUrl, waitImpl, now }) {
  const urls = [new URL("../../build-info.json", publishedUrl), new URL("manifest.json", publishedUrl), new URL(publishedUrl)];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const record = { attempt, startedAt: new Date().toISOString() };
    report.attempts.push(record);
    const signal = AbortSignal.timeout(15_000);
    // A successful response may be newer than an old CDN response on a
    // subsequent attempt. Keep the highest time even on partial failures.
    const results = await Promise.allSettled(urls.map(async (url) => {
      url.searchParams.set("heatlens", `${now}-${attempt}`);
      const response = await fetchImpl(url.href, { signal, cache: "no-store",
        headers: { "Cache-Control": "no-cache", "User-Agent": "HeatLens-GitHub-Pages-build" } });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.pathname}`);
      return response.json();
    }));
    const [info, manifest, dataset] = results.map((result) => result.value);
    for (const time of [info?.snapshotGeneratedAt, manifest?.generatedAt, dataset?.generatedAt]) {
      if (typeof time === "string" && Number.isFinite(Date.parse(time)) &&
          (!report.publishedGeneratedAt || Date.parse(time) > Date.parse(report.publishedGeneratedAt))) {
        report.publishedGeneratedAt = time;
      }
    }
    try {
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
      validateIdentity(info, manifest);
      checkRegression(manifest.generatedAt, report);
      record.snapshotId = info.snapshotId;
      return await validateForecast(dataset, now, manifest);
    } catch (error) {
      record.error = error.message;
      if (attempt < 3) await waitImpl(1_000 * attempt);
    }
  }
  report.fallbackReason = report.attempts.at(-1).error;
  if (!report.archiveGeneratedAt) {
    throw new Error(`Cannot establish the published snapshot and no verified archive exists: ${report.fallbackReason}`);
  }
  return null;
}

async function runCheck(guard, {
  eventName = process.env.GITHUB_EVENT_NAME || "push",
  expectedCommit, expectedSnapshotId,
  fetchImpl = fetch, publishedUrl = PUBLISHED_SNAPSHOT_URL, waitImpl = wait, now = Date.now(),
  outputPath = resolve(ROOT, "assets/live/forecast.json"), siteDir = resolve(ROOT, "_site"),
  archiveDir = resolve(ROOT, ".cache/last-release"),
  reportPath = resolve(ROOT, guard ? "artifacts/release-guard.json" : "artifacts/reuse-status.json")
} = {}) {
  const report = {
    schema: guard ? "heatlens-release-guard/v1" : "heatlens-reuse-status/v1",
    checkedAt: new Date(now).toISOString(), eventName, status: "running", mode: guard ? "guard" : "saved",
    origin: null, generatedAt: null, archiveGeneratedAt: null, publishedGeneratedAt: null,
    freshnessStatus: null, fallbackReason: null, attempts: [], error: null
  };
  await mkdir(dirname(reportPath), { recursive: true });
  try {
    let selected;
    if (!guard && eventName === "pull_request") {
      report.origin = "repository-preview";
      selected = await validateForecast(await readJson(outputPath), now);
    } else {
      const archive = await readArchive(archiveDir, now);
      report.archiveGeneratedAt = archive?.dataset.generatedAt ?? null;
      if (guard) {
        report.origin = "assembled-site";
        selected = await readRelease(siteDir, resolve(siteDir, "assets/live"), now);
        report.generatedAt = selected.dataset.generatedAt;
        // Previous releases supply raw weather across upgrades. Only outgoing
        // precomputed results must use the model shipped in this checkout.
        if (selected.info.modelVersion !== MODEL_VERSION) {
          throw new Error(`Release candidate model version ${selected.info.modelVersion} does not match ${MODEL_VERSION}`);
        }
        if ((expectedCommit && selected.info.commit !== expectedCommit) ||
            (expectedSnapshotId && selected.info.snapshotId !== expectedSnapshotId)) {
          throw new Error("Release candidate does not match the selected commit and immutable snapshot");
        }
      }
      const published = await fetchPublished(report, { fetchImpl, publishedUrl, waitImpl, now });
      if (!guard) {
        report.origin = published ? "published" : "verified-archive";
        selected = published ?? archive;
      }
      for (const baseline of [archive, published]) {
        if (baseline && Date.parse(selected.dataset.generatedAt) === Date.parse(baseline.dataset.generatedAt) &&
            !isDeepStrictEqual(selected.dataset, baseline.dataset)) {
          throw new Error("Conflicting forecasts with the same generation time");
        }
      }
    }
    const { dataset, publication } = selected;
    report.generatedAt = dataset.generatedAt;
    report.freshnessStatus = publication.freshnessStatus;
    report.sources = publication.sources;
    checkRegression(dataset.generatedAt, report);
    await validateCandidate(dataset, { now, reportPath: resolve(dirname(reportPath), "candidate-quality.json") });
    if (!guard && eventName !== "pull_request") {
      await mkdir(dirname(outputPath), { recursive: true });
      const temporaryPath = `${outputPath}.tmp`;
      await writeFile(temporaryPath, `${JSON.stringify(dataset)}\n`);
      await rename(temporaryPath, outputPath);
    }
    report.status = "success";
    return report;
  } catch (error) {
    report.status = "failed";
    report.error = { message: error.message };
    throw error;
  } finally {
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  }
}

export const reusePublishedData = (options) => runCheck(false, options);
export const guardPublication = (options) => runCheck(true, options);

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const report = process.argv.includes("--guard") ? await guardPublication({
      expectedCommit: process.env.GITHUB_SHA, expectedSnapshotId: process.env.HEATLENS_EXPECTED_SNAPSHOT_ID
    }) : await reusePublishedData();
    console.log(`Validated ${report.origin}: ${report.generatedAt}; freshness ${report.freshnessStatus}.`);
    if (report.fallbackReason) console.warn(`Using verified archive as baseline: ${report.fallbackReason}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
