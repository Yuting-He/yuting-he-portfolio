import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const REPOSITORY = "Yuting-He/yuting-he-portfolio";
const EVENTS = ["schedule", "workflow_dispatch", "push"];
const MINUTE = 60_000;
const CYCLE = 360 * MINUTE;
// First nominal UTC slot after the switch from a three-hour cycle (e2eaba9).
const FIRST_SLOT = Date.parse("2026-07-30T00:17:00Z");
const command = promisify(execFile);
const github = async args => (await command("gh", args, { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 })).stdout;
const minutes = (start, end) => {
  const delta = Date.parse(end) - Date.parse(start);
  return Number.isFinite(delta) && delta >= 0 ? delta / MINUTE : null;
};
const ran = step => !!step?.started_at && step.conclusion !== "skipped";

// Project the matching build's clocks back to deployment. A probe made only
// after rollover cannot establish coverage for the previous day's selection.
export function deploymentTiming(release, deployedAt) {
  const remaining = deadline => {
    const delta = Date.parse(deadline) - Date.parse(deployedAt);
    return Number.isFinite(delta) ? delta / MINUTE : null;
  };
  const guidance = remaining(release?.guidanceUntil);
  const eligible = release?.guidance === "current" || (release?.guidance === "paused" && release.dateChanged === false);
  return {
    firstSeenMinutes: minutes(deployedAt, release?.firstObservedAt),
    sourceMinutesAtDeployment: remaining(release?.sourceExpiresAt),
    guidanceMinutesAtDeployment: eligible && guidance !== null ? Math.max(0, guidance) : null,
    guidanceLimit: release?.guidanceLimit ?? null
  };
}

// Keep attempts and the two possible Berlin-day passes separate. A successful
// rollover signal can skip both candidate assembly and deployment.
export function classifyJobs(run, jobs, releases = []) {
  const passes = [];
  for (const attempt of ["primary", "recover"]) {
    const build = jobs.find(job => job.name === attempt + " / build");
    const deploy = jobs.find(job => job.name === attempt + " / deploy");
    if (!ran(build)) continue;
    const steps = [...(build.steps || []), ...(deploy?.steps || [])];
    const find = name => steps.find(step => step.name === name);
    const refresh = find("Refresh observed, soil-water and ICON ensemble snapshot");
    const quality = find("Validate the actual candidate and its source clocks");
    const assemble = find("Build, exercise and assemble the exact release");
    const publish = find("Deploy to GitHub Pages");
    const verify = find("Verify the public release and all 16 regional bundles");
    const retain = find("Retain only the authenticated, verified production inputs");
    const failed = steps.find(step => ["failure", "cancelled", "timed_out"].includes(step.conclusion));
    const deployed = publish?.conclusion === "success";
    const observed = deployed && releases.find(item => item.commit === run.head_sha &&
      Date.parse(item.builtAt) >= Date.parse(build.started_at) &&
      Date.parse(item.builtAt) <= Date.parse(publish.completed_at));
    const pass = {
      attempt, startedAt: build.started_at, ready: build.status === "completed" &&
        (!deploy || deploy.status === "completed"),
      acquisitionStarted: ["schedule", "workflow_dispatch"].includes(run.event) && ran(refresh),
      qualified: quality?.conclusion === "success" && ran(assemble),
      deployed, verified: deployed && verify?.conclusion === "success" && ran(retain),
      failureStep: failed?.name ?? null, host: null,
      runMinutes: minutes(build.started_at, deploy?.completed_at ?? build.completed_at),
      deployedAt: deployed ? publish.completed_at : null,
      verificationMinutes: minutes(publish?.completed_at, verify?.completed_at),
      ...deploymentTiming(observed, publish?.completed_at)
    };
    passes.push(pass);
  }
  return { id: run.id, number: run.run_attempt, event: run.event, createdAt: run.created_at,
    queueMinutes: run.run_attempt === 1 ? minutes(run.created_at, run.run_started_at) : null,
    conclusion: run.conclusion,
    timedOut: run.conclusion === "timed_out" || jobs.some(job => job.conclusion === "timed_out"), passes };
}

function fraction(group, field) {
  const successes = group.filter(pass => pass[field]).length;
  return { successes, total: group.length, rate: group.length ? successes / group.length : null };
}

// A workflow conclusion describes one attempt, independent of how many
// collection or deployment stages ran, and is available for older layouts.
function conclusions(rows) {
  const counts = { total: rows.length, success: 0, failure: 0, cancelled: 0, incomplete: 0 };
  for (const { conclusion } of rows) {
    if (conclusion === "success") counts.success++;
    else if (conclusion === "cancelled") counts.cancelled++;
    else if (["failure", "timed_out", "startup_failure"].includes(conclusion)) counts.failure++;
    else counts.incomplete++;
  }
  return counts;
}

function outcomes(rows) {
  return {
    all: conclusions(rows),
    comparable: conclusions(rows.filter(row => row.passes.length)),
    unclassified: conclusions(rows.filter(row => !row.passes.length))
  };
}

