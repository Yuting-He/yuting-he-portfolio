export const MODEL_VERSION = "0.8.1-local-coverage";

// Keep the input unchanged. At most 1% of the 614-basin catalogue can be
// isolated in a snapshot. Impossible values still block the whole candidate.
export const MAX_ISOLATED_BASINS = 6;
export const SOIL_MOISTURE_LIMIT = 0.8;

export function soilMoistureExclusion(basinId, day) {
  const value = day?.soilMoistureM3M3;
  if (!Number.isFinite(value) || value <= SOIL_MOISTURE_LIMIT || value > 1) return null;
  return { code: "SOIL_MOISTURE_RANGE", source: "forecast", basinId: String(basinId), date: day.date,
    field: "soilMoistureM3M3", value, unit: "m³/m³", expected: { min: 0, max: SOIL_MOISTURE_LIMIT } };
}
export const RECOMMENDATION_POLICY_VERSION = "0.8.0";

export const AUDIENCES = {
  residents: "Residents",
  farmers: "Farmers",
  gardeners: "Gardeners",
  municipal: "Municipal"
};

export const LAYERS = {
  impact: "Decision impact",
  heat: "Heat stress",
  dry: "Dry stress",
  wet: "Excess-water stress"
};

export const FIELD_CONTEXTS = Object.freeze({
  crops: Object.freeze({
    dominant: Object.freeze({
      label: "Local dominant land use", fieldPrefix: "dwdNfkDominant", sensitivity: 55,
      waterProfileLabel: "DWD local dominant-land-use profile", exactWaterProfile: true
    }),
    grass: Object.freeze({
      label: "Grassland", fieldPrefix: "dwdNfkGrass", sensitivity: 45,
      waterProfileLabel: "DWD grass profile", exactWaterProfile: true
    }),
    maize: Object.freeze({
      label: "Maize", fieldPrefix: "dwdNfkMaize", sensitivity: 75,
      waterProfileLabel: "DWD maize profile", exactWaterProfile: true
    }),
    winterWheat: Object.freeze({
      label: "Winter wheat", fieldPrefix: "dwdNfkWinterWheat", sensitivity: 65,
      waterProfileLabel: "DWD winter-wheat profile", exactWaterProfile: true
    }),
    winterBarley: Object.freeze({
      label: "Winter barley", fieldPrefix: "dwdNfkWinterWheat", sensitivity: 62,
      waterProfileLabel: "DWD winter-wheat reference profile", exactWaterProfile: false
    }),
    potato: Object.freeze({
      label: "Potato", fieldPrefix: "dwdNfkDominant", sensitivity: 78,
      waterProfileLabel: "DWD local land-use reference profile", exactWaterProfile: false
    }),
    sugarBeet: Object.freeze({
      label: "Sugar beet", fieldPrefix: "dwdNfkDominant", sensitivity: 64,
      waterProfileLabel: "DWD local land-use reference profile", exactWaterProfile: false
    }),
    oilseedRape: Object.freeze({
      label: "Winter oilseed rape", fieldPrefix: "dwdNfkWinterWheat", sensitivity: 68,
      waterProfileLabel: "DWD winter-wheat reference profile", exactWaterProfile: false
    }),
    orchard: Object.freeze({
      label: "Fruit orchard", fieldPrefix: "dwdNfkDominant", sensitivity: 72,
      waterProfileLabel: "DWD local land-use reference profile", exactWaterProfile: false
    })
  }),
  stages: Object.freeze({
    auto: Object.freeze({ label: "Auto from selected date" }),
    dormant: Object.freeze({ label: "Dormant / outside main season", sensitivity: 20, rootDepthCm: 90 }),
    establishment: Object.freeze({ label: "Establishment", sensitivity: 70, rootDepthCm: 30 }),
    vegetative: Object.freeze({ label: "Vegetative", sensitivity: 55, rootDepthCm: 60 }),
    flowering: Object.freeze({ label: "Flowering / yield formation", sensitivity: 85, rootDepthCm: 90 }),
    maturity: Object.freeze({ label: "Maturity", sensitivity: 35, rootDepthCm: 90 })
  }),
  soils: Object.freeze({
    local: Object.freeze({ label: "DWD / BUEK local profile", dryAdjustment: 0, wetAdjustment: 0 }),
    sand: Object.freeze({ label: "Sandy override", dryAdjustment: 7, wetAdjustment: -4 }),
    loam: Object.freeze({ label: "Loamy override", dryAdjustment: 1, wetAdjustment: 1 }),
    clay: Object.freeze({ label: "Clayey override", dryAdjustment: -2, wetAdjustment: 8 })
  })
});

export const FARM_GOALS = Object.freeze({
  overview: Object.freeze({ label: "Overall field check" }),
  irrigation: Object.freeze({ label: "Irrigation planning" }),
  fieldAccess: Object.freeze({ label: "Field access and waterlogging" }),
  workTiming: Object.freeze({ label: "Outdoor work timing" })
});

export const HORTICULTURE_CONTEXTS = Object.freeze({
  plants: Object.freeze({
    seasonalFlowers: Object.freeze({
      label: "Seasonal flowers and bedding plants", sensitivity: 82, rootDepthCm: 30, checkDepthCm: 3
    }),
    herbaceousPerennials: Object.freeze({
      label: "Herbaceous perennials", sensitivity: 58, rootDepthCm: 30, checkDepthCm: 15
    }),
    rosesShrubs: Object.freeze({
      label: "Roses and ornamental shrubs", sensitivity: 66, rootDepthCm: 60, checkDepthCm: 15
    }),
    newlyPlantedWoody: Object.freeze({
      label: "Newly planted trees and shrubs", sensitivity: 88, rootDepthCm: 60, checkDepthCm: 20
    }),
    establishedWoody: Object.freeze({
      label: "Established trees and shrubs", sensitivity: 42, rootDepthCm: 90, checkDepthCm: 20
    }),
    droughtTolerant: Object.freeze({
      label: "Drought-tolerant Mediterranean plants", sensitivity: 28, rootDepthCm: 30, checkDepthCm: 10
    })
  }),
  settings: Object.freeze({
    container: Object.freeze({ label: "Container or balcony", dryAdjustment: 11, wetAdjustment: 5 }),
    openGround: Object.freeze({ label: "Open ground", dryAdjustment: 0, wetAdjustment: 0 }),
    rainShadow: Object.freeze({ label: "Wall / eave rain shadow", dryAdjustment: 7, wetAdjustment: -2 })
  }),
  soils: Object.freeze({
    unknown: Object.freeze({ label: "Unknown / mixed", dryAdjustment: 0, wetAdjustment: 0 }),
    freeDraining: Object.freeze({ label: "Free-draining", dryAdjustment: 5, wetAdjustment: -5 }),
    moistureRetentive: Object.freeze({ label: "Moisture-retentive", dryAdjustment: -2, wetAdjustment: 4 }),
    poorDrainage: Object.freeze({ label: "Poor drainage", dryAdjustment: -3, wetAdjustment: 10 })
  }),
  goals: Object.freeze({
    overview: Object.freeze({ label: "Overall plant check" }),
    watering: Object.freeze({ label: "Watering decision" }),
    heatProtection: Object.freeze({ label: "Heat protection" }),
    waterlogging: Object.freeze({ label: "Waterlogging and drainage" })
  })
});

