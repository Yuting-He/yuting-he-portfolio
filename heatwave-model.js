export const MODEL_VERSION = "0.9.0-evidence";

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
export { RECOMMENDATION_POLICY_VERSION, actionsFor, guidancePlan } from "./heatwave-guidance.js";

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

// Each area in the crosswalk is recorded to four decimal places in km².
// Check the complete overlay before excluding suspect inputs. A gap in one
// district must never offset a double-counted overlap in another.
function checkArea(mapped, target, roundedTerms) {
  if (!Number.isFinite(target) || target <= 0) throw new RangeError("Invalid target area");
  if (!Number.isFinite(mapped) || mapped - target > roundedTerms * 0.00005) {
    throw new RangeError("Overlaps exceed target area");
  }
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
  let targetAreaKm2 = 0;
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
    targetAreaKm2 = area;
  } else {
    const districts = new Map();
    for (const row of records) {
      const { NUTS_ID: id, district_area_km2: target, overlap_km2: area } = row;
      const district = districts.get(id) ?? { target, mapped: 0, basins: new Set() };
      if (!id || !Number.isFinite(target) || target <= 0 || target !== district.target) {
        throw new RangeError("Invalid target district area");
      }
      const basin = String(row.HYBAS_ID);
      if (district.basins.has(basin)) throw new RangeError(`Duplicate overlap for ${id} and ${basin}`);
      include(basin, area);
      district.basins.add(basin);
      district.mapped += area;
      districts.set(id, district);
    }
    for (const district of districts.values()) {
      checkArea(district.mapped, district.target, district.basins.size + 1);
      targetAreaKm2 += district.target;
    }
  }
  if (!targetAreaKm2 || !Number.isFinite(targetAreaKm2)) throw new Error("Missing regional coverage weights");
  const profile = excluded.size && usableArea && options?.districtProfiles
    ? usableProfile(records, options.districtProfiles, excluded, usableArea) : null;
  const metrics = valid.length ? aggregatePredictions(valid, { ...options, ...profile, targetAreaKm2 })
    : { basinCount: 0, coverageAreaKm2: 0, targetAreaKm2, effectiveCoveragePct: 0, completeness: 0,
      dwdNfkCoveragePct: 0, dwdNfkCoverageRawPct: 0, dwdNfkPct: null, dwdNfkExclusion: "missing", dwdNfkField: null,
      dwdObservedStationCount: 0, dwdObservedCoveragePct: 0 };
  if (excluded.size) metrics.quarantine = [...excluded.values()];
  const coverage = metrics.effectiveCoveragePct;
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
  const overlap = predictions.reduce((sum, item) => sum + item.area, 0);
  if (targetAreaKm2 === undefined) targetAreaKm2 = overlap;
  // At most one rounded overlap and one rounded district area per row.
  checkArea(overlap, targetAreaKm2, predictions.length * 2);
  if (predictions.some(item => item.completeness < 0 || item.completeness > 100)) {
    throw new RangeError("Input completeness must be a percentage");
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
    coverageAreaKm2: round(overlap, 1),
    targetAreaKm2,
    effectiveCoveragePct: clamp(overlap / targetAreaKm2 * 100, 0, 100),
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
    completeness: displayCoverage(weightedAverage(predictions, "completeness"), 85),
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
    if (field === "ensembleMemberCount" || field.endsWith("SdC") || field.endsWith("SdMm")) continue;
    const value = weightedAverageOptional(predictions, field);
    metrics[field] = optionalNumber(value, field.includes("Smi") ? 3 : field.includes("Spread") ? 2 : 1);
  }
  // Fallback can choose a different ensemble per basin. Only physical
  // quantities have an area mean. Keep both SDs on the same set of rows.
  const ensembles = predictions.filter(item => Number.isInteger(item.ensembleMemberCount)
    && item.ensembleMemberCount > 0
    && [item.ensemblePeakHourTemperatureSdC, item.ensembleMaxHourlyPrecipitationSdMm]
      .every(value => Number.isFinite(value) && value >= 0));
  for (const field of ["ensemblePeakHourTemperatureSdC", "ensembleMaxHourlyPrecipitationSdMm"]) {
    metrics[field] = optionalNumber(weightedAverageOptional(ensembles, field), 1);
  }
  const sources = new Map();
  for (const { ensembleModel: model, ensembleMemberCount: members } of ensembles) {
    sources.set(JSON.stringify([model, members]), { model: model || null, members });
  }
  const profiles = [...sources.values()].sort((a, b) => a.members - b.members
    || (a.model || "").localeCompare(b.model || "", "en"));
  metrics.ensembleModel = profiles.length === 1 ? profiles[0].model : null;
  metrics.ensembleMemberCount = profiles.length === 1 ? profiles[0].members : null;
  if (profiles.length > 1) metrics.ensembleSources = profiles;
  // The maximum-temperature comparison and the latest network reading are
  // separate signals. A newer, distant station without a daily pair must not
  // alter the comparison's timestamp, distance or observation period.
  const observedPairs = predictions.filter(item => Number.isFinite(item.dwdObservedTmaxC));
  const stationRows = observedPairs.length ? observedPairs : predictions;
  const stationDistances = stationRows
    .map((prediction) => prediction.dwdStationDistanceKm)
    .filter(Number.isFinite);
  metrics.dwdStationMaxDistanceKm = stationDistances.length
    ? round(Math.max(...stationDistances), 1)
    : null;
  metrics.dwdStationDistanceKm = optionalNumber(weightedAverageOptional(stationRows, "dwdStationDistanceKm"), 1);
  metrics.dwdStationName = stationRows.find(item => item.dwdStationName)?.dwdStationName || null;
  metrics.dwdObservedStationCount = new Set(observedPairs.map(item => item.dwdStationId).filter(Boolean)).size;
  metrics.dwdObservedCoveragePct = weightedCoverage(predictions, "dwdObservedTmaxC", targetAreaKm2);
  metrics.dwdObservationKind = null;
  metrics.dwdObservedAt = null;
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
    if (observedPairs.every(item => item.dwdObservationKind === "complete-day")) {
      metrics.dwdObservationKind = "complete-day";
    } else if (observedPairs.some(item => item.dwdObservationKind === "day-so-far")) {
      metrics.dwdObservationKind = "day-so-far";
    }
    for (const { dwdObservedAt } of observedPairs) {
      if (Number.isFinite(Date.parse(dwdObservedAt)) &&
          (!metrics.dwdObservedAt || Date.parse(dwdObservedAt) > Date.parse(metrics.dwdObservedAt))) {
        metrics.dwdObservedAt = dwdObservedAt;
      }
    }
  }
  const warmest = predictions.reduce((max, item) => Number.isFinite(item.dwdLatestTemperatureC) &&
    (!max || item.dwdLatestTemperatureC > max.dwdLatestTemperatureC) ? item : max, null);
  metrics.dwdLatestTemperatureC = optionalNumber(warmest?.dwdLatestTemperatureC, 1);
  metrics.dwdLatestTemperatureAt = Number.isFinite(Date.parse(warmest?.dwdObservedAt)) ? warmest.dwdObservedAt : null;
  metrics.rootDepthCm = rootDepthCm;
  metrics.waterProfileLabel = waterProfile.waterProfileLabel;
  metrics.waterProfileExact = audience === "gardeners" ? false : waterProfile.exactWaterProfile;
  const selectedDwdNfkField = `${waterProfile.fieldPrefix}${rootDepthCm}Pct`;
  const nfkCoverage = weightedCoverage(predictions, selectedDwdNfkField, targetAreaKm2);
  metrics.dwdNfkField = selectedDwdNfkField;
  metrics.dwdNfkCoverageRawPct = nfkCoverage;
  metrics.dwdNfkCoveragePct = displayCoverage(nfkCoverage, 85);
  metrics.dwdNfkExclusion = nfkCoverage === 0 ? "missing" : nfkCoverage < 85 ? "coverage" : null;
  metrics.dwdNfkPct = nfkCoverage >= 85 ? metrics[selectedDwdNfkField] : null;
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

