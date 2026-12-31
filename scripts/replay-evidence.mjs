import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { buildLiveBasinPrediction, evidenceConfidence, guidancePlan, MODEL_VERSION } from "../heatwave-model.js";
import { districtProfile, regionalMetrics } from "./build-heatlens-assets.mjs";
import { runtimeSourceFreshness } from "../heatwave-state.js";
import { warningContextForState } from "../heatwave-warnings.js";

const readAsset = async path => JSON.parse(await readFile(new URL("../assets/" + path, import.meta.url)));
const digest = "fd5729141c734e17f25accbef6415726294a43284bbd6a7c38c108dded1b813a";

// Optional independent replay against the archived source. Never replace the rolling forecast.
export async function replayEvidence(path) {
  const bytes = gunzipSync(await readFile(path));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, "Expected the archived December input");
  const data = JSON.parse(bytes);
  const districts = (await readAsset("nuts3-de.geojson")).features;
  const rows = await readAsset("basin-nuts3-crosswalk.json");
  const predictions = i => new Map(data.basins.map(b => [String(b.id),
    buildLiveBasinPrediction({ id: b.id }, { ...b.context, ...b.days[i] })]));
  const past = predictions(1);
  const today = predictions(2);
  const summary = { generatedAt: data.generatedAt, replayModel: MODEL_VERSION, sourceSha256: digest,
    pastDate: data.forecast.dates[1], pastUnmatched: 0, date: data.forecast.dates[2], wet: [], munich: {} };
  for (const district of districts) {
    const id = district.properties.NUTS_ID;
    const overlaps = rows.filter(r => r.NUTS_ID === id);
    const select = (day, role) => regionalMetrics(day, overlaps, districtProfile(district), role);
    const prior = select(past, "residents");
    if (prior.available && !Number.isFinite(prior.temperatureValidationMaeC) &&
        !Number.isFinite(prior.ensemblePeakHourTemperatureSdC)) {
      const evidence = evidenceConfidence(prior, { dateKind: "past" });
      assert.equal(evidence.className, "unmatched");
      assert.equal(evidence.score, null);
      summary.pastUnmatched++;
    }
    const m = select(today, "residents");
    if (m.available && m.heatScore === 0 && m.wetStressScore >= 35 && m.dryStressScore < m.wetStressScore) {
      const plan = guidancePlan(m, "residents");
      assert.equal(plan.actionIds[0], "residents.wet");
      summary.wet.push({ id, heat: m.heatScore, wet: m.wetStressScore, dry: m.dryStressScore });
    }
    if (id !== "DE212") continue;
    for (const role of ["residents", "farmers"]) {
      const metrics = select(today, role);
      const { heatScore, dryStressScore, wetStressScore, impactScore, dwdNfkPct, rootDepthCm } = metrics;
      assert.deepEqual([heatScore, dryStressScore, wetStressScore], [0, 15, 16]);
      assert.deepEqual([impactScore, rootDepthCm, dwdNfkPct], role === "residents" ? [11, 60, 117.5] : [16, 90, 115.4]);
      const view = { heatScore, dryStressScore, wetStressScore, impactScore, dwdNfkPct, rootDepthCm, checks: {} };
      for (const time of ["11:52", "13:50", "13:51"]) {
        const now = Date.parse(summary.date + "T" + time + ":00+01:00");
        const freshness = runtimeSourceFreshness(data.sourceFreshness, now);
        const context = warningContextForState(data.warnings, { stateId: "DE2", unitLevel: "district", selectedDate: summary.date, now });
        const plan = guidancePlan(metrics, role, { ...context.actionOptions, dateKind: context.dateKind, stale: freshness.stale });
        view.checks[time] = { radarTime: freshness.sources.radolan.validAt, radarLimit: freshness.sources.radolan.expiresAt,
          staleSources: freshness.staleSources, status: plan.status, actions: plan.actionIds };
        assert.equal(plan.status, time === "13:51" ? "paused" : "current");
        assert.deepEqual(freshness.staleSources, time === "13:51" ? ["radolan"] : []);
        if (time === "13:51") assert.deepEqual(plan.actionIds, []);
        else assert.equal(plan.actionIds[0], role === "residents" ? "residents.routine" : "farm.overview");
      }
      summary.munich[role] = view;
    }
  }
  assert.equal(summary.pastUnmatched, 398);
  assert.deepEqual(summary.wet.map(row => row.id).sort(), ["DE119", "DE11A"]);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw new Error("Provide the original 31 December 2026 forecast.json.gz archive");
  console.log(JSON.stringify(await replayEvidence(process.argv[2]), null, 2));
}
