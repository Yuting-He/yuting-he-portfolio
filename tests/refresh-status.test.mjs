import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRefreshClient, runRefresh } from "../scripts/fetch-live-data.mjs";
import { formatRefreshSummary } from "../scripts/check-live-freshness.mjs";

test("failed refresh preserves the last snapshot and records the stale source", async () => {
  const directory = await mkdtemp(join(tmpdir(), "heatlens-refresh-test-"));
  const outputPath = join(directory, "forecast.json");
  const reportPath = join(directory, "refresh-status.json");
  try {
    await writeFile(outputPath, '{"last":"validated"}\n');
    await assert.rejects(runRefresh({ outputPath, reportPath,
      now: () => new Date("2026-10-22T12:00:00Z"),
      buildDataset: async ({ onSource }) => {
        onSource("ufz", { status: "available", validAt: "2026-10-01T00:00:00Z", maximumAgeHours: 96 });
        const error = new Error("ufz source time is outside the 96-hour freshness policy");
        error.source = "ufz";
        throw error;
      }
    }), /ufz source time/);
    assert.equal(await readFile(outputPath, "utf8"), '{"last":"validated"}\n');
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    assert.equal(report.status, "failed");
    assert.equal(report.error.source, "ufz");
    assert.equal(report.sources.ufz.status, "stale");
    assert.equal(report.sources.ufz.ageHours, 516);
    assert.equal(report.generatedAt, null);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("successful refresh atomically replaces the snapshot and records its date window", async () => {
  const directory = await mkdtemp(join(tmpdir(), "heatlens-refresh-test-"));
  const outputPath = join(directory, "forecast.json");
  const reportPath = join(directory, "refresh-status.json");
  const dataset = JSON.parse(await readFile(new URL("../assets/live/forecast.json", import.meta.url), "utf8"));
  try {
    await runRefresh({ outputPath, reportPath, buildDataset: async () => dataset });
    assert.deepEqual(JSON.parse(await readFile(outputPath, "utf8")), dataset);
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    assert.equal(report.status, "success");
    assert.equal(report.generatedAt, dataset.generatedAt);
    assert.deepEqual(report.forecastDates, dataset.forecast.dates);
    assert.equal(report.error, null);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("the refresh report counts attempts and locations and keeps precise failure diagnostics", async () => {
  const directory = await mkdtemp(join(tmpdir(), "heatlens-refresh-test-"));
  const outputPath = join(directory, "forecast.json");
  const reportPath = join(directory, "refresh-status.json");
  try {
    let clock = Date.parse("2026-12-10T12:00:00Z");
    const now = () => new Date(clock);
    await assert.rejects(runRefresh({ outputPath, reportPath, now,
      buildDataset: async ({ onDiagnostic }) => {
        onDiagnostic({ type: "context", basinId: "2080023460", ufzTopsoilSmi: 0.1, stationId: "12345",
          observedAt: now().toISOString(), dwdLatestTemperatureC: 0, radolanPrecipitation24hMm: 0 });
        const client = createRefreshClient({
          onDiagnostic, now: () => clock, wait: async (delay) => { clock += delay; }, random: () => 0,
          fetchImpl: async () => new Response(null, { status: 429 })
        });
        await client.request("https://example.test/", {
          source: "forecast", batchNumber: 5, batchCount: 7, locationCount: 100, attempts: 2
        });
      }
    }), { code: "HTTP_429" });
    const report = JSON.parse(await readFile(reportPath, "utf8"));
    assert.deepEqual(report.acquisition.forecast, { requests: 2, retries: 1, locations: 200, rateLimits: 2 });
    assert.deepEqual(report.diagnostics.map(({ type }) => type), ["context", "retry", "failure"]);
    assert.equal(report.diagnostics[1].delayMs, 65000);
    assert.equal(report.error.source, "forecast");
    assert.equal(report.error.attempt, 2);
    const summary = formatRefreshSummary(report, null);
    assert.match(summary, /forecast \| 2 \| 200 \| 1 \| 2/);
    assert.match(summary, /Basin 2080023460: UFZ topsoil SMI 0.1, RADOLAN 24 h 0 mm/);
    assert.match(summary, /HTTP_429.*batch 5\/7/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("saved-snapshot and guard failures appear in the summary", () => {
  const summary = formatRefreshSummary(null, null, { reuse: "failure" }, {
    fallbackReason: "HTTP 503", error: { message: "No verified archive" }
  }, { status: "failed", error: { message: "Rollback blocked" } });
  assert.match(summary, /Reuse fallback reason: HTTP 503/);
  assert.match(summary, /Reuse failed: No verified archive/);
  assert.match(summary, /Release blocked: Rollback blocked/);
});
