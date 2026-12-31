import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

let manifest;
test.beforeAll(async () => {
  manifest = JSON.parse(await readFile(new URL("../../assets/live/manifest.json", import.meta.url), "utf8"));
});
const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=", "base64");
const bavaria = "**/states/DE2.json";
const errors = new WeakMap();
test.beforeEach(async ({ page }) => {
  errors.set(page, []);
  page.on("pageerror", (error) => errors.get(page).push(error.message));
  await page.route("https://tile.openstreetmap.org/**", (route) => route.fulfill({ contentType: "image/png", body: tile }));
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function exported(page) {
  const download = page.waitForEvent("download");
  await page.locator("#export-view").click();
  return JSON.parse(await readFile(await (await download).path(), "utf8"));
}

async function verifyBasin(page, { state, district, basin, name, stateName, stateIds }) {
  await expect(page.locator("#region-select")).toHaveValue(basin);
  await expect(page.locator("#scope-breadcrumbs")).toContainText(name);
  await expect(page.locator("#map-title")).toHaveText(`${name} - sub-basins`);
  await expect(page.locator("#official-warning-heading")).toContainText(`${stateName} ·`);
  await expect(page.locator("#official-warning-context")).toContainText(`State context: ${stateName}.`);
  await expect(page.locator("#official-warning-context")).toContainText("not been matched to this local selection");
  await expect(page.locator("#official-warning-context")).toContainText("also extends into");
  const params = new URL(page.url()).searchParams;
  expect([params.get("state"), params.get("district"), params.get("basin")]).toEqual([state, district, basin]);
  const snapshot = await exported(page);
  expect(snapshot.region).toMatchObject({ id: basin, stateId: state, districtId: district, intersectingStateIds: stateIds });
  expect(snapshot.warningContext).toMatchObject({
    stateId: state, locallyMatched: false, actionOptions: { heatWarningCount: 0, rainWarningCount: 0 }
  });
}

test("Bayern selects the local overlap, offers Neu-Ulm and preserves both cold and warm links", async ({ page }) => {
  const requests = [];
  page.on("request", (request) => {
    if (request.url().includes("/states/")) requests.push(new URL(request.url()).pathname.split("/").at(-1));
  });
  const first = { state: "DE2", district: "DE27C", basin: "2080467740", name: "Unterallgäu", stateName: "Bayern", stateIds: ["DE1", "DE2"] };
  await page.goto("/heatwave-demo.html?lang=en&state=DE2");
  await page.locator('[data-level="basin"]').click();
  await expect(page.locator('#region-select option[value="2080467740"]')).toHaveText("Sub-basin 22799970");
  await page.locator("#region-select").selectOption(first.basin);
  await verifyBasin(page, first);
  const local = { ...first, district: "DE279", name: "Neu-Ulm" };
  await page.locator("#basin-district-select").selectOption(local.district);
  await verifyBasin(page, local);
  await page.locator("#share-view").click();
  const shared = page.url();
  await page.reload();
  await verifyBasin(page, local);
  expect(requests).toEqual(["DE2.json", "DE2.json"]);
  // Load the primary state into the same page, then restore the shared view.
  await page.evaluate(() => {
    history.pushState(null, "", "?lang=en&level=basin&basin=2080467740");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.locator("#map-title")).toContainText("Alb-Donau-Kreis");
  await expect(page.locator("#official-warning-context")).toContainText("no administrative area");
  await page.goBack();
  await expect(page).toHaveURL(shared);
  await verifyBasin(page, local);
  expect(requests).toEqual(["DE2.json", "DE2.json", "DE1.json"]);
});

test("Gera uses Thüringen warnings and keeps the map text on detail, language and hourly changes", async ({ page }) => {
  const start = Date.parse(manifest.generatedAt) + 60_000;
  await page.clock.install({ time: new Date(start) });
  await page.goto("/heatwave-demo.html?lang=en&level=basin&state=DEG&district=DEG02&basin=2080396040");
  await verifyBasin(page, { state: "DEG", district: "DEG02", basin: "2080396040", name: "Gera, Kreisfreie Stadt",
    stateName: "Thüringen", stateIds: ["DED", "DEE", "DEG"] });
  await page.locator("#evidence-details > summary").click();
  await page.locator('[data-detail="technical"]').click();
  await expect(page.locator("#map-title")).toContainText("Gera, Kreisfreie Stadt - sub-basins");
  await expect(page.locator("#map-status")).toContainText("visible basins");
  await page.locator('[data-language="de"]').click();
  await page.locator('[data-detail="plain"]').click();
  await page.clock.fastForward(65 * 60_000);
  await expect(page.locator("#official-warning-context")).toContainText("Bundeslandkontext: Thüringen.");
  await expect(page.locator("#map-title")).toContainText("Gera, Kreisfreie Stadt - Teileinzugsgebiete");
  await expect(page.locator("#map-status")).toContainText("sichtbare Teileinzugsgebiete");
  await expect(page.locator("#region-select")).toHaveValue("2080396040");
  expect((await exported(page)).region.districtId).toBe("DEG02");
});

test("a superseded regional response cannot replace the last chosen region or its warning scope", async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(bavaria, async (route) => {
    await gate;
    await route.continue();
  });
  const requested = page.waitForRequest(bavaria);
  const completed = page.waitForResponse(bavaria);
  await page.goto("/heatwave-demo.html?lang=en&level=basin&state=DE2&district=DE279&basin=2080467740");
  await requested;
  try {
    const search = page.locator("#location-search");
    await search.fill("DEG02");
    await search.press("Enter");
    await expect(page.locator("#region-title")).toHaveText("Gera, Kreisfreie Stadt");
  } finally { release(); }
  await (await completed).finished();
  await expect(page.locator("#official-warning-context")).toContainText("State context: Thüringen.");
  await expect(page.locator("#map-title")).toContainText("Thüringen");
  await expect(page.locator("#region-select")).toHaveValue("DEG02");
  expect((await exported(page)).region).toMatchObject({ id: "DEG02", stateId: "DEG", districtId: "DEG02" });
});

test("a map drawing error after lookup restores the prior selection, result and URL before retry", async ({ page }) => {
  await page.goto("/heatwave-demo.html?lang=en&level=district&state=DE2&district=DE279");
  await expect(page.locator("#region-title")).toHaveText("Neu-Ulm");
  const url = page.url();
  const previous = await page.locator("#region-summary").textContent();
  // Fail exactly once after the new data and labels have been prepared.
  await page.evaluate(() => {
    const geo = window.L.GeoJSON.prototype;
    const addTo = geo.addTo;
    geo.addTo = function () {
      geo.addTo = addTo;
      throw new Error("Injected map drawing failure");
    };
  });
  await page.locator('[data-level="basin"]').click();
  await expect(page.locator("#retry-load")).toBeVisible();
  await expect(page.locator("#map-title")).toContainText("Bayern - districts");
  await expect(page.locator("#region-select")).toHaveValue("DE279");
  await expect(page.locator("#region-summary")).toHaveText(previous);
  expect(page.url()).toBe(url);
  expect((await exported(page)).view.spatialLevel).toBe("district");
  await page.locator("#retry-load").click();
  await expect(page.locator("#map-title")).toHaveText("Neu-Ulm - sub-basins");
  await expect(page.locator("#retry-load")).toBeHidden();
});

for (const fail of [false, true]) {
  test(`rapid field and date changes ${fail ? "roll back on 503 and retry together" : "merge during slow loading"}`, async ({ page }) => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let unavailable = fail;
    let requests = 0;
    await page.route(bavaria, async (route) => {
      requests++;
      await gate;
      return unavailable ? route.fulfill({ status: 503, body: "{}" }) : route.continue();
    });
    const [original, date] = manifest.forecastDates;
    await page.goto(`/heatwave-demo.html?lang=en&audience=farmers&state=DE2&date=${original}`);
    await expect(page.locator("#region-title")).toHaveText("Bayern");
    await page.locator("#personalisation-settings > summary").click();
    const initialUrl = page.url();
    const initialSummary = await page.locator("#region-summary").textContent();
    try {
      await page.locator("#crop-profile").selectOption("maize");
      await expect(page.locator("#heat-map")).toHaveAttribute("aria-busy", "true");
      await page.locator("#soil-profile").selectOption("sand");
      await page.locator(`#date-window [data-date="${date}"]`).click();
      await expect(page.locator("#crop-profile")).toHaveValue("maize");
      await expect(page.locator("#soil-profile")).toHaveValue("sand");
      expect(page.url()).toBe(initialUrl);
    } finally { release(); }
    if (fail) {
      await expect(page.locator("#retry-load")).toBeVisible();
      await expect(page.locator("#crop-profile")).toHaveValue("dominant");
      await expect(page.locator("#soil-profile")).toHaveValue("local");
      await expect(page.locator("#forecast-date")).toHaveValue(original);
      await expect(page.locator("#region-summary")).toHaveText(initialSummary);
      expect(page.url()).toBe(initialUrl);
      expect((await exported(page)).view.fieldContext).toMatchObject({ crop: "dominant", soil: "local" });
      unavailable = false;
      await page.locator("#retry-load").click();
    }
    await expect(page.locator("#heat-map")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator("#crop-profile")).toHaveValue("maize");
    await expect(page.locator("#soil-profile")).toHaveValue("sand");
    await expect(page.locator("#forecast-date")).toHaveValue(date);
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toMatchObject({ crop: "maize", soil: "sand", date });
    expect((await exported(page)).view).toMatchObject({ date, fieldContext: { crop: "maize", soil: "sand" } });
    expect(requests).toBe(fail ? 3 : 1);
  });
}

test("mobile map fits the real Bayern bounds after a hidden load and preserves manual zoom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/vendor/leaflet.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}\nL.Map.addInitHook(function () { window.testMap = this; });` });
  });
  let unavailable = true;
  await page.route(bavaria, (route) => unavailable ? route.fulfill({ status: 503, body: "{}" }) : route.continue());
  await page.goto("/heatwave-demo.html?lang=de&level=district&state=DE2&district=DE212");
  await expect(page.locator("#retry-load")).toBeVisible();
  await page.locator("#map-tab").click();
  await expect(page.locator("#view-feedback")).toContainText("bisherige Ansicht");
  unavailable = false;
  await page.locator("#retry-load").click();
  await page.locator("#results-tab").click();
  await expect(page.locator("#region-title")).toContainText("München");
  await page.reload();
  await expect(page.locator("#region-title")).toContainText("München");
  await expect(page.locator("#heat-map")).toBeHidden();
  await page.locator("#map-tab").click();
  const fits = () => page.evaluate(() => {
    const map = window.testMap;
    if (!map.getZoom()) return false;
    let scope;
    map.eachLayer((layer) => {
      if (layer instanceof window.L.GeoJSON && layer.options.interactive === false) scope = layer.getBounds();
    });
    return !!scope && map.getBounds().contains(scope) && map.getZoom() > 5;
  });
  await expect.poll(fits).toBe(true);
  const fitted = await page.evaluate(() => window.testMap.getZoom());
  await page.locator(".leaflet-control-zoom-in").click();
  await expect.poll(() => page.evaluate(() => window.testMap.getZoom())).toBeGreaterThan(fitted);
  const zoomed = await page.evaluate(() => window.testMap.getZoom());
  await page.locator("#results-tab").click();
  await page.locator("#map-tab").click();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.testMap.getZoom())).toBe(zoomed);
  await page.setViewportSize({ width: 430, height: 844 });
  await expect.poll(fits).toBe(true);
});
