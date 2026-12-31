import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restoreLastRelease } from "../scripts/last-release.mjs";

const repository = "owner/portfolio";
const name = "heatlens-release-archive";
const generatedAt = "2026-10-22T20:12:46.515Z";
const workflow = (id, overrides) => ({
  id, run_attempt: 1, path: ".github/workflows/pages.yml", head_branch: "main", head_sha: "sha-" + id,
  event: "schedule", status: "completed", conclusion: "success", ...overrides
});
const artifact = (id, overrides) => ({
  name, id: id + 100, created_at: new Date(Date.parse(generatedAt) + id * 60_000).toISOString(), expired: false,
  workflow_run: { id, head_branch: "main", head_sha: "sha-" + id, repository_id: 1, head_repository_id: 1 },
  ...overrides
});

async function fixture(t, { pages = [[artifact(1)]], runs = {}, verification = {}, downloadError, replaced = false } = {}) {
  const prefix = join(tmpdir(), "heatlens-archive-test-");
  const root = await mkdtemp(prefix);
  t.after(async () => {
    assert.ok(root.startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const gh = async (args) => {
    if (args[0] === "api") {
      const endpoint = args[1].replace(`repos/${repository}/actions/`, "");
      if (endpoint.startsWith("artifacts?")) {
        assert.deepEqual(args.slice(2), ["--paginate", "--slurp"]);
        assert.ok(endpoint.includes("name=" + name));
        return JSON.stringify(pages.map((artifacts) => ({ artifacts })));
      }
      if (endpoint.startsWith("runs/")) {
        const key = endpoint.slice("runs/".length);
        return JSON.stringify(runs[key] ?? workflow(Number(key)));
      }
      if (endpoint.startsWith("artifacts/")) {
        return JSON.stringify({ id: replaced ? 0 : Number(endpoint.split("/")[1]), expired: false });
      }
      throw new Error("Unexpected API call: " + endpoint);
    }
    assert.deepEqual(args.slice(0, 2), ["run", "download"]);
    assert.deepEqual(args.slice(3, -1), ["--repo", repository, "--name", name, "--dir"]);
    const dir = args.at(-1);
    const commit = "sha-" + args[2];
    const snapshotId = "snapshot-id";
    await writeFile(join(dir, "forecast.json"), JSON.stringify({ generatedAt }));
    if (downloadError) throw downloadError;
    await writeFile(join(dir, "build-info.json"), JSON.stringify({ commit, snapshotId, snapshotGeneratedAt: generatedAt }));
    const verifiedStates = Array.from({ length: 16 }, (_, i) => "DE" + i);
    const states = Object.fromEntries(verifiedStates.map(id => [id, {}]));
    await writeFile(join(dir, "manifest.json"), JSON.stringify({ snapshotId, generatedAt, states }));
    await writeFile(join(dir, "live-site-verification.json"), JSON.stringify({
      schema: "heatlens-live-verification/v1", status: "success", commit, snapshotId, generatedAt, verifiedStates,
      forecastSha256: createHash("sha256").update(JSON.stringify({ generatedAt })).digest("hex"), ...verification
    }));
  };
  return { root, repository, gh };
}

test("first release leaves no local baseline and API failures cannot masquerade as an empty list", async (t) => {
  const options = await fixture(t, { pages: [[]] });
  assert.equal(await restoreLastRelease(options), null);
  assert.deepEqual(await readdir(join(options.root, ".cache")), []);
  await assert.rejects(restoreLastRelease({ ...options, gh: async () => { throw new Error("403"); } }), /403/);
  await assert.rejects(restoreLastRelease({ ...options, gh: async () => "{}" }), /list of production archives/);
});

test("restore selects only the newest verified main Pages artifact across pages and ignores PRs, forks and candidates", async (t) => {
  const options = await fixture(t, {
    pages: [
      [artifact(10, { name: "heatlens-release-candidate" }), artifact(9), artifact(8), artifact(7),
        artifact(6, { workflow_run: { ...artifact(6).workflow_run, head_repository_id: 2 } }), artifact(5)],
      [artifact(1), artifact(2)]
    ],
    runs: {
      9: workflow(9, { event: "pull_request" }), 8: workflow(8, { conclusion: "failure" }),
      7: workflow(7, { path: ".github/workflows/other.yml" }), 5: workflow(5, { head_branch: "dev" }),
      2: workflow(2, { event: "push" })
    }
  });
  const release = await restoreLastRelease(options);
  assert.deepEqual(release, { artifactId: 102, runId: 2, attempt: 1, commit: "sha-2", generatedAt });
  const file = join(options.root, ".cache/last-release/build-info.json");
  assert.equal(JSON.parse(await readFile(file, "utf8")).commit, "sha-2");
});

test("a rerun uses its last successful attempt's archive even while the newest attempt is pending", async (t) => {
  const options = await fixture(t, {
    pages: [[artifact(4), artifact(1, { created_at: "2026-10-23T00:00:00Z" })]],
    runs: {
      1: workflow(1, { run_attempt: 2, status: "in_progress", conclusion: null, run_started_at: "2026-10-23T01:00:00Z" }),
      "1/attempts/1": workflow(1, { event: "workflow_dispatch" })
    }
  });
  const release = await restoreLastRelease(options);
  assert.equal(release.runId, 1);
  assert.equal(release.attempt, 1);
});

test("the newest expired production archive cannot be replaced by an older one", async (t) => {
  const options = await fixture(t, { pages: [[artifact(2, { expired: true }), artifact(1)]] });
  assert.equal(await restoreLastRelease(options), null);
});

test("download, overwrite and acceptance failures block the release without leaving a partial cache", async (t) => {
  for (const [failure, message] of [
    [{ downloadError: new Error("download failed") }, /download failed/],
    [{ replaced: true }, /changed during download/],
    [{ verification: { status: "failed" } }, /successful live-site verification/],
    [{ verification: { forecastSha256: "wrong" } }, /successful live-site verification/],
    [{ verification: { verifiedStates: ["DE2"] } }, /successful live-site verification/],
    [{ verification: { snapshotId: "different" } }, /successful live-site verification/],
    [{ verification: { commit: "other" } }, /successful live-site verification/]
  ]) {
    const options = await fixture(t, { ...failure, pages: [[artifact(2), artifact(1)]] });
    await assert.rejects(restoreLastRelease(options), message);
    assert.deepEqual(await readdir(join(options.root, ".cache")), []);
  }
});

test("an existing cache cannot become the baseline without an authenticated download", async (t) => {
  const options = await fixture(t);
  await mkdir(join(options.root, ".cache/last-release"), { recursive: true });
  await assert.rejects(restoreLastRelease(options), /pre-existing last-release cache/);
});
