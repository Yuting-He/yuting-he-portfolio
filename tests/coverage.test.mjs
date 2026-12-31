import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { aggregatePredictions, aggregateRegion, buildLiveBasinPrediction } from "../heatwave-model.js";
import { createHeatlensPayloads } from "../scripts/build-heatlens-assets.mjs";
import { asCsv, districtComparison } from "../scripts/coverage-report.mjs";

const day = {
  date: "2026-12-31", tmaxC: 5, tminC: 1, apparentMaxC: 3, precipitationMm: 8,
  precipitation1hMaxMm: 2, et0Mm: 0.3, vpdMaxKpa: 0.5, soilMoistureM3M3: 0.32,
  waterBalance3dMm: 10, heatPersistenceDays: 0, dryPersistenceDays: 0, completeness: 100,
  dwdNfkDominant90Pct: 120, dwdNfkMaize30Pct: 0
};
const forecast = (id, fields = {}) => buildLiveBasinPrediction({ id }, { ...day, ...fields });
const row = (HYBAS_ID, overlap_km2, NUTS_ID = "DE939") =>
  ({ HYBAS_ID, overlap_km2, NUTS_ID, district_area_km2: 100 });
const predictions = new Map([
  ["1", forecast(1)], ["2", forecast(2, { dwdNfkDominant90Pct: null })],
  ["3", forecast(3, { soilMoistureM3M3: 0.81 })]
]);
const farmer = { audience: "farmers" };

test("nFK uses the selected 30 or 90 cm profile and never divides by just the mapped area", () => {
  const assess = area => aggregateRegion(predictions, [row(1, area), row(2, 10)], farmer);
  const partial = assess(84.999);
  assert.equal(partial.rootDepthCm, 90);
  assert.equal(partial.dwdNfkField, "dwdNfkDominant90Pct");
  assert.equal(partial.dwdNfkExclusion, "coverage");
  assert.equal(partial.dwdNfkCoverageRawPct, 84.999);
  assert.ok(partial.dwdNfkCoveragePct < 85);
  assert.equal(partial.dwdNfkDominant90Pct, 120);
  assert.equal(partial.dwdNfkPct, null);
  const missing = aggregateRegion(predictions, [row(2, 100)], farmer);
  assert.equal(missing.dwdNfkExclusion, "missing");
  assert.equal(missing.dwdNfkCoverageRawPct, 0);
  assert.equal(missing.wetStressScore, partial.wetStressScore);
  assert.equal(missing.dryStressScore, partial.dryStressScore);
  const exact = assess(85);
  assert.equal(exact.dwdNfkExclusion, null);
  assert.equal(exact.dwdNfkPct, 120);
  assert.ok(exact.wetStressScore > partial.wetStressScore);
  const maize = aggregateRegion(predictions, [row(1, 80), row(2, 10)], {
    ...farmer, crop: "maize", stage: "establishment"
  });
  assert.equal(maize.dwdNfkField, "dwdNfkMaize30Pct");
  assert.equal(maize.dwdNfkCoverageRawPct, 90);
  assert.equal(maize.dwdNfkPct, 0);
  assert.equal(maize.dwdNfkExclusion, null);
});

test("incomplete and quarantined areas retain the full denominator with no rounded pass", () => {
  const gap = aggregateRegion(predictions, [row(1, 49.999)]);
  assert.equal(gap.effectiveCoveragePct, 49.999);
  assert.equal(gap.available, false);
  assert.equal(gap.impactScore, null);
  assert.equal(aggregateRegion(predictions, [row(1, 50)]).available, true);
  const empty = aggregateRegion(predictions, [row(3, 80)]);
  assert.equal(empty.targetAreaKm2, 100);
  assert.equal(empty.effectiveCoveragePct, 0);
  assert.equal(empty.dwdNfkCoverageRawPct, 0);
  assert.equal(empty.dwdNfkPct, null);
  assert.equal(empty.available, false);
  assert.equal(empty.wetStressScore, null);
  const complete = value => aggregateRegion(new Map([["1", forecast(1, { completeness: value })]]), [row(1, 100)]);
  assert.ok(complete(84.999).completeness < 85);
  assert.equal(complete(84.999).available, false);
  assert.equal(complete(85).available, true);
  assert.throws(() => complete(101), /completeness/);
});