const MONTHLY_CROP_STAGES = Object.freeze({
  dominant: ["dormant", "dormant", "dormant", "vegetative", "vegetative", "vegetative", "vegetative", "vegetative", "vegetative", "vegetative", "dormant", "dormant"],
  grass: ["dormant", "dormant", "dormant", "vegetative", "vegetative", "vegetative", "vegetative", "vegetative", "vegetative", "vegetative", "dormant", "dormant"],
  maize: ["dormant", "dormant", "dormant", "establishment", "establishment", "vegetative", "flowering", "flowering", "maturity", "maturity", "dormant", "dormant"],
  winterWheat: ["dormant", "dormant", "vegetative", "vegetative", "vegetative", "flowering", "maturity", "maturity", "dormant", "establishment", "establishment", "dormant"],
  winterBarley: ["dormant", "dormant", "vegetative", "vegetative", "flowering", "maturity", "maturity", "dormant", "dormant", "establishment", "establishment", "dormant"],
  potato: ["dormant", "dormant", "dormant", "establishment", "establishment", "vegetative", "flowering", "maturity", "maturity", "dormant", "dormant", "dormant"],
  sugarBeet: ["dormant", "dormant", "establishment", "establishment", "vegetative", "vegetative", "vegetative", "flowering", "flowering", "maturity", "dormant", "dormant"],
  oilseedRape: ["dormant", "dormant", "vegetative", "vegetative", "flowering", "maturity", "maturity", "establishment", "establishment", "vegetative", "dormant", "dormant"],
  orchard: ["dormant", "dormant", "flowering", "flowering", "flowering", "flowering", "flowering", "maturity", "maturity", "maturity", "dormant", "dormant"]
});

const PREDICTION_FIELDS = [
  "area", "tmaxC", "tminC", "apparentMaxC", "precipitationMm", "precipitation1hMaxMm",
  "et0Mm", "vpdMaxKpa", "soilMoistureM3M3", "waterBalance3dMm", "heatPersistenceDays",
  "dryPersistenceDays", "completeness", "heatScore", "dryStressScore", "wetStressScore"
];
const OPTIONAL_PREDICTION_FIELDS = [
  "ufzTopsoilSmi", "ufzTotalSmi", "ufzPlantAvailableWaterPct",
  "dwdNfkDominantPct", "dwdNfkGrassPct", "dwdNfkMaizePct", "dwdNfkWinterWheatPct",
  "dwdNfkDominant30Pct", "dwdNfkDominant60Pct", "dwdNfkDominant90Pct",
  "dwdNfkGrass30Pct", "dwdNfkGrass60Pct", "dwdNfkGrass90Pct",
  "dwdNfkMaize30Pct", "dwdNfkMaize60Pct", "dwdNfkMaize90Pct",
  "dwdNfkWinterWheat30Pct", "dwdNfkWinterWheat60Pct", "dwdNfkWinterWheat90Pct",
  "radolanPrecipitation24hMm", "dwdObservedTmaxC", "dwdLatestTemperatureC",
  "dwdStationDistanceKm", "ensembleDailyTmaxMeanC", "ensemblePeakHourTemperatureSdC",
  "ensembleDailyPrecipitationMeanMm", "ensembleMaxHourlyPrecipitationSdMm", "ensembleMemberCount"
];

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const round = (value, digits = 0) => Number(value.toFixed(digits));
const normalized = (value, min, max) => clamp((value - min) / (max - min), 0, 1) * 100;
const reverseNormalized = (value, wet, dry) => normalized(wet - value, 0, wet - dry);
const action = (category, text, focus = false) => ({ category, text, focus });
const optionalNumber = (value, digits = 1) => Number.isFinite(value) ? round(value, digits) : null;

function weightedBlend(parts) {
  const available = parts.filter((part) => Number.isFinite(part.score));
  const totalWeight = available.reduce((sum, part) => sum + part.weight, 0);
  if (!totalWeight) return 0;
  return available.reduce((sum, part) => sum + part.score * part.weight, 0) / totalWeight;
}

export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function resolveCropStage(crop, date, requestedStage = "auto") {
  if (!Object.hasOwn(FIELD_CONTEXTS.crops, crop)) throw new RangeError(`Unknown crop profile: ${crop}`);
  if (!Object.hasOwn(FIELD_CONTEXTS.stages, requestedStage)) {
    throw new RangeError(`Unknown crop stage: ${requestedStage}`);
  }
  if (requestedStage !== "auto") return requestedStage;
  if (!isIsoDate(date)) throw new TypeError("Automatic crop stage requires an ISO forecast date");
  return MONTHLY_CROP_STAGES[crop][Number(date.slice(5, 7)) - 1];
}

export function horticultureSeason(date) {
  if (!isIsoDate(date)) throw new TypeError("Garden season requires an ISO forecast date");
  const month = Number(date.slice(5, 7));
  if (month <= 2 || month === 12) return { key: "dormant", label: "winter / dormant season" };
  if (month <= 5) return { key: "establishment", label: "spring establishment season" };
  if (month <= 8) return { key: "summerStress", label: "summer heat and water-demand season" };
  return { key: "recovery", label: "autumn recovery and establishment season" };
}

export function freshnessStatus(generatedAt, now = Date.now()) {
  const generated = Date.parse(generatedAt);
  if (!Number.isFinite(generated)) {
    return { label: "Unavailable", className: "unavailable", ageHours: null, stale: true };
  }
  const ageHours = Math.max(0, (now - generated) / 3_600_000);
  if (ageHours <= 18) return { label: "Current", className: "current", ageHours, stale: false };
  if (ageHours <= 36) return { label: "Delayed", className: "delayed", ageHours, stale: false };
  return { label: "Stale", className: "stale", ageHours, stale: true };
}

