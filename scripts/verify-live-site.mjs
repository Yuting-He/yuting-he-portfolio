import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { AUDIENCES, MODEL_VERSION, buildLiveBasinPrediction } from "../heatwave-model.js";
import { districtProfile, regionalMetrics } from "./build-heatlens-assets.mjs";
import { createHeatlensDataClient } from "../heatwave-data.js";
import { checkLiveFreshness } from "./check-live-freshness.mjs";
import { candidateQuality } from "./validate-candidate.mjs";
import { requestRecovery } from "./release-clock.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const VERIFIED_FRONTEND_FILES = Object.freeze([
  "heatlens-case.css", "heatlens-case.js",
  "heatwave-demo.js", "heatwave-model.js", "heatwave-state.js", "heatwave-warnings.js", "heatwave-data.js",
  "heatwave-freshness.js", "heatwave-navigation.js", "heatwave-guidance.js",
  "heatwave-controls.js", "heatwave-spatial.js", "heatwave-results.js", "heatwave-i18n.js",
  "heatwave-language.js", "heatwave-language-de.js", "heatwave-demo.css", "styles.css", "portfolio.js",
  "assets/portfolio/munich-overlap.svg"
]);
export const VERIFIED_BINARY_FILES = Object.freeze([
  "assets/portfolio/heatlens-residents.png", "assets/portfolio/heatlens-farmers.png",
  "assets/portfolio/hero-desktop.webp", "assets/portfolio/hero-mobile.webp",
  "assets/portfolio/heatlens-workbench.webp", "assets/portfolio/heatlens-workbench-small.webp",
  "assets/portfolio/gridscout-replay.webp", "assets/portfolio/gridscout-replay-small.webp",
  "assets/Yuting_He_CV.pdf"
]);
export const PAGES = Object.freeze(["index.html", "heatwave-demo.html", "heatlens-case.html", "watt-hackathon/index.html", "watt-hackathon/schedule.html"]);
const digestText = (text) => createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
const digestBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fail = (message, { retryable = false, code = "INVALID_DEPLOYMENT" } = {}) => Object.assign(new Error(message), { retryable, code });

// An intact file hash alone cannot tell whether an overview was actually
// recalculated after an exclusion. Rebuild only the affected state-days.
function verifyLocalCoverage(bundle, overview, manifest) {
  if (!manifest.quarantine.length) return;
  const { stateId, crosswalk, livePayload } = bundle;
  const ids = new Set(livePayload.basins.map(basin => String(basin.id)));
  const dates = new Set(manifest.quarantine.filter(item => ids.has(item.basinId)).map(item => item.date));
  const districtProfiles = new Map(bundle.districts.features.map(feature => [feature.properties.NUTS_ID, districtProfile(feature)]));
  for (const date of dates) {
    const index = manifest.forecastDates.indexOf(date);
    const predictions = new Map(livePayload.basins.map(basin => [String(basin.id),
      buildLiveBasinPrediction({ id: basin.id }, { ...basin.context, ...basin.days[index] })]));
    for (const audience of Object.keys(AUDIENCES)) {
      const expected = regionalMetrics(predictions, crosswalk, overview.profiles[stateId], audience, districtProfiles);
      const actual = overview.metricsByState[stateId]?.[audience]?.[date];
      if (!isDeepStrictEqual(actual, JSON.parse(JSON.stringify(expected)))) {
        throw fail(`Incorrect local coverage or scores for ${stateId} on ${date} (${audience})`);
      }
    }
  }
}

