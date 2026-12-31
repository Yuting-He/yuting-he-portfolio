import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MODEL_VERSION } from "../heatwave-model.js";
import { validateHeatlensManifest } from "../heatwave-data.js";
import { guidanceWindow, SOURCE_FRESHNESS_LIMIT_HOURS, SOURCE_POLICY_VERSION } from "../heatwave-freshness.js";
import { assessOverview, createProbe, summarizeProbes, WINDOW } from "../scripts/heatlens-monitor.mjs";
import { classifyJobs, collectRuns, deploymentTiming, summarizeRuns } from "../scripts/monitor-runs.mjs";

const minute = 60_000;

test("the advice window closes at local midnight or immediately after a source limit", () => {
  const generated = "2026-12-31T06:20:59.747Z";
  assert.deepEqual(guidanceWindow(generated, "2026-12-31T12:50:00Z"), {
    guidanceUntil: "2026-12-31T12:50:00.000Z", guidanceLimit: "source", pauseAt: "2026-12-31T12:50:00.001Z"
  });
  for (const [start, midnight] of [
    ["2026-03-28T23:00:00Z", "2026-03-29T22:00:00.000Z"],
    ["2026-10-24T22:00:00Z", "2026-10-25T23:00:00.000Z"],
    ["2026-12-31T19:52:46.555Z", "2026-12-31T23:00:00.000Z"]
  ]) {
    for (const after of [0, 60 * minute]) {
      const source = new Date(Date.parse(midnight) + after).toISOString();
      assert.deepEqual(guidanceWindow(start, source), {
        guidanceUntil: midnight, guidanceLimit: "berlin-midnight", pauseAt: midnight
      });
    }
  }
  assert.equal(guidanceWindow(generated, null), null);
});
const epoch = Date.parse("2026-12-31T06:20:59.747Z");
const at = (delta = 0) => new Date(epoch + delta * minute).toISOString();
const date = "2026-12-31";
const snapshotId = "20261231062059-e14facee5e97";

function fixture(generatedAt = at(), modelVersion = MODEL_VERSION) {
  const identity = { generatedAt, snapshotId, modelVersion };
  const ids = [..."123456789ABCDEFG"].map(suffix => "DE" + suffix);
  const dates = Array.from({ length: 9 }, (_, i) => at((i - 2) * 1440).slice(0, 10));
  const radar = generatedAt === at() ? "2026-12-31T04:50:00.000Z" : generatedAt;
  const source = validAt => ({ status: "available", validAt });
  const metadata = {
    schema: "heatlens-live/v3", generatedAt, forecast: { dates },
    sourceFreshness: { policyVersion: SOURCE_POLICY_VERSION, sources: Object.fromEntries(
      Object.entries(SOURCE_FRESHNESS_LIMIT_HOURS).map(([key, maximumAgeHours]) =>
        [key, { maximumAgeHours, validAt: key === "radolan" ? radar : generatedAt }])) },
    observations: { radolan: { status: "available", periodEnd: radar },
      dwdTemperature: { status: "available", observedAt: generatedAt } },
    soilMoisture: { ufz: source(generatedAt), dwd: source(generatedAt) },
    warnings: { status: "unavailable" }
  };
  const overview = {
    schema: "heatlens-overview/v1", ...identity, metadata, locations: [], quarantine: [],
    states: { features: ids.map(id => ({ properties: { NUTS_ID: id } })) },
    metricsByState: { DE3: { residents: { [date]: { available: true, impactScore: 0 } } } }
  };
  const body = JSON.stringify(overview);
  const reference = { url: `snapshots/${snapshotId}/overview.json`, bytes: Buffer.byteLength(body),
    sha256: createHash("sha256").update(body).digest("hex") };
  const manifest = { schema: "heatlens-manifest/v1", ...identity, quarantine: [], forecastDates: dates,
    overview: reference, states: Object.fromEntries(ids.map(id => [id, { ...reference,
      url: `snapshots/${snapshotId}/states/${id}.json` }])) };
  const files = {
    "heatwave-demo.html": '<section id="application">', "heatwave-demo.js": 'import "./heatwave-model.js"',
    "heatwave-demo.css": ".workbench {}", "build-info.json": JSON.stringify({ schema: "heatlens-site-build/v1",
      builtAt: generatedAt, snapshotGeneratedAt: generatedAt, commit: "a", ...identity }),
    "assets/live/manifest.json": JSON.stringify(manifest), ["assets/live/" + reference.url]: body
  };
  return { files, manifest, ...overview };
}

