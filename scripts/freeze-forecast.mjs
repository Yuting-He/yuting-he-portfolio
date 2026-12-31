import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual as same, parseArgs } from "node:util";
import { nextBerlinMidnight } from "../heatwave-freshness.js";
import { runtimeSourceFreshness } from "../heatwave-state.js";
import { inspectCandidate } from "./validate-candidate.mjs";
import { PUBLISHED_SNAPSHOT_URL } from "./reuse-published-data.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SITE = new URL("../../", PUBLISHED_SNAPSHOT_URL).href;
const iso = time => new Date(time).toISOString();
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const instant = text => typeof text === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(text)
  && Number.isFinite(Date.parse(text)) && iso(Date.parse(text)) === text ? Date.parse(text) : NaN;

export function berlinCutoff(day) {
  const noon = Date.parse(day + "T12:00:00Z");
  if (!Number.isFinite(noon) || iso(noon).slice(0, 10) !== day) throw new Error("Expected a valid Berlin day YYYY-MM-DD");
  // Berlin's clock changes in the morning. The last six hours always start at 18:00.
  return nextBerlinMidnight(noon) - 6 * 3_600_000;
}

async function readArchive(dir) {
  const names = ["build-info", "manifest", "forecast", "live-site-verification"];
  return Promise.all(names.map(async name => JSON.parse(await readFile(join(dir, name + ".json"), "utf8"))));
}

function checkRelease([info, manifest, data, receipt], cutoff, reasons) {
  const { generatedAt, forecast } = data;
  const { snapshotId, modelVersion, commit, builtAt } = info;
  const forecastSha256 = digest(data);
  const states = Object.keys(manifest.states ?? {}).sort();
  if (info.schema !== "heatlens-site-build/v1" || manifest.schema !== "heatlens-manifest/v1" ||
      receipt.schema !== "heatlens-live-verification/v1" || receipt.status !== "success" || receipt.baseUrl !== SITE ||
      !["saved", "live"].includes(info.publicationMode) || info.publicationMode !== receipt.publicationMode ||
      receipt.overviewIntegrityVerified !== true || receipt.regionalIntegrityVerified !== true ||
      !Array.isArray(receipt.verifiedStates) || !same(states, [...receipt.verifiedStates].sort()) ||
      !same(states, [..."123456789ABCDEFG"].map(suffix => "DE" + suffix))) reasons.push("UNVERIFIED_RELEASE");
  if (!/^[\da-f]{40}$/.test(commit) || commit !== receipt.commit || commit !== receipt.expectedCommit ||
      (receipt.expectedSnapshotId != null && snapshotId !== receipt.expectedSnapshotId) ||
      !/^\d{14}-[a-f0-9]{12}$/.test(snapshotId) || snapshotId !== manifest.snapshotId || snapshotId !== receipt.snapshotId ||
      !modelVersion || modelVersion !== manifest.modelVersion || forecastSha256 !== receipt.forecastSha256 ||
      generatedAt !== info.snapshotGeneratedAt || generatedAt !== manifest.generatedAt || generatedAt !== receipt.generatedAt ||
      !same(forecast.dates, manifest.forecastDates) || !same(forecast.dates, receipt.forecastDates) ||
      manifest.basinCount !== data.basins.length || receipt.basinCount !== data.basins.length) reasons.push("RELEASE_MISMATCH");
  if (!(instant(generatedAt) <= instant(builtAt) && instant(builtAt) <= instant(receipt.checkedAt) &&
      instant(receipt.checkedAt) <= instant(receipt.finishedAt))) reasons.push("INVALID_RELEASE_CLOCKS");
  if (!(instant(receipt.finishedAt) <= cutoff)) reasons.push("NOT_VERIFIED_BY_CUTOFF");
  if (!forecast.provider || !forecast.sourceModel) reasons.push("MISSING_FORECAST_SOURCE");
  return { snapshotId, modelVersion, commit, generatedAt, builtAt, verifiedAt: receipt.finishedAt,
    forecastSha256, publicationMode: info.publicationMode, provider: forecast.provider,
    sourceModel: forecast.sourceModel, upstreamRunAt: null };
}

// Use the original local monitor log. A prior verification proves a build
// existed, but alone cannot establish that Pages served it at the decision.
async function cutoffProbe(path, report, cutoff) {
  const log = await readFile(path, "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return "";
  });
  const samples = log.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)).filter(sample => {
    const start = instant(sample.startedAt), end = instant(sample.checkedAt);
    return cutoff <= start && start <= end && end < cutoff + 60_000 && end <= instant(report.processedAt);
  });
  if (!samples.length) return "NO_CUTOFF_PROBE";
  const { release, day, sources } = report;
  const times = Object.fromEntries(Object.entries(sources).map(([key, source]) => [key, source.validAt]));
  for (const sample of samples) {
    if (sample.ok !== true) return "FAILED_CUTOFF_PROBE";
    if (sample.stateId !== "DE3" || sample.audience !== "residents" ||
        ["snapshotId", "modelVersion", "commit", "builtAt", "generatedAt"].some(key => sample[key] !== release[key]) ||
        sample.today !== day || sample.anchor !== day || sample.dateChanged !== false ||
        !same(sample.staleSources, []) || !same(sample.sourceTimes, times)) return "PROBE_MISMATCH";
  }
  report.probe = samples.sort((a, b) => instant(a.checkedAt) - instant(b.checkedAt))[0];
  return null;
}