function scheduleActivity(rows, start, end) {
  // A rerun is another attempt, never another scheduled trigger.
  const created = new Map();
  for (const row of rows) {
    if (row.event === "schedule") created.set(row.id, Math.min(created.get(row.id) ?? Infinity, Date.parse(row.createdAt)));
  }
  const first = FIRST_SLOT + Math.max(0, Math.ceil((start - FIRST_SLOT) / CYCLE)) * CYCLE;
  const completeSlots = Math.max(0, Math.floor((end - first) / CYCLE));
  const observed = new Set();
  let schedulesOutsideSlots = 0;
  for (const time of created.values()) {
    const slot = Math.floor((time - first) / CYCLE);
    if (slot < 0 || slot >= completeSlots) schedulesOutsideSlots++;
    else observed.add(slot);
  }
  const unobservedSlots = [];
  for (let i = 0; i < completeSlots; i++) {
    if (!observed.has(i)) unobservedSlots.push(new Date(first + i * CYCLE).toISOString());
  }
  return { triggeredSchedules: created.size, completeSlots, observedSlots: observed.size,
    schedulesOutsideSlots, unobservedSlots };
}

export function summarizeRuns(attempts, start, end) {
  const rows = attempts.filter(row => EVENTS.includes(row.event) &&
    Date.parse(row.createdAt) >= start && Date.parse(row.createdAt) < end);
  const completed = rows.flatMap(row => row.passes).filter(pass => pass.ready)
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const refreshes = completed.filter(pass => pass.acquisitionStarted);
  const alerts = [];
  for (let i = 1; i < refreshes.length; i++) {
    const { host, startedAt } = refreshes[i];
    if (host && host === refreshes[i - 1].host) alerts.push({ at: startedAt, host, issue: "consecutive-source-failures" });
  }
  return {
    workflowOutcomes: { ...outcomes(rows),
      byEvent: Object.fromEntries(EVENTS.map(event => [event, outcomes(rows.filter(row => row.event === event))])) },
    acquisition: fraction(refreshes, "qualified"),
    publication: fraction(completed.filter(pass => pass.deployed), "verified"),
    ...scheduleActivity(rows, start, end),
    cancelled: rows.filter(row => row.conclusion === "cancelled").length,
    timedOut: rows.filter(row => row.timedOut).length,
    inProgress: rows.filter(row => !row.conclusion).length,
    unclassified: rows.filter(row => row.conclusion && !row.passes.length).map(row => row.id),
    alerts, attempts: rows
  };
}

async function failureHost(run, pass, gh) {
  const dir = await mkdtemp(join(tmpdir(), "heatlens-monitor-"));
  const label = pass.attempt === "recover" ? "recovery" : "primary";
  try {
    await gh(["run", "download", String(run.id), "--repo", REPOSITORY, "--dir", dir,
      "--name", `heatlens-${label}-${run.run_attempt}-diagnostics`]);
    const status = JSON.parse(await readFile(join(dir, "refresh-status.json"), "utf8"));
    const host = status.error?.host;
    return status.schema === "heatlens-refresh-status/v1" && typeof host === "string" &&
      /^[a-z0-9.-]{1,253}$/i.test(host) ? host : null;
  } catch {
    return null; // No matching diagnostics available, e.g. expired or cancelled.
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function collectRuns(start, end, releases, gh = github) {
  async function list(endpoint, field) {
    const pages = JSON.parse(await gh(["api", "repos/" + REPOSITORY + "/actions/" + endpoint,
      "--paginate", "--slurp"]));
    if (!Array.isArray(pages) || !pages.length || pages.some(page => !Array.isArray(page[field]))) {
      throw new Error("Cannot establish Pages workflow history");
    }
    return pages.flatMap(page => page[field]);
  }
  const time = ms => new Date(ms).toISOString().slice(0, 19) + "Z";
  const runs = await list(`workflows/pages.yml/runs?branch=main&per_page=100&created=${time(start)}..${time(end)}`,
    "workflow_runs");
  const attempts = [];
  for (const run of runs) {
    if (!EVENTS.includes(run.event) ||
        run.head_branch !== "main" || run.path !== ".github/workflows/pages.yml" ||
        Date.parse(run.created_at) < start || Date.parse(run.created_at) >= end) continue;
    for (let number = 1; number <= run.run_attempt; number++) {
      const prefix = `runs/${run.id}/attempts/${number}`;
      const record = number === run.run_attempt ? run :
        JSON.parse(await gh(["api", "repos/" + REPOSITORY + "/actions/" + prefix]));
      const attempt = classifyJobs(record, await list(prefix + "/jobs?per_page=100", "jobs"), releases);
      for (const pass of attempt.passes) {
        if (pass.acquisitionStarted && pass.failureStep?.startsWith("Refresh observed")) {
          pass.host = await failureHost(record, pass, gh);
        }
      }
      attempts.push(attempt);
    }
  }
  return summarizeRuns(attempts, start, end);
}
