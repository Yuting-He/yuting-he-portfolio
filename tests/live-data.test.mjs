import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  geometryCentroid,
  datedUfzValues,
  parseDwdWarnings,
  summarizeForecastResponse,
  validateLiveDataset
} from "../scripts/fetch-live-data.mjs";
import { aggregateRegion, buildLiveBasinPrediction } from "../heatwave-model.js";
import { candidateQuality } from "../scripts/validate-candidate.mjs";

const snapshot = JSON.parse(await readFile(new URL("../assets/live/forecast.json", import.meta.url), "utf8"));
const crosswalk = JSON.parse(await readFile(new URL("../assets/basin-nuts3-crosswalk.json", import.meta.url), "utf8"));

test("each UFZ component respects its own observation date", () => {
  const values = { ufzTopsoilSmi: 0.2, ufzTotalSmi: 0.1, ufzPlantAvailableWaterPct: 65, ufzCellDistanceKm: 1 };
  const componentDates = { topsoil: "2026-10-21T00:00:00Z", total: "2026-10-21T00:00:00Z",
    plantAvailable: "2026-10-22T00:00:00Z" };
  assert.deepEqual(datedUfzValues(values, componentDates, "2026-10-21"), {
    ...values, ufzPlantAvailableWaterPct: null
  });
  assert.deepEqual(datedUfzValues(values, componentDates, "2026-10-22"), values);
  assert.deepEqual(datedUfzValues(values, componentDates, "2026-10-20"), {
    ufzTopsoilSmi: null, ufzTotalSmi: null, ufzPlantAvailableWaterPct: null, ufzCellDistanceKm: null
  });
});

test("late UTC UFZ observations start on their Berlin analysis date", () => {
  const values = { ufzTopsoilSmi: 0.2, ufzTotalSmi: 0.1, ufzPlantAvailableWaterPct: 65, ufzCellDistanceKm: 1 };
  const componentDates = { topsoil: "2026-10-21T00:00:00Z", total: "2026-10-21T00:00:00Z",
    plantAvailable: "2026-10-21T23:00:00Z" };
  assert.deepEqual(datedUfzValues(values, componentDates, "2026-10-21"), {
    ...values, ufzPlantAvailableWaterPct: null
  });
  assert.deepEqual(datedUfzValues(values, componentDates, "2026-10-22"), values);
});

test("published live snapshot covers every basin and nine analysis dates", () => {
  assert.equal(validateLiveDataset(snapshot), snapshot);
  assert.equal(snapshot.forecast.basinCount, 614);
  assert.equal(snapshot.forecast.pastDays, 2);
  assert.equal(snapshot.forecast.contextPastDays, 4);
  assert.equal(snapshot.forecast.forecastDays, 7);
  assert.equal(snapshot.forecast.dates.length, 9);
  assert.equal(new Set(snapshot.basins.map((basin) => basin.id)).size, 614);
  assert.ok(Number.isFinite(Date.parse(snapshot.generatedAt)));
  assert.equal(snapshot.schema, "heatlens-live/v3");
  assert.equal(snapshot.observations.radolan.status, "available");
  assert.ok(snapshot.observations.dwdTemperature.stationCount >= 80);
  assert.equal(snapshot.soilMoisture.ufz.status, "available");
  assert.deepEqual(snapshot.soilMoisture.dwd.rootZoneDepthsCm, [30, 60, 90]);
  for (const source of Object.values(snapshot.sourceFreshness.sources)) {
    assert.equal(source.current, true);
    assert.ok(source.ageHoursAtGeneration <= source.maximumAgeHours);
  }
});

test("dated observation baselines never leak into earlier retrospective dates", () => {
  const ufzDate = snapshot.soilMoisture.ufz.validAt.slice(0, 10);
  const dwdSoilDate = snapshot.soilMoisture.dwd.validAt.slice(0, 10);
  for (const basin of snapshot.basins) {
    for (const day of basin.days) {
      if (day.date < ufzDate) {
        assert.equal(day.ufzTopsoilSmi, null);
        assert.equal(day.ufzTotalSmi, null);
      }
      if (day.date < dwdSoilDate) {
        assert.equal(day.dwdNfkDominantPct, null);
        assert.equal(day.dwdNfkMaizePct, null);
      }
      if (day.date < basin.context.dwdCurrentDayDate) {
        assert.equal(day.radolanPrecipitation24hMm, null);
        assert.equal(day.dwdLatestTemperatureC, null);
      }
    }
  }
});

