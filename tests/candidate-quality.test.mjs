import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { candidateQuality, inspectCandidate } from "../scripts/validate-candidate.mjs";
import { runRefresh } from "../scripts/fetch-live-data.mjs";
const sample = JSON.parse(await readFile(new URL("../assets/live/forecast.json", import.meta.url), "utf8"));

test("the Pages candidate and saved-snapshot commands finish in separate Node processes", async t => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const cache = join(root, ".cache");
  await mkdir(cache, { recursive: true });
  const cwd = await mkdtemp(join(cache, "quality-cli-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, "assets/live"), { recursive: true });
  await cp(join(root, "scripts"), join(cwd, "scripts"), { recursive: true });
  for (const file of ["package.json", "heatwave-model.js", "heatwave-guidance.js", "heatwave-freshness.js",
    "assets/live/forecast.json", "assets/hydrobasins-de-level8.geojson", "assets/basin-nuts3-crosswalk.json"]) {
    await copyFile(join(root, file), join(cwd, file));
  }
  for (const args of [["scripts/validate-candidate.mjs"], ["scripts/check-live-freshness.mjs", "--saved"]]) {
    execFileSync(process.execPath, args, { cwd, timeout: 30_000, windowsHide: true });
  }
  for (const report of ["candidate-quality", "publication-status"]) {
    const result = JSON.parse(await readFile(join(cwd, "artifacts", report + ".json")));
    assert.equal(result.status, "ready");
    assert.equal(result.generatedAt, sample.generatedAt);
  }
});

test("the two December review outliers stay visible, with original dates and values", () => {
  const snapshot = structuredClone(sample);
  const basin = snapshot.basins.find(row => String(row.id) === "2080023950");
  const expected = [["2027-01-05", 0.802], ["2027-01-06", 0.805]];
  for (const [i, [date, soilMoistureM3M3]] of expected.entries()) {
    Object.assign(basin.days[7 + i], { date, soilMoistureM3M3, completeness: 100 });
  }
  const { issueCount, quarantine } = candidateQuality(snapshot);
  assert.equal(issueCount, 0);
  assert.deepEqual(quarantine.map(issue => [issue.date, issue.value]), expected);
  for (const issue of quarantine) {
    assert.equal(issue.basinId, "2080023950");
    assert.equal(issue.field, "soilMoistureM3M3");
    assert.equal(issue.unit, "m³/m³");
    assert.equal(issue.expected.max, 0.8);
  }
  assert.equal(basin.days[7].soilMoistureM3M3, 0.802);
});

test("local isolation retains the raw snapshot and lists cross-border overlaps in the refresh report", async t => {
  const dir = await mkdtemp(join(tmpdir(), "heatlens-isolate-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outputPath = join(dir, "forecast.json");
  const data = structuredClone(sample);
  data.basins.find(row => String(row.id) === "2080023950").days[7].soilMoistureM3M3 = 0.805;
  await runRefresh({ outputPath, reportPath: join(dir, "progress.json"),
    now: () => new Date(data.generatedAt), buildDataset: async () => data });
  const report = JSON.parse(await readFile(join(dir, "candidate-quality.json")));
  assert.equal(report.status, "ready");
  assert.equal(report.issueCount, 0);
  assert.equal(report.quarantine[0].value, 0.805);
  assert.equal(report.districtOverlaps.length, 6);
  assert.equal(report.districtOverlaps.find(row => row.district === "DE932").districtShare, 0.7149706);
  assert.deepEqual(JSON.parse(await readFile(outputPath)), data);
});

test("widespread anomalies, impossible values and other failures remain blocking", () => {
  const data = structuredClone(sample);
  for (const row of data.basins) for (const day of row.days) day.soilMoistureM3M3 = 0.8;
  for (let i = 0; i < 6; i++) data.basins[i].days[i].soilMoistureM3M3 = 1;
  assert.equal(candidateQuality(data).issueCount, 0);
  data.basins[6].days[6].soilMoistureM3M3 = 0.801;
  assert.equal(candidateQuality(data).issues[0].code, "QUARANTINE_LIMIT");
  for (const value of [-0.001, 1.001, NaN, null, "0.81"]) {
    data.basins[6].days[6].soilMoistureM3M3 = value;
    assert.equal(candidateQuality(data).issues[0].field, "soilMoistureM3M3");
  }
  data.basins[0].days[0].precipitationMm = -1;
  assert.equal(candidateQuality(data).issues[0].field, "precipitationMm");
});

test("unknown basin IDs, non-finite weather and absent ensemble coverage fail the candidate check", async () => {
  const data = structuredClone(sample);
  const day = data.basins[0].days[2];
  data.basins[0].id = "9999999999";
  Object.assign(day, { soilMoistureM3M3: 0.8, precipitationMm: NaN, ensembleCompleteness: null });
  const result = await inspectCandidate(data, { now: Date.parse(data.generatedAt) });
  assert.equal(result.status, "blocked");
  assert.ok(result.issues.some(entry => entry.code === "MISSING_BASIN"));
  assert.ok(result.issues.some(entry => entry.code === "BASIN_ID"));
  assert.ok(result.issues.some(entry => entry.field === "precipitationMm"));
  assert.ok(result.issues.some(entry => entry.field === "ensembleCompleteness"));
  assert.ok(!result.issues.some(entry => entry.field === "soilMoistureM3M3"));
});

test("checkpoints survive an interrupted stage and a blocked refresh never changes the previous file", async t => {
  const dir = await mkdtemp(join(tmpdir(), "heatlens-candidate-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outputPath = join(dir, "forecast.json");
  const reportPath = join(dir, "refresh.json");
  await writeFile(outputPath, "previous");
  await assert.rejects(runRefresh({ outputPath, reportPath, now: () => new Date(sample.generatedAt),
    buildDataset: async ({ onDiagnostic }) => {
      onDiagnostic({ type: "decode", source: "radolan" });
      const partial = JSON.parse(await readFile(reportPath));
      assert.equal(partial.status, "running");
      assert.equal(partial.lastEvent.source, "radolan");
      const data = structuredClone(sample);
      data.basins.find(row => String(row.id) === "2080023950").days[0].soilMoistureM3M3 = 1.005;
      return data;
    }
  }), { code: "CANDIDATE_QUALITY" });
  assert.equal(await readFile(outputPath, "utf8"), "previous");
  const report = JSON.parse(await readFile(join(dir, "candidate-quality.json")));
  assert.equal(report.status, "blocked");
  assert.equal(report.issues[0].value, 1.005);
  assert.equal(report.districtOverlaps.length, 6);
  assert.equal(report.districtOverlaps.find(row => row.district === "DE502").districtShare, 0.95708);
});

test("a refresh spanning midnight yields a recovery signal before replacing any input", async t => {
  const dir = await mkdtemp(join(tmpdir(), "heatlens-rollover-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outputPath = join(dir, "forecast.json");
  await writeFile(outputPath, "previous");
  let time = Date.parse("2026-12-23T22:59:50Z");
  await assert.rejects(runRefresh({ outputPath, reportPath: join(dir, "progress.json"),
    now: () => new Date(time), buildDataset: async () => { time += 20_000; return sample; }
  }), { code: "BERLIN_ROLLOVER" });
  assert.equal(await readFile(outputPath, "utf8"), "previous");
});
