import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { assembleSite, collectSiteFiles } from "../scripts/assemble-site.mjs";
import { MODEL_VERSION } from "../heatwave-model.js";

const snapshotId = "20261022201246-0123456789ab";
const generatedAt = "2026-10-22T20:12:46.515Z";
const identity = { snapshotId, generatedAt, modelVersion: MODEL_VERSION };
const reference = (url, content) => ({ url,
  bytes: Buffer.byteLength(content), sha256: createHash("sha256").update(content).digest("hex") });

async function fixture(t) {
  const prefix = resolve(tmpdir(), "heatlens-site-test-");
  const root = await mkdtemp(prefix);
  t.after(async () => {
    assert.ok(root.startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const overview = JSON.stringify({ schema: "heatlens-overview/v1", ...identity, states: [] });
  const state = JSON.stringify({ schema: "heatlens-state/v1", ...identity, stateId: "DE2" });
  const files = {
    ".nojekyll": "",
    "LICENSE": "fixture",
    "THIRD_PARTY_NOTICES.md": "fixture",
    "index.html": '<link rel="stylesheet" href="./styles.css"><a href="./heatwave-demo.html">HeatLens</a>',
    "styles.css": 'body { background-image: url("./assets/background.svg"); }',
    "heatwave-demo.html": '<script type="module" src="./app.js"></script>',
    "app.js": 'import { value } from "./ui/control.js"; export { value as another } from "./ui/export.js";',
    "ui/control.js": 'import"./nested.mjs"; export const value = 1;',
    "ui/export.js": 'export const value = 2;',
    "ui/nested.mjs": 'export const complete = true;',
    "assets/background.svg": "<svg/>",
    "assets/unlinked-source.docx": "editable CV source",
    "assets/resume.DOC": "older editable copy",
    "assets/subfolder/draft.DocM": "editable draft",
    "assets/Yuting_He_CV.pdf": "public CV",
    "vendor/map.css": "body {}",
    "assets/live/forecast.json": JSON.stringify({ generatedAt }),
    [`assets/live/snapshots/${snapshotId}/overview.json`]: overview,
    [`assets/live/snapshots/${snapshotId}/states/DE2.json`]: state,
    "assets/live/snapshots/previous/overview.json": "{}",
    [`assets/live/snapshots/${snapshotId}/unused.json`]: "{}",
    "assets/live/manifest.json": JSON.stringify({
      schema: "heatlens-manifest/v1", ...identity, forecastDates: ["2026-10-22"],
      overview: reference(`snapshots/${snapshotId}/overview.json`, overview),
      states: { DE2: reference(`snapshots/${snapshotId}/states/DE2.json`, state) }
    }),
    "artifacts/publication-status.json": JSON.stringify({ mode: "saved", freshnessStatus: "stale" }),
    "watt-hackathon/index.html": '<script src="./web/showcase.js"></script>',
    "watt-hackathon/web/showcase.js": 'const labels = [\'export\', \'button\']; fetch("../artifacts/showcase_data.json");',
    "watt-hackathon/artifacts/showcase_data.json": "{}",
    "watt-hackathon/data/official/network_map.png": "fixture-png",
    "watt-hackathon/tests/test.js": 'throw new Error("not a static asset");',
    "watt-hackathon/docs/private.json": "{}",
    "watt-hackathon/__pycache__/cached.json": "{}",
    "watt-hackathon/node_modules/pkg/index.js": "{}",
    "watt-hackathon/backend.py": "print('not a public browser asset')"
  };
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

test("assembly follows transitive imports and static assets and publishes matching version metadata", async (t) => {
  const root = await fixture(t);
  const result = await assembleSite({ root, commit: "fixture-commit", now: Date.parse("2026-10-27T12:00:00Z") });
  for (const file of ["ui/nested.mjs", "assets/background.svg", "watt-hackathon/artifacts/showcase_data.json", "watt-hackathon/data/official/network_map.png"]) {
    assert.ok(result.files.includes(file));
    assert.equal(await readFile(join(result.outputDir, file), "utf8"), await readFile(join(root, file), "utf8"));
  }
  assert.ok(result.files.every((file) => !/(?:tests|docs|__pycache__|node_modules|backend\.py)/.test(file)));
  const info = JSON.parse(await readFile(join(result.outputDir, "build-info.json"), "utf8"));
  assert.equal(info.commit, "fixture-commit");
  assert.equal(info.modelVersion, MODEL_VERSION);
  assert.equal(info.snapshotId, snapshotId);
  assert.equal(result.files.filter(file => file.startsWith("assets/live/snapshots/")).length, 2);
  assert.equal(info.snapshotGeneratedAt, "2026-10-22T20:12:46.515Z");
  assert.equal(info.publicationMode, "saved");
  assert.ok(result.files.includes("assets/Yuting_He_CV.pdf"));
  assert.ok(!result.files.some(path => /\.doc[xm]?$/i.test(path)));
  assert.equal(info.savedDataFreshness, "stale");
});

test("a local link cannot reintroduce a Word source into the published site", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "index.html"), '<a href="./assets/Yuting_He_CV.pdf#page=2">CV</a>');
  assert.ok((await collectSiteFiles(root)).includes("assets/Yuting_He_CV.pdf"));
  for (const path of ["unlinked-source.docx", "resume.DOC", "subfolder/draft%2EDocM?download"]) {
    await writeFile(join(root, "index.html"), `<a href="./assets/${path}">CV</a>`);
    await assert.rejects(collectSiteFiles(root), /Cannot publish a Word document/);
  }
});

test("missing module dependencies fail assembly before replacing a prior artifact", async (t) => {
  const root = await fixture(t);
  await mkdir(join(root, "_site"));
  await writeFile(join(root, "_site/sentinel.txt"), "previous artifact");
  await writeFile(join(root, "ui/control.js"), 'export { missing } from "./not-built.js";');
  await assert.rejects(assembleSite({ root }), /Missing site dependency: ui\/control\.js → ui\/not-built\.js/);
  assert.equal(await readFile(join(root, "_site/sentinel.txt"), "utf8"), "previous artifact");
});

test("assembly rejects mixed immutable snapshot assets and unsafe output locations", async (t) => {
  const root = await fixture(t);
  await assert.rejects(assembleSite({ root, outputDir: root }), /dedicated directory/);
  await assert.rejects(assembleSite({ root, outputDir: join(root, "assets/site") }), /dedicated directory/);
  await writeFile(join(root, `assets/live/snapshots/${snapshotId}/overview.json`), "tampered");
  await assert.rejects(assembleSite({ root }), /does not match manifest/);
});

test("assembly refuses an old manifest and hash-valid assets from another model, region or generation", async (t) => {
  const root = await fixture(t);
  const live = join(root, "assets/live");
  const manifestPath = join(live, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const previous = { modelVersion: "0.8.1-local-coverage" };
  await mkdir(join(root, "_site"));
  await writeFile(join(root, "_site/sentinel.txt"), "previous artifact");
  await writeFile(manifestPath, JSON.stringify({ ...manifest, ...previous }));
  await assert.rejects(assembleSite({ root }), /model version/i);
  for (const [part, changes] of [
    [manifest.states.DE2, previous], [manifest.states.DE2, { stateId: "DE3" }],
    [manifest.states.DE2, { generatedAt: "2026-10-22T10:00:00Z" }],
    [manifest.overview, { snapshotId: "20261022201246-000000000000" }], [manifest.overview, previous]
  ]) {
    const path = join(live, part.url);
    const original = await readFile(path, "utf8");
    const mixed = JSON.stringify({ ...JSON.parse(original), ...changes });
    await writeFile(path, mixed);
    const originalReference = { ...part };
    Object.assign(part, reference(part.url, mixed));
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(assembleSite({ root }), /identity/i);
    Object.assign(part, originalReference);
    await writeFile(path, original);
  }
  assert.equal(await readFile(join(root, "_site/sentinel.txt"), "utf8"), "previous artifact");
});

test("dependency paths cannot escape the source tree", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "ui/control.js"), 'import "../../outside.js";');
  await assert.rejects(collectSiteFiles(root), /escapes source root/);
});

test("manifest and legacy snapshot must keep the same genuine generation time", async (t) => {
  const root = await fixture(t);
  await writeFile(join(root, "assets/live/forecast.json"), JSON.stringify({ generatedAt: "2026-10-26T22:43:54.007Z" }));
  await assert.rejects(assembleSite({ root }), /must describe the same snapshot/);
});