test("fixed-region observation shares the inclusive source boundary and keeps DWD warnings independent", () => {
  const sample = fixture();
  const boundary = Date.parse("2026-12-31T12:50:00Z");
  const check = assessOverview(sample, boundary);
  assert.equal(check.firstSource, "radolan");
  assert.equal(check.sourceMinutesLeft, 0);
  assert.equal(check.guidanceMinutesLeft, 0);
  assert.equal(check.guidanceLimit, "source");
  assert.equal(check.warningFeed, "unavailable");
  assert.equal(check.guidance, "current");
  const expired = assessOverview(sample, boundary + 1);
  assert.equal(expired.guidance, "paused");
  assert.ok(expired.sourceMinutesLeft < 0);
  assert.equal(expired.guidanceMinutesLeft, 0);
  assert.deepEqual(expired.staleSources, ["radolan"]);
  sample.metricsByState.DE3.residents[date].available = false;
  assert.equal(assessOverview(sample, boundary).guidance, "unavailable");
  assert.equal(assessOverview(sample, boundary).guidanceMinutesLeft, null);
  sample.metadata.sourceFreshness.sources.radolan.maximumAgeHours = 96;
  assert.throws(() => assessOverview(sample, boundary), /Invalid source/);
});

test("Berlin midnight clips usable time even when observations are fresh", () => {
  const before = "2026-12-31T22:55:00.000Z";
  const sample = fixture(before);
  const midnight = Date.parse("2026-12-31T23:00:00Z");
  const status = assessOverview(sample, Date.parse(before));
  assert.equal(Date.parse(status.guidanceUntil), midnight);
  assert.equal(status.guidanceMinutesLeft, 5);
  assert.equal(status.sourceMinutesLeft, 480);
  assert.equal(status.guidanceLimit, "berlin-midnight");
  const probe = { ...status, stateId: "DE3", audience: "residents", ok: true, checkedAt: before };
  const { guidanceMinutes, alerts } = summarizeProbes([probe], midnight + 10 * minute, Date.parse(before));
  assert.deepEqual(guidanceMinutes, { current: 5, paused: 10, unavailable: 0, unknown: 0 });
  assert.deepEqual(alerts[0].shortWindows, ["guidance"]);
  assert.equal(assessOverview(sample, midnight).guidance, "paused");
  assert.deepEqual(assessOverview(sample, midnight).staleSources, []);
});

test("the December 31 observation replays both deadlines without crediting unobserved minutes", () => {
  // Original log shape, with the archived timestamps from run 53028175017.
  const probe = { stateId: "DE3", audience: "residents", ok: true, guidance: "current", dateChanged: false,
    generatedAt: "2026-12-31T19:52:46.555Z", builtAt: "2026-12-31T19:53:45.518Z",
    checkedAt: "2026-12-31T22:32:03.663Z", guidanceUntil: "2026-12-31T23:00:00.000Z",
    firstSource: "radolan", sourceExpiresAt: "2027-01-01T02:50:00.000Z", sourceMinutesLeft: 257.93895 };
  const start = Date.parse(probe.checkedAt);
  const report = summarizeProbes([probe], start + 60 * minute, start);
  assert.deepEqual(report.guidanceMinutes, { current: 15, paused: 0, unavailable: 0, unknown: 45 });
  assert.deepEqual(report.alerts[0].shortWindows, ["source", "guidance"]);
  const [release] = report.releases;
  assert.equal(release.guidanceLimit, "berlin-midnight");
  assert.equal(release.sourceMinutesLeft, 257.93895);
  assert.equal(release.guidanceMinutesLeft, 27.93895);
  const second = { ...probe, checkedAt: "2026-12-31T22:45:29.430Z", sourceMinutesLeft: 244.5095 };
  const updated = summarizeProbes([probe, second], start + 60 * minute, start);
  assert.equal(updated.releases.length, 1);
  assert.equal(updated.releases[0].guidanceMinutesLeft, 27.93895);
  assert.equal(updated.latestProbe.guidanceMinutesLeft, 14.5095);
  assert.equal(updated.latestProbe.sourceMinutesLeft, 244.5095);
  assert.equal(updated.guidanceMinutes.current, 27.93895);
  assert.equal(updated.guidanceMinutes.paused, 0.4905);
  const deployedAt = "2026-12-31T19:54:20Z";
  const timing = deploymentTiming(release, deployedAt);
  assert.equal(timing.sourceMinutesAtDeployment, 415 + 2 / 3);
  assert.equal(timing.guidanceMinutesAtDeployment, 185 + 2 / 3);
  assert.equal(timing.guidanceLimit, "berlin-midnight");
  for (const other of [null, { ...release, guidance: "unavailable" },
    { ...release, guidance: "paused", dateChanged: true }]) {
    assert.equal(deploymentTiming(other, deployedAt).guidanceMinutesAtDeployment, null);
  }
});

