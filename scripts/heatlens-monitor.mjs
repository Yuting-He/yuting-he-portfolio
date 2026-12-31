import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHeatlensDataClient } from "../heatwave-data.js";
import { berlinDate, nextBerlinMidnight, sourcePolicyIssues } from "../heatwave-freshness.js";
import { freshnessStatus, MODEL_VERSION } from "../heatwave-model.js";
import { runtimeSourceFreshness } from "../heatwave-state.js";
import { warningFeedFreshness } from "../heatwave-warnings.js";

const BASE = "https://yuting-he.github.io/yuting-he-portfolio/";
const DIRECTORY = fileURLToPath(new URL("../artifacts/monitor/", import.meta.url));
const LOG = resolve(DIRECTORY, "observations.jsonl");
const TARGET = { stateId: "DE3", audience: "residents" };
const MINUTE = 60_000;
const INTERVAL = 15 * MINUTE;
export const WINDOW = 14 * 24 * 60 * MINUTE;
const iso = ms => new Date(ms).toISOString();
const ratio = (count, total) => total ? count / total : null;

// Older logs already recorded the effective deadline. Replay that timestamp
// without assuming a fresh source also keeps the forecast day current.
function guidanceTiming(sample, now) {
  const generated = Date.parse(sample.generatedAt);
  const source = Date.parse(sample.sourceExpiresAt);
  const midnight = Number.isFinite(generated) ? nextBerlinMidnight(generated) : Infinity;
  const ageLimit = generated + 36 * 60 * MINUTE;
  const deadline = sample.guidanceUntil ? Date.parse(sample.guidanceUntil) : Math.min(source, midnight, ageLimit);
  const guidanceLimit = deadline === midnight ? "berlin-midnight" : deadline === source ? "source"
    : deadline === ageLimit ? "snapshot-age" : sample.guidanceLimit ?? "unknown";
  const guidanceMinutesLeft = sample.guidance === "unavailable" ? null
    : sample.guidance === "current" ? Math.max(0, (deadline - now) / MINUTE) : 0;
  return { guidanceUntil: iso(deadline), guidanceLimit, guidanceMinutesLeft };
}

function observedStatus(item, at) {
  if (!item.ok) return { guidance: "unknown", stage: item.stage, reason: item.reason };
  return {
    snapshotId: item.snapshotId, firstSource: item.firstSource, sourceExpiresAt: item.sourceExpiresAt,
    sourceMinutesLeft: item.sourceMinutesLeft, guidance: item.guidance, dateChanged: item.dateChanged,
    ...guidanceTiming(item, at)
  };
}

// Only 0.8.1 shares the precise date, freshness and reference-state contract
// used here. Inspect its saved metrics, never mix them with this checkout's
// predictions or alter the browser's strict model-version check.
const PREVIOUS = "0.8.1-local-coverage";
async function previousOverview(manifest, get) {
  const { snapshotId, generatedAt, forecastDates: dates, overview: ref } = manifest;
  const prefix = `snapshots/${snapshotId}/`;
  if (manifest.schema !== "heatlens-manifest/v1" || manifest.modelVersion !== PREVIOUS ||
      !/^\d{14}-[a-f0-9]{12}$/.test(snapshotId) ||
      !Array.isArray(dates) || dates.length !== 9 ||
      dates.some((date, index) => !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Date.parse(date) !== Date.parse(dates[0]) + index * 86_400_000) ||
      Object.keys(manifest.states ?? {}).length !== 16 || manifest.states?.DE3?.url !== prefix + "states/DE3.json" ||
      !Array.isArray(manifest.quarantine) || ref?.url !== prefix + "overview.json") {
    throw new Error("Incompatible previous manifest");
  }
  const bytes = await (await get(BASE + "assets/live/" + ref.url)).arrayBuffer();
  if (bytes.byteLength !== ref.bytes || createHash("sha256").update(new Uint8Array(bytes)).digest("hex") !== ref.sha256) {
    throw new Error("Previous overview failed integrity check");
  }
  const overview = JSON.parse(new TextDecoder().decode(bytes));
  if (overview.schema !== "heatlens-overview/v1" || overview.modelVersion !== PREVIOUS ||
      overview.snapshotId !== snapshotId || overview.generatedAt !== generatedAt ||
      overview.metadata?.generatedAt !== generatedAt || !Array.isArray(overview.locations) ||
      !overview.states?.features?.some(feature => feature.properties?.NUTS_ID === TARGET.stateId) ||
      JSON.stringify(overview.metadata?.forecast?.dates) !== JSON.stringify(dates) ||
      JSON.stringify(overview.quarantine) !== JSON.stringify(manifest.quarantine)) {
    throw new Error("Previous overview does not match manifest");
  }
  return { manifest, metadata: overview.metadata, metricsByState: overview.metricsByState };
}

