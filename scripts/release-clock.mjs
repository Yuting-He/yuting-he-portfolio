import { appendFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { berlinDate, nextBerlinMidnight } from "../heatwave-freshness.js";

// Waiting is outside the 12-minute acquisition budget. The workflow gives the
// build five additional minutes for this window; no provider call is replayed.
export async function waitForStableDay({ now = Date.now, wait = sleep } = {}) {
  const started = now();
  const midnight = nextBerlinMidnight(started);
  if (midnight - started > 5 * 60_000) return;
  await wait(midnight - started + 1000);
  if (berlinDate(now()) === berlinDate(started)) throw new Error("Berlin clock did not advance");
}

export function crossedMidnight(start, end) {
  return Number.isFinite(start) && Number.isFinite(end) && end >= start &&
    end - start <= 2 * 3_600_000 && berlinDate(start) !== berlinDate(end);
}

// Only the first live attempt can yield a recovery output. No write-capable
// Actions token, recursive workflow dispatch or relabelling of saved inputs.
export async function requestRecovery(start, end, env = process.env) {
  if (!crossedMidnight(start, end) || env.HEATLENS_ATTEMPT !== "primary" ||
      !["schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) ||
      env.GITHUB_REF !== "refs/heads/main" || !env.GITHUB_OUTPUT) return false;
  const key = env.GITHUB_RUN_ID + "-" + berlinDate(end);
  await appendFile(env.GITHUB_OUTPUT, "rollover=" + key + "\n");
  const message = "Berlin day changed. Stop this candidate and reacquire once (" + key + ").";
  console.warn(message);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, message + "\n\n");
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await waitForStableDay();
}