test("Pages-only requests validate identity, use conditional requests, and bound failure reports", async () => {
  const { files } = fixture();
  let time = epoch;
  let mode = "success";
  const requests = [];
  const probe = createProbe({ now: () => time, fetchImpl: async (url, options) => {
    const path = url.replace("https://yuting-he.github.io/yuting-he-portfolio/", "");
    requests.push(path);
    assert.ok(Object.hasOwn(files, path));
    assert.equal(options.redirect, "error");
    if (mode === "fail" && path.endsWith(".js")) return new Response("sensitive text", { status: 503 });
    if (mode === "mixed" && path === "build-info.json") return Response.json({ ...JSON.parse(files[path]), snapshotId: "other" });
    if (mode === "corrupt" && path.endsWith("overview.json")) return new Response("{}");
    if (options.headers["If-None-Match"]) return new Response(null, { status: 304 });
    return new Response(files[path], { headers: { etag: '"abc"' } });
  } });
  assert.equal((await probe()).guidance, "current");
  assert.deepEqual(requests, Object.keys(files));
  time = Date.parse("2026-12-31T12:51:00Z");
  assert.equal((await probe()).guidance, "paused");
  mode = "fail";
  const failure = await probe();
  assert.equal(failure.stage, "heatwave-demo.js");
  assert.equal(failure.reason, "HTTP 503");
  assert.equal(failure.guidance, "unknown");
  assert.ok(!JSON.stringify(failure).includes("sensitive text"));
  mode = "mixed";
  assert.equal((await probe()).ok, false);
  mode = "corrupt";
  assert.equal((await probe()).stage, "overview");
  mode = "success";
  assert.equal((await probe()).ok, true);
});

test("elapsed measurements count missing probes as unknown and clip both edges and exact expiry", () => {
  const point = delta => ({ checkedAt: at(delta), ok: true, stateId: "DE3", audience: "residents",
    guidance: "current", guidanceUntil: at(19), builtAt: at(), generatedAt: at(), sourceMinutesLeft: 19 - delta });
  const failure = delta => ({ ...point(delta), ok: false, guidance: "unknown" });
  const samples = [failure(46), point(10), point(-5), failure(31), point(10)];
  const report = summarizeProbes(samples, epoch + 60 * minute, epoch);
  assert.deepEqual(report.guidanceMinutes, { current: 19, paused: 6, unavailable: 0, unknown: 35 });
  assert.deepEqual(report.access, { successes: 1, attempts: 3, rate: 1 / 3, missedSlots: 1 });
  assert.equal(report.currentFraction, 19 / 60);
  assert.equal(report.unknownFraction, 35 / 60);
  assert.equal(report.latestProbe.guidance, "unknown");
  assert.equal(report.latestProbe.guidanceMinutesLeft, undefined);
  assert.deepEqual(report.alerts.map(item => item.issue), ["less-than-one-refresh-cycle", "consecutive-probe-failures"]);
  assert.throws(() => summarizeProbes([{ ...point(0), stateId: "DE2" }]), /target/);
  const missing = summarizeProbes([], epoch);
  assert.equal(missing.access.missedSlots, 1344);
  assert.equal(missing.access.rate, null);
  assert.equal(missing.latestProbe, null);
  assert.equal(missing.guidanceMinutes.unknown, 20160);
});

test("the observer reads 0.8.1 metrics without relaxing browser checks or trusting foreign versions", async () => {
  const previous = "0.8.1-local-coverage";
  const { files, manifest } = fixture(at(), previous);
  if (MODEL_VERSION !== previous) assert.throws(() => validateHeatlensManifest(manifest), /model version/);
  const paths = [];
  const probe = createProbe({ now: () => epoch, fetchImpl: async url => {
    const path = url.replace("https://yuting-he.github.io/yuting-he-portfolio/", "");
    paths.push(path);
    return new Response(files[path]);
  } });
  const record = await probe();
  assert.equal(record.modelVersion, previous);
  assert.equal(record.guidance, "current");
  files["assets/live/" + manifest.overview.url] += " ";
  assert.equal((await probe()).guidance, "unknown");
  manifest.overview.url = "https://example.test/other.json";
  files["assets/live/manifest.json"] = JSON.stringify(manifest);
  assert.equal((await probe()).ok, false);
  Object.assign(files, fixture(at(), "0.7.0").files);
  assert.equal((await probe()).reason, "UnsupportedModel");
  assert.ok(paths.every(path => Object.hasOwn(files, path)));
});