// Use actual observation times. A 15-minute probe never vouches for a longer
// interval, even if an observer is suspended overnight or misses a deployment.
export function assessOverview({ manifest, metadata, metricsByState }, now) {
  const generated = Date.parse(manifest.generatedAt);
  const anchor = manifest.forecastDates[2];
  const today = berlinDate(now);
  if (metadata.schema !== "heatlens-live/v3" || manifest.forecastDates.length !== 9 ||
      anchor !== berlinDate(generated) || generated > now + 5 * MINUTE ||
      sourcePolicyIssues(metadata).length || runtimeSourceFreshness(metadata.sourceFreshness, generated).stale) {
    throw new Error("Invalid source clocks or forecast window");
  }

  const { sources, staleSources, stale } = runtimeSourceFreshness(metadata.sourceFreshness, now);
  const [firstSource, first] = Object.entries(sources).sort(([, a], [, b]) =>
    Date.parse(a.expiresAt) - Date.parse(b.expiresAt))[0];
  const dateChanged = anchor !== today;
  const scores = metricsByState?.[TARGET.stateId]?.[TARGET.audience];
  const selection = scores?.[today];
  if (!dateChanged && (typeof selection?.available !== "boolean" ||
      selection.available && !Number.isFinite(selection.impactScore))) throw new Error("Invalid reference region");
  const paused = dateChanged || stale || freshnessStatus(manifest.generatedAt, now).stale;
  const sourceDeadline = Date.parse(first.expiresAt);
  const guidance = !dateChanged && !selection.available ? "unavailable" : paused ? "paused" : "current";
  return {
    today, anchor, dateChanged, staleSources, firstSource,
    sourceTimes: Object.fromEntries(Object.entries(sources).map(([key, source]) => [key, source.validAt])),
    sourceExpiresAt: first.expiresAt, sourceMinutesLeft: (sourceDeadline - now) / MINUTE,
    ...guidanceTiming({ generatedAt: manifest.generatedAt, sourceExpiresAt: first.expiresAt, guidance }, now),
    warningFeed: warningFeedFreshness(metadata.warnings, now).status, guidance
  };
}