export function buildLiveBasinPrediction(basin, day) {
  const id = String(basin.id ?? basin.properties?.HYBAS_ID ?? "");
  const inputs = [
    day?.tmaxC, day?.tminC, day?.apparentMaxC, day?.precipitationMm, day?.precipitation1hMaxMm,
    day?.et0Mm, day?.vpdMaxKpa, day?.soilMoistureM3M3, day?.waterBalance3dMm,
    day?.heatPersistenceDays, day?.dryPersistenceDays, day?.completeness
  ];
  if (!id || !isIsoDate(day?.date) || !inputs.every(Number.isFinite)) {
    throw new TypeError("Live basin prediction requires a basin id, ISO date, and finite source values");
  }

  const area = Math.max(Number(basin.properties?.SUB_AREA) || Number(basin.area) || 1, 0.001);
  if (day.soilMoistureM3M3 < 0 || day.soilMoistureM3M3 > 1) throw new RangeError("Invalid soil moisture fraction");
  const exclusion = soilMoistureExclusion(id, day);
  if (exclusion) return { id, date: day.date, area, exclusion };

  const heatScore = clamp(
    0.34 * normalized(day.tmaxC, 25, 40) +
    0.30 * normalized(day.apparentMaxC, 26, 42) +
    0.18 * normalized(day.tminC, 16, 26) +
    0.10 * normalized(day.heatPersistenceDays, 0, 4) +
    0.08 * normalized(day.vpdMaxKpa, 0.8, 3.6),
    0,
    100
  );
  const dryStressScore = clamp(weightedBlend([
    { weight: 0.28, score: reverseNormalized(day.soilMoistureM3M3, 0.36, 0.12) },
    { weight: 0.20, score: normalized(-day.waterBalance3dMm, 0, 18) },
    { weight: 0.10, score: normalized(day.et0Mm, 2, 7) },
    { weight: 0.08, score: normalized(day.vpdMaxKpa, 0.8, 3.6) },
    { weight: 0.06, score: normalized(day.dryPersistenceDays, 0, 7) },
    { weight: 0.16, score: Number.isFinite(day.ufzTopsoilSmi) ? reverseNormalized(day.ufzTopsoilSmi, 0.4, 0.02) : null },
    { weight: 0.12, score: Number.isFinite(day.ufzTotalSmi) ? reverseNormalized(day.ufzTotalSmi, 0.35, 0.02) : null }
  ]), 0, 100);
  const wetStressScore = clamp(weightedBlend([
    { weight: 0.30, score: normalized(day.soilMoistureM3M3, 0.30, 0.48) },
    { weight: 0.23, score: normalized(day.waterBalance3dMm, 5, 45) },
    { weight: 0.23, score: normalized(day.precipitationMm, 10, 55) },
    { weight: 0.12, score: normalized(day.precipitation1hMaxMm, 5, 25) },
    { weight: 0.07, score: Number.isFinite(day.ufzTopsoilSmi) ? normalized(day.ufzTopsoilSmi, 0.7, 0.98) : null },
    { weight: 0.05, score: Number.isFinite(day.ufzTotalSmi) ? normalized(day.ufzTotalSmi, 0.7, 0.98) : null }
  ]), 0, 100);

  return {
    id,
    date: day.date,
    area,
    tmaxC: round(day.tmaxC, 1),
    tminC: round(day.tminC, 1),
    apparentMaxC: round(day.apparentMaxC, 1),
    precipitationMm: round(day.precipitationMm, 1),
    precipitation1hMaxMm: round(day.precipitation1hMaxMm, 1),
    et0Mm: round(day.et0Mm, 1),
    vpdMaxKpa: round(day.vpdMaxKpa, 2),
    soilMoistureM3M3: round(day.soilMoistureM3M3, 3),
    waterBalance3dMm: round(day.waterBalance3dMm, 1),
    heatPersistenceDays: round(day.heatPersistenceDays),
    dryPersistenceDays: round(day.dryPersistenceDays),
    completeness: day.completeness,
    heatScore: round(heatScore),
    dryStressScore: round(dryStressScore),
    wetStressScore: round(wetStressScore),
    ...Object.fromEntries(OPTIONAL_PREDICTION_FIELDS.map((field) => [
      field,
      optionalNumber(day[field], field.includes("Smi") ? 3 : field.includes("Spread") ? 2 : 1)
    ])),
    dwdObservationKind: day.dwdObservationKind || null,
    ensembleModel: day.ensembleModel || null,
    dwdStationId: day.dwdStationId || null,
    dwdStationName: day.dwdStationName || null,
    dwdObservedAt: day.dwdObservedAt || null
  };
}

function weightedAverage(predictions, key) {
  const totalWeight = predictions.reduce((sum, prediction) => sum + prediction.area, 0) || 1;
  return predictions.reduce((sum, prediction) => sum + prediction[key] * prediction.area, 0) / totalWeight;
}

function weightedAverageOptional(predictions, key) {
  const available = predictions.filter((prediction) => Number.isFinite(prediction[key]));
  if (!available.length) return null;
  const totalWeight = available.reduce((sum, prediction) => sum + prediction.area, 0) || 1;
  return available.reduce((sum, prediction) => sum + prediction[key] * prediction.area, 0) / totalWeight;
}

function weightedCoverage(predictions, key, targetAreaKm2) {
  const totalWeight = targetAreaKm2 ?? predictions.reduce((sum, prediction) => sum + prediction.area, 0);
  const availableWeight = predictions
    .filter((prediction) => Number.isFinite(prediction[key]))
    .reduce((sum, prediction) => sum + prediction.area, 0);
  return clamp(availableWeight / totalWeight * 100, 0, 100);
}

export function districtProfile(feature) {
  const name = String(feature.properties.NAME_LATN || feature.properties.NUTS_NAME || "");
  const city = /Kreisfreie Stadt|Stadtkreis|Berlin|Hamburg|Bremen/i.test(name);
  return { exposure: city ? 70 : 50, cropSensitivity: city ? 25 : 65 };
}

// Coverage includes the whole state. The profile used for its score covers
// exactly the same overlaps as the weather inputs on this date.
function usableProfile(records, districtProfiles, excluded, usableArea) {
  let exposure = 0;
  let cropSensitivity = 0;
  for (const row of records) {
    if (excluded.has(String(row.HYBAS_ID))) continue;
    const profile = districtProfiles.get(row.NUTS_ID);
    if (!profile) throw new Error(`Missing district profile ${row.NUTS_ID}`);
    exposure += profile.exposure * row.overlap_km2;
    cropSensitivity += profile.cropSensitivity * row.overlap_km2;
  }
  return { exposure: exposure / usableArea, cropSensitivity: cropSensitivity / usableArea };
}

