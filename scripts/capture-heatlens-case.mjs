// Run node scripts/capture-heatlens-case.mjs [path/to/forecast.json.gz] with Playwright Chromium installed.
// Rebuild the archived snapshot in a private directory. No live assets or network access are used.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { chromium } from "@playwright/test";
import { buildHeatlensAssets } from "./build-heatlens-assets.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const archive = process.argv[2] ?? resolve(root, "../Review-2026-12-31/evidence/forecast.json.gz");
const generatedAt = "2026-12-31T06:20:59.747Z";
const asOf = "2026-12-31T10:52:00.000Z";
const origin = "http://127.0.0.1";
const output = resolve(root, "assets/portfolio");
const inputs = gunzipSync(await readFile(archive));
assert.equal(createHash("sha256").update(inputs).digest("hex"),
  "fd5729141c734e17f25accbef6415726294a43284bbd6a7c38c108dded1b813a");
assert.equal(JSON.parse(inputs).generatedAt, generatedAt);
await mkdir(resolve(root, ".cache"), { recursive: true });
const staging = await mkdtemp(resolve(root, ".cache/heatlens-case-"));

async function capture(browser, manifest, audience, score, actionId) {
  const page = await browser.newPage({
    viewport: { width: 560, height: 2400 }, deviceScaleFactor: 2,
    timezoneId: "Europe/Berlin", locale: "en-GB", reducedMotion: "reduce"
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  // Intercept the whole preview in this page, including navigation. No HTTP port is bound.
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (/^\/assets\/live\/[\w/-]+\.json$/.test(url.pathname)) {
      return route.fulfill({ path: resolve(staging, url.pathname.slice("/assets/live/".length)) });
    }
    if (/^\/(heatwave-[\w-]+|vendor\/(d3\.min|leaflet))\.(html|js|css)$/.test(url.pathname)) {
      return route.fulfill({ path: resolve(root, url.pathname.slice(1)) });
    }
    errors.push(url.pathname);
    return route.abort();
  });
  await page.clock.setFixedTime(new Date(asOf));
  const query = new URLSearchParams({
    lang: "en", level: "district", state: "DE2", district: "DE212", date: "2026-12-31", audience, detail: "technical"
  });
  await page.goto(origin + "/heatwave-demo.html?" + query);
  await page.locator("#region-title").filter({ hasText: "München" }).waitFor();
  const first = page.locator("#action-list li").first();
  await first.waitFor();
  const clip = await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
    const top = document.querySelector("#results-view").getBoundingClientRect().top;
    const bottom = document.querySelector(".action-block").getBoundingClientRect().bottom;
    const y = Math.floor(top) - 8;
    return { x: 0, y, width: window.innerWidth, height: Math.ceil(bottom) + 8 - y };
  });
  const png = await page.screenshot({ clip, animations: "disabled" });

  const pending = page.waitForEvent("download");
  await page.locator("#export-view").click();
  const saved = JSON.parse(await readFile(await (await pending).path(), "utf8"));
  assert.equal(saved.exportedAt, asOf);
  assert.equal(saved.model.snapshotId, manifest.snapshotId);
  assert.equal(saved.model.guidanceStatus, "current");
  assert.equal(saved.model.guidanceWindow.guidanceLimit, "source");
  assert.equal(saved.model.guidanceWindow.firstSource, "radolan");
  assert.equal(saved.model.guidanceWindow.pauseAt, "2026-12-31T12:50:00.001Z");
  assert.equal(saved.region.id, query.get("district"));
  assert.equal(saved.view.date, query.get("date"));
  assert.equal(saved.view.language, "en");
  assert.equal(saved.view.decisionLens, audience);
  assert.equal(saved.view.explanationMode, "technical");
  assert.equal(saved.risk.score, score);
  assert.equal(await page.locator("#risk-level").innerText(), "Low " + score);
  assert.equal(saved.guidance.actionIds[0], actionId);
  assert.equal(await first.getAttribute("data-action"), actionId);
  assert.deepEqual(errors, []);
  console.log(audience, clip, saved.risk.score, saved.guidance.actionIds[0], await first.innerText());
  await page.close();
  return png;
}

try {
  const snapshotPath = resolve(staging, "forecast.json");
  await writeFile(snapshotPath, inputs);
  const manifest = await buildHeatlensAssets({ outputDirectory: staging, snapshotPath });
  assert.equal(manifest.modelVersion, "0.9.0-evidence");
  assert.equal(manifest.snapshotId, "20261231062059-bbdc2b8e2974");
  console.log(manifest.snapshotId, manifest.generatedAt);
  const browser = await chromium.launch();
  try {
    const residents = await capture(browser, manifest, "residents", 11, "residents.routine");
    const farmers = await capture(browser, manifest, "farmers", 16, "farm.overview");
    await writeFile(resolve(output, "heatlens-residents.png"), residents);
    await writeFile(resolve(output, "heatlens-farmers.png"), farmers);
  } finally {
    await browser.close();
  }
} finally {
  await rm(staging, { recursive: true });
}