// A watch session retains only the last copy of each resource. Every probe
// still contacts Pages. Conditional GETs avoid repeatedly moving the overview.
export function createProbe({ fetchImpl = fetch, now = Date.now } = {}) {
  const cached = new Map();
  return async function probe() {
    const start = now();
    const timeout = AbortSignal.timeout(45_000);
    let stage = "page";
    async function get(url, { signal } = {}) {
      const previous = cached.get(stage);
      const etag = previous?.url === url && previous.etag;
      const response = await fetchImpl(url, {
        signal: signal || timeout, redirect: "error", cache: "no-store",
        headers: etag ? { "If-None-Match": etag } : {}
      });
      if (response.status === 304 && etag) return new Response(previous.bytes);
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      const bytes = await response.arrayBuffer();
      cached.set(stage, { url, etag: response.headers.get("etag"), bytes });
      return new Response(bytes);
    }
    const observation = { ...TARGET, startedAt: iso(start) };
    try {
      for (const [file, marker] of [["heatwave-demo.html", 'id="application"'],
        ["heatwave-demo.js", "./heatwave-model.js"], ["heatwave-demo.css", ".workbench"]]) {
        stage = file;
        if (!(await (await get(BASE + file)).text()).includes(marker)) throw new Error("Unexpected page content");
      }
      stage = "build-info.json";
      const info = await (await get(BASE + stage)).json();
      stage = "manifest";
      const manifest = await (await get(BASE + "assets/live/manifest.json")).json();
      if (![MODEL_VERSION, PREVIOUS].includes(manifest.modelVersion)) {
        throw Object.assign(new Error("Unsupported model version"), { name: "UnsupportedModel" });
      }
      if (info.schema !== "heatlens-site-build/v1" || !info.commit || !Number.isFinite(Date.parse(info.builtAt)) ||
          info.snapshotId !== manifest.snapshotId || info.snapshotGeneratedAt !== manifest.generatedAt ||
          info.modelVersion !== manifest.modelVersion) throw new Error("Mixed deployment");
      stage = "overview";
      const overview = manifest.modelVersion === MODEL_VERSION
        ? await createHeatlensDataClient({ baseUrl: BASE, fetchImpl: get, retries: 0 })
          .loadOverview({ manifest, signal: timeout })
        : await previousOverview(manifest, get);
      const checkedAt = now();
      return { ...observation, checkedAt: iso(checkedAt), ok: true, commit: info.commit, builtAt: info.builtAt,
        snapshotId: manifest.snapshotId, modelVersion: manifest.modelVersion, generatedAt: manifest.generatedAt,
        ...assessOverview(overview, checkedAt) };
    } catch (error) {
      cached.clear(); // A corrupt response must never be reused after a 304.
      // Do not write response bodies, URLs, request headers or secrets to disk.
      const reason = /^HTTP \d{3}$/.test(error.message) ? error.message : error.name;
      return { ...observation, checkedAt: iso(now()), ok: false, stage, reason, guidance: "unknown" };
    }
  };
}