// Both the overview builder and the interactive map use the entire requested
// geography as denominator, including districts with no valid inputs left.
export function aggregateRegion(predictions, records, options, basinId = null) {
  const valid = [];
  const excluded = new Map();
  const districts = new Map();
  let usableArea = 0;
  const include = (id, area) => {
    const prediction = predictions.get(String(id));
    if (!prediction) throw new Error(`Missing basin prediction ${id}`);
    if (!Number.isFinite(area) || area <= 0) throw new RangeError("Invalid overlap area");
    if (prediction.exclusion) {
      excluded.set(prediction.id, prediction.exclusion);
    } else {
      valid.push({ ...prediction, area });
      usableArea += area;
    }
  };
  if (basinId !== null) {
    const area = predictions.get(String(basinId))?.area;
    include(basinId, area);
    districts.set(basinId, area);
  } else {
    for (const row of records) {
      if (!Number.isFinite(row.district_area_km2) || row.district_area_km2 <= 0 ||
          districts.has(row.NUTS_ID) && districts.get(row.NUTS_ID) !== row.district_area_km2) {
        throw new RangeError("Invalid target district area");
      }
      districts.set(row.NUTS_ID, row.district_area_km2);
      include(row.HYBAS_ID, row.overlap_km2);
    }
  }
  const targetAreaKm2 = [...districts.values()].reduce((sum, area) => sum + area, 0);
  if (!targetAreaKm2) throw new Error("Missing regional coverage weights");
  // The crosswalk stores each area to four decimal places in km².
  if (basinId === null && usableArea - targetAreaKm2 > (records.length + districts.size) * 0.00005) {
    throw new RangeError("Overlaps exceed target area");
  }
  const coverage = clamp(usableArea / targetAreaKm2 * 100, 0, 100);
  const profile = excluded.size && usableArea && options?.districtProfiles
    ? usableProfile(records, options.districtProfiles, excluded, usableArea) : null;
  const metrics = valid.length ? aggregatePredictions(valid, { ...options, ...profile, targetAreaKm2 })
    : { basinCount: 0, coverageAreaKm2: 0, completeness: 0, dwdNfkCoveragePct: 0, dwdNfkPct: null };
  if (excluded.size) {
    metrics.quarantine = [...excluded.values()];
    metrics.targetAreaKm2 = targetAreaKm2;
    metrics.effectiveCoveragePct = coverage;
  }
  metrics.spatialCoverage = displayCoverage(coverage, 50);
  metrics.available = coverage >= 50 && weightedAverage(valid, "completeness") >= 85;
  if (!metrics.available) {
    for (const key of ["impactScore", "heatScore", "dryStressScore", "wetStressScore"]) metrics[key] = null;
  }
  return metrics;
}

// A value just below a threshold must never round up to a passing percentage.
function displayCoverage(value, threshold) {
  return value < threshold && round(value) === threshold ? Math.floor(value * 100) / 100 : round(value);
}

