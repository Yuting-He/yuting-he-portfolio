import { DEFAULT_VIEW, parseViewState } from "./heatwave-state.js";

// An omitted state in a basin-only link is different from explicitly choosing
// the default state (Bayern). Do not use the global primary for the latter.
export function linkedView(search, language) {
  const view = parseViewState(search, language);
  if (view.level === "basin" && view.selectedBasin && !new URLSearchParams(search).get("state")) {
    view.selectedState = null;
  }
  return view;
}

// Pending requests can accumulate changes, but may never carry map instances,
// mutable caches or an old snapshot into a later commit.
export function viewIntent(source, patch = {}) {
  const view = Object.fromEntries(Object.keys(DEFAULT_VIEW).map((key) => [key, source[key]]));
  const moves = ["level", "selectedState", "selectedDistrict", "selectedBasin"].some((key) => Object.hasOwn(patch, key));
  return {
    ...view,
    dateAdjustment: source.dateAdjustment ?? null,
    selectionNotice: moves ? false : !!source.selectionNotice,
    basinContext: moves ? null : source.basinContext ?? null,
    searchName: moves ? "" : source.searchName || "",
    ...patch
  };
}

// First resolve the only regional bundle needed. This stage uses the small
// national index and never depends on which neighbouring states are cached.
export function planRegion(intent, { manifest, locations, overview }) {
  const view = { ...intent };
  if (view.level === "state") view.selectedDistrict = null;
  if (view.level !== "basin") view.selectedBasin = null;
  const district = view.selectedDistrict && locations.find((item) => item.level === "district" && item.id === view.selectedDistrict);
  const basin = view.selectedBasin && overview.basinIndex?.find((item) => item.id === view.selectedBasin);
  if (district) {
    view.selectedState = district.stateId;
  } else if (view.selectedDistrict) {
    view.selectedDistrict = null;
    view.selectedBasin = null;
    view.level = "state";
    view.selectionNotice = true;
  } else if (basin?.stateId && !view.selectedState) {
    view.selectedState = basin.stateId;
    view.selectedDistrict = basin.districtId;
    view.basinContext = { basis: "global-overlap" };
  }
  if (!Object.hasOwn(manifest.states, view.selectedState)) {
    view.selectedState = DEFAULT_VIEW.selectedState;
    view.selectedDistrict = null;
    view.selectedBasin = null;
    view.level = "state";
    view.selectionNotice = true;
  }
  if (view.selectedBasin && (!basin?.stateId || (basin.stateIds && !basin.stateIds.includes(view.selectedState)))) {
    view.selectedBasin = null;
    view.level = view.selectedDistrict ? "district" : "state";
    view.selectionNotice = true;
  }
  if (!view.selectedBasin) view.basinContext = null;
  return view;
}

// Complete the path with exact local intersections. Honour an explicitly
// selected district, otherwise choose the largest overlap in the chosen state.
export function resolveRegion(view, { overview, overlapsByState, districtById, basinById }) {
  const { selectedBasin, selectedState, selectedDistrict } = view;
  if (selectedDistrict && !districtById.has(selectedDistrict)) throw new Error("Missing regional district geometry");
  if (!selectedBasin) return view;
  const entry = overview.basinIndex.find((item) => item.id === selectedBasin);
  const districts = (overlapsByState.get(selectedState) || [])
    .filter((record) => String(record.HYBAS_ID) === selectedBasin && record.overlap_km2 > 0)
    .sort((a, b) => b.overlap_km2 - a.overlap_km2 || a.NUTS_ID.localeCompare(b.NUTS_ID))
    .map((record) => record.NUTS_ID);
  if (!districts.length) {
    // Older v1 overviews lack stateIds. Only the regional crosswalk can
    // distinguish an incompatible link from a valid cross-border selection.
    if (entry.stateIds?.includes(selectedState) || entry.stateId === selectedState) {
      throw new Error("Missing regional basin overlap");
    }
    return { ...view, selectedBasin: null, level: selectedDistrict ? "district" : "state", selectionNotice: true, basinContext: null };
  }
  if (!basinById.has(selectedBasin) || districts.some((id) => !districtById.has(id))) {
    throw new Error("Missing regional basin geometry");
  }
  const keepDistrict = districts.includes(selectedDistrict);
  return {
    ...view,
    selectedDistrict: keepDistrict ? selectedDistrict : districts[0],
    selectionNotice: view.selectionNotice || (!!selectedDistrict && !keepDistrict),
    basinContext: {
      basis: keepDistrict ? view.basinContext?.basis || "district" : "state-overlap",
      districtIds: districts,
      stateIds: entry.stateIds ?? null,
      crossesStates: entry.stateIds ? entry.stateIds.length > 1 : entry.stateId !== selectedState
    }
  };
}