function freezeRows(data, report) {
  const isolated = new Map(report.quarantine.map(item => [item.basinId + "/" + item.date, item.code]));
  const rows = [];
  for (const { id, latitude, longitude, elevationM, context, days } of data.basins) {
    const missing = [];
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90) missing.push("INVALID_LATITUDE");
    if (!Number.isFinite(longitude) || Math.abs(longitude) > 180) missing.push("INVALID_LONGITUDE");
    if (!Number.isFinite(elevationM)) missing.push("MISSING_ELEVATION");
    if (!context.dwdStationId) missing.push("MISSING_INPUT_STATION");
    for (let leadDays = 1; leadDays <= 6; leadDays++) {
      const { date, tmaxC } = days[2 + leadDays];
      const quarantine = isolated.get(id + "/" + date);
      const exclusions = quarantine ? [...missing, quarantine] : missing;
      rows.push({ cutoffAt: report.cutoffAt, frozenAt: report.frozenAt, snapshotId: report.release.snapshotId,
        id: String(id), targetDate: date, leadDays, latitude: latitude ?? null, longitude: longitude ?? null,
        elevationM: elevationM ?? null, inputStationId: context.dwdStationId ?? null, tmaxC, exclusions,
        eligibleForMatching: report.mode === "observed" && !exclusions.length });
    }
  }
  return rows;
}

export async function freezeForecast({ archive, day, root = ROOT, replay = false,
  probes = resolve(root, "artifacts/monitor/observations.jsonl") }) {
  const cutoff = berlinCutoff(day);
  if (!archive || typeof replay !== "boolean") throw new Error("Specify --archive and --day, optionally --probes or --replay");
  const mode = replay ? "replay" : "observed";
  const reasons = [];
  const report = { schema: "heatlens-forecast-freeze/v1", mode, day, cutoffAt: iso(cutoff),
    processedAt: iso(Date.now()), frozenAt: null, status: "rejected", reasons, rows: [] };
  try {
    const files = await readArchive(archive);
    const [, manifest, data, receipt] = files;
    report.release = checkRelease(files, cutoff, reasons);
    if (data.forecast.dates[2] !== day) reasons.push("WRONG_FORECAST_DAY");
    const quality = await inspectCandidate(data, { now: cutoff });
    report.quarantine = quality.quarantine;
    if (!same(quality.quarantine, manifest.quarantine) || !same(quality.quarantine, receipt.quarantine)) {
      reasons.push("QUARANTINE_MISMATCH");
    }
    if (quality.status !== "ready") {
      reasons.push("INVALID_FORECAST");
      report.issues = quality.issues;
    }
    const { sources, staleSources } = runtimeSourceFreshness(data.sourceFreshness, cutoff);
    report.sources = sources;
    if (staleSources.length) reasons.push(...staleSources.map(key => "STALE_SOURCE_" + key));
    if (!replay) {
      const problem = await cutoffProbe(probes, report, cutoff);
      if (problem) reasons.push(problem);
    }
    if (!reasons.length) {
      report.frozenAt = report.probe?.checkedAt ?? null;
      report.rows = freezeRows(data, report);
      report.status = replay ? "pipeline-test-only" : "frozen";
    }
  } catch (error) {
    reasons.push("INVALID_INPUT");
    report.error = error.message;
  }
  const excluded = report.rows.filter(row => row.exclusions.length).length;
  report.counts = { planned: 614 * 6, captured: report.rows.length, excluded,
    eligibleForMatching: report.rows.filter(row => row.eligibleForMatching).length };
  const failed = report.status === "rejected";
  const directory = resolve(root, "artifacts/forecast-freeze", failed ? "rejected" : mode);
  await mkdir(directory, { recursive: true });
  const file = join(directory, day + (failed ? "-" + randomUUID() : "") + ".json");
  // One self-contained document per cutoff. A second process must never
  // replace an existing freeze, even when it offers a different release.
  await writeFile(file, JSON.stringify(report) + "\n", { flag: "wx" });
  return { file, report };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values } = parseArgs({ options: { archive: { type: "string" }, day: { type: "string" },
      probes: { type: "string" }, replay: { type: "boolean" } } });
    const { file, report } = await freezeForecast(values);
    console.log(report.status, report.counts, report.reasons, file);
    if (report.status === "rejected") process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