export function aggregatePredictions(predictions, {
  targetAreaKm2,
  audience = "residents",
  exposure = 50,
  cropSensitivity = 55,
  crop = "dominant",
  stage = "auto",
  soil = "local",
  farmGoal = "overview",
  plant = "seasonalFlowers",
  gardenSetting = "container",
  gardenSoil = "unknown",
  gardenGoal = "overview"
} = {}) {
  if (!predictions.length) throw new Error("At least one basin prediction is required");
  if (!Object.hasOwn(AUDIENCES, audience)) throw new RangeError(`Unknown audience: ${audience}`);
  const dates = new Set(predictions.map((prediction) => prediction.date));
  if (dates.size !== 1) throw new Error("Basin predictions must share one forecast date");
  if (predictions.some((prediction) => PREDICTION_FIELDS.some((key) => !Number.isFinite(prediction[key])) || prediction.area <= 0)) {
    throw new TypeError("Basin predictions must contain finite live values and positive overlap weights");
  }
  if (!Object.hasOwn(FIELD_CONTEXTS.crops, crop)) throw new RangeError(`Unknown crop profile: ${crop}`);
  if (!Object.hasOwn(FIELD_CONTEXTS.stages, stage)) throw new RangeError(`Unknown crop stage: ${stage}`);
  if (!Object.hasOwn(FIELD_CONTEXTS.soils, soil)) throw new RangeError(`Unknown soil profile: ${soil}`);
  if (!Object.hasOwn(FARM_GOALS, farmGoal)) throw new RangeError(`Unknown farm goal: ${farmGoal}`);
  if (!Object.hasOwn(HORTICULTURE_CONTEXTS.plants, plant)) throw new RangeError(`Unknown plant profile: ${plant}`);
  if (!Object.hasOwn(HORTICULTURE_CONTEXTS.settings, gardenSetting)) throw new RangeError(`Unknown garden setting: ${gardenSetting}`);
  if (!Object.hasOwn(HORTICULTURE_CONTEXTS.soils, gardenSoil)) throw new RangeError(`Unknown garden soil: ${gardenSoil}`);
  if (!Object.hasOwn(HORTICULTURE_CONTEXTS.goals, gardenGoal)) throw new RangeError(`Unknown garden goal: ${gardenGoal}`);
  const forecastDate = predictions[0].date;
  const cropProfile = FIELD_CONTEXTS.crops[crop];
  const resolvedStage = audience === "farmers" ? resolveCropStage(crop, forecastDate, stage) : "vegetative";
  const stageProfile = FIELD_CONTEXTS.stages[resolvedStage];
  const soilProfile = FIELD_CONTEXTS.soils[soil];
  const plantProfile = HORTICULTURE_CONTEXTS.plants[plant];
  const gardenSettingProfile = HORTICULTURE_CONTEXTS.settings[gardenSetting];
  const gardenSoilProfile = HORTICULTURE_CONTEXTS.soils[gardenSoil];
  const gardenSeason = horticultureSeason(forecastDate);
  const waterProfile = audience === "gardeners" ? FIELD_CONTEXTS.crops.dominant : cropProfile;
  const rootDepthCm = audience === "gardeners" ? plantProfile.rootDepthCm : stageProfile.rootDepthCm;

  const metrics = {
    basinCount: new Set(predictions.map((item) => item.id)).size,
    coverageAreaKm2: round(predictions.reduce((sum, item) => sum + item.area, 0), 1),
    tmaxC: round(Math.max(...predictions.map((item) => item.tmaxC)), 1),
    tminC: round(weightedAverage(predictions, "tminC"), 1),
    apparentMaxC: round(Math.max(...predictions.map((item) => item.apparentMaxC)), 1),
    precipitationMm: round(weightedAverage(predictions, "precipitationMm"), 1),
    precipitation1hMaxMm: round(Math.max(...predictions.map((item) => item.precipitation1hMaxMm)), 1),
    et0Mm: round(weightedAverage(predictions, "et0Mm"), 1),
    vpdMaxKpa: round(weightedAverage(predictions, "vpdMaxKpa"), 2),
    soilMoistureM3M3: round(weightedAverage(predictions, "soilMoistureM3M3"), 3),
    waterBalance3dMm: round(weightedAverage(predictions, "waterBalance3dMm"), 1),
    heatPersistenceDays: round(Math.max(...predictions.map((item) => item.heatPersistenceDays))),
    dryPersistenceDays: round(weightedAverage(predictions, "dryPersistenceDays")),
    completeness: round(weightedAverage(predictions, "completeness")),
    heatScore: round(weightedAverage(predictions, "heatScore")),
    dryStressScore: round(weightedAverage(predictions, "dryStressScore")),
    wetStressScore: round(weightedAverage(predictions, "wetStressScore")),
    exposure: round(clamp(exposure, 0, 100)),
    cropSensitivity: round(clamp(
      audience === "farmers"
        ? (cropProfile.sensitivity + stageProfile.sensitivity) / 2
        : cropSensitivity,
      0,
      100
    )),
    crop,
    stage: resolvedStage,
    requestedStage: stage,
    stageAuto: audience === "farmers" && stage === "auto",
    soil,
    farmGoal,
    cropLabel: cropProfile.label,
    stageLabel: stageProfile.label,
    soilLabel: soilProfile.label,
    cropWaterProfileLabel: cropProfile.waterProfileLabel,
    cropWaterProfileExact: cropProfile.exactWaterProfile,
    plant,
    gardenSetting,
    gardenSoil,
    gardenGoal,
    plantLabel: plantProfile.label,
    plantSensitivity: plantProfile.sensitivity,
    plantCheckDepthCm: plantProfile.checkDepthCm,
    gardenSettingLabel: gardenSettingProfile.label,
    gardenSoilLabel: gardenSoilProfile.label,
    gardenGoalLabel: HORTICULTURE_CONTEXTS.goals[gardenGoal].label,
    gardenSeason: gardenSeason.key,
    gardenSeasonLabel: gardenSeason.label
  };
  for (const field of OPTIONAL_PREDICTION_FIELDS) {
    const value = weightedAverageOptional(predictions, field);
    metrics[field] = optionalNumber(value, field.includes("Smi") ? 3 : field.includes("Spread") ? 2 : 1);
  }
  const stationDistances = predictions
    .map((prediction) => prediction.dwdStationDistanceKm)
    .filter(Number.isFinite);
  metrics.dwdStationMaxDistanceKm = stationDistances.length
    ? round(Math.max(...stationDistances), 1)
    : null;
  const observedPairs = predictions.filter((prediction) => Number.isFinite(prediction.dwdObservedTmaxC));
  const latestTemperatures = predictions.map((prediction) => prediction.dwdLatestTemperatureC).filter(Number.isFinite);
  if (observedPairs.length) {
    const observedArea = observedPairs.reduce((sum, prediction) => sum + prediction.area, 0);
    const areaWeighted = (valueFor) => observedPairs.reduce(
      (sum, prediction) => sum + valueFor(prediction) * prediction.area,
      0
    ) / observedArea;
    metrics.dwdObservedTmaxC = round(areaWeighted((prediction) => prediction.dwdObservedTmaxC), 1);
    metrics.temperatureValidationBiasC = round(areaWeighted(
      (prediction) => prediction.tmaxC - prediction.dwdObservedTmaxC
    ), 1);
    metrics.temperatureValidationMaeC = round(areaWeighted(
      (prediction) => Math.abs(prediction.tmaxC - prediction.dwdObservedTmaxC)
    ), 1);
    metrics.dwdObservedStationCount = new Set(
      observedPairs.map((prediction) => prediction.dwdStationId).filter(Boolean)
    ).size;
  }
  if (latestTemperatures.length) metrics.dwdLatestTemperatureC = round(Math.max(...latestTemperatures), 1);
  metrics.rootDepthCm = rootDepthCm;
  metrics.waterProfileLabel = waterProfile.waterProfileLabel;
  metrics.waterProfileExact = audience === "gardeners" ? false : waterProfile.exactWaterProfile;
  const selectedDwdNfkField = `${waterProfile.fieldPrefix}${rootDepthCm}Pct`;
  const nfkCoverage = weightedCoverage(predictions, selectedDwdNfkField, targetAreaKm2);
  metrics.dwdNfkCoveragePct = displayCoverage(nfkCoverage, 85);
  metrics.dwdNfkPct = nfkCoverage >= 85 ? metrics[selectedDwdNfkField] : null;
  metrics.ensembleModel = predictions.find((prediction) => prediction.ensembleModel)?.ensembleModel || null;
  metrics.dwdObservationKind = observedPairs.length && observedPairs.every(
    (prediction) => prediction.dwdObservationKind === "complete-day"
  ) ? "complete-day" : predictions.find((prediction) => prediction.dwdObservationKind)?.dwdObservationKind || null;
  metrics.dwdStationName = predictions.find((prediction) => prediction.dwdStationName)?.dwdStationName || null;
  metrics.dwdObservedAt = predictions.map((prediction) => prediction.dwdObservedAt).filter(Boolean).sort().at(-1) || null;
  const dryAdjustment = audience === "gardeners"
    ? gardenSettingProfile.dryAdjustment + gardenSoilProfile.dryAdjustment
    : audience === "farmers" ? soilProfile.dryAdjustment : 0;
  const wetAdjustment = audience === "gardeners"
    ? gardenSettingProfile.wetAdjustment + gardenSoilProfile.wetAdjustment
    : audience === "farmers" ? soilProfile.wetAdjustment : 0;
  if (Number.isFinite(metrics.dwdNfkPct)) {
    const cropDrySignal = normalized(50 - metrics.dwdNfkPct, 0, 40);
    const cropWetSignal = normalized(metrics.dwdNfkPct, 90, 135);
    metrics.dryStressScore = round(clamp(0.82 * metrics.dryStressScore + 0.18 * cropDrySignal +
      dryAdjustment, 0, 100));
    metrics.wetStressScore = round(clamp(0.88 * metrics.wetStressScore + 0.12 * cropWetSignal +
      wetAdjustment, 0, 100));
  } else {
    metrics.dryStressScore = round(clamp(metrics.dryStressScore + dryAdjustment, 0, 100));
    metrics.wetStressScore = round(clamp(metrics.wetStressScore + wetAdjustment, 0, 100));
  }
  metrics.temperatureValidationErrorC = metrics.temperatureValidationBiasC ?? null;

  const audienceScores = {
    residents: 0.72 * metrics.heatScore + 0.13 * metrics.exposure +
      0.07 * metrics.dryStressScore + 0.08 * metrics.wetStressScore,
    farmers: 0.34 * metrics.dryStressScore + 0.28 * metrics.wetStressScore +
      0.20 * metrics.heatScore + 0.18 * metrics.cropSensitivity,
    gardeners: 0.38 * metrics.dryStressScore + 0.24 * metrics.wetStressScore +
      0.20 * metrics.heatScore + 0.18 * metrics.plantSensitivity,
    municipal: 0.50 * metrics.heatScore + 0.22 * metrics.wetStressScore +
      0.18 * metrics.exposure + 0.05 * metrics.dryStressScore +
      0.05 * normalized(metrics.heatPersistenceDays, 0, 4)
  };
  metrics.impactScore = round(clamp(audienceScores[audience], 0, 100));
  return metrics;
}