const steps = {
  refresh: "Refresh observed, soil-water and ICON ensemble snapshot",
  quality: "Validate the actual candidate and its source clocks",
  assemble: "Build, exercise and assemble the exact release",
  publish: "Deploy to GitHub Pages",
  verify: "Verify the public release and all 16 regional bundles",
  retain: "Retain only the authenticated, verified production inputs"
};
const step = (name, conclusion = "success") => ({ name: steps[name], status: "completed", conclusion,
  started_at: at(3), completed_at: at(name === "publish" ? 6 : 8) });
const job = (name, ...items) => ({ name, status: "completed", conclusion: "success",
  started_at: at(1), completed_at: at(9), steps: items });
const run = { id: 123, event: "schedule", head_branch: "main", head_sha: "a", run_attempt: 1, created_at: at(),
  run_started_at: at(1), path: ".github/workflows/pages.yml", conclusion: "success" };

test("schedule, push, midnight retry, public verification and deployment headroom stay separate", async () => {
  const workflow = await readFile(new URL("../.github/workflows/pages-attempt.yml", import.meta.url), "utf8");
  for (const name of Object.values(steps)) assert.ok(workflow.includes("name: " + name));
  const scheduled = classifyJobs(run, [
    job("primary / build", step("refresh"), step("quality"), step("assemble", "skipped")),
    job("recover / build", step("refresh"), step("quality"), step("assemble")),
    job("recover / deploy", step("publish"), step("verify"), step("retain"))
  ], [{ commit: "a", builtAt: at(4), firstObservedAt: at(11), sourceExpiresAt: at(120),
    guidance: "current", guidanceUntil: at(120), guidanceLimit: "source" }]);
  assert.equal(scheduled.queueMinutes, 1);
  assert.equal(scheduled.passes[1].sourceMinutesAtDeployment, 114);
  assert.equal(scheduled.passes[1].guidanceMinutesAtDeployment, 114);
  assert.equal(scheduled.passes[1].firstSeenMinutes, 5);
  assert.equal(scheduled.passes[1].verificationMinutes, 2);
  const pushed = classifyJobs({ ...run, event: "push" }, [
    job("primary / build", step("refresh", "skipped"), step("quality"), step("assemble")),
    job("primary / deploy", step("publish"), step("verify", "failure"))
  ]);
  const start = Date.parse("2026-12-31T06:17:00Z");
  const result = summarizeRuns([scheduled, pushed], start, start + WINDOW);
  assert.deepEqual(result.acquisition, { successes: 1, total: 2, rate: 0.5 });
  assert.deepEqual(result.publication, { successes: 1, total: 2, rate: 0.5 });
  assert.equal(result.triggeredSchedules, 1);
  assert.equal(result.unobservedSlots.length, 55);
  assert.equal(result.workflowOutcomes.byEvent.schedule.all.total, 1);
  assert.equal(result.workflowOutcomes.byEvent.push.comparable.success, 1);
});

test("overall attempt conclusions remain separate from comparable acquisition and publication stages", () => {
  const legacy = ["success", "failure", "cancelled", null, "timed_out"].map((conclusion, i) =>
    classifyJobs({ ...run, id: i + 1, conclusion }, [
      job("build", step("refresh"), step("quality")), job("deploy", step("publish"))
    ]));
  const current = ["schedule", "workflow_dispatch", "push", "pull_request"].map((event, i) =>
    classifyJobs({ ...run, id: 20 + i, event }, [
      job("primary / build", step("refresh"), step("quality"), step("assemble")),
      job("primary / deploy", step("publish"), step("verify"), step("retain"))
    ]));
  const result = summarizeRuns([...legacy, ...current, { ...current[0], createdAt: at(-1) }], epoch, epoch + WINDOW);
  const { all, comparable, unclassified, byEvent } = result.workflowOutcomes;
  assert.deepEqual(all, { total: 8, success: 4, failure: 2, cancelled: 1, incomplete: 1 });
  assert.deepEqual(comparable, { total: 3, success: 3, failure: 0, cancelled: 0, incomplete: 0 });
  assert.deepEqual(unclassified, { total: 5, success: 1, failure: 2, cancelled: 1, incomplete: 1 });
  assert.deepEqual(byEvent.schedule.unclassified, unclassified);
  assert.equal(byEvent.schedule.all.total, 6);
  assert.equal(byEvent.schedule.comparable.success, 1);
  assert.equal(byEvent.workflow_dispatch.comparable.success, 1);
  assert.equal(byEvent.push.comparable.success, 1);
  assert.equal(byEvent.push.unclassified.total, 0);
  assert.deepEqual(result.acquisition, { successes: 2, total: 2, rate: 1 });
  assert.deepEqual(result.publication, { successes: 3, total: 3, rate: 1 });
});