// Coverage, observation matching and forecast spread answer different questions.
// Only a paired daily maximum can support a temperature comparison.
export function evidenceConfidence(metrics, { dateKind } = {}) {
  const mixed = metrics.ensembleSources?.length > 1;
  const hasSpread = [metrics.ensemblePeakHourTemperatureSdC, metrics.ensembleMaxHourlyPrecipitationSdMm]
    .every(value => Number.isFinite(value) && value >= 0) && (mixed || metrics.ensembleMemberCount > 0);
  const future = dateKind === "future";
  const paired = !future && Number.isFinite(metrics.temperatureValidationMaeC)
    && Number.isFinite(metrics.dwdObservedTmaxC) && metrics.dwdObservedStationCount > 0;
  const complete = paired && metrics.dwdObservationKind === "complete-day";
  const comparison = complete ? "matched" : paired ? "preliminary"
    : future || (!dateKind && hasSpread) ? "forecast" : "unmatched";
  const className = metrics.available === false ? "unavailable"
    : metrics.quarantine?.length ? "partial" : comparison;
  const label = {
    unavailable: "Insufficient coverage", partial: "Partial coverage", matched: "Matched observations",
    preliminary: "Preliminary check", forecast: "Forecast", unmatched: "Validation unavailable"
  }[className];
  const reasons = [complete ? "daily maximum temperature validated against matched stations"
    : paired ? "provisional temperature comparison for an incomplete day"
    : future ? "forecast date has no subsequent observations yet" : "no matched temperature observation"];
  reasons.push(hasSpread ? mixed ? "area-weighted local standard deviations from multiple ensembles"
    : `${metrics.ensembleMemberCount}-member standard deviations included`
    : "no complete ensemble dispersion for this date");
  if (metrics.quarantine?.length) reasons.push("suspect basin observations excluded");

  // Preserve the internal diagnostic for comparisons with older runs. Never
  // promote it to a confidence label or interpret it as a probability.
  let score = null;
  if ((hasSpread || paired) && className !== "partial" && className !== "unavailable") {
    let value = 0.55 * clamp(metrics.completeness ?? 0, 0, 100)
      + 0.25 * clamp(metrics.spatialCoverage ?? 100, 0, 100) + 20;
    if (hasSpread) {
      value -= 0.22 * normalized(metrics.ensemblePeakHourTemperatureSdC, 0.8, 4.5);
      value -= 0.10 * normalized(metrics.ensembleMaxHourlyPrecipitationSdMm, 0.5, 8);
    }
    if (paired) {
      value -= complete ? 0.18 * normalized(metrics.temperatureValidationMaeC, 1, 6) : 8;
      const distance = metrics.dwdStationMaxDistanceKm ?? metrics.dwdStationDistanceKm;
      if (Number.isFinite(distance) && distance > 35) value -= Math.min(12, (distance - 35) * 0.25);
    }
    score = round(clamp(value, 0, 100));
  }
  return { className, comparison, label, hasSpread, score, reason: reasons.join(". ") };
}