export function scoreForLayer(metrics, layer) {
  if (layer === "heat") return metrics.heatScore;
  if (layer === "dry") return metrics.dryStressScore;
  if (layer === "wet") return metrics.wetStressScore;
  if (layer === "impact") return metrics.impactScore;
  throw new RangeError(`Unknown risk layer: ${layer}`);
}

export function severity(score) {
  if (!Number.isFinite(score)) return { label: "Unavailable", className: "unavailable" };
  if (score >= 75) return { label: "Very high", className: "extreme" };
  if (score >= 55) return { label: "High", className: "severe" };
  if (score >= 35) return { label: "Moderate", className: "elevated" };
  return { label: "Low", className: "watch" };
}

export function fillColor(score) {
  if (!Number.isFinite(score)) return "#9aa7ac";
  if (score >= 75) return "#a83b35";
  if (score >= 55) return "#d56a2d";
  if (score >= 35) return "#d5ab3a";
  return "#6f9f99";
}

export function evidenceConfidence(metrics) {
  if (metrics.quarantine?.length) {
    return { label: "Partial coverage", className: "partial", score: null,
      reason: "Suspect basin observations excluded from the selected date" };
  }
  let score = 0.55 * clamp(metrics.completeness ?? 0, 0, 100) +
    0.25 * clamp(metrics.spatialCoverage ?? 100, 0, 100) +
    20;
  const reasons = [];
  if (Number.isFinite(metrics.ensemblePeakHourTemperatureSdC)) {
    score -= 0.22 * normalized(metrics.ensemblePeakHourTemperatureSdC, 0.8, 4.5);
    score -= 0.10 * normalized(metrics.ensembleMaxHourlyPrecipitationSdMm, 0.5, 8);
    reasons.push(`${metrics.ensembleMemberCount || "ICON"}-member standard deviations included`);
  } else {
    reasons.push("no ensemble dispersion for this date");
  }
  if (Number.isFinite(metrics.temperatureValidationMaeC)) {
    if (metrics.dwdObservationKind === "complete-day") {
      score -= 0.18 * normalized(metrics.temperatureValidationMaeC, 1, 6);
      reasons.push(`${metrics.dwdObservedStationCount || 1} DWD temperature station${metrics.dwdObservedStationCount === 1 ? "" : "s"} validated`);
    } else {
      score -= 8;
      reasons.push("provisional DWD day-so-far check");
    }
  } else if (!Number.isFinite(metrics.ensemblePeakHourTemperatureSdC)) {
    score -= 18;
    reasons.push("no matched temperature observation");
  }
  const stationDistance = metrics.dwdStationMaxDistanceKm ?? metrics.dwdStationDistanceKm;
  if (Number.isFinite(stationDistance) && stationDistance > 35) {
    score -= Math.min(12, (stationDistance - 35) * 0.25);
    reasons.push("some matched temperature stations are not local");
  }
  score = round(clamp(score, 0, 100));
  if (score >= 78) return { label: "Stronger evidence", className: "strong", score, reason: reasons.join("; ") };
  if (score >= 58) return { label: "Moderate evidence", className: "moderate", score, reason: reasons.join("; ") };
  return { label: "Limited evidence", className: "limited", score, reason: reasons.join("; ") };
}

function officialCheck(options) {
  const heat = options?.heatWarningCount > 0;
  const rain = options?.rainWarningCount > 0;
  if (heat && rain) return "Active DWD heat and rain warnings are present; open the official warning details before acting.";
  if (heat) return "An active DWD heat warning is present; open the official warning details before acting.";
  if (rain) return "An active DWD rain warning is present; open the official warning details and the state flood portal before acting.";
  return "Check the current DWD warning service and, for runoff or river concerns, the responsible state flood portal.";
}

