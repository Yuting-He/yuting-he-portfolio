// Replays one fixed decision date. Never reads or writes the rolling live snapshot.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { aggregatePredictions, buildLiveBasinPrediction, districtProfile } from "../heatwave-model.js";
import { regionalMetrics } from "./build-heatlens-assets.mjs";
import { DEFAULT_CONTEXT } from "../heatwave-data.js";

const date = "2026-12-31";
const snapshot = "20261231062059-183e32777169";
const archiveDigest = "fd5729141c734e17f25accbef6415726294a43284bbd6a7c38c108dded1b813a";
const rowsDigest = "065688141c8dfc160c2f801567df8fb5f83ccdc3cfc944971827b30baa7fe083";
const columns = ["id", "tmaxC", "tminC", "apparentMaxC", "precipitationMm", "precipitation1hMaxMm",
  "et0Mm", "vpdMaxKpa", "soilMoistureM3M3", "waterBalance3dMm", "heatPersistenceDays", "dryPersistenceDays",
  "completeness", "ufzTopsoilSmi", "ufzTotalSmi", "dwdNfkDominant90Pct"];
const samplePath = new URL(`../docs/coverage-input-${date}.json`, import.meta.url);
const tablePath = new URL(`../docs/coverage-${date}.csv`, import.meta.url);
const readJson = async url => JSON.parse(await readFile(url, "utf8"));

function extract(compressed) {
  const bytes = gunzipSync(compressed);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), archiveDigest, "Wrong archived forecast");
  const source = JSON.parse(bytes);
  const rows = source.basins.map(basin => {
    const values = { id: String(basin.id), ...basin.context, ...basin.days.find(day => day.date === date) };
    assert.equal(values.date, date);
    return columns.map(key => values[key]);
  });
  const metadata = { snapshot, date, archiveDigest, generatedAt: source.generatedAt,
    soilValidAt: source.sourceFreshness.sources.dwdSoil.validAt, ufzValidAt: source.sourceFreshness.sources.ufz.validAt,
    sources: "Open-Meteo / DWD and UFZ-Dürremonitor / Helmholtz-Zentrum für Umweltforschung. See coverage.md.",
    columns };
  return JSON.stringify(metadata, null, 2).slice(0, -2) + ',\n  "rows": [\n' +
    rows.map(row => "    " + JSON.stringify(row)).join(",\n") + "\n  ]\n}\n";
}

export async function districtComparison() {
  const sample = await readJson(samplePath);
  assert.equal(sample.archiveDigest, archiveDigest);
  assert.equal(sample.snapshot, snapshot);
  assert.equal(sample.date, date);
  assert.deepEqual(sample.columns, columns);
  assert.equal(createHash("sha256").update(JSON.stringify(sample.rows)).digest("hex"), rowsDigest, "Changed case inputs");
  const predictions = new Map(sample.rows.map(row => {
    const [id] = row;
    const values = Object.fromEntries(columns.map((key, index) => [key, row[index]]));
    const prediction = buildLiveBasinPrediction({ id }, { date, ...values });
    assert.ok(!prediction.exclusion, "This comparison isolates denominator effects only");
    return [id, prediction];
  }));
  assert.equal(predictions.size, 614);
  const crosswalk = await readJson(new URL("../assets/basin-nuts3-crosswalk.json", import.meta.url));
  const { features } = await readJson(new URL("../assets/nuts3-de.geojson", import.meta.url));
  const results = features.map(feature => {
    const { NUTS_ID: id, NAME_LATN: name } = feature.properties;
    const records = crosswalk.filter(row => row.NUTS_ID === id);
    const profile = districtProfile(feature);
    const current = regionalMetrics(predictions, records, profile, "farmers");
    assert.equal(current.dwdNfkField, "dwdNfkDominant90Pct");
    // 0.8.0 normalized by represented area and used the rounded percentage.
    // On this date no legacy nFK decision was changed by rounding alone.
    const mapped = records.map(row => ({ ...predictions.get(String(row.HYBAS_ID)), area: row.overlap_km2 }));
    const previous = aggregatePredictions(mapped, { ...DEFAULT_CONTEXT, ...profile, audience: "farmers" });
    const oldCoverage = Math.round(previous.dwdNfkCoverageRawPct);
    assert.equal(oldCoverage >= 85, Number.isFinite(previous.dwdNfkPct));
    const wasAvailable = Math.round(current.effectiveCoveragePct) >= 50 && Math.round(previous.completeness) >= 85;
    const area = mapped.reduce((sum, p) => sum + p.area, 0);
    const soilArea = mapped.reduce((sum, p) => sum + (Number.isFinite(p.dwdNfkDominant90Pct) ? p.area : 0), 0);
    const reason = !current.available ? "spatial-below-50" : current.dwdNfkExclusion === "missing" ? "no-profile" :
      !current.dwdNfkExclusion ? "included" : oldCoverage >= 85 ? "newly-excluded" : "already-below-85";
    return {
      id, name, district_km2: current.targetAreaKm2.toFixed(4), mapped_km2: area.toFixed(4), nfk_km2: soilArea.toFixed(4),
      spatial_pct: current.effectiveCoveragePct.toFixed(6), old_nfk_pct: oldCoverage,
      nfk_pct: current.dwdNfkCoverageRawPct.toFixed(6), reason,
      old_dry: wasAvailable ? previous.dryStressScore : null, dry: current.dryStressScore,
      old_wet: wasAvailable ? previous.wetStressScore : null, wet: current.wetStressScore,
      old_impact: wasAvailable ? previous.impactScore : null, impact: current.impactScore
    };
  });
  assert.equal(results.length, 400);
  assert.equal(new Set(results.map(row => row.id)).size, 400);
  return results.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function asCsv(rows) {
  const escape = value => typeof value === "string" && /[",\r\n]/.test(value)
    ? '"' + value.replaceAll('"', '""') + '"' : value;
  const lines = rows.map(row => Object.values(row).map(escape).join(","));
  return [Object.keys(rows[0]).join(","), ...lines, ""].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args[0] === "--source") {
    const raw = extract(await readFile(args[1]));
    if (args.includes("--write")) await writeFile(samplePath, raw);
    else assert.deepEqual(await readJson(samplePath), JSON.parse(raw));
  }
  const rows = await districtComparison();
  const csv = asCsv(rows);
  if (args.includes("--write")) await writeFile(tablePath, csv);
  else assert.equal((await readFile(tablePath, "utf8")).replaceAll("\r\n", "\n"), csv, "The saved district report differs");
  const counts = {};
  for (const { reason } of rows) counts[reason] = (counts[reason] ?? 0) + 1;
  console.log(date, snapshot, counts);
}
