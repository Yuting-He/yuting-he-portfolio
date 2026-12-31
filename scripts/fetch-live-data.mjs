import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { renameSync, writeFileSync } from "node:fs";
import { berlinDate } from "../heatwave-freshness.js";
import { crossedMidnight, requestRecovery } from "./release-clock.mjs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DWD_STATION_URLS, fetchDwdTemperatureContext } from "./dwd-stations.mjs";
import { fetchGridContexts, GRID_SOURCE_URLS } from "./grid-sources.mjs";
import { requiredSourceRecords, SOURCE_FRESHNESS_LIMIT_HOURS, SOURCE_POLICY_VERSION } from "../heatwave-freshness.js";

export { SOURCE_FRESHNESS_LIMIT_HOURS };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASIN_PATH = resolve(ROOT, "assets/hydrobasins-de-level8.geojson");
const OUTPUT_PATH = resolve(ROOT, "assets/live/forecast.json");
const REPORT_PATH = resolve(ROOT, "artifacts/refresh-status.json");
const OPEN_METEO_URL = "https://api.open-meteo.com/v1/dwd-icon";
const OPEN_METEO_ENSEMBLE_URL = "https://ensemble-api.open-meteo.com/v1/ensemble";
const DWD_WARNINGS_URL = "https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json";
const USER_AGENT = "HeatLensGermany/0.8 (+https://github.com/Yuting-He/yuting-he-portfolio)";
const BATCH_SIZE = Number(process.env.HEATLENS_BATCH_SIZE || 100);
const REQUEST_DELAY_MS = Number(process.env.HEATLENS_REQUEST_DELAY_MS || 11_000);
const CONTEXT_PAST_DAYS = 4;
const DISPLAY_PAST_DAYS = 2;
const FORECAST_DAYS = 7;
const WATCH_BASIN = "2080023460";
const REFRESH_TIMEOUT_MS = 12 * 60_000;
const MAX_RETRIES_PER_HOST = 12;
const MAX_RATE_LIMITS_PER_HOST = 2;
const ENSEMBLE_FIELDS = [
  "temperature_2m",
  "temperature_2m_spread",
  "precipitation",
  "precipitation_spread"
];
const ENSEMBLE_DAILY_FIELDS = ["temperature_2m_max", "precipitation_sum"];
const ENSEMBLE_MODELS = Object.freeze({
  d2: {
    apiName: "dwd_icon_d2_eps_ensemble_mean",
    label: "DWD ICON-D2-EPS",
    members: 20,
    forecastDays: 2
  },
  seamless: {
    apiName: "dwd_icon_eps_ensemble_mean_seamless",
    label: "DWD ICON-EU-EPS / ICON-EPS seamless",
    members: 40,
    forecastDays: FORECAST_DAYS
  }
});

const DAILY_FIELDS = [
  "temperature_2m_max",
  "temperature_2m_min",
  "apparent_temperature_max",
  "precipitation_sum",
  "et0_fao_evapotranspiration"
];
const HOURLY_FIELDS = [
  "vapour_pressure_deficit",
  "precipitation",
  "soil_moisture_3_to_9cm",
  "soil_moisture_9_to_27cm",
  "soil_moisture_27_to_81cm"
];
const SOIL_FIELDS = HOURLY_FIELDS.slice(2);
const SOIL_DEPTH_WEIGHTS = [6, 18, 54];
const STATE_IDS = {
  BW: "DE1", BY: "DE2", BE: "DE3", BB: "DE4", HB: "DE5", HH: "DE6",
  HE: "DE7", MV: "DE8", NI: "DE9", NW: "DEA", RP: "DEB", SL: "DEC",
  SN: "DED", ST: "DEE", SH: "DEF", TH: "DEG"
};

const round = (value, digits = 1) => Number(value.toFixed(digits));
const finite = (value) => Number.isFinite(value);
const sleep = (milliseconds) => new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
const average = (values) => {
  const usable = values.filter(finite);
  if (!usable.length) return null;
  // Sum deviations so that a constant series at the screening threshold stays exact.
  const first = usable[0];
  return first + usable.reduce((sum, value) => sum + (value - first), 0) / usable.length;
};

function ringAreaAndCentroid(ring) {
  let crossSum = 0;
  let xSum = 0;
  let ySum = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[index + 1];
    const cross = x1 * y2 - x2 * y1;
    crossSum += cross;
    xSum += (x1 + x2) * cross;
    ySum += (y1 + y2) * cross;
  }
  if (Math.abs(crossSum) < 1e-12) {
    return { area: 0, centroid: ring[0] || [10.5, 51.2] };
  }
  return {
    area: Math.abs(crossSum / 2),
    centroid: [xSum / (3 * crossSum), ySum / (3 * crossSum)]
  };
}

export function geometryCentroid(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const parts = polygons.map((polygon) => ringAreaAndCentroid(polygon[0]));
  const totalArea = parts.reduce((sum, part) => sum + part.area, 0);
  if (!totalArea) return parts[0]?.centroid || [10.5, 51.2];
  return [
    parts.reduce((sum, part) => sum + part.centroid[0] * part.area, 0) / totalArea,
    parts.reduce((sum, part) => sum + part.centroid[1] * part.area, 0) / totalArea
  ];
}

function retryAfterMs(value, now) {
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const time = Date.parse(value);
  return finite(time) ? Math.max(0, time - now) : null;
}

function requestCode(error) {
  if (error.name === "TimeoutError") return "REQUEST_TIMEOUT";
  if (error instanceof SyntaxError) return "INVALID_JSON";
  return error.cause?.code || error.code || "REQUEST_FAILED";
}

const TRANSIENT = new Set([
  "REQUEST_TIMEOUT", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EAI_AGAIN", "ENETUNREACH",
  "INVALID_JSON", "INCOMPLETE_BATCH"
]);