export function summarizeProbes(samples, end = Date.now(), start = end - WINDOW) {
  if (!Number.isFinite(end) || !Number.isFinite(start) || end <= start) throw new RangeError("Invalid monitor window");
  const timeline = new Map();
  for (const sample of samples) {
    const at = Date.parse(sample.checkedAt);
    if (!Number.isFinite(at) || sample.stateId !== TARGET.stateId || sample.audience !== TARGET.audience ||
        typeof sample.ok !== "boolean" ||
        (sample.ok && (!["current", "paused", "unavailable"].includes(sample.guidance) ||
          !Number.isFinite(Date.parse(sample.guidanceUntil))))) throw new Error("Invalid observation or target");
    if (at >= start - INTERVAL && at < end) timeline.set(at, sample);
  }
  const times = [...timeline.keys()].sort((a, b) => a - b);
  const last = times.at(-1);
  const latest = timeline.get(last);
  const elapsed = { current: 0, paused: 0, unavailable: 0, unknown: end - start };
  const reached = new Set();
  const releases = [];
  const alerts = [];
  const slots = new Set();
  const warningChecks = {};
  let attempts = 0, successes = 0, failures = 0, lastGenerated;
  let dateChangedChecks = 0;
  for (const [i, at] of times.entries()) {
    const item = timeline.get(at);
    if (at >= start) {
      attempts++;
      slots.add(Math.floor((at - start) / INTERVAL));
      if (item.ok) {
        successes++;
        if (item.dateChanged) dateChangedChecks++;
        const warning = item.warningFeed ?? "unknown";
        warningChecks[warning] = (warningChecks[warning] ?? 0) + 1;
        failures = 0;
      } else if (++failures === 2) alerts.push({ at: item.checkedAt, issue: "consecutive-probe-failures" });
      if (item.ok && Date.parse(item.generatedAt) < lastGenerated) alerts.push({ at: item.checkedAt, issue: "data-regression" });
      if (item.ok && !reached.has(item.builtAt)) {
        reached.add(item.builtAt);
        const timing = observedStatus(item, at);
        releases.push({ builtAt: item.builtAt, commit: item.commit, firstObservedAt: item.checkedAt, ...timing });
        const shortWindows = [];
        if (Number.isFinite(item.sourceMinutesLeft) && item.sourceMinutesLeft < 360) shortWindows.push("source");
        if (timing.guidanceMinutesLeft !== null && timing.guidanceMinutesLeft < 360) shortWindows.push("guidance");
        if (shortWindows.length) alerts.push({ at: item.checkedAt, issue: "less-than-one-refresh-cycle", shortWindows });
      }
    }
    if (!item.ok) continue;
    lastGenerated = Date.parse(item.generatedAt);
    const from = Math.max(start, at);
    const until = Math.min(end, at + INTERVAL, times[i + 1] ?? end);
    if (from >= until) continue;
    elapsed.unknown -= until - from;
    if (item.guidance === "current") {
      const boundary = Math.max(from, Math.min(until, Date.parse(item.guidanceUntil)));
      elapsed.current += boundary - from;
      elapsed.paused += until - boundary;
    } else elapsed[item.guidance] += until - from;
  }
  return {
    start: iso(start), end: iso(end), ...TARGET,
    latestProbe: last >= start ? { checkedAt: latest.checkedAt, ok: latest.ok, ...observedStatus(latest, last) } : null,
    access: { attempts, successes, rate: ratio(successes, attempts),
      missedSlots: Math.ceil((end - start) / INTERVAL) - slots.size },
    guidanceMinutes: Object.fromEntries(Object.entries(elapsed).map(([key, duration]) => [key, duration / MINUTE])),
    currentFraction: elapsed.current / (end - start), unknownFraction: elapsed.unknown / (end - start),
    dateChangedChecks, warningChecks, releases, alerts
  };
}

async function main([command, value]) {
  if (command === "report" || command === "audit") {
    const raw = await readFile(LOG, "utf8").catch(error => {
      if (error.code === "ENOENT") return "";
      throw error;
    });
    const samples = raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const end = value ? Date.parse(value) : Date.now();
    const report = summarizeProbes(samples, end);
    if (command === "audit") {
      const { collectRuns } = await import("./monitor-runs.mjs");
      report.pipeline = await collectRuns(end - WINDOW, end, report.releases);
    }
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  if (!["sample", "watch"].includes(command) || value) throw new Error("Expected sample, watch, report or audit [end-UTC]");
  await mkdir(DIRECTORY, { recursive: true });
  const probe = createProbe();
  const start = Date.now();
  let consecutiveFailures = 0;
  do {
    const sample = await probe();
    await appendFile(LOG, JSON.stringify(sample) + "\n");
    if (sample.ok) console.log(sample.checkedAt, sample.guidance, "guidance limit", sample.guidanceLimit,
      sample.guidanceUntil, "source", sample.firstSource, sample.sourceExpiresAt);
    else console.log(sample.checkedAt, sample.guidance, sample.stage, sample.reason);
    consecutiveFailures = sample.ok ? 0 : consecutiveFailures + 1;
    if (consecutiveFailures === 2) console.warn("Two consecutive Pages probes failed.");
    if (command === "sample") {
      if (!sample.ok) process.exitCode = 1;
      return;
    }
    const next = start + (Math.floor((Date.now() - start) / INTERVAL) + 1) * INTERVAL;
    await sleep(Math.max(0, Math.min(next, start + WINDOW) - Date.now()));
  } while (Date.now() < start + WINDOW);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2));
}
