import test from "node:test";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHeatlensDataClient } from "../heatwave-data.js";
import { MODEL_VERSION } from "../heatwave-model.js";
import { startPreview } from "../scripts/serve.mjs";

async function fixture(t) {
  const prefix = resolve(tmpdir(), "heatlens-preview-");
  const root = await mkdtemp(prefix);
  t.after(async () => {
    assert.ok(resolve(root).startsWith(prefix));
    await rm(root, { recursive: true, force: true });
  });
  const live = join(root, "assets/live");
  await mkdir(join(live, "snapshots/previous"), { recursive: true });
  await writeFile(join(live, "snapshots/previous/overview.json"), "preserve me");
  for (const file of ["nuts1-de.geojson", "nuts3-de.geojson", "hydrobasins-de-level8.geojson",
    "basin-nuts3-crosswalk.json", "live/forecast.json"]) {
    await copyFile(new URL("../assets/" + file, import.meta.url), join(root, "assets", file));
  }
  const raw = await readFile(join(live, "forecast.json"), "utf8");
  const { generatedAt } = JSON.parse(raw);
  return { root, live, raw, generatedAt, manifestPath: join(live, "manifest.json") };
}

async function preview(root) {
  const warnings = [];
  const server = await startPreview(0, { root, warn: message => warnings.push(message) });
  try {
    const client = createHeatlensDataClient({ baseUrl: `http://127.0.0.1:${server.address().port}/`, retries: 0 });
    const { manifest } = await client.loadOverview();
    const bundle = await client.loadState("DE2", manifest);
    assert.equal(bundle.modelVersion, MODEL_VERSION);
    assert.equal(Object.keys(manifest.states).length, 16);
    return { manifest, warnings };
  } finally {
    await new Promise(resolve => {
      server.close(resolve);
      server.closeAllConnections();
    });
  }
}

const oldManifest = generatedAt => JSON.stringify({ schema: "heatlens-manifest/v1",
  snapshotId: "20261022201246-000000000000", modelVersion: "0.8.1-local-coverage", generatedAt });

test("preview upgrades outdated model products, repairs damaged states and retains usable newer previews", async t => {
  const { root, live, raw, generatedAt, manifestPath } = await fixture(t);
  await writeFile(manifestPath, oldManifest(generatedAt));
  const { manifest, warnings } = await preview(root);
  assert.match(warnings[0], /Rebuilding.*model version/i);
  assert.equal(manifest.generatedAt, generatedAt);
  assert.deepEqual(JSON.parse(await readFile(manifestPath, "utf8")), manifest);
  assert.equal(await readFile(join(live, "snapshots/previous/overview.json"), "utf8"), "preserve me");
  await writeFile(join(live, manifest.states.DE2.url), "damaged");
  assert.match((await preview(root)).warnings[0], /integrity/i);
  assert.equal(await readFile(join(live, "forecast.json"), "utf8"), raw);
  const marker = JSON.stringify({ ...manifest, previewMarker: "keep me" });
  await writeFile(manifestPath, marker);
  await writeFile(join(live, "forecast.json"), JSON.stringify({ generatedAt: "2001-01-01T00:00:00Z" }));
  assert.deepEqual((await preview(root)).warnings, []);
  assert.equal(await readFile(manifestPath, "utf8"), marker);
});

test("incompatible newer previews remain untouched while a separate offline build serves the saved sample", async t => {
  const { root, live, raw, generatedAt, manifestPath } = await fixture(t);
  const newer = new Date(Date.parse(generatedAt) + 60_000).toISOString();
  const original = oldManifest(newer);
  await writeFile(manifestPath, original);
  const { manifest, warnings } = await preview(root);
  assert.equal(manifest.generatedAt, generatedAt);
  assert.ok(warnings[0].includes(newer) && warnings[0].includes(generatedAt));
  assert.equal(await readFile(manifestPath, "utf8"), original);
  assert.equal(await readFile(join(live, "snapshots/previous/overview.json"), "utf8"), "preserve me");
  assert.equal(await readFile(join(live, "forecast.json"), "utf8"), raw);
  assert.deepEqual(JSON.parse(await readFile(join(root, ".cache/heatlens-preview/manifest.json"), "utf8")), manifest);
});
