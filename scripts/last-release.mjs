import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NAME = "heatlens-release-archive";
const run = promisify(execFile);
const github = async (args) => (await run("gh", args, { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 })).stdout;

async function findArchive(api) {
  // Order by artifact creation, not workflow creation: a recent successful
  // rerun can belong to an old run. Never trust a PR's same-named artifact.
  const pages = await api(`artifacts?name=${NAME}&per_page=100`, "--paginate", "--slurp");
  if (!Array.isArray(pages) || !pages.length || pages.some((page) => !Array.isArray(page.artifacts))) {
    throw new Error("Cannot establish the list of production archives");
  }
  const artifacts = pages.flatMap((page) => page.artifacts)
    .filter((item) => item.name === NAME)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  for (const artifact of artifacts) {
    const ref = artifact.workflow_run;
    if (!Number.isSafeInteger(ref?.id) || !Number.isSafeInteger(artifact.id) || !Number.isFinite(Date.parse(artifact.created_at)) ||
        !Number.isSafeInteger(ref.repository_id) || !Number.isSafeInteger(ref.head_repository_id) || !ref.head_branch) {
      throw new Error("Invalid production archive metadata");
    }
    if (ref.head_branch !== "main" || ref.head_repository_id !== ref.repository_id) continue;
    let workflow = await api(`runs/${ref.id}`);
    if (workflow.path !== ".github/workflows/pages.yml" || workflow.head_branch !== "main" ||
        !["push", "workflow_dispatch", "schedule"].includes(workflow.event)) continue;
    // A rerun changes the run's current conclusion, but can leave an earlier
    // attempt's accepted archive intact (including during the rerun itself).
    while (workflow.run_attempt > 1) {
      if (!Number.isFinite(Date.parse(workflow.run_started_at))) throw new Error("Missing production attempt start time");
      if (Date.parse(artifact.created_at) >= Date.parse(workflow.run_started_at)) break;
      const attempt = workflow.run_attempt - 1;
      workflow = await api(`runs/${ref.id}/attempts/${attempt}`);
      if (workflow.run_attempt !== attempt) throw new Error("Unexpected production workflow attempt");
    }
    if (workflow.id !== ref.id || !workflow.head_sha || workflow.head_sha !== ref.head_sha) {
      throw new Error("Production archive does not match its workflow");
    }
    if (workflow.status !== "completed" || workflow.conclusion !== "success") continue;
    // Do not skip back to an older archive if the newest one has expired.
    if (artifact.expired) return null;
    return { artifactId: artifact.id, runId: ref.id, attempt: workflow.run_attempt, commit: workflow.head_sha };
  }
  return null;
}

async function verifyArchive(dir, release) {
  const [info, manifest, forecast, verification] = await Promise.all([
    "build-info.json", "manifest.json", "forecast.json", "live-site-verification.json"
  ].map(async (name) => {
    const file = resolve(dir, name);
    if (!(await lstat(file)).isFile()) throw new Error(`Invalid archive file: ${name}`);
    return JSON.parse(await readFile(file, "utf8"));
  }));
  if (verification.schema !== "heatlens-live-verification/v1" || verification.status !== "success" ||
      verification.forecastSha256 !== createHash("sha256").update(JSON.stringify(forecast)).digest("hex") ||
      !Array.isArray(verification.verifiedStates) || new Set(verification.verifiedStates).size !== 16 ||
      verification.verifiedStates.some(id => !Object.hasOwn(manifest.states ?? {}, id)) ||
      verification.commit !== release.commit || info.commit !== release.commit ||
      !verification.snapshotId || verification.snapshotId !== info.snapshotId || info.snapshotId !== manifest.snapshotId ||
      !Number.isFinite(Date.parse(verification.generatedAt)) || verification.generatedAt !== info.snapshotGeneratedAt ||
      verification.generatedAt !== manifest.generatedAt || verification.generatedAt !== forecast.generatedAt) {
    throw new Error("Production archive does not match its successful live-site verification");
  }
  return verification.generatedAt;
}

export async function restoreLastRelease({ root = ROOT, repository = process.env.GITHUB_REPOSITORY, gh = github } = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error("GITHUB_REPOSITORY must identify the deployment repository");
  const cache = resolve(root, ".cache");
  const target = resolve(cache, "last-release");
  await mkdir(cache, { recursive: true });
  if (!(await lstat(cache)).isDirectory()) throw new Error("Unsafe production archive cache directory");
  try {
    await lstat(target);
    throw new Error("Refusing to overwrite or trust a pre-existing last-release cache");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const api = async (endpoint, ...args) => JSON.parse(await gh(["api", `repos/${repository}/actions/${endpoint}`, ...args]));
  const release = await findArchive(api);
  if (!release) return null;
  const staging = await mkdtemp(resolve(cache, "last-release-"));
  try {
    await gh(["run", "download", String(release.runId), "--repo", repository, "--name", NAME, "--dir", staging]);
    const generatedAt = await verifyArchive(staging, release);
    // gh run download selects by run and name. Fail if a concurrent overwrite
    // removed the exact artifact that was vetted above.
    const check = await api(`artifacts/${release.artifactId}`);
    if (check.id !== release.artifactId || check.expired) throw new Error("Production archive changed during download");
    await rename(staging, target);
    return { ...release, generatedAt };
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const release = await restoreLastRelease();
    console.log(release ? `Restored verified production release ${JSON.stringify(release)}`
      : "No retained production archive. A consistent public snapshot is required.");
  } catch (error) {
    console.error(`Cannot verify the last production release: ${error.message}`);
    process.exitCode = 1;
  }
}