// One clock covers all providers, including backoff and the pauses between batches.
// The two ensemble models share an origin and therefore share its cooldown and quota.
export function createRefreshClient({ fetchImpl = fetch, now = Date.now, wait = sleep,
  random = Math.random, onDiagnostic = () => {}, timeoutMs = REFRESH_TIMEOUT_MS } = {}) {
  const deadline = now() + timeoutMs;
  const budgets = new Map();
  function checkTime(delay = 0) {
    if (now() + delay >= deadline) {
      throw Object.assign(new Error("Refresh time budget exhausted"), { code: "REFRESH_TIMEOUT" });
    }
  }
  async function pause(delay) {
    checkTime(delay);
    if (delay > 0) await wait(delay);
    checkTime();
  }
  async function request(url, { attempts = 5, decode = (response) => response, repair = false, ...details } = {}) {
    const host = new URL(url).hostname;
    if (!budgets.has(host)) budgets.set(host, { retries: 0, rateLimits: 0, resumeAt: 0 });
    const budget = budgets.get(host);
    for (let attempt = 1; ; attempt++) {
      const context = { ...details, host, attempt, repair };
      try {
        // Other workers may extend the cooldown or exhaust the quota while we sleep.
        for (;;) {
          if (budget.rateLimits > MAX_RATE_LIMITS_PER_HOST) {
            throw Object.assign(new Error("Rate limit budget exhausted"), { code: "RATE_LIMIT_BUDGET" });
          }
          const delay = budget.resumeAt - now();
          if (delay <= 0) break;
          await pause(delay);
        }
        checkTime();
        if (attempt > 1 || repair) {
          if (budget.retries >= MAX_RETRIES_PER_HOST) {
            throw Object.assign(new Error("Retry budget exhausted"), { code: "RETRY_BUDGET" });
          }
          budget.retries++;
        }
        onDiagnostic({ type: "request", ...context });
        const requestStarted = now();
        const response = await fetchImpl(url, {
          headers: { "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(Math.max(1, Math.min(120_000, deadline - now())))
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          throw Object.assign(new Error(`HTTP ${response.status} from ${host}`), {
            code: `HTTP_${response.status}`, status: response.status,
            retryAfterMs: retryAfterMs(response.headers.get("retry-after"), now())
          });
        }
        const value = await decode(response);
        checkTime();
        onDiagnostic({ type: "received", ...context, elapsedMs: now() - requestStarted });
        return value;
      } catch (cause) {
        const code = requestCode(cause);
        const status = cause.status;
        const transient = TRANSIENT.has(code) || status === 408 || status === 429 || status >= 500;
        const delayMs = Math.max(cause.retryAfterMs ?? (status === 429 ? 65_000 : 0),
          Math.min(60_000, 1500 * 2 ** (attempt - 1))) + Math.floor(random() * 1000);
        if (status === 429) {
          budget.rateLimits++;
          budget.resumeAt = Math.max(budget.resumeAt, now() + delayMs);
        }
        const stopReason = !transient ? "permanent" : attempt >= attempts ? "attempts"
          : budget.rateLimits > MAX_RATE_LIMITS_PER_HOST ? "rate-limit"
          : budget.retries >= MAX_RETRIES_PER_HOST ? "retries"
          : now() + delayMs >= deadline ? "deadline" : null;
        const failure = { ...context, code, status, stopReason, basinId: cause.basinId,
          field: cause.field, date: cause.date };
        if (stopReason) {
          onDiagnostic({ type: "failure", ...failure });
          // Do not retain response bodies, coordinate lists or signed query strings.
          throw Object.assign(new Error(`${code} from ${host} after ${attempt} attempt(s) (${stopReason})`), failure);
        }
        onDiagnostic({ type: "retry", ...failure, delayMs });
        await pause(delayMs);
      }
    }
  }
  return { request, pause, checkTime, onDiagnostic };
}

export function fetchWithRetry(url, attempts = 5) {
  return createRefreshClient().request(url, { attempts });
}

function buildForecastUrl(batch) {
  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set("latitude", batch.map((item) => item.latitude.toFixed(5)).join(","));
  url.searchParams.set("longitude", batch.map((item) => item.longitude.toFixed(5)).join(","));
  url.searchParams.set("daily", DAILY_FIELDS.join(","));
  url.searchParams.set("hourly", HOURLY_FIELDS.join(","));
  url.searchParams.set("timezone", "Europe/Berlin");
  url.searchParams.set("past_days", String(CONTEXT_PAST_DAYS));
  url.searchParams.set("forecast_days", String(FORECAST_DAYS));
  return url;
}

function buildEnsembleUrl(batch, model) {
  const url = new URL(OPEN_METEO_ENSEMBLE_URL);
  url.searchParams.set("latitude", batch.map((item) => item.latitude.toFixed(5)).join(","));
  url.searchParams.set("longitude", batch.map((item) => item.longitude.toFixed(5)).join(","));
  url.searchParams.set("models", model.apiName);
  url.searchParams.set("hourly", ENSEMBLE_FIELDS.join(","));
  url.searchParams.set("daily", ENSEMBLE_DAILY_FIELDS.join(","));
  url.searchParams.set("timezone", "Europe/Berlin");
  url.searchParams.set("forecast_days", String(model.forecastDays));
  return url;
}

function rootZoneMoistureAt(response, index) {
  let first;
  let weighted = 0;
  let weight = 0;
  SOIL_FIELDS.forEach((field, fieldIndex) => {
    const value = response.hourly?.[field]?.[index];
    if (!finite(value)) return;
    first ??= value;
    weighted += (value - first) * SOIL_DEPTH_WEIGHTS[fieldIndex];
    weight += SOIL_DEPTH_WEIGHTS[fieldIndex];
  });
  return weight ? first + weighted / weight : null;
}

export function summarizeForecastResponse(response, { trimContextDays = 0 } = {}) {
  const hourlyByDate = new Map();
  (response.hourly?.time || []).forEach((time, index) => {
    const date = time.slice(0, 10);
    if (!hourlyByDate.has(date)) hourlyByDate.set(date, { vpd: [], precipitation: [], soil: [] });
    const bucket = hourlyByDate.get(date);
    bucket.vpd.push(response.hourly.vapour_pressure_deficit?.[index]);
    bucket.precipitation.push(response.hourly.precipitation?.[index]);
    bucket.soil.push(rootZoneMoistureAt(response, index));
  });

  const days = (response.daily?.time || []).map((date, index) => {
    const hourly = hourlyByDate.get(date) || { vpd: [], precipitation: [], soil: [] };
    const values = {
      date,
      tmaxC: response.daily.temperature_2m_max?.[index],
      tminC: response.daily.temperature_2m_min?.[index],
      apparentMaxC: response.daily.apparent_temperature_max?.[index],
      precipitationMm: response.daily.precipitation_sum?.[index],
      precipitation1hMaxMm: Math.max(...hourly.precipitation.filter(finite)),
      et0Mm: response.daily.et0_fao_evapotranspiration?.[index],
      vpdMaxKpa: Math.max(...hourly.vpd.filter(finite)),
      soilMoistureM3M3: average(hourly.soil)
    };
    if (!finite(values.vpdMaxKpa)) values.vpdMaxKpa = null;
    if (!finite(values.precipitation1hMaxMm)) values.precipitation1hMaxMm = null;
    const available = Object.entries(values).filter(([key, value]) => key !== "date" && finite(value)).length;
    return {
      date,
      tmaxC: finite(values.tmaxC) ? round(values.tmaxC) : null,
      tminC: finite(values.tminC) ? round(values.tminC) : null,
      apparentMaxC: finite(values.apparentMaxC) ? round(values.apparentMaxC) : null,
      precipitationMm: finite(values.precipitationMm) ? round(values.precipitationMm) : null,
      precipitation1hMaxMm: finite(values.precipitation1hMaxMm) ? round(values.precipitation1hMaxMm) : null,
      et0Mm: finite(values.et0Mm) ? round(values.et0Mm) : null,
      vpdMaxKpa: finite(values.vpdMaxKpa) ? round(values.vpdMaxKpa, 2) : null,
      soilMoistureM3M3: values.soilMoistureM3M3,
      completeness: Math.round(available / 8 * 100)
    };
  });

  let heatStreak = 0;
  let dryStreak = 0;
  days.forEach((day, index) => {
    heatStreak = finite(day.tmaxC) && day.tmaxC >= 30 ? heatStreak + 1 : 0;
    dryStreak = finite(day.precipitationMm) && finite(day.et0Mm) && day.precipitationMm < 1 && day.et0Mm > 2
      ? dryStreak + 1
      : 0;
    const balanceWindow = days.slice(Math.max(0, index - 2), index + 1)
      .map((item) => finite(item.precipitationMm) && finite(item.et0Mm) ? item.precipitationMm - item.et0Mm : null)
      .filter(finite);
    day.heatPersistenceDays = heatStreak;
    day.dryPersistenceDays = dryStreak;
    day.waterBalance3dMm = balanceWindow.length ? round(balanceWindow.reduce((sum, value) => sum + value, 0)) : null;
  });
  return days.slice(trimContextDays);
}

export function summarizeEnsembleResponse(response, model) {
  const hourlyByDate = new Map();
  (response.hourly?.time || []).forEach((time, index) => {
    const date = time.slice(0, 10);
    if (!hourlyByDate.has(date)) hourlyByDate.set(date, []);
    hourlyByDate.get(date).push({
      temperatureMeanC: response.hourly.temperature_2m?.[index],
      temperatureSpreadC: response.hourly.temperature_2m_spread?.[index],
      precipitationMeanMm: response.hourly.precipitation?.[index],
      precipitationSpreadMm: response.hourly.precipitation_spread?.[index]
    });
  });
  return (response.daily?.time || []).map((date, index) => {
    const hours = hourlyByDate.get(date) || [];
    const peakTemperatureHour = hours
      .filter((hour) => finite(hour.temperatureMeanC))
      .sort((left, right) => right.temperatureMeanC - left.temperatureMeanC)[0];
    const precipitationSpreads = hours.map((hour) => hour.precipitationSpreadMm).filter(finite);
    const values = {
      ensembleDailyTmaxMeanC: response.daily.temperature_2m_max?.[index],
      ensemblePeakHourTemperatureSdC: peakTemperatureHour?.temperatureSpreadC,
      ensembleDailyPrecipitationMeanMm: response.daily.precipitation_sum?.[index],
      ensembleMaxHourlyPrecipitationSdMm: precipitationSpreads.length ? Math.max(...precipitationSpreads) : null
    };
    const available = Object.values(values).filter(finite).length;
    return {
      date,
      ensembleModel: model.label,
      ensembleMemberCount: model.members,
      ensembleDailyTmaxMeanC: finite(values.ensembleDailyTmaxMeanC) ? round(values.ensembleDailyTmaxMeanC) : null,
      ensemblePeakHourTemperatureSdC: finite(values.ensemblePeakHourTemperatureSdC)
        ? round(values.ensemblePeakHourTemperatureSdC, 2)
        : null,
      ensembleDailyPrecipitationMeanMm: finite(values.ensembleDailyPrecipitationMeanMm)
        ? round(values.ensembleDailyPrecipitationMeanMm)
        : null,
      ensembleMaxHourlyPrecipitationSdMm: finite(values.ensembleMaxHourlyPrecipitationSdMm)
        ? round(values.ensembleMaxHourlyPrecipitationSdMm, 2)
        : null,
      ensembleCompleteness: Math.round(available / 4 * 100)
    };
  });
}

const FORECAST_FIELDS = [
  "tmaxC", "tminC", "apparentMaxC", "precipitationMm", "precipitation1hMaxMm", "et0Mm",
  "vpdMaxKpa", "soilMoistureM3M3", "heatPersistenceDays", "dryPersistenceDays", "waterBalance3dMm"
];
const ENSEMBLE_REQUIRED = [
  "ensembleDailyTmaxMeanC", "ensemblePeakHourTemperatureSdC", "ensembleDailyPrecipitationMeanMm",
  "ensembleMaxHourlyPrecipitationSdMm", "ensembleMemberCount"
];

function missingValues(day, ensemble) {
  const fields = ensemble ? ENSEMBLE_REQUIRED : FORECAST_FIELDS;
  const completeness = ensemble ? "ensembleCompleteness" : "completeness";
  const missing = fields.filter((field) => !finite(day?.[field]));
  if (!finite(day?.[completeness]) || day[completeness] < (ensemble ? 75 : 85)) missing.push(completeness);
  return missing;
}

function forecastIssue({ id, days }, dates, ensemble = false) {
  if (!Array.isArray(days) || days.length !== DISPLAY_PAST_DAYS + FORECAST_DAYS ||
      (dates && days.map((day) => day.date).join() !== dates.join())) {
    return Object.assign(new Error(`Date window mismatch for basin ${id}`), {
      code: "DATE_WINDOW", source: "forecast", basinId: id, missingFields: ["date"]
    });
  }
  for (const day of days.slice(ensemble ? DISPLAY_PAST_DAYS : 0)) {
    const missingFields = missingValues(day, ensemble);
    if (!ensemble && day.hourlyIssues) missingFields.push(...day.hourlyIssues);
    if (!missingFields.length) continue;
    const label = ensemble ? "ICON ensemble" : "forecast";
    return Object.assign(new Error(
      `Incomplete ${label} values for basin ${id} on ${day.date}: ${missingFields.join(", ")}`
    ), { code: "MISSING_FIELDS", source: ensemble ? "ensembleSeamless" : "forecast",
      basinId: id, date: day.date, missingFields });
  }
  return null;
}

function mergeEnsembleDays(basin, d2, seamless) {
  // A complete, shifted window cannot be repaired by asking for individual fields.
  // Only runRefresh can promote this to a rollover after checking the Berlin clock.
  const anchor = basin.days[DISPLAY_PAST_DAYS].date;
  for (const [source, model, series] of [
    ["ensembleD2", ENSEMBLE_MODELS.d2, d2], ["ensembleSeamless", ENSEMBLE_MODELS.seamless, seamless]
  ]) {
    if (series.days.length === model.forecastDays && series.days[0].date !== anchor &&
        series.days.every((day, i) => Date.parse(day.date) === Date.parse(series.days[0].date) + i * 86_400_000)) {
      throw Object.assign(new Error(`Date window mismatch for ${source} in basin ${basin.id}`), {
        code: "DATE_WINDOW", source, basinId: basin.id, date: series.days[0].date, expected: anchor
      });
    }
  }
  const days = basin.days.map((day, index) => {
    if (index < DISPLAY_PAST_DAYS) return day;
    const nearTerm = d2.days.find((item) => item.date === day.date);
    const selected = !missingValues(nearTerm, true).length ? nearTerm
      : seamless.days.find((item) => item.date === day.date);
    return { ...day, ...selected };
  });
  return { ...basin, days };
}

// The provider's ISO response uses a fixed UTC offset throughout a request.
// Check every wall-clock slot before reducing to a mean or a maximum. One
// remaining hour must never imply complete coverage for an entire day.
function hourlyChecks(item, id, diagnostics) {
  const issues = new Map();
  const times = item.hourly.time;
  const dates = item.daily.time;
  const units = { temperature_2m_max: "°C", temperature_2m_min: "°C", apparent_temperature_max: "°C",
    precipitation_sum: "mm", et0_fao_evapotranspiration: "mm", precipitation: "mm",
    vapour_pressure_deficit: "kPa", ...Object.fromEntries(SOIL_FIELDS.map(key => [key, "m³/m³"])) };
  for (const [field, expected] of Object.entries(units)) {
    const table = DAILY_FIELDS.includes(field) ? item.daily_units : item.hourly_units;
    if (table?.[field] !== expected) {
      throw Object.assign(new Error("Unexpected weather unit"), { code: "WEATHER_UNIT", basinId: id, field });
    }
  }
  if (times.length !== dates.length * 24 || dates.length !== CONTEXT_PAST_DAYS + FORECAST_DAYS ||
      dates.some((date, index) => index && Date.parse(date) - Date.parse(dates[index - 1]) !== 86_400_000)) {
    throw Object.assign(new Error("Incomplete hourly vector"), { code: "INCOMPLETE_BATCH", basinId: id });
  }
  for (const [index, time] of times.entries()) {
    const date = dates[Math.floor(index / 24)];
    if (time !== date + "T" + String(index % 24).padStart(2, "0") + ":00") {
      throw Object.assign(new Error("Hourly time alignment"), { code: "INCOMPLETE_BATCH", basinId: id, date });
    }
    if (index < (CONTEXT_PAST_DAYS - DISPLAY_PAST_DAYS) * 24) continue;
    for (const field of HOURLY_FIELDS) {
      const value = item.hourly[field]?.[index];
      if (!finite(value)) {
        if (!issues.has(date)) issues.set(date, new Set());
        issues.get(date).add(field);
      } else if (SOIL_FIELDS.includes(field) && Math.abs(value - item.hourly[field][index - 1]) >= 0.1 &&
          finite(item.hourly[field][index - 1])) {
        // Model seams can produce a jump. Record the original pair for
        // diagnosis, without classifying it as a physical impossibility.
        diagnostics({ type: "soil-jump", source: "forecast", basinId: id, time, field,
          previous: item.hourly[field][index - 1], value });
      }
    }
  }
  return issues;
}

export async function fetchWeatherBatch(batch, client, batchNumber, batchCount, dates) {
  const details = { batchNumber, batchCount, locationCount: batch.length };
  client.onDiagnostic({ type: "batch", ...details, firstBasinId: batch[0].id, lastBasinId: batch.at(-1).id });

  async function load(locations, source, model, repair = false) {
    const url = model ? buildEnsembleUrl(locations, model) : buildForecastUrl(locations);
    return client.request(url, {
      source, ...details, locationCount: locations.length, repair, attempts: repair ? 2 : 5,
      decode: async (response) => {
        const payload = await response.json();
        const results = Array.isArray(payload) ? payload : [payload];
        // An incomplete vector cannot be safely matched to individual basin IDs.
        if (results.length !== locations.length || results.some((item) => !item ||
            !Array.isArray(item.daily?.time) || !Array.isArray(item.hourly?.time) ||
            (!model && (!finite(item.latitude) || !finite(item.longitude))))) {
          throw Object.assign(new Error("Incomplete location vector"), { code: "INCOMPLETE_BATCH" });
        }
        return results.map((item, index) => {
          const id = locations[index].id;
          if (item.location_id != null && item.location_id !== index) {
            throw Object.assign(new Error("Location order mismatch"), { code: "INCOMPLETE_BATCH", basinId: id });
          }
          if (model) {
            const days = summarizeEnsembleResponse(item, model);
            for (const [i, day] of days.entries()) {
              const start = i * 24;
              let complete = 0;
              for (let hour = 0; hour < 24; hour++) {
                const index = start + hour;
                if (item.hourly.time[index] === day.date + "T" + String(hour).padStart(2, "0") + ":00" &&
                    ENSEMBLE_FIELDS.every(field => finite(item.hourly[field]?.[index]))) complete++;
              }
              // A daily spread from just a handful of hours must not satisfy
              // the existing ensemble coverage rule. D2 can fall back to EPS.
              day.ensembleCompleteness = Math.min(day.ensembleCompleteness, complete / 24 * 100);
            }
            return { id, days };
          }
          const issues = hourlyChecks(item, id, client.onDiagnostic);
          const days = summarizeForecastResponse(item, { trimContextDays: CONTEXT_PAST_DAYS - DISPLAY_PAST_DAYS });
          for (const day of days) if (issues.has(day.date)) day.hourlyIssues = [...issues.get(day.date)];
          return {
            id, latitude: round(item.latitude, 4), longitude: round(item.longitude, 4),
            elevationM: finite(item.elevation) ? round(item.elevation, 0) : null,
            days
          };
        });
      }
    });
  }

  // Settle all three requests before reporting a failure, so an abandoned branch
  // cannot keep making requests or update diagnostics after the report is saved.
  const results = await Promise.allSettled([
    load(batch, "forecast"), load(batch, "ensembleD2", ENSEMBLE_MODELS.d2),
    load(batch, "ensembleSeamless", ENSEMBLE_MODELS.seamless)
  ]);
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
  const [forecast, d2, seamless] = results.map((result) => result.value);
  dates ??= forecast.find((item) => item.days.length === DISPLAY_PAST_DAYS + FORECAST_DAYS)
    ?.days.map((day) => day.date);
  const merged = (index) => mergeEnsembleDays(forecast[index], d2[index], seamless[index]);

  // A single incomplete basin gets one narrow repair pass, never a full refresh.
  // Never reuse a previous publication or replace missing observations with zero.
  for (const ensemble of [false, true]) {
    const issueAt = (index) => forecastIssue(ensemble ? merged(index) : forecast[index], dates, ensemble);
    const indices = [];
    for (let index = 0; index < batch.length; index++) {
      const issue = issueAt(index);
      if (!issue) continue;
      indices.push(index);
      client.onDiagnostic({ type: "repair", ...details, ...issue });
    }
    if (!indices.length) continue;
    const destination = ensemble ? seamless : forecast;
    await client.pause(REQUEST_DELAY_MS);
    const repaired = await load(indices.map((index) => batch[index]),
      ensemble ? "ensembleSeamless" : "forecast", ensemble ? ENSEMBLE_MODELS.seamless : null, true);
    for (const [offset, index] of indices.entries()) {
      destination[index] = repaired[offset];
      const issue = issueAt(index);
      if (issue) throw Object.assign(issue, details);
    }
  }
  return batch.map((_, index) => merged(index));
}

export function parseDwdWarnings(text) {
  const start = text.indexOf("(");
  const end = text.lastIndexOf(")");
  if (start < 0 || end <= start) throw new Error("Unexpected DWD warning payload");
  const payload = JSON.parse(text.slice(start + 1, end));
  const states = {};
  Object.entries(payload.warnings || {}).flatMap(([regionId, warnings]) =>
    warnings.map((warning) => ({ ...warning, regionId: String(regionId) }))).forEach((warning) => {
    const stateId = STATE_IDS[warning.stateShort];
    if (!stateId) return;
    if (!states[stateId]) {
      states[stateId] = { warningCount: 0, maxLevel: 0, heatWarningCount: 0, rainWarningCount: 0, warnings: [] };
    }
    const target = states[stateId];
    const warningText = `${warning.event || ""} ${warning.headline || ""}`;
    const isHeat = /HITZE/i.test(warningText);
    const isRain = /STARKREGEN|DAUERREGEN|ERGIEBIGER REGEN|NIEDERSCHLAG/i.test(warningText);
    target.warningCount += 1;
    target.maxLevel = Math.max(target.maxLevel, Number(warning.level) || 0);
    if (isHeat) target.heatWarningCount += 1;
    if (isRain) target.rainWarningCount += 1;
    target.warnings.push({
      regionId: warning.regionId,
      warnCellId: String(warning.warnCellId || warning.regionId),
      regionName: warning.regionName,
      event: warning.event,
      headline: warning.headline,
      level: Number(warning.level) || 0,
      start: new Date(warning.start).toISOString(),
      end: new Date(warning.end).toISOString(),
      isHeat,
      isRain
    });
  });
  Object.values(states).forEach((state) => {
    state.warnings.sort((left, right) => right.level - left.level || left.start.localeCompare(right.start));
  });
  return {
    status: "available",
    issuedAt: new Date(payload.time).toISOString(),
    totalWarnings: Object.values(states).reduce((sum, item) => sum + item.warningCount, 0),
    states,
    sourceUrl: DWD_WARNINGS_URL,
    copyright: payload.copyright || "Deutscher Wetterdienst"
  };
}

function ageHours(generatedAt, validAt) {
  return (Date.parse(generatedAt) - Date.parse(validAt)) / 3_600_000;
}

export function sourceFreshnessAt(dataset) {
  return Object.fromEntries(Object.entries(requiredSourceRecords(dataset)).map(([source, { validAt, status }]) => {
    const sourceAgeHours = ageHours(dataset.generatedAt, validAt);
    return [source, {
      validAt,
      ageHoursAtGeneration: finite(sourceAgeHours) ? round(sourceAgeHours, 1) : null,
      maximumAgeHours: SOURCE_FRESHNESS_LIMIT_HOURS[source],
      current: status === "available" && finite(sourceAgeHours) && sourceAgeHours >= -2 &&
        sourceAgeHours <= SOURCE_FRESHNESS_LIMIT_HOURS[source]
    }];
  }));
}

const REQUIRED_CONTEXT = {
  ufzTopsoilSmi: "ufz",
  radolanPrecipitation24hMm: "radolan",
  dwdLatestTemperatureC: "dwdTemperature"
};

function assertObservedContext(id, context) {
  const missingFields = Object.keys(REQUIRED_CONTEXT).filter((field) => !finite(context?.[field]));
  if (!missingFields.length) return;
  const source = REQUIRED_CONTEXT[missingFields[0]];
  const code = source !== "dwdTemperature" && context?.[missingFields[0]] === null
    ? "NO_VALID_GRID_CELL" : "MISSING_FIELDS";
  throw Object.assign(new Error(
    `Observed context is incomplete for basin ${id}: ${missingFields.join(", ")}`
  ), { code, source, basinId: id, missingFields });
}

function assertFresh(freshness) {
  for (const [source, status] of Object.entries(freshness)) {
    if (status.current) continue;
    throw Object.assign(new Error(
      `${source} source time ${status.validAt} is outside the ${status.maximumAgeHours}-hour freshness policy`
    ), { code: "SOURCE_CLOCK", source, validAt: status.validAt });
  }
}

const COVERAGE_FIELDS = {
  radolan: ["radolanPrecipitation24hMm"],
  ufz: ["ufzTopsoilSmi", "ufzTotalSmi", "ufzPlantAvailableWaterPct"],
  dwdSoil: ["dwdNfkDominantPct", "dwdNfkGrassPct", "dwdNfkMaizePct", "dwdNfkWinterWheatPct"],
  dwdTemperature: ["dwdLatestTemperatureC", "dwdStationDistanceKm"]
};

function assertCoverage(contexts) {
  for (const [id, context] of contexts) assertObservedContext(id, context);
  for (const [source, fields] of Object.entries(COVERAGE_FIELDS)) {
    let count = 0;
    for (const context of contexts.values()) {
      if (fields.every((field) => finite(context[field]))) count++;
    }
    if (count / contexts.size < 0.9) {
      throw Object.assign(new Error(`${source} covers only ${count} of ${contexts.size} basins`),
        { code: "LOW_COVERAGE", source, count, expectedBasinCount: contexts.size });
    }
  }
}

export function validateLiveDataset(dataset, expectedBasinCount = 614) {
  if (dataset.schema !== "heatlens-live/v3") throw new Error("Unexpected live-data schema");
  const dates = dataset.forecast?.dates;
  if (!Array.isArray(dates) || dates.length !== DISPLAY_PAST_DAYS + FORECAST_DAYS) {
    throw new Error("Unexpected forecast date window");
  }
  if (!Array.isArray(dataset.basins) || dataset.basins.length !== expectedBasinCount) {
    throw new Error(`Expected ${expectedBasinCount} basins`);
  }
  const contexts = new Map();
  for (const basin of dataset.basins) {
    if (contexts.has(basin.id)) throw new Error(`Duplicate basin ${basin.id}`);
    contexts.set(basin.id, basin.context);
    const issue = forecastIssue(basin, dates) || forecastIssue(basin, dates, true);
    if (issue) throw issue;
  }
  assertCoverage(contexts);
  const freshness = sourceFreshnessAt(dataset);
  assertFresh(freshness);
  dataset.sourceFreshness = {
    policyVersion: SOURCE_POLICY_VERSION,
    sources: freshness
  };
  return dataset;
}

async function fetchDwdWarnings(client) {
  try {
    return await client.request(DWD_WARNINGS_URL, { source: "warnings", attempts: 2,
      decode: async (response) => parseDwdWarnings(await response.text()) });
  } catch (error) {
    return {
      status: "unavailable",
      issuedAt: null,
      totalWarnings: null,
      states: {},
      sourceUrl: DWD_WARNINGS_URL,
      error: error.message
    };
  }
}

const UFZ_DATE_FORMATTER = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit"
});

