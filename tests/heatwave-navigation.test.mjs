import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHeatlensPayloads } from "../scripts/build-heatlens-assets.mjs";
import { DEFAULT_VIEW, serializeViewState } from "../heatwave-state.js";
import { linkedView, planRegion, resolveRegion, viewIntent } from "../heatwave-navigation.js";
import { createResultsView } from "../heatwave-results.js";

const read = async (path) => JSON.parse(await readFile(new URL(`../assets/${path}`, import.meta.url), "utf8"));
const [dataset, states, districts, basins, crosswalk] = await Promise.all([
  "live/forecast.json", "nuts1-de.geojson", "nuts3-de.geojson", "hydrobasins-de-level8.geojson", "basin-nuts3-crosswalk.json"
].map(read));
const { overview, bundles } = createHeatlensPayloads({ dataset, states, districts, basins, crosswalk });
const catalog = { overview, locations: overview.locations, manifest: { states: Object.fromEntries(bundles) } };
function cache(entries) {
  const districtById = new Map(), basinById = new Map(), overlapsByState = new Map();
  for (const [id, bundle] of entries) {
    overlapsByState.set(id, bundle.crosswalk);
    for (const feature of bundle.districts.features) districtById.set(feature.properties.NUTS_ID, feature);
    for (const feature of bundle.basins.features) basinById.set(String(feature.properties.HYBAS_ID), feature);
  }
  return { overview, districtById, basinById, overlapsByState };
}
const warm = cache([...bundles].reverse());
const cold = new Map([...bundles].map(([id, bundle]) => [id, cache([[id, bundle]])]));

test("all state and district paths survive cold/warm caches, sharing and state-level warning lookup", () => {
  const source = new Map();
  for (const record of crosswalk) {
    const id = String(record.HYBAS_ID);
    if (!source.has(id)) source.set(id, []);
    source.get(id).push(record);
  }
  let statePairs = 0, nonPrimaryStates = 0, districtPairs = 0, nonPrimaryDistricts = 0, crossStateBasins = 0;
  for (const entry of overview.basinIndex) {
    const records = source.get(entry.id) || [];
    const stateIds = [...new Set(records.map((row) => row.NUTS_ID.slice(0, 3)))].sort();
    assert.deepEqual(entry.stateIds, stateIds);
    if (stateIds.length > 1) crossStateBasins++;
    for (const stateId of stateIds) {
      statePairs++;
      if (stateId !== entry.stateId) nonPrimaryStates++;
      const local = records.filter((row) => row.NUTS_ID.startsWith(stateId)).sort((a, b) => b.overlap_km2 - a.overlap_km2);
      for (const selectedDistrict of [null, ...local.map((row) => row.NUTS_ID)]) {
        if (selectedDistrict) {
          districtPairs++;
          if (stateId !== entry.stateId) nonPrimaryDistricts++;
        }
        const intended = viewIntent(DEFAULT_VIEW, { level: "basin", selectedState: stateId, selectedDistrict, selectedBasin: entry.id });
        const planned = planRegion(intended, catalog);
        assert.equal(planned.selectedState, stateId);
        const resolved = resolveRegion(planned, cold.get(stateId));
        assert.deepEqual(resolved, resolveRegion(planned, warm));
        assert.equal(resolved.selectedBasin, entry.id);
        assert.equal(resolved.selectedDistrict, selectedDistrict || local[0].NUTS_ID);
        assert.equal(resolved.selectedState, stateId);
        assert.equal(resolved.selectionNotice, false);
        assert.deepEqual(resolved.basinContext.districtIds, local.map((row) => row.NUTS_ID));
        const url = serializeViewState(resolved);
        const reopened = resolveRegion(planRegion(linkedView(url), catalog), cold.get(stateId));
        assert.equal(serializeViewState(reopened), url);
        const { warningContextForUnit } = createResultsView({ state: { ...resolved, liveData: { warnings: null }, date: dataset.forecast.dates[0] } });
        const context = warningContextForUnit({ level: "basin", id: entry.id, feature: { __stateId: entry.stateId } });
        assert.equal(context.stateId, stateId);
        assert.equal(context.locallyMatched, false);
        assert.deepEqual(context.actionOptions, { heatWarningCount: 0, rainWarningCount: 0 });
      }
    }
  }
  assert.deepEqual([statePairs, nonPrimaryStates, districtPairs, nonPrimaryDistricts, crossStateBasins], [823, 219, 2273, 347, 186]);
});

test("only a basin link without administrative context defaults to the global overlap", () => {
  const resolve = (query) => resolveRegion(planRegion(linkedView(`?level=basin&basin=2080467740${query}`), catalog), warm);
  assert.equal(resolve("").selectedDistrict, "DE145");
  assert.equal(resolve("").basinContext.basis, "global-overlap");
  assert.equal(resolve("&state=DE2").selectedDistrict, "DE27C");
  assert.equal(resolve("&district=DE279").selectedState, "DE2");
  assert.equal(resolve("&state=DE2&district=DE279").selectedDistrict, "DE279");
  assert.equal(resolve("&state=DE2&district=DE212").selectionNotice, true);
  assert.equal(resolve("&state=DEG").selectedBasin, null);
  assert.equal(resolve("&state=DEG").selectionNotice, true);
  const unmapped = overview.basinIndex.filter((entry) => !entry.stateId);
  assert.equal(unmapped.length, 10);
  for (const { id } of unmapped) {
    const fallback = planRegion(linkedView(`?level=basin&basin=${id}`), catalog);
    assert.equal(fallback.level, "state");
    assert.equal(fallback.selectionNotice, true);
    assert.equal(fallback.selectedBasin, null);
  }
});

test("old snapshots without stateIds use the local crosswalk and incomplete new bundles fail closed", () => {
  const planned = planRegion(linkedView("?level=basin&state=DE2&basin=2080467740"), catalog);
  const overview = { basinIndex: [{ id: "2080467740", stateId: "DE1", districtId: "DE145" }] };
  const resolved = resolveRegion(planned, { ...cold.get("DE2"), overview });
  assert.equal(resolved.selectedDistrict, "DE27C");
  assert.equal(resolved.basinContext.crossesStates, true);
  assert.equal(resolved.basinContext.stateIds, null);
  assert.throws(() => resolveRegion(planned, { ...warm, districtById: new Map() }), /geometry/);
  assert.throws(() => resolveRegion(planned, { ...warm, overlapsByState: new Map() }), /overlap/);
});

test("pending input changes preserve previous intent without carrying caches into the commit", () => {
  const committed = { ...DEFAULT_VIEW, audience: "farmers", loadedStates: new Set(), dateAdjustment: { adjusted: true } };
  const crop = viewIntent(committed, { crop: "maize" });
  const soil = viewIntent(crop, { soil: "sand" });
  const dated = viewIntent(soil, { date: "2026-10-24", dateAdjustment: null });
  assert.equal(dated.crop, "maize");
  assert.equal(dated.soil, "sand");
  assert.equal(dated.date, "2026-10-24");
  assert.equal(dated.dateAdjustment, null);
  assert.equal("loadedStates" in dated, false);
  assert.equal(committed.crop, "dominant");
  assert.equal(committed.soil, "local");
  assert.equal(committed.dateAdjustment.adjusted, true);
});
