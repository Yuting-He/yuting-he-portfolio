import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { guardPublication, reusePublishedData } from "../scripts/reuse-published-data.mjs";
import { MODEL_VERSION } from "../heatwave-model.js";

const snapshot = JSON.parse(await readFile(new URL("../assets/live/forecast.json", import.meta.url), "utf8"));
const now = Date.parse(snapshot.generatedAt) + 72 * 3_600_000;
const newer = { ...snapshot, generatedAt: new Date(Date.parse(snapshot.generatedAt) + 1_000).toISOString() };
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));

function release(dataset = snapshot, snapshotId = "current", modelVersion = MODEL_VERSION) {
  const { generatedAt } = dataset;
  const identity = { snapshotId, modelVersion };
  return {
    "build-info.json": { schema: "heatlens-site-build/v1", ...identity, snapshotGeneratedAt: generatedAt },
    "manifest.json": { schema: "heatlens-manifest/v1", ...identity, generatedAt,
      basinCount: dataset.basins.length, forecastDates: dataset.forecast.dates },
    "forecast.json": dataset
  };
}

function serve(files) {
  return async (url, { signal }) => {
    assert.ok(signal instanceof AbortSignal);
    const path = new URL(url).pathname.replace("/yuting-he-portfolio/", "");
    const name = path === "build-info.json" ? path : path.replace(/^assets\/live\//, "");
    const payload = files[name];
    if (typeof payload === "number") return { ok: false, status: payload };
    if (payload instanceof Error) throw payload;
    if (!payload) throw new Error(`Unexpected request for ${url}`);
    return { ok: true, json: async () => payload };
  };
}

async function writeRelease(dir, files, liveDir = dir) {
  await mkdir(liveDir, { recursive: true });
  for (const [file, contents] of Object.entries(files)) {
    await writeFile(join(file === "build-info.json" ? dir : liveDir, file), JSON.stringify(contents));
  }
}

async function fixture(t, contents = snapshot) {
  const prefix = resolve(tmpdir(), "heatlens-reuse-test-");
  const root = await mkdtemp(prefix);
  t.after(async () => {
    assert.ok(root.startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const outputPath = join(root, "assets/live/forecast.json");
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(contents));
  return { outputPath, reportPath: join(root, "artifacts/result.json"), archiveDir: join(root, ".cache/last-release"),
    siteDir: join(root, "_site"), eventName: "push", waitImpl: async () => {}, now };
}

test("first production reuse needs matching public metadata and preserves data and source clocks", async (t) => {
  const options = await fixture(t);
  const published = { ...newer, reuseTestMarker: "downloaded" };
  const report = await reusePublishedData({ ...options, fetchImpl: serve(release(published)) });
  assert.equal(report.status, "success");
  assert.equal(report.origin, "published");
  assert.equal(report.freshnessStatus, "stale");
  assert.equal(report.publishedGeneratedAt, published.generatedAt);
  assert.equal(report.archiveGeneratedAt, null);
  assert.deepEqual(await readJson(options.outputPath), published);
});

test("a PR works entirely offline and still validates its repository snapshot", async (t) => {
  const options = await fixture(t);
  let requests = 0;
  const preview = { ...options, eventName: "pull_request", fetchImpl: async () => { requests++; throw new Error("offline"); } };
  const report = await reusePublishedData(preview);
  assert.equal(report.origin, "repository-preview");
  assert.equal(report.freshnessStatus, "stale");
  await writeFile(options.outputPath, "{}");
  await assert.rejects(reusePublishedData(preview), /invalid|missing/i);
  assert.equal(requests, 0);
});

test("production with 503s and no verified archive fails closed without republishing the repository", async (t) => {
  const options = await fixture(t);
  const original = await readFile(options.outputPath, "utf8");
  const fetchImpl = async () => ({ ok: false, status: 503 });
  await assert.rejects(reusePublishedData({ ...options, fetchImpl }), /HTTP 503/);
  const report = await readJson(options.reportPath);
  assert.equal(report.status, "failed");
  assert.equal(report.attempts.length, 3);
  assert.equal(report.origin, null);
  assert.match(report.error.message, /no verified archive/);
  assert.equal(await readFile(options.outputPath, "utf8"), original);
});

test("production retries 429s and network timeouts before using the public snapshot", async (t) => {
  const options = await fixture(t);
  const waits = [];
  const files = release();
  const responses = [429, new DOMException("request timed out", "TimeoutError"), snapshot];
  const fetchImpl = (url, init) => {
    if (url.includes("forecast.json")) files["forecast.json"] = responses.shift();
    return serve(files)(url, init);
  };
  const report = await reusePublishedData({ ...options, fetchImpl, waitImpl: async (ms) => waits.push(ms) });
  assert.equal(report.origin, "published");
  assert.match(report.attempts[0].error, /HTTP 429/);
  assert.match(report.attempts[1].error, /timed out/);
  assert.deepEqual(waits, [1_000, 2_000]);
});

test("mixed CDN snapshots and malformed forecasts cannot bootstrap publication", async (t) => {
  const options = await fixture(t);
  for (const files of [
    { ...release(), "build-info.json": release(snapshot, "unrelated")["build-info.json"] },
    { ...release(newer), "forecast.json": snapshot },
    { ...release(), "forecast.json": { ...snapshot, schema: "invalid" } }
  ]) {
    await assert.rejects(reusePublishedData({ ...options, fetchImpl: serve(files) }), /no verified archive/);
  }
  assert.deepEqual(await readJson(options.outputPath), snapshot);
});

test("production uses the verified archive when offline or when the public CDN serves an older copy", async (t) => {
  const options = await fixture(t, {});
  await writeRelease(options.archiveDir, release(newer));
  for (const fetchImpl of [async () => { throw new Error("offline"); }, serve(release())]) {
    const report = await reusePublishedData({ ...options, fetchImpl });
    assert.equal(report.origin, "verified-archive");
    assert.match(report.fallbackReason, /offline|rollback/);
    assert.equal(report.generatedAt, newer.generatedAt);
    assert.deepEqual(await readJson(options.outputPath), newer);
  }
});

test("a partial or inconsistent archive is not the same as a first deployment", async (t) => {
  const options = await fixture(t);
  const files = release(newer);
  await writeRelease(options.archiveDir, { "build-info.json": files["build-info.json"] });
  const fetchImpl = serve(release());
  await assert.rejects(reusePublishedData({ ...options, fetchImpl }), /Invalid last verified archive/);
  await writeRelease(options.archiveDir, { ...files, "forecast.json": snapshot });
  await assert.rejects(reusePublishedData({ ...options, fetchImpl }), /forecast and manifest disagree/);
});

test("an older archive cannot override a newer time seen on a partially failed attempt", async (t) => {
  const options = await fixture(t);
  await writeRelease(options.archiveDir, release());
  let attempt = 0;
  const fetchImpl = (url, init) => {
    if (url.includes("build-info.json")) attempt++;
    const files = attempt === 1 ? { ...release(newer), "forecast.json": 503 } : release();
    return serve(files)(url, init);
  };
  await assert.rejects(reusePublishedData({ ...options, fetchImpl }), /rollback blocked/);
  assert.equal((await readJson(options.reportPath)).publishedGeneratedAt, newer.generatedAt);
});

test("the pre-deploy guard accepts rebuilt assets only with consistent public input and rechecks clocks", async (t) => {
  const options = await fixture(t);
  const { siteDir } = options;
  await writeRelease(siteDir, release(snapshot, "rebuilt"), join(siteDir, "assets/live"));
  const files = release();
  await assert.rejects(guardPublication({ ...options, fetchImpl: serve({ ...files, "forecast.json": 503 }) }), /no verified archive/);
  const changed = structuredClone(files);
  changed["forecast.json"].basins[0].days[0].tmaxC += 1;
  await assert.rejects(guardPublication({ ...options, fetchImpl: serve(changed) }), /Conflicting forecasts/);
  await assert.rejects(guardPublication({ ...options, expectedSnapshotId: "other", fetchImpl: serve(files) }),
    /does not match the selected/);
  const report = await guardPublication({ ...options, fetchImpl: serve(files) });
  assert.equal(report.status, "success");
  assert.equal(report.generatedAt, snapshot.generatedAt);
  await assert.rejects(guardPublication({ ...options, fetchImpl: serve(release(newer)) }), /rollback blocked/);
  assert.equal((await readJson(options.reportPath)).status, "failed");
});

test("an older model may supply weather but cannot be the outgoing candidate, even with matching IDs", async (t) => {
  const options = await fixture(t);
  const files = release(snapshot, "previous", "0.8.1-local-coverage");
  files["build-info.json"].commit = "new-code";
  await writeRelease(options.siteDir, files, join(options.siteDir, "assets/live"));
  const fetchImpl = serve(files);
  assert.equal((await reusePublishedData({ ...options, fetchImpl })).origin, "published");
  await assert.rejects(guardPublication({ ...options, fetchImpl, expectedCommit: "new-code",
    expectedSnapshotId: "previous" }), /model version/i);
  assert.equal((await readJson(options.reportPath)).status, "failed");
});

test("the guard also protects scheduled publications when public metadata is unavailable", async (t) => {
  const options = await fixture(t);
  const { siteDir, archiveDir } = options;
  const guard = () => guardPublication({ ...options, eventName: "schedule", fetchImpl: async () => { throw new Error("offline"); } });
  await writeRelease(siteDir, release(), join(siteDir, "assets/live"));
  await assert.rejects(guard(), /no verified archive/);
  await writeRelease(archiveDir, release(newer));
  await assert.rejects(guard(), /rollback blocked/);
  await writeRelease(siteDir, release(newer), join(siteDir, "assets/live"));
  assert.equal((await guard()).status, "success");
});