function ufzAnalysisDate(timestamp) {
  const parts = Object.fromEntries(UFZ_DATE_FORMATTER.formatToParts(new Date(timestamp))
    .map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function datedUfzValues(values, componentDates, date) {
  // Forecast days use Berlin time; a late UTC observation can belong to the
  // following analysis day and must not appear in an earlier historical view.
  const useTopsoil = date >= ufzAnalysisDate(componentDates.topsoil);
  const useTotal = date >= ufzAnalysisDate(componentDates.total);
  const usePlantAvailable = date >= ufzAnalysisDate(componentDates.plantAvailable);
  return {
    ufzTopsoilSmi: useTopsoil ? values.ufzTopsoilSmi : null,
    ufzTotalSmi: useTotal ? values.ufzTotalSmi : null,
    ufzPlantAvailableWaterPct: usePlantAvailable ? values.ufzPlantAvailableWaterPct : null,
    ufzCellDistanceKm: useTopsoil || useTotal || usePlantAvailable ? values.ufzCellDistanceKm : null
  };
}

function gridSource(url) {
  const component = Object.keys(GRID_SOURCE_URLS).find((key) => GRID_SOURCE_URLS[key] === String(url)) ||
    new URL(url).searchParams.get("coverageId");
  return { component, source: component?.startsWith("ufz") ? "ufz" : component === "radolan" ? "radolan" : "dwdSoil" };
}

// Read the entire file inside the retry boundary. The adapters use these two
// readers and can consume the same buffer without a second copy of large grids.
async function readFileResponse(response) {
  const bytes = await response.arrayBuffer();
  return { arrayBuffer: () => bytes, text: () => new TextDecoder().decode(bytes) };
}

export async function buildLiveDataset({ onSource = () => {}, onDiagnostic = () => {},
  client = createRefreshClient({ onDiagnostic }),
  loadGrids = fetchGridContexts, loadStations = fetchDwdTemperatureContext } = {}) {
  if (!Number.isInteger(BATCH_SIZE) || BATCH_SIZE <= 0 || !finite(REQUEST_DELAY_MS) || REQUEST_DELAY_MS < 0) {
    throw new Error("Invalid forecast batch size or request delay");
  }
  const collection = JSON.parse(await readFile(BASIN_PATH, "utf8"));
  const basinLocations = collection.features.map((feature) => {
    const [longitude, latitude] = geometryCentroid(feature.geometry);
    return { id: String(feature.properties.HYBAS_ID), latitude, longitude };
  });
  const batches = [];
  for (let index = 0; index < basinLocations.length; index += BATCH_SIZE) {
    batches.push(basinLocations.slice(index, index + BATCH_SIZE));
  }
  const recordSource = (name, value, validAt) => {
    onSource(name, { status: value.status, validAt,
      maximumAgeHours: SOURCE_FRESHNESS_LIMIT_HOURS[name] ?? 8 });
    return value;
  };
  const tagged = (name, promise) => promise.catch((error) => {
    error.source ||= name;
    onSource(error.source, { status: "unavailable", validAt: null,
      maximumAgeHours: SOURCE_FRESHNESS_LIMIT_HOURS[error.source] ?? null });
    throw error;
  });
  // Verify independent source context before spending the forecast API quota.
  const contextResults = await Promise.allSettled([
    tagged("grids", loadGrids(basinLocations, (url) =>
      client.request(url, { ...gridSource(url), decode: readFileResponse }), client).then((grids) => {
      recordSource("ufz", grids.ufz, grids.ufz.validAt);
      recordSource("dwdSoil", grids.dwdSoil, grids.dwdSoil.validAt);
      recordSource("radolan", grids.radolan, grids.radolan.periodEnd);
      return grids;
    })),
    tagged("dwdTemperature", loadStations(basinLocations, (url, attempts) =>
      client.request(url, { source: "dwdTemperature", attempts, decode: readFileResponse,
        component: new URL(url).pathname.split("/").at(-1) || "poiIndex" }))
      .then((value) => recordSource("dwdTemperature", value, value.observedAt))),
    fetchDwdWarnings(client).then((value) => recordSource("warnings", value, value.issuedAt))
  ]);
  const failedContext = contextResults.find(result => result.status === "rejected");
  if (failedContext) throw failedContext.reason;
  const [gridContexts, temperatureContext, warnings] = contextResults.map(result => result.value);
  const contextFreshness = sourceFreshnessAt({
    generatedAt: new Date().toISOString(),
    observations: { radolan: gridContexts.radolan, dwdTemperature: temperatureContext },
    soilMoisture: { ufz: gridContexts.ufz, dwd: gridContexts.dwdSoil }
  });
  const contexts = new Map(basinLocations.map(({ id }) => [id, {
    ...gridContexts.ufz.basins.get(id), ...gridContexts.dwdSoil.basins.get(id),
    ...gridContexts.radolan.basins.get(id), ...temperatureContext.basins.get(id)
  }]));
  const watched = contexts.get(WATCH_BASIN);
  if (watched) {
    client.onDiagnostic({ type: "context", basinId: WATCH_BASIN,
      ufzTopsoilSmi: watched.ufzTopsoilSmi ?? null, ufzCellDistanceKm: watched.ufzCellDistanceKm ?? null,
      radolanPrecipitation24hMm: watched.radolanPrecipitation24hMm ?? null,
      stationId: watched.dwdStationId ?? null, observedAt: watched.dwdObservedAt ?? null,
      dwdLatestTemperatureC: watched.dwdLatestTemperatureC ?? null });
  }
  assertFresh(contextFreshness);
  assertCoverage(contexts);
  const basins = [];
  let dates;
  for (let index = 0; index < batches.length; index += 1) {
    const batch = await fetchWeatherBatch(batches[index], client, index + 1, batches.length, dates);
    dates ??= batch[0].days.map((day) => day.date);
    basins.push(...batch);
    client.onDiagnostic({ type: "batch-complete", batchNumber: index + 1, batchCount: batches.length });
    if (index < batches.length - 1) await client.pause(REQUEST_DELAY_MS);
  }
  const dwdSoilValidDate = gridContexts.dwdSoil.validAt.slice(0, 10);
  if (basins.length !== basinLocations.length || !dates?.length) throw new Error("Incomplete forecast dataset");
  const contextualBasins = basins.map((basin) => {
    const ufz = gridContexts.ufz.basins.get(basin.id) || {};
    const dwdSoil = gridContexts.dwdSoil.basins.get(basin.id) || {};
    const radolan = gridContexts.radolan.basins.get(basin.id) || {};
    const temperature = temperatureContext.basins.get(basin.id) || {};
    return {
      ...basin,
      context: contexts.get(basin.id),
      days: basin.days.map((day) => {
        const useDwdSoilBaseline = day.date >= dwdSoilValidDate;
        const useLatestObservations = day.date >= temperature.dwdCurrentDayDate;
        const observedTmaxC = day.date === temperature.dwdPreviousDayDate
          ? temperature.dwdPreviousDayMaxC
          : day.date === temperature.dwdCurrentDayDate
            ? temperature.dwdCurrentDayMaxSoFarC
            : null;
        const datedDwdSoil = Object.fromEntries(
          Object.entries(dwdSoil)
            .filter(([key]) => key.startsWith("dwdNfk"))
            .map(([key, value]) => [key, useDwdSoilBaseline ? value : null])
        );
        return {
          ...day,
          ...datedUfzValues(ufz, gridContexts.ufz.componentDates, day.date),
          ...datedDwdSoil,
          dwdSoilCellDistanceKm: useDwdSoilBaseline ? dwdSoil.dwdSoilCellDistanceKm : null,
          radolanPrecipitation24hMm: useLatestObservations ? radolan.radolanPrecipitation24hMm : null,
          dwdLatestTemperatureC: useLatestObservations ? temperature.dwdLatestTemperatureC : null,
          ensembleModel: day.ensembleModel ?? null,
          ensembleMemberCount: day.ensembleMemberCount ?? null,
          ensembleDailyTmaxMeanC: day.ensembleDailyTmaxMeanC ?? null,
          ensemblePeakHourTemperatureSdC: day.ensemblePeakHourTemperatureSdC ?? null,
          ensembleDailyPrecipitationMeanMm: day.ensembleDailyPrecipitationMeanMm ?? null,
          ensembleMaxHourlyPrecipitationSdMm: day.ensembleMaxHourlyPrecipitationSdMm ?? null,
          ensembleCompleteness: day.ensembleCompleteness ?? null,
          dwdObservedTmaxC: observedTmaxC,
          dwdObservationKind: day.date === temperature.dwdPreviousDayDate
            ? "complete-day"
            : day.date === temperature.dwdCurrentDayDate ? "day-so-far" : null
        };
      })
    };
  });
  client.checkTime();
  return validateLiveDataset({
    schema: "heatlens-live/v3",
    generatedAt: new Date().toISOString(),
    forecast: {
      provider: "Open-Meteo DWD ICON and Ensemble APIs",
      sourceModel: "DWD ICON seamless + ICON-D2/EU/Global EPS",
      sourceUrl: "https://open-meteo.com/en/docs/dwd-api",
      ensembleSourceUrl: "https://open-meteo.com/en/docs/ensemble-mean-api",
      timezone: "Europe/Berlin",
      dates,
      basinCount: contextualBasins.length,
      pastDays: DISPLAY_PAST_DAYS,
      contextPastDays: CONTEXT_PAST_DAYS,
      forecastDays: FORECAST_DAYS,
      variables: {
        temperature: "2 m daily maximum/minimum (degC)",
        apparentTemperature: "daily maximum (degC)",
        vapourPressureDeficit: "hourly maximum (kPa)",
        soilMoisture: "3-81 cm depth-weighted daily model mean (m3/m3)",
        precipitation: "daily sum and hourly maximum (mm)",
        referenceEvapotranspiration: "FAO ET0 daily sum (mm)",
        ensemble: "ICON-D2-EPS near term, then ICON-EU-EPS / ICON-EPS seamless; daily ensemble means plus hourly member standard deviations"
      }
    },
    observations: {
      radolan: {
        status: gridContexts.radolan.status,
        periodStart: gridContexts.radolan.periodStart,
        periodEnd: gridContexts.radolan.periodEnd,
        resolutionKm: gridContexts.radolan.resolutionKm,
        sourceUrl: GRID_SOURCE_URLS.radolan,
        variable: "gauge-adjusted rolling 24-hour precipitation (mm)"
      },
      dwdTemperature: {
        status: temperatureContext.status,
        observedAt: temperatureContext.observedAt,
        stationCount: temperatureContext.stationCount,
        requestedStationCount: temperatureContext.requestedStationCount,
        sourceUrl: DWD_STATION_URLS.poiIndex,
        variable: "2 m air temperature and previous-day maximum"
      }
    },
    soilMoisture: {
      ufz: {
        status: gridContexts.ufz.status,
        validAt: gridContexts.ufz.validAt,
        resolutionKm: gridContexts.ufz.resolutionKm,
        version: gridContexts.ufz.version,
        grid: gridContexts.ufz.grid,
        spacingDegrees: gridContexts.ufz.spacingDegrees,
        componentDates: gridContexts.ufz.componentDates,
        smiAveragingDays: gridContexts.ufz.smiAveragingDays,
        percentileReferencePeriod: gridContexts.ufz.percentileReferencePeriod,
        maximumSamplingDistanceKm: gridContexts.ufz.maximumSamplingDistanceKm,
        sourceUrl: "https://www.ufz.de/index.php?de=37937",
        sourceFiles: { topsoil: GRID_SOURCE_URLS.ufzTopsoil, total: GRID_SOURCE_URLS.ufzTotal,
          plantAvailable: GRID_SOURCE_URLS.ufzPlantAvailable },
        variables: "14-day-mean topsoil and total-soil SMI percentiles; daily 0-25 cm plant-available water (%)"
      },
      dwd: {
        status: gridContexts.dwdSoil.status,
        validAt: gridContexts.dwdSoil.validAt,
        rootZoneDepthsCm: gridContexts.dwdSoil.rootZoneDepthsCm,
        resolutionKm: gridContexts.dwdSoil.resolutionKm,
        sourceUrl: "https://www.dwd.de/bodenfeuchteviewer",
        wcsUrl: GRID_SOURCE_URLS.dwdSoilWcs,
        variables: "AMBAV 2.0 soil moisture as percent of plant-available field capacity for local BUEK1000 soil and four land-use/crop profiles, averaged to 30/60/90 cm",
        percentileReferencePeriod: "1991-2020",
        percentileReferenceOnly: true
      }
    },
    warnings,
    basins: contextualBasins
  });
}

export async function runRefresh({ buildDataset = buildLiveDataset, outputPath = OUTPUT_PATH,
  reportPath = REPORT_PATH, now = () => new Date(), log = () => {} } = {}) {
  const report = { schema: "heatlens-refresh-status/v1", startedAt: now().toISOString(),
    finishedAt: null, status: "running", generatedAt: null, forecastDates: [], sources: {},
    runId: process.env.GITHUB_RUN_ID, runAttempt: process.env.GITHUB_RUN_ATTEMPT,
    targetDate: berlinDate(now()), acquisition: {}, diagnostics: [], error: null };
  await mkdir(dirname(reportPath), { recursive: true });
  // Synchronous, small, atomic checkpoints also survive a runner cancellation
  // in the middle of native grid processing. Never log the full request URL.
  function checkpoint() {
    report.updatedAt = now().toISOString();
    writeFileSync(reportPath + ".tmp", JSON.stringify(report, null, 2) + "\n");
    renameSync(reportPath + ".tmp", reportPath);
    log(JSON.stringify({ at: report.updatedAt, status: report.status, last: report.lastEvent }));
  }
  checkpoint();
  const heartbeat = setInterval(checkpoint, 30_000);
  heartbeat.unref();
  try {
    const dataset = await buildDataset({
      onSource: (source, status) => {
        report.sources[source] = status;
        report.lastEvent = { type: "source", source, ...status };
        checkpoint();
      },
      onDiagnostic: (event) => {
        if (event.type === "soil-jump") {
          report.soilJumpCount = (report.soilJumpCount ?? 0) + 1;
          if (report.soilJumpCount > 25) return;
        }
        report.lastEvent = { at: now().toISOString(), ...event };
        if (event.type === "request") {
          const stats = report.acquisition[event.source] ??= { requests: 0, locations: 0, retries: 0, rateLimits: 0 };
          stats.requests++;
          stats.locations += event.locationCount ?? 0;
          if (event.attempt > 1 || event.repair) stats.retries++;
          if (event.source !== "dwdTemperature") checkpoint();
          return;
        }
        if (event.type === "received" && event.source === "dwdTemperature") return;
        if (event.status === 429 && report.acquisition[event.source]) report.acquisition[event.source].rateLimits++;
        if (report.diagnostics.length < 500) report.diagnostics.push(report.lastEvent);
        if (!["repair", "soil-jump"].includes(event.type)) checkpoint();
      }
    });
    report.generatedAt = dataset.generatedAt;
    report.forecastDates = dataset.forecast.dates;
    if (crossedMidnight(Date.parse(report.startedAt), now().getTime())) {
      throw Object.assign(new Error("Collection crossed Berlin midnight"), { code: "BERLIN_ROLLOVER" });
    }
    // The saved-snapshot CLI imports this module for validateLiveDataset.
    // Load the refresh-only publication check after acquisition, outside that import chain.
    const { validateCandidate } = await import("./validate-candidate.mjs");
    await validateCandidate(dataset, { now: now().getTime(),
      reportPath: resolve(dirname(reportPath), "candidate-quality.json") });
    // The published snapshot is replaced only after every required validation succeeds.
    await mkdir(dirname(outputPath), { recursive: true });
    const temporaryPath = `${outputPath}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify(dataset)}\n`, "utf8");
    await rename(temporaryPath, outputPath);
    report.status = "success";
    return dataset;
  } catch (error) {
    if (["DATE_WINDOW", "BERLIN_ROLLOVER"].includes(error.code) &&
        crossedMidnight(Date.parse(report.startedAt), now().getTime())) {
      error.code = "BERLIN_ROLLOVER";
      error.startedAt = report.startedAt;
    }
    report.status = "failed";
    report.error = { ...error, message: error.message, source: error.source || null };
    throw error;
  } finally {
    clearInterval(heartbeat);
    report.finishedAt = now().toISOString();
    for (const source of Object.values(report.sources)) {
      const age = (Date.parse(report.finishedAt) - Date.parse(source.validAt)) / 3_600_000;
      source.ageHours = finite(age) ? round(age, 1) : null;
      if (source.status === "available" && (!finite(age) || age < -2 || age > source.maximumAgeHours)) {
        source.status = "stale";
      }
    }
    checkpoint();
  }
}

async function main() {
  const dataset = await runRefresh({ log: console.log });
  console.log(`Wrote ${dataset.basins.length} basins x ${dataset.forecast.dates.length} days; generated ${dataset.generatedAt}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(async (error) => {
    if (error.code === "BERLIN_ROLLOVER" && await requestRecovery(Date.parse(error.startedAt), Date.now())) return;
    console.error(error.message);
    process.exitCode = 1;
  });
}