test("duplicate rows, bad weights and district overcounts fail before local isolation", () => {
  const run = rows => aggregateRegion(predictions, rows);
  assert.throws(() => run([row(1, 20), row("1", 20)]), /Duplicate overlap/);
  assert.throws(() => run([row(3, 20), row("3", 20)]), /Duplicate overlap/);
  assert.throws(() => run([row(1, 75), row(3, 35), row(2, 10, "DE932")]), /exceed target/);
  assert.equal(run([row(1, 70), row(1, 50, "DE932")]).effectiveCoveragePct, 60);
  for (const invalid of [-1, 0, Infinity, NaN]) {
    assert.throws(() => run([row(1, invalid)]), /overlap area/);
    assert.throws(() => run([{ ...row(1, 1), district_area_km2: invalid }]), /target district area/);
    assert.throws(() => aggregatePredictions([forecast(1)], { targetAreaKm2: invalid }), /target area/);
  }
  assert.throws(() => aggregatePredictions([forecast(1)], { targetAreaKm2: 0.4 }), /exceed target/);
});

test("a missing district cannot disappear from a state during overview assembly", () => {
  const features = (...items) => ({ features: items.map(properties => ({ properties })) });
  const input = {
    dataset: { schema: "heatlens-live/v3", forecast: { dates: [day.date] }, basins: [{ id: "1", days: [day] }] },
    states: features({ NUTS_ID: "DE9", CNTR_CODE: "DE" }),
    districts: features({ NUTS_ID: "DE932" }, { NUTS_ID: "DE939" }),
    basins: features({ HYBAS_ID: 1 }), crosswalk: [row(1, 80)]
  };
  assert.throws(() => createHeatlensPayloads(input), /Missing district area records for DE932/);
});

test("mixed periods remain preliminary and only matched stations support the comparison", () => {
  const full = forecast("a", { dwdStationId: "A", dwdStationName: "A", dwdObservedTmaxC: 0,
    dwdStationDistanceKm: 8, dwdObservationKind: "complete-day", dwdObservedAt: "2026-12-31T12:00:00+01:00" });
  const part = forecast("b", { dwdStationId: "B", dwdStationName: "B", dwdObservedTmaxC: 1,
    dwdStationDistanceKm: 4, dwdObservationKind: "day-so-far", dwdObservedAt: "2026-12-31T11:30:00Z" });
  const other = forecast("c", { dwdStationId: "C", dwdStationName: "C", dwdLatestTemperatureC: 6,
    dwdStationDistanceKm: 95, dwdObservationKind: "complete-day", dwdObservedAt: "2026-12-31T13:00:00Z" });
  for (const rows of [[full, part, other], [other, part, full]]) {
    const mixed = aggregatePredictions(rows, { targetAreaKm2: 4 });
    assert.equal(mixed.dwdObservedCoveragePct, 50);
    assert.equal(mixed.dwdObservationKind, "day-so-far");
    assert.equal(mixed.dwdObservedStationCount, 2);
    assert.equal(mixed.dwdStationDistanceKm, 6);
    assert.equal(mixed.dwdStationMaxDistanceKm, 8);
    assert.notEqual(mixed.dwdStationName, "C");
    assert.equal(mixed.dwdObservedAt, part.dwdObservedAt);
    assert.equal(mixed.dwdLatestTemperatureAt, other.dwdObservedAt);
    assert.equal(mixed.temperatureValidationMaeC, 4.5);
  }
  const fallback = aggregatePredictions([other]);
  assert.equal(fallback.dwdObservationKind, null);
  assert.equal(fallback.dwdObservedCoveragePct, 0);
  assert.equal(fallback.dwdObservedStationCount, 0);
  assert.equal(fallback.dwdObservedAt, null);
  assert.equal(fallback.dwdLatestTemperatureAt, other.dwdObservedAt);
  assert.equal(fallback.dwdStationMaxDistanceKm, 95);
  assert.equal(aggregatePredictions([full, { ...part, dwdStationId: "A" }]).dwdObservedStationCount, 1);
});

test("the 31 December coverage report reproduces every district from the archived inputs", async () => {
  const rows = await districtComparison();
  const csv = await readFile(new URL("../docs/coverage-2026-12-31.csv", import.meta.url), "utf8");
  assert.equal(asCsv(rows), csv.replaceAll("\r\n", "\n"));
  const ids = reason => rows.filter(row => row.reason === reason).map(row => row.id);
  assert.deepEqual(ids("spatial-below-50"), ["DE942", "DE945"]);
  assert.deepEqual(ids("newly-excluded"), [
    "DE215", "DE228", "DE80L", "DE939", "DE947", "DE94G", "DEC05", "DED44", "DEF07", "DEF08", "DEF0A"
  ]);
  assert.deepEqual(ids("no-profile"), ["DE131", "DE402", "DE403", "DE40C"]);
  assert.equal(rows.filter(row => row.old_impact !== row.impact).length, 9);
  const stade = rows.find(row => row.id === "DE939");
  assert.deepEqual([stade.old_nfk_pct, stade.nfk_pct, stade.old_wet, stade.wet], [100, "78.982519", 22, 11]);
  const vogtland = rows.find(row => row.id === "DED44");
  assert.equal(vogtland.nfk_pct, "84.577628");
  assert.equal(vogtland.reason, "newly-excluded");
});
