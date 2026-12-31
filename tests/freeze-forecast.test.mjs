import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sourceFreshnessAt } from "../scripts/fetch-live-data.mjs";
import { candidateQuality } from "../scripts/validate-candidate.mjs";
import { berlinCutoff, freezeForecast } from "../scripts/freeze-forecast.mjs";

const sample = await readFile(new URL("../assets/live/forecast.json", import.meta.url), "utf8");
const day = JSON.parse(sample).forecast.dates[2];
const cutoff = berlinCutoff(day);
const at = offset => new Date(cutoff + offset).toISOString();
const hour = 3_600_000;

async function fixture(t, { stale = false } = {}) {
  const prefix = resolve(tmpdir(), "heatlens-freeze-test-");
  const root = await mkdtemp(prefix);
  t.after(async () => {
    assert.ok(resolve(root).startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const archive = join(root, "release");
  await mkdir(archive);
  const options = { root, archive, day, probes: join(root, "samples.jsonl") };
  // Synthetic clocks and observations are confined to this temporary fixture.
  // Extraction happens several days after the captured decision.
  t.mock.method(Date, "now", () => cutoff + 120 * hour);
  const data = JSON.parse(sample);
  const generatedAt = data.generatedAt = at(-hour);
  data.observations.radolan.periodEnd = at(stale ? -8 * hour - 1 : -2 * hour);
  data.observations.dwdTemperature.observedAt = at(-2 * hour);
  data.sourceFreshness.sources = sourceFreshnessAt(data);
  data.basins[0].days[4].soilMoistureM3M3 = 0.91;
  data.basins[1].elevationM = null;
  const { quarantine } = candidateQuality(data);
  const snapshotId = generatedAt.replace(/\D/g, "").slice(0, 14) + "-0123456789ab";
  const commit = "a".repeat(40);
  const modelVersion = "0.8.1-local-coverage";
  const builtAt = at(-30 * 60_000);
  const verifiedStates = [..."123456789ABCDEFG"].map(suffix => "DE" + suffix);
  const shared = { generatedAt, snapshotId, basinCount: data.basins.length, forecastDates: data.forecast.dates, quarantine };
  const manifest = { schema: "heatlens-manifest/v1", ...shared, modelVersion,
    states: Object.fromEntries(verifiedStates.map(id => [id, {}])) };
  const info = { schema: "heatlens-site-build/v1", commit, modelVersion, snapshotId, builtAt,
    snapshotGeneratedAt: generatedAt, publicationMode: "saved" };
  const receipt = { schema: "heatlens-live-verification/v1", status: "success", ...shared, commit, verifiedStates,
    expectedCommit: commit, expectedSnapshotId: snapshotId, publicationMode: "saved",
    baseUrl: "https://yuting-he.github.io/yuting-he-portfolio/",
    checkedAt: at(-3_000), finishedAt: at(0), overviewIntegrityVerified: true, regionalIntegrityVerified: true,
    forecastSha256: createHash("sha256").update(JSON.stringify(data)).digest("hex") };
  const probe = { stateId: "DE3", audience: "residents", ok: true, commit, builtAt, modelVersion, generatedAt,
    snapshotId, startedAt: at(200), checkedAt: at(2_000), anchor: day, today: day, dateChanged: false, staleSources: [],
    sourceTimes: Object.fromEntries(Object.entries(data.sourceFreshness.sources).map(([id, source]) => [id, source.validAt])) };
  const put = async (name, value) => writeFile(join(archive, name + ".json"), JSON.stringify(value));
  await put("manifest", manifest);
  await put("build-info", info);
  await put("live-site-verification", receipt);
  await put("forecast", data);
  await writeFile(options.probes, JSON.stringify(probe) + "\n");
  return { options, probe, data, receipt, manifest, put };
}

test("Berlin 18:00 follows calendar days and both daylight-saving transitions", () => {
  for (const [date, utc] of [["2026-03-28", 17], ["2026-03-29", 16], ["2026-10-24", 16], ["2026-10-25", 17]]) {
    assert.equal(berlinCutoff(date), Date.parse(date + "T" + utc + ":00:00Z"));
  }
  for (const invalid of ["../2026-12-31", "2026-02-29", "2026-04-31"]) assert.throws(() => berlinCutoff(invalid));
});

test("original probe time survives delayed processing, with one immutable record per basin and calendar lead", async t => {
  const { options, data, receipt, probe } = await fixture(t);
  const { report, file } = await freezeForecast(options);
  assert.equal(report.status, "frozen", JSON.stringify(report.reasons));
  assert.equal(report.frozenAt, probe.checkedAt);
  assert.equal(report.processedAt, at(120 * hour));
  assert.equal(report.release.verifiedAt, at(0));
  assert.equal(report.release.forecastSha256, receipt.forecastSha256);
  assert.equal(report.release.upstreamRunAt, null);
  assert.equal(report.sources.radolan.validAt, probe.sourceTimes.radolan);
  assert.deepEqual(report.counts, { planned: 3684, captured: 3684, excluded: 7, eligibleForMatching: 3677 });
  assert.equal(new Set(report.rows.map(row => row.id + "/" + row.targetDate)).size, 3684);
  const first = report.rows.slice(0, 6);
  assert.equal(first[0].frozenAt, probe.checkedAt);
  assert.equal(first[0].snapshotId, probe.snapshotId);
  assert.deepEqual(first.map(row => row.targetDate), data.forecast.dates.slice(3));
  assert.deepEqual(first.map(row => row.leadDays), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(first.map(row => row.tmaxC), data.basins[0].days.slice(3).map(item => item.tmaxC));
  assert.equal(first[0].inputStationId, data.basins[0].context.dwdStationId);
  assert.deepEqual(first[1].exclusions, ["SOIL_MOISTURE_RANGE"]);
  assert.deepEqual(report.rows[6].exclusions, ["MISSING_ELEVATION"]);
  assert.equal(report.rows[6].elevationM, null);
  const before = await readFile(file, "utf8");
  await assert.rejects(freezeForecast(options), { code: "EEXIST" });
  assert.equal(await readFile(file, "utf8"), before);
});

test("absent, late, failed and conflicting evidence cannot be relabelled as a cutoff capture", async t => {
  const { options, probe } = await fixture(t);
  for (const [changes, reason] of [[null, "NO_CUTOFF_PROBE"], [{ checkedAt: at(60_000) }, "NO_CUTOFF_PROBE"],
    [{ startedAt: at(-1) }, "NO_CUTOFF_PROBE"], [{ ok: false }, "FAILED_CUTOFF_PROBE"],
    [{ sourceTimes: {} }, "PROBE_MISMATCH"], [{ snapshotId: "later" }, "PROBE_MISMATCH"]]) {
    await writeFile(options.probes, changes ? JSON.stringify({ ...probe, ...changes }) : "");
    const { report } = await freezeForecast(options);
    assert.deepEqual(report.reasons, [reason]);
    assert.equal(report.status, "rejected");
    assert.equal(report.rows.length, 0);
  }
  const { report } = await freezeForecast({ ...options, replay: true });
  assert.equal(report.status, "pipeline-test-only");
  assert.equal(report.frozenAt, null);
  assert.equal(report.rows.length, 3684);
  assert.ok(report.rows.every(row => !row.eligibleForMatching));
});

test("even a replay rejects an unverified, altered or late archive and a wrong decision day", async t => {
  const { options, receipt, manifest, put } = await fixture(t);
  const rejected = async (reason, overrides = {}) => {
    const { report } = await freezeForecast({ ...options, replay: true, ...overrides });
    assert.ok(report.reasons.includes(reason), JSON.stringify(report.reasons));
    assert.equal(report.counts.captured, 0);
  };
  await rejected("WRONG_FORECAST_DAY", { day: manifest.forecastDates[3] });
  for (const [change, reason] of [[{ status: "failed" }, "UNVERIFIED_RELEASE"],
    [{ baseUrl: "http://localhost:4173/" }, "UNVERIFIED_RELEASE"],
    [{ verifiedStates: receipt.verifiedStates.slice(1) }, "UNVERIFIED_RELEASE"],
    [{ forecastSha256: "wrong" }, "RELEASE_MISMATCH"], [{ quarantine: [] }, "QUARANTINE_MISMATCH"],
    [{ finishedAt: at(1) }, "NOT_VERIFIED_BY_CUTOFF"]]) {
    await put("live-site-verification", { ...receipt, ...change });
    await rejected(reason);
  }
});

test("a source valid at generation can still expire before the decision", async t => {
  const { options } = await fixture(t, { stale: true });
  const { report } = await freezeForecast(options);
  assert.deepEqual(report.reasons, ["STALE_SOURCE_radolan"]);
  assert.equal(report.rows.length, 0);
});