function verifyForecast(dataset, manifest, now) {
  if (dataset?.schema !== "heatlens-live/v3" || dataset.generatedAt !== manifest.generatedAt ||
      dataset.forecast?.dates?.join() !== manifest.forecastDates.join() || dataset.forecast.pastDays !== 2 ||
      dataset.forecast.forecastDays !== 7 || dataset.forecast.dates.length !== 9 ||
      !Array.isArray(dataset.basins) || dataset.basins.length !== 614 || manifest.basinCount !== 614) {
    throw fail("Published full forecast does not satisfy the matching 614-basin/nine-day contract");
  }
  const generatedTime = Date.parse(dataset.generatedAt);
  if (!Number.isFinite(generatedTime) || generatedTime > now + 5 * 60_000) throw fail("Published snapshot has an invalid or future generation time");
  const atGeneration = checkLiveFreshness(dataset, generatedTime);
  if (atGeneration.status !== "ready") throw fail(`Snapshot was not valid at its recorded generation time: ${atGeneration.issues.join(" ")}`);
  const quality = candidateQuality(dataset);
  if (quality.issueCount) throw fail("Published forecast failed quality checks: " + JSON.stringify(quality.issues[0]));
  if (!isDeepStrictEqual(quality.quarantine, manifest.quarantine)) throw fail("Published isolation list differs from forecast");
  const ids = new Set();
  const fields = ["tmaxC", "tminC", "apparentMaxC", "precipitationMm", "precipitation1hMaxMm", "et0Mm",
    "vpdMaxKpa", "soilMoistureM3M3", "heatPersistenceDays", "dryPersistenceDays", "waterBalance3dMm", "completeness"];
  for (const basin of dataset.basins) {
    const id = String(basin?.id ?? "");
    if (!/^\d+$/.test(id) || ids.has(id) || basin.days?.map((day) => day.date).join() !== manifest.forecastDates.join() ||
        ![basin.context?.ufzTopsoilSmi, basin.context?.radolanPrecipitation24hMm, basin.context?.dwdLatestTemperatureC].every(Number.isFinite)) {
      throw fail(`Published basin record is incomplete or duplicated: ${id}`);
    }
    ids.add(id);
    for (const [index, day] of basin.days.entries()) {
      if (!fields.every((field) => Number.isFinite(day[field])) || day.completeness < 85 || index >= 2 &&
          (![day.ensembleDailyTmaxMeanC, day.ensemblePeakHourTemperatureSdC, day.ensembleDailyPrecipitationMeanMm,
            day.ensembleMaxHourlyPrecipitationSdMm, day.ensembleMemberCount].every(Number.isFinite) || day.ensembleCompleteness < 75)) {
        throw fail(`Published forecast values are incomplete for basin ${id} on ${day.date}`);
      }
    }
  }
  return checkLiveFreshness(dataset, now);
}