export function actionsFor(metrics, audience, options = {}) {
  const peakWindow = metrics.apparentMaxC >= 32 ? "11:00-18:00" : "12:00-17:00";
  const heatBand = severity(metrics.heatScore);
  const dryBand = severity(metrics.dryStressScore);
  const wetBand = severity(metrics.wetStressScore);
  const actions = [];
  const nfkStatus = Number.isFinite(metrics.dwdNfkPct)
    ? metrics.dwdNfkPct < 30
      ? `${metrics.dwdNfkPct}% nFK: DWD modelled plant water stress range`
      : metrics.dwdNfkPct < 50
        ? `${metrics.dwdNfkPct}% nFK: DWD modelled water-limitation range`
        : metrics.dwdNfkPct > 100
          ? `${metrics.dwdNfkPct}% nFK: high local profile saturation`
          : `${metrics.dwdNfkPct}% nFK`
    : "DWD crop-specific nFK unavailable at this location";

  if (audience === "farmers") {
    const stageBasis = metrics.stageAuto
      ? `${metrics.stageLabel || "growth stage"}, estimated from the selected date`
      : `${metrics.stageLabel || "growth stage"}, selected manually`;
    actions.push(action(
      "Verify",
      `Check representative fields for ${metrics.cropLabel || "the selected crop"} at root depth before changing operations. ` +
      `${nfkStatus}; compare it with field measurements, recent rainfall, ${stageBasis}, and local water rules. ` +
      `${metrics.cropWaterProfileExact ? "The plant-water profile matches the selected DWD crop." : `The water baseline is a ${metrics.cropWaterProfileLabel} proxy.`}`
    ));
    if (metrics.farmGoal === "overview") {
      actions.push(action(
        "Overall field focus",
        "Review dry stress, excess-water stress, heat, and the crop stage together. Inspect the field condition least likely to be represented by the regional average before changing operations.",
        true
      ));
    } else if (metrics.farmGoal === "irrigation") {
      actions.push(action(
        "Irrigation focus",
        metrics.precipitationMm >= 8 && metrics.dryStressScore < 75
          ? `About ${metrics.precipitationMm} mm of forecast rain may change the field balance. Recheck measured root-zone moisture after the event before scheduling irrigation.`
          : `Compare the ${metrics.rootDepthCm} cm modelled root-zone signal with representative field measurements, crop condition, expected rain, system capacity, and the farm's calibrated trigger; HeatLens does not calculate an application depth.`,
        true
      ));
    } else if (metrics.farmGoal === "fieldAccess") {
      actions.push(action(
        "Access focus",
        metrics.wetStressScore >= 35
          ? "Inspect headlands, low spots, wheelings, and poorly drained soil before traffic; postpone entry where rutting, compaction, erosion, or unsafe access is likely."
          : "No strong regional saturation signal stands out, but verify low spots, headlands, and the least-drained soil before machinery access.",
        true
      ));
    } else if (metrics.farmGoal === "workTiming") {
      actions.push(action(
        "Work timing",
        metrics.heatScore >= 35
          ? `Move strenuous work outside ${peakWindow} where feasible, plan water, shade, breaks, and check livestock cooling and drinking-water capacity.`
          : "No strong heat signal stands out; still check the local hourly forecast, worker exposure, and livestock conditions before fixing the work window.",
        true
      ));
    }
    if (metrics.dryStressScore >= 35) {
      actions.push(action(
        dryBand.label,
        metrics.dryStressScore >= 75
          ? "Escalate to field-by-field review: prioritise critical crop stages and shallow or light soils, check root-zone depletion and irrigation-system capacity, verify water availability and restrictions, and obtain agronomic confirmation before any major intervention."
          : metrics.dryStressScore >= 55
            ? "Prioritise vulnerable crop stages and shallow or light soils for inspection; compare UFZ SMI, DWD nFK, a measured root-zone profile, and a locally calibrated irrigation trigger before scheduling."
            : "Track soil moisture and crop symptoms more often; prepare an irrigation check when measured nFK approaches the local trigger, but do not infer an application volume from this index."
      ));
    }
    if (metrics.wetStressScore >= 35) {
      actions.push(action(
        wetBand.label,
        metrics.wetStressScore >= 75
          ? "Keep heavy machinery off saturated or flooded fields, prioritise people and livestock safety, activate the farm flood checklist, and use official flood information before access or drainage decisions."
          : metrics.wetStressScore >= 55
            ? "Postpone traffic on saturated or plastic soils where feasible, inspect drainage outlets and erosion paths safely, and scout waterlogging-related crop and disease symptoms."
            : "Inspect low-lying and poorly drained fields before machinery access; review drainage, compaction, erosion, and disease exposure."
      ));
    }
    if (metrics.heatScore >= 35) {
      actions.push(action(
        heatBand.label,
        `Review heat-sensitive crop stages, livestock water and shade, worker exposure, and time strenuous work outside ${peakWindow}.`
      ));
    }
    const safetyGate = action(
      "Do not automate",
      "Do not change harvest timing, irrigation volume, pesticide use, or another costly irreversible operation from this screening index alone; obtain agronomic and local forecast confirmation."
    );
    return {
      actions: [...actions.slice(0, 4), safetyGate],
      dominantHazard: metrics.wetStressScore > metrics.dryStressScore ? "excess water" : "dry stress",
      policyVersion: RECOMMENDATION_POLICY_VERSION,
      note: "Farm guidance is a staged monitoring checklist. Field observations, crop and soil parameters, official forecasts, water rules, labels, and qualified advice remain decisive."
    };
  }

  if (audience === "gardeners") {
    const plant = metrics.plantLabel || "the selected plants";
    const setting = metrics.gardenSettingLabel || "the selected growing place";
    const checkDepth = metrics.plantCheckDepthCm || 10;
    actions.push(action(
      "Check locally",
      `For ${plant} in ${setting.toLowerCase()}, check the growing medium and plant condition before acting. ` +
      `The map describes the surrounding area; a pot, raised bed, wall shadow, and individual root ball can differ sharply.`
    ));

    const wateringText = (() => {
      if (metrics.wetStressScore >= 55) {
        return "Pause routine watering. Empty standing water from containers where appropriate, keep drainage holes open, and wait until the root area has drained before checking again.";
      }
      if (metrics.precipitationMm >= 8 && metrics.dryStressScore < 75) {
        return `Around ${metrics.precipitationMm} mm of rain is forecast. Delay routine watering, then check whether the rain reached the root area; plants under eaves may still be dry.`;
      }
      if (metrics.plant === "seasonalFlowers" || metrics.gardenSetting === "container") {
        return `Check potting mix about 2-3 cm below the surface and use pot weight or visible wilt as a second clue. If it is dry, water the root area in the cooler morning and let excess water drain.`;
      }
      if (metrics.plant === "newlyPlantedWoody") {
        return `Check both the original root ball and nearby soil to about ${checkDepth} cm. Newly planted woody plants need priority during dry spells; wet the root zone slowly and recheck rather than following a fixed calendar.`;
      }
      if (metrics.plant === "establishedWoody") {
        return `Do not react to a dry surface alone. Check to about ${checkDepth} cm and look for persistent stress; established woody plants usually need priority only during prolonged drought.`;
      }
      if (metrics.plant === "droughtTolerant") {
        return `Let the upper soil dry between checks and verify conditions to about ${checkDepth} cm. Avoid routine watering from the map signal alone, because persistently wet roots can be the greater risk.`;
      }
      return `Check soil to about ${checkDepth} cm and look for persistent morning wilt. If the root area is dry, water in the cooler morning and recheck before repeating.`;
    })();
    const heatText = metrics.heatScore >= 35
      ? metrics.gardenSetting === "container"
        ? `With a feels-like peak near ${metrics.apparentMaxC} °C, move vulnerable containers out of harsh afternoon sun where practical, shade the pot itself, and check moisture in the morning.`
        : `With a feels-like peak near ${metrics.apparentMaxC} °C, protect newly planted or visibly stressed plants from harsh afternoon exposure where practical and avoid pruning or transplanting during peak heat.`
      : "No strong heat signal stands out; keep the normal local check and avoid adding water solely because the top surface looks dry.";
    const wetText = metrics.wetStressScore >= 35 || metrics.gardenGoal === "waterlogging"
      ? metrics.gardenSoil === "poorDrainage"
        ? "Inspect low spots and the root area for prolonged saturation. Keep off soft soil, clear only safely accessible drainage paths, and move vulnerable containers out of standing water."
        : "Check saucers, containers, low spots, and slowly drained beds. Delay watering and avoid walking on saturated soil until it has drained."
      : null;
    const seasonalText = metrics.gardenSeason === "dormant"
      ? "This date falls in the winter or dormant season. Reduce routine watering frequency and act only after checking moisture, frost, drainage, and the needs of evergreen or sheltered plants."
      : metrics.gardenSeason === "summerStress"
        ? `This date falls in the main heat and water-demand season. With modelled ET0 near ${metrics.et0Mm} mm/day, check vulnerable plants more often, but use the plant and root-zone check rather than a fixed schedule.`
        : `This date falls in the ${metrics.gardenSeasonLabel}. Give newly planted material priority and keep changes gradual while roots establish or recover.`;
    const focusedKey = metrics.gardenGoal === "overview" ? "season" : metrics.gardenGoal;
    const tailored = {
      watering: action("Watering check", wateringText, focusedKey === "watering"),
      heatProtection: action("Heat protection", heatText, focusedKey === "heatProtection"),
      waterlogging: wetText ? action("Drainage check", wetText, focusedKey === "waterlogging") : null,
      season: action("Overall plant focus", seasonalText, focusedKey === "season")
    };
    const goalOrder = {
      overview: ["season", "watering", "heatProtection", "waterlogging"],
      watering: ["watering", "season", "heatProtection", "waterlogging"],
      heatProtection: ["heatProtection", "watering", "season", "waterlogging"],
      waterlogging: ["waterlogging", "watering", "season", "heatProtection"]
    };
    for (const key of goalOrder[metrics.gardenGoal] || goalOrder.overview) {
      if (tailored[key]) actions.push(tailored[key]);
    }
    const official = action("Official check", officialCheck(options));
    return {
      actions: [...actions.slice(0, 4), official],
      dominantHazard: metrics.wetStressScore > Math.max(metrics.dryStressScore, metrics.heatScore)
        ? "excess water" : metrics.dryStressScore > metrics.heatScore ? "dry stress" : "heat",
      policyVersion: RECOMMENDATION_POLICY_VERSION,
      note: "Garden guidance translates regional weather and soil-water signals into observation-led checks. Plant condition, pot or bed moisture, drainage, local restrictions, and product labels remain decisive."
    };
  }

  if (audience === "municipal") {
    actions.push(action("Official check", officialCheck(options)));
    if (metrics.heatScore >= 35) {
      actions.push(action(
        heatBand.label,
        `Review heat-plan triggers, vulnerable-person outreach, care facilities, cool spaces, drinking water, and outdoor-work arrangements for the ${peakWindow} modelled peak.`
      ));
    }
    if (metrics.wetStressScore >= 35) {
      actions.push(action(
        wetBand.label,
        metrics.wetStressScore >= 75
          ? "Escalate to the responsible authority: verify official flood and rain warnings, live gauges and local sensors; only authorised teams may decide road closures, pumping, evacuation, or emergency deployment."
          : metrics.wetStressScore >= 55
            ? "Inspect known drainage and underpass hotspots, clear operationally safe inlets, verify pumps and duty rosters, and coordinate road or field-access readiness."
            : "Review drainage hotspots, saturated green spaces, construction sites, erosion paths, and on-call capacity before heavier rainfall."
      ));
    }
    if (metrics.dryStressScore >= 35) {
      actions.push(action(
        dryBand.label,
        metrics.dryStressScore >= 75
          ? "Escalate water-continuity, young-tree, critical-green-space, and fire-readiness checks; only the responsible authority may activate restrictions or supply measures."
          : metrics.dryStressScore >= 55
            ? "Prioritise young trees and critical public planting using measured soil checks; review watering restrictions, fire-weather context, and water availability."
            : "Increase measured checks for young trees and heat-sensitive public planting; review leaks, planned watering, and local water rules."
      ));
    }
    actions.push(action(
      "Activation gate",
      "Use observations, DWD or BBK warnings, state flood information, local thresholds, staffing, and the responsible authority before activating a response."
    ));
    return {
      actions: actions.slice(0, 5),
      dominantHazard: "multi-hazard readiness",
      policyVersion: RECOMMENDATION_POLICY_VERSION,
      note: "HeatLens orders preparedness checks; it does not issue an official warning or activate a municipal response."
    };
  }

  if (metrics.heatScore >= 35) {
    actions.push(action(
      heatBand.label,
      metrics.heatScore >= 55
        ? `Move strenuous outdoor activity outside ${peakWindow}, use shade or a cool indoor place, drink regularly, and check on heat-sensitive people.`
        : `Prefer cooler morning or evening hours for strenuous activity and keep water, shade, and a cooler indoor option available.`
    ));
  } else {
    actions.push(action("Plan", `Check the daily peak before longer outdoor activity; the modelled warmer window is ${peakWindow}.`));
  }
  if (metrics.dryStressScore >= 35) {
    actions.push(action(
      dryBand.label,
      metrics.dryStressScore >= 75
        ? "Prioritise newly planted and shallow-rooted plants, reduce non-essential water use, and follow local watering or fire restrictions; check the root zone before any watering."
        : metrics.dryStressScore >= 55
          ? "Check the root zone before watering sensitive plants; water early or late only where needed, reduce evaporation, and follow local restrictions."
          : "Check soil moisture a finger-depth below the surface before watering; delay routine watering when the root zone is still moist."
    ));
  }
  if (metrics.wetStressScore >= 35) {
    actions.push(action(
      wetBand.label,
      metrics.wetStressScore >= 75
        ? "Follow official flood instructions, do not enter floodwater or flooded underground spaces, and keep away from fast water and electrical hazards."
        : metrics.wetStressScore >= 55
          ? "Avoid flooded paths and underpasses, keep away from fast water, check cellar or balcony drains only when safe, and follow local flood instructions."
          : "Delay routine watering, inspect pots and safely accessible drains for standing water, and avoid compacting saturated garden soil."
    ));
  }
  actions.push(action("Official check", officialCheck(options)));
  return {
    actions: actions.slice(0, 4),
    dominantHazard: metrics.heatScore >= Math.max(metrics.dryStressScore, metrics.wetStressScore)
      ? "heat" : metrics.wetStressScore > metrics.dryStressScore ? "excess water" : "dry stress",
    policyVersion: RECOMMENDATION_POLICY_VERSION,
    note: "Resident guidance is limited to low-regret actions. Official DWD, health, civil-protection, and local flood instructions take precedence."
  };
}