test("a stale component source invalidates an otherwise fresh snapshot", () => {
  const stale = structuredClone(snapshot);
  stale.soilMoisture.ufz.validAt = new Date(Date.parse(stale.generatedAt) - 120 * 3_600_000).toISOString();
  assert.throws(() => validateLiveDataset(stale), /ufz source time/i);
});

test("refresh rejects even one missing context field required by the browser", () => {
  for (const field of ["ufzTopsoilSmi", "radolanPrecipitation24hMm", "dwdLatestTemperatureC"]) {
    const incomplete = structuredClone(snapshot);
    incomplete.basins[0].context[field] = null;
    assert.throws(() => validateLiveDataset(incomplete), /Observed context is incomplete/);
  }
});

test("published weather values stay within broad physical guardrails", () => {
  const { quarantine, ...quality } = candidateQuality(snapshot);
  assert.deepEqual(quality, { basinCount: 614, basinDays: 5526, issueCount: 0, issues: [] });
  assert.deepEqual(quarantine.map(item => [item.basinId, item.date, item.value]),
    snapshot.forecast.dates.flatMap((date, index) => snapshot.basins.filter(basin => basin.days[index].soilMoistureM3M3 > 0.8)
      .map(basin => [String(basin.id), date, basin.days[index].soilMoistureM3M3])));
});

test("all districts and states use valid overlaps and withhold scores below the coverage threshold", () => {
  const recordsByDistrict = new Map();
  const recordsByState = new Map();
  for (const record of crosswalk) {
    const stateId = record.NUTS_ID.slice(0, 3);
    if (!recordsByDistrict.has(record.NUTS_ID)) recordsByDistrict.set(record.NUTS_ID, []);
    if (!recordsByState.has(stateId)) recordsByState.set(stateId, []);
    recordsByDistrict.get(record.NUTS_ID).push(record);
    recordsByState.get(stateId).push(record);
  }
  assert.equal(recordsByDistrict.size, 400);
  assert.equal(recordsByState.size, 16);

  for (const date of snapshot.forecast.dates) {
    const predictions = new Map(snapshot.basins.map((basin) => [
      basin.id,
      buildLiveBasinPrediction({ id: basin.id }, basin.days.find((day) => day.date === date))
    ]));
    for (const groups of [recordsByDistrict, recordsByState]) {
      for (const records of groups.values()) {
        const metrics = aggregateRegion(predictions, records);
        const target = [...new Map(records.map(row => [row.NUTS_ID, row.district_area_km2])).values()].reduce((a,b) => a+b);
        const usable = records.filter(row => !predictions.get(String(row.HYBAS_ID)).exclusion)
          .reduce((sum, row) => sum + row.overlap_km2, 0);
        assert.equal(metrics.available, usable / target >= 0.5);
        for (const score of [metrics.heatScore, metrics.dryStressScore, metrics.wetStressScore, metrics.impactScore]) {
          if (metrics.available) assert.ok(Number.isFinite(score) && score >= 0 && score <= 100);
          else assert.equal(score, null);
        }
      }
    }
  }
});

test("daily moisture reaches both screening thresholds without presentation rounding", () => {
  const sample = structuredClone(snapshot);
  const basin = sample.basins[0];
  const date = basin.days[0].date;
  for (const [value, isolated, invalid] of [
    [0.8, false, false], [0.8004, true, false], [1, true, false], [1.0004, false, true], [-0.0004, false, true]
  ]) {
    const hourly = { time: Array.from({ length: 24 }, (_, i) => date + "T" + String(i).padStart(2, "0") + ":00") };
    for (const layer of ["3_to_9", "9_to_27", "27_to_81"]) hourly["soil_moisture_" + layer + "cm"] = Array(24).fill(value);
    const [day] = summarizeForecastResponse({ daily: { time: [date] }, hourly });
    assert.equal(day.soilMoistureM3M3, value);
    basin.days[0].soilMoistureM3M3 = day.soilMoistureM3M3;
    const { quarantine, issues } = candidateQuality(sample);
    const matches = item => item.basinId === String(basin.id) && item.date === date && item.field === "soilMoistureM3M3";
    assert.equal(quarantine.find(matches)?.value, isolated ? value : undefined);
    assert.equal(issues.some(matches), invalid);
  }
});