export async function verifyLiveSite({
  baseUrl = "https://yuting-he.github.io/yuting-he-portfolio/", expectedCommit = process.env.GITHUB_SHA,
  expectedSnapshotId = process.env.HEATLENS_EXPECTED_SNAPSHOT_ID, fetchImpl = fetch, root = ROOT,
  reportPath = resolve(root, "artifacts/live-site-verification.json"), attempts = 6, delayMs = 5_000,
  archiveDir, candidateDir, allStates = false,
  timeoutMs = 15_000, now = Date.now, waitImpl = (ms) => new Promise((done) => setTimeout(done, ms))
} = {}) {
  const clock = () => typeof now === "function" ? now() : now;
  const report = { schema: "heatlens-live-verification/v1", status: "failed", checkedAt: new Date(clock()).toISOString(),
    baseUrl, expectedCommit: expectedCommit || null, expectedSnapshotId: expectedSnapshotId || null, attempts: [] };
  await mkdir(dirname(reportPath), { recursive: true });
  try {
    if (!expectedCommit || !Number.isSafeInteger(attempts) || attempts < 1 || attempts > 10 || timeoutMs <= 0 || delayMs < 0) {
      throw fail("Verification requires an expected commit and bounded positive retry/timeout settings");
    }
    const base = new URL(baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const result = { attempt, startedAt: new Date(clock()).toISOString(), resources: [], status: "running" };
      report.attempts.push(result);
      const attemptSignal = AbortSignal.timeout(timeoutMs);
      const checkedFetch = async (address, options = {}) => {
        const url = new URL(address, base);
        try {
          const response = await fetchImpl(url.href, { ...options, cache: "no-store",
            headers: { ...options.headers, "Cache-Control": "no-cache" },
            signal: options.signal ? AbortSignal.any([attemptSignal, options.signal]) : attemptSignal });
          result.resources.push({ url: url.href, status: response.status });
          if (response.status !== 200) throw fail(`HTTP ${response.status} for ${url.href}`, {
            code: "HTTP_ERROR", retryable: [408, 429].includes(response.status) || response.status >= 500
          });
          return response;
        } catch (error) {
          if (error.code) throw error;
          throw fail(`Network request failed for ${url.href}: ${error.message}`, { code: "NETWORK_ERROR", retryable: true });
        }
      };
      try {
        const info = await (await checkedFetch("build-info.json")).json();
        result.commit = info.commit;
        result.snapshotId = info.snapshotId;
        if (info.commit !== expectedCommit) throw fail(`Expected commit ${expectedCommit}; Pages currently serves ${info.commit}`, {
          code: "COMMIT_NOT_PROPAGATED", retryable: true
        });
        if (expectedSnapshotId && info.snapshotId !== expectedSnapshotId) throw fail(`Expected snapshot ${expectedSnapshotId}; Pages currently serves ${info.snapshotId}`, {
          code: "SNAPSHOT_NOT_PROPAGATED", retryable: true
        });
        if (info.schema !== "heatlens-site-build/v1" || info.modelVersion !== MODEL_VERSION || !["live", "saved"].includes(info.publicationMode)) {
          throw fail("Published build metadata has an unsupported schema, model or data mode");
        }
        const client = createHeatlensDataClient({ manifestUrl: new URL("assets/live/manifest.json", base).href,
          baseUrl: base.href, fetchImpl: checkedFetch, timeoutMs, retries: 0 });
        const overview = await client.loadOverview();
        const manifest = overview.manifest;
        if (info.snapshotId !== manifest.snapshotId || info.snapshotGeneratedAt !== manifest.generatedAt ||
            info.modelVersion !== manifest.modelVersion) throw fail("Published build-info and manifest describe different snapshots");
        const stateId = Object.hasOwn(manifest.states, "DE2") ? "DE2" : Object.keys(manifest.states).sort()[0];
        const [bundle, dataset, files, binaryFiles] = await Promise.all([
          client.loadState(stateId, manifest),
          checkedFetch("assets/live/forecast.json").then((response) => response.json()),
          Promise.all([...PAGES, ...VERIFIED_FRONTEND_FILES].map(async (path) => {
            const [served, local] = await Promise.all([
              checkedFetch(path).then((response) => response.text()), readFile(resolve(root, path), "utf8")
            ]);
            if (digestText(served) !== digestText(local)) throw fail(`Published file differs from checkout ${expectedCommit}: ${path}`, { code: "FILE_MISMATCH" });
            return { path, matchesCheckout: true, sha256: digestText(served), ...(PAGES.includes(path)
              ? { title: served.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? null } : {}) };
          })),
          Promise.all(VERIFIED_BINARY_FILES.map(async (path) => {
            const [served, local] = await Promise.all([
              checkedFetch(path).then(async (response) => new Uint8Array(await response.arrayBuffer())),
              readFile(resolve(root, path))
            ]);
            // Images and PDFs must retain their exact bytes. UTF-8 decoding or
            // newline normalization could hide corruption in a binary asset.
            const sha256 = digestBytes(served);
            if (served.byteLength !== local.byteLength || sha256 !== digestBytes(local)) {
              throw fail(`Published binary differs from checkout ${expectedCommit}: ${path}`, { code: "BINARY_MISMATCH" });
            }
            return { path, matchesCheckout: true, bytes: served.byteLength, sha256 };
          }))
        ]);
        if (candidateDir) {
          for (const [file, value] of [["build-info.json", info], ["assets/live/manifest.json", manifest],
            ["assets/live/forecast.json", dataset]]) {
            if (!isDeepStrictEqual(value, JSON.parse(await readFile(resolve(candidateDir, file), "utf8")))) {
              throw fail("Public data differs from the release candidate: " + file, { code: "DATA_NOT_PROPAGATED", retryable: true });
            }
          }
        }
        verifyForecast(dataset, manifest, clock());
        const { basins, ...metadata } = dataset;
        const { basins: regionalBasins, ...regionalMetadata } = bundle.livePayload;
        if (!isDeepStrictEqual(metadata, overview.overview.metadata) || !isDeepStrictEqual(metadata, regionalMetadata)) {
          throw fail("Published overview or regional source metadata differs from the full snapshot");
        }
        const byId = new Map(basins.map((basin) => [String(basin.id), basin]));
        if (regionalBasins.some((basin) => !isDeepStrictEqual(basin, byId.get(String(basin.id))))) {
          throw fail("Published regional basin values differ from the full snapshot");
        }
        verifyLocalCoverage(bundle, overview, manifest);
        const verifiedStates = [stateId];
        if (allStates || archiveDir) {
          const remaining = Object.keys(manifest.states).filter(id => id !== stateId);
          if (remaining.length !== 15) throw fail("Expected all 16 German states");
          while (remaining.length) {
            const batch = remaining.splice(0, 4);
            const states = await Promise.all(batch.map(id => client.loadState(id, manifest)));
            for (const state of states) {
              const { basins: rows, ...meta } = state.livePayload;
              if (!isDeepStrictEqual(metadata, meta) || rows.some(basin => !isDeepStrictEqual(basin, byId.get(String(basin.id))))) {
                throw fail("Regional source or values differ from the full snapshot: " + state.stateId);
              }
              verifyLocalCoverage(state, overview, manifest);
              verifiedStates.push(state.stateId);
            }
          }
        }
        const freshness = checkLiveFreshness(dataset, clock());
        Object.assign(report, { commit: info.commit, snapshotId: manifest.snapshotId,
          generatedAt: manifest.generatedAt, publicationMode: info.publicationMode, freshness, verifiedStates,
          quarantine: manifest.quarantine });
        if (info.publicationMode === "live" && freshness.status !== "ready") {
          const rollover = freshness.dateChanged && freshness.issues.length === 1;
          throw fail(`Live deployment failed its real-clock freshness check: ${freshness.issues.join(" ")}`,
            { code: rollover ? "BERLIN_ROLLOVER" : "STALE_DEPLOYMENT" });
        }
        const stale = freshness.dateChanged || freshness.snapshotAgeHours > 36 ||
          Object.values(freshness.sources).some((source) => source.status !== "available");
        if (archiveDir) {
          await mkdir(archiveDir, { recursive: true });
          for (const [name, data] of [["build-info", info], ["manifest", manifest], ["forecast", dataset]]) {
            await writeFile(resolve(archiveDir, name + ".json"), JSON.stringify(data) + "\n");
          }
        }
        Object.assign(result, { status: "success", snapshotId: manifest.snapshotId, generatedAt: manifest.generatedAt });
        Object.assign(report, { status: "success", forecastSha256: digestText(JSON.stringify(dataset)),
          freshnessStatus: stale ? "stale" : freshness.snapshotAgeHours > 18 ? "delayed" : "current",
          freshness, basinCount: basins.length, forecastDates: manifest.forecastDates, representativeState: stateId,
          overviewIntegrityVerified: true, regionalIntegrityVerified: true, files, binaryFiles });
        break;
      } catch (error) {
        result.status = "failed";
        result.error = { code: error.code || error.name, message: error.message };
        report.error = result.error;
        const retryable = error.retryable === true || ["AbortError", "TimeoutError"].includes(error.name) ||
          error instanceof TypeError && /fetch failed|terminated|network|body stream/i.test(error.message);
        if (!retryable || attempt === attempts) break;
        await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
        await waitImpl(delayMs);
      } finally { result.finishedAt = new Date(clock()).toISOString(); }
    }
  } catch (error) {
    report.error = { code: error.code || error.name, message: error.message };
  }
  if (report.status === "success") delete report.error;
  report.finishedAt = new Date(clock()).toISOString();
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  if (report.status === "success" && archiveDir) {
    await writeFile(resolve(archiveDir, "live-site-verification.json"), JSON.stringify(report, null, 2) + "\n");
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const archive = process.argv.includes("--archive");
  const report = await verifyLiveSite({ baseUrl: process.env.HEATLENS_SITE_URL || undefined,
    ...(archive ? { archiveDir: resolve(ROOT, "artifacts/verified-release"), candidateDir: resolve(ROOT, "_site"),
      timeoutMs: 40_000, attempts: 4 } : {}) });
  if (process.env.GITHUB_STEP_SUMMARY) {
    const observed = report.attempts.at(-1);
    await writeFile(process.env.GITHUB_STEP_SUMMARY,
      `Pages deployed. Public verification **${report.status}**. Observed commit ${observed?.commit ?? "unknown"}, snapshot ${observed?.snapshotId ?? "unknown"}.\n\n`,
      { flag: "a" });
  }
  if (report.status !== "success") {
    console.error(`Live-site verification failed: ${report.error?.message || "unknown failure"}`);
    if (report.error?.code !== "BERLIN_ROLLOVER" ||
        !await requestRecovery(Date.parse(report.generatedAt), Date.parse(report.finishedAt))) process.exitCode = 1;
  } else console.log(`Live-site verification passed: commit ${report.commit}; snapshot ${report.snapshotId}; ${report.basinCount} basins x ${report.forecastDates.length} days; ${report.publicationMode}/${report.freshnessStatus}.`);
}
