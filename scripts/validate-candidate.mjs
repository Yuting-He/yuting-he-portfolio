import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validateSavedSnapshot } from "./check-live-freshness.mjs";
import { MAX_ISOLATED_BASINS, SOIL_MOISTURE_LIMIT, soilMoistureExclusion } from "../heatwave-model.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const WEATHER = {
  tmaxC: [-60, 60, "°C"], tminC: [-70, 50, "°C"], apparentMaxC: [-70, 70, "°C"],
  precipitationMm: [0, 500, "mm"], precipitation1hMaxMm: [0, 200, "mm"],
  et0Mm: [0, 20, "mm"], vpdMaxKpa: [0, 12, "kPa"], soilMoistureM3M3: [0, SOIL_MOISTURE_LIMIT, "m³/m³"],
  completeness: [85, 100, "%"]
};
const ENSEMBLE = {
  ensemblePeakHourTemperatureSdC: [0, 15, "°C"], ensembleMaxHourlyPrecipitationSdMm: [0, null, "mm"],
  ensembleCompleteness: [75, 100, "%"]
};
const CONTEXT = {
  ufzTopsoilSmi: [0, 1, "index"], ufzTotalSmi: [0, 1, "index"],
  ufzPlantAvailableWaterPct: [0, null, "%"], radolanPrecipitation24hMm: [0, null, "mm"],
  dwdLatestTemperatureC: [null, null, "°C"]
};

// Shared by sample tests, acquisition, saved builds and the public read-back.
// A suspect value is reported unchanged. It is never clipped or imputed.
export function candidateQuality(dataset, expectedIds) {
  const issues = [];
  const quarantine = [];
  let issueCount = 0;
  const add = (code, source, basinId, date, field, value, expected, unit = null) => {
    issueCount++;
    if (issues.length < 100) issues.push({ code, source, basinId, date, field, value: value ?? null, unit, expected });
  };
  function ranges(item, rules, source, id, date) {
    for (const [field, [min, max, unit]] of Object.entries(rules)) {
      const value = item?.[field];
      if (field === "soilMoistureM3M3") {
        const exclusion = soilMoistureExclusion(id, item);
        if (exclusion) {
          quarantine.push(exclusion);
          continue;
        }
      }
      if (!Number.isFinite(value) || min !== null && value < min || max !== null && value > max) {
        add("VALUE_RANGE", source, id, date, field, value, { min, max }, unit);
      }
    }
  }
  const ids = new Set();
  const forecast = dataset?.forecast;
  if (forecast?.timezone !== "Europe/Berlin" || forecast?.basinCount !== 614 || forecast?.contextPastDays !== 4) {
    add("FORECAST_METADATA", "forecast", null, null, "timezone/basinCount/contextPastDays",
      [forecast?.timezone, forecast?.basinCount, forecast?.contextPastDays], ["Europe/Berlin", 614, 4]);
  }
  let days = 0;
  for (const basin of Array.isArray(dataset?.basins) ? dataset.basins : []) {
    const id = String(basin?.id);
    if (!/^\d+$/.test(id) || ids.has(id) || expectedIds && !expectedIds.has(id)) {
      add("BASIN_ID", "forecast", id, null, "id", id, "unique HydroBASINS ID");
    }
    ids.add(id);
    ranges(basin?.context, CONTEXT, "observations", id, null);
    if (!Array.isArray(basin?.days)) continue;
    for (const [index, day] of basin.days.entries()) {
      days++;
      ranges(day, WEATHER, "forecast", id, day?.date);
      if (index >= 2) {
        ranges(day, ENSEMBLE, "ensemble", id, day?.date);
        if (![20, 40].includes(day?.ensembleMemberCount)) {
          add("ENSEMBLE_SIZE", "ensemble", id, day?.date, "ensembleMemberCount", day?.ensembleMemberCount, [20, 40]);
        }
      }
    }
  }
  if (expectedIds) for (const id of expectedIds) {
    if (!ids.has(id)) add("MISSING_BASIN", "forecast", id, null, "id", null, id);
  }
  const affected = new Set(quarantine.map(item => item.basinId));
  if (affected.size > MAX_ISOLATED_BASINS) {
    add("QUARANTINE_LIMIT", "forecast", null, null, "isolatedBasins", affected.size, { max: MAX_ISOLATED_BASINS });
  }
  quarantine.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return { basinCount: ids.size, basinDays: days, issueCount, issues, quarantine };
}

export async function inspectCandidate(dataset, { root = ROOT, now = Date.now() } = {}) {
  const geography = JSON.parse(await readFile(resolve(root, "assets/hydrobasins-de-level8.geojson"), "utf8"));
  const ids = new Set(geography.features.map(feature => String(feature.properties.HYBAS_ID)));
  if (ids.size !== 614) throw new Error("Unexpected HydroBASINS catalogue");
  const checks = candidateQuality(dataset, ids);
  const validity = await validateSavedSnapshot(dataset, now);
  const issues = [...checks.issues, ...validity.issues.map(message => ({ code: "SNAPSHOT", message }))];
  const issueCount = checks.issueCount + validity.issues.length;
  const affected = new Set([...issues, ...checks.quarantine].map(issue => issue.basinId).filter(Boolean));
  const overlaps = affected.size
    ? JSON.parse(await readFile(resolve(root, "assets/basin-nuts3-crosswalk.json"), "utf8")) : [];
  const districtOverlaps = overlaps.filter(row => affected.has(String(row.HYBAS_ID)))
    .map(row => ({ basinId: String(row.HYBAS_ID), district: row.NUTS_ID, districtShare: row.district_share }));
  return { schema: "heatlens-candidate-quality/v1", checkedAt: new Date(now).toISOString(),
    generatedAt: dataset?.generatedAt, status: issueCount ? "blocked" : "ready",
    ...checks, issueCount, issues, truncated: checks.issueCount > checks.issues.length, districtOverlaps };
}

export async function validateCandidate(dataset, options = {}) {
  const report = await inspectCandidate(dataset, options);
  if (options.reportPath) {
    await mkdir(dirname(options.reportPath), { recursive: true });
    await writeFile(options.reportPath, JSON.stringify(report, null, 2) + "\n");
  }
  if (report.status !== "ready") {
    throw Object.assign(new Error(`Candidate blocked (${report.issueCount} issues): ${JSON.stringify(report.issues[0])}`),
      { code: "CANDIDATE_QUALITY", source: "quality", report });
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dataset = JSON.parse(await readFile(resolve(ROOT, "assets/live/forecast.json"), "utf8"));
  const report = await validateCandidate(dataset, { reportPath: resolve(ROOT, "artifacts/candidate-quality.json") });
  console.log(`Validated ${report.basinDays} basin-days at ${report.generatedAt}. Isolated ${report.quarantine.length}.`);
}