test("slot counts use only complete UTC intervals and do not infer missing triggers from old schedules", async () => {
  const workflow = await readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes('cron: "17 */6 * * *"'));
  const start = Date.parse("2026-12-17T22:37:52.451Z");
  const end = start + WINDOW;
  const created = ["2026-12-18T00:16:59Z", "2026-12-18T00:17:00Z", "2026-12-18T05:20:09Z",
    "2026-12-18T12:42:36Z", "2026-12-31T19:48:59Z"];
  const attempts = created.map((created_at, id) => classifyJobs({ ...run, id, created_at }, []));
  const result = summarizeRuns(attempts, start, end);
  assert.equal(result.triggeredSchedules, 5);
  assert.equal(result.completeSlots, 55);
  assert.equal(result.observedSlots, 2);
  assert.equal(result.schedulesOutsideSlots, 2);
  assert.equal(result.unobservedSlots.length, 53);
  assert.equal(result.unobservedSlots[0], "2026-12-18T06:17:00.000Z");
  const transition = summarizeRuns([], Date.parse("2026-07-26T00:00:00Z"), Date.parse("2026-07-30T06:17:00Z"));
  assert.deepEqual(transition.unobservedSlots, ["2026-07-30T00:17:00.000Z"]);
});

test("a successful exit to request midnight recovery does not count as a verified release", () => {
  const completed = classifyJobs(run, [
    job("primary / build", step("refresh"), step("quality"), step("assemble")),
    job("primary / deploy", step("publish"), step("verify"), step("retain", "skipped"))
  ]);
  assert.equal(completed.passes[0].deployed, true);
  assert.equal(completed.passes[0].verified, false);
});

test("repeat host errors survive reruns without retaining provider request data", async () => {
  const gh = async ([command, path, ...options]) => {
    if (command === "run") {
      assert.equal(path, "download");
      const directory = options[options.indexOf("--dir") + 1];
      await writeFile(join(directory, "refresh-status.json"), JSON.stringify({
        schema: "heatlens-refresh-status/v1", error: { host: "source.example.test", message: "do not log" }
      }));
      return "";
    }
    if (path.includes("/workflows/")) return JSON.stringify([{ workflow_runs: [{ ...run, run_attempt: 2 }] }]);
    if (path.endsWith("/attempts/1")) return JSON.stringify({ ...run, conclusion: "failure" });
    const build = { ...job("primary / build", step("refresh", "failure")), conclusion: "timed_out" };
    return JSON.stringify([{ jobs: [build] }]);
  };
  const result = await collectRuns(epoch, epoch + WINDOW, [], gh);
  assert.equal(result.triggeredSchedules, 1);
  assert.equal(result.workflowOutcomes.byEvent.schedule.comparable.total, 2);
  assert.equal(result.workflowOutcomes.byEvent.schedule.comparable.failure, 1);
  assert.equal(result.timedOut, 2);
  assert.equal(result.acquisition.total, 2);
  assert.deepEqual(result.alerts.map(item => item.host), ["source.example.test"]);
  assert.ok(!JSON.stringify(result).includes("do not log"));
});

test("read-only Actions audit filters unrelated runs, counts cancellations and refuses missing API pages", async () => {
  const start = epoch - minute;
  const end = epoch + WINDOW;
  const gh = async ([command, path]) => {
    assert.equal(command, "api");
    if (path.includes("/workflows/")) return JSON.stringify([{ workflow_runs: [
      { ...run, event: "pull_request" }, { ...run, head_branch: "other" }, { ...run, conclusion: "cancelled" }
    ] }]);
    assert.match(path, /runs\/123\/attempts\/1\/jobs/);
    return JSON.stringify([{ jobs: [] }]);
  };
  const result = await collectRuns(start, end, [], gh);
  assert.equal(result.cancelled, 1);
  assert.equal(result.attempts.length, 1);
  assert.equal(result.acquisition.rate, null);
  assert.deepEqual(result.unclassified, [123]);
  await assert.rejects(collectRuns(start, end, [], async () => "[]"), /Cannot establish/);
});