test("hourly VPD and root-zone soil moisture are summarized without invented fields", () => {
  const response = {
    hourly: {
      time: ["2026-07-20T00:00", "2026-07-20T12:00"],
      vapour_pressure_deficit: [0.4, 2.1],
      precipitation: [0.2, 6.4],
      soil_moisture_3_to_9cm: [0.18, 0.2],
      soil_moisture_9_to_27cm: [0.22, 0.24],
      soil_moisture_27_to_81cm: [0.26, 0.28]
    },
    daily: {
      time: ["2026-07-20"],
      temperature_2m_max: [31],
      temperature_2m_min: [18],
      apparent_temperature_max: [33],
      precipitation_sum: [0],
      et0_fao_evapotranspiration: [5]
    }
  };
  const [day] = summarizeForecastResponse(response);
  assert.equal(day.vpdMaxKpa, 2.1);
  assert.equal(day.precipitation1hMaxMm, 6.4);
  assert.ok(Math.abs(day.soilMoistureM3M3 - (0.19 * 6 + 0.23 * 18 + 0.27 * 54) / 78) < 1e-14);
  assert.equal(day.waterBalance3dMm, -5);
  assert.equal(day.completeness, 100);
});

test("ICON ensemble hourly member standard deviation is sampled at the daily thermal peak", async () => {
  const { summarizeEnsembleResponse } = await import("../scripts/fetch-live-data.mjs");
  const response = {
    hourly: {
      time: ["2026-07-20T12:00", "2026-07-20T15:00"],
      temperature_2m: [29, 32],
      temperature_2m_spread: [0.8, 1.4],
      precipitation: [0.2, 1.1],
      precipitation_spread: [0.4, 2.6]
    },
    daily: {
      time: ["2026-07-20"],
      temperature_2m_max: [32],
      precipitation_sum: [1.3]
    }
  };
  const [day] = summarizeEnsembleResponse(response, { label: "ICON-D2-EPS", members: 20 });
  assert.equal(day.ensemblePeakHourTemperatureSdC, 1.4);
  assert.equal(day.ensembleMaxHourlyPrecipitationSdMm, 2.6);
  assert.equal(day.ensembleMemberCount, 20);
  assert.equal(day.ensembleCompleteness, 100);
});

test("DWD JSONP is parsed and heat alerts stay separate by state", () => {
  const payload = {
    time: Date.parse("2026-07-20T08:00:00Z"),
    copyright: "DWD",
    warnings: {
      x: [{
        stateShort: "BY",
        state: "Bayern",
        type: 8,
        level: 2,
        start: Date.parse("2026-07-20T09:00:00Z"),
        end: Date.parse("2026-07-20T18:00:00Z"),
        regionName: "Test region",
        event: "HITZE",
        headline: "Test heat warning"
      }, {
        stateShort: "BY",
        state: "Bayern",
        type: 2,
        level: 3,
        start: Date.parse("2026-07-20T12:00:00Z"),
        end: Date.parse("2026-07-20T20:00:00Z"),
        regionName: "Test region",
        event: "HEFTIGER STARKREGEN",
        headline: "Test heavy rain warning"
      }]
    }
  };
  const parsed = parseDwdWarnings(`warnWetter.loadWarnings(${JSON.stringify(payload)});`);
  assert.equal(parsed.states.DE2.heatWarningCount, 1);
  assert.equal(parsed.states.DE2.rainWarningCount, 1);
  assert.ok(parsed.states.DE2.warnings.some((warning) => warning.isHeat));
  assert.ok(parsed.states.DE2.warnings.some((warning) => warning.isRain));
  assert.ok(parsed.states.DE2.warnings.every((warning) => warning.regionId === "x" && warning.warnCellId === "x"));
});

test("geometry centroid is stable for a simple polygon", () => {
  assert.deepEqual(geometryCentroid({
    type: "Polygon",
    coordinates: [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]]
  }), [1, 1]);
});
