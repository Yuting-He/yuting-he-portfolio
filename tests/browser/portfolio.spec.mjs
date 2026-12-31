import { test, expect } from "@playwright/test";

const transparentTile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=", "base64");
const pageErrors = new WeakMap();

test.use({ reducedMotion: "reduce" });

test.beforeEach(async ({ page }) => {
  pageErrors.set(page, []);
  page.on("pageerror", (error) => pageErrors.get(page).push(error.message));
  await page.route(/https:\/\/(?:[abc]\.)?tile\.openstreetmap\.org\//, (route) => route.fulfill({
    status: 200, contentType: "image/png", body: transparentTile
  }));
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page), "No unhandled script errors while using the portfolio and project entry pages").toEqual([]);
});

async function expectNoHorizontalOverflow(page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), {
    message: "The page fits the viewport without document-wide horizontal scrolling"
  }).toBeLessThanOrEqual(1);
}

async function followSectionLink(page, id, headingSelector) {
  await page.locator(`nav a[href="#${id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#${id}$`));
  const heading = page.locator(headingSelector);
  await expect(heading).toBeVisible();
  await expect.poll(async () => {
    const [header, title, viewport] = await Promise.all([
      page.locator("header.site-header").boundingBox(), heading.boundingBox(),
      page.evaluate(() => ({ height: window.innerHeight }))
    ]);
    return Boolean(header && title && title.y >= header.y + header.height + 2 && title.y < viewport.height);
  }, { message: `The ${id} heading is visible below the sticky navigation` }).toBe(true);
}

for (const width of [360, 390, 430]) {
  test(`mobile portfolio navigation and project screenshots fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const response = await page.goto("/index.html");
    expect(response.status()).toBe(200);
    await expect(page.locator("body")).toHaveClass(/\bportfolio\b/);
    await expectNoHorizontalOverflow(page);

    await followSectionLink(page, "projects", "#projects-title");
    const projects = page.locator("section#projects article[id]");
    await expect(projects.nth(0)).toHaveAttribute("id", "heatlens");
    await expect(projects.nth(1)).toHaveAttribute("id", "gridscout");

    const screenshots = page.locator('#projects img[src*="assets/portfolio/"][src$=".webp"]');
    expect(await screenshots.count(), "Both featured projects expose real screenshot assets").toBeGreaterThanOrEqual(2);
    for (const image of await screenshots.all()) {
      await expect(image).toHaveAttribute("src", /assets\/portfolio\/.+\.webp$/);
      await expect(image).toHaveAttribute("alt", /\S/);
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((element) => element.complete && element.naturalWidth > 0), {
        message: "The project screenshot downloads and decodes successfully"
      }).toBe(true);
    }
    await expectNoHorizontalOverflow(page);

    await followSectionLink(page, "experience", "#experience-title");
    await followSectionLink(page, "education", "#education h2");
    await expectNoHorizontalOverflow(page);
  });
}

test("desktop project cards open the actual HeatLens and GridScout pages", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/index.html#projects");
  const heatlens = page.locator('article#heatlens a[href="./heatwave-demo.html"]').first();
  await expect(heatlens).toBeVisible();
  await heatlens.click();
  await expect(page).toHaveURL(/\/heatwave-demo\.html(?:[?#].*)?$/);
  await expect(page).toHaveTitle(/HeatLens Germany/);
  // The entry path must work independently of whether the saved data is fresh.
  await expect(page.locator("#demo-title")).toBeVisible();
  await expect(page.locator("#application")).toBeVisible();

  await page.goto("/index.html#projects");
  const gridscout = page.locator('article#gridscout a[href="./watt-hackathon/index.html"]').first();
  await expect(gridscout).toBeVisible();
  await gridscout.click();
  await expect(page).toHaveURL(/\/watt-hackathon\/index\.html(?:[?#].*)?$/);
  await expect(page).toHaveTitle(/GridScout/);
  await expect(page.locator("#page-showcase h1")).toBeVisible();
});

test("keyboard users can skip navigation and activate the primary project entrance", async ({ page }) => {
  await page.goto("/index.html");
  const skip = page.locator('a[href="#top"]').filter({ hasText: /skip/i });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#top")).toBeFocused();

  const primary = page.locator('#project-list article:first-child a.primary[href="./heatwave-demo.html"]');
  // Follow the real tab order rather than programmatically focusing the CTA.
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press("Tab");
    if (await primary.evaluate((element) => element === document.activeElement)) break;
  }
  await expect(primary).toBeFocused();
  await expect(primary).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/heatwave-demo\.html(?:[?#].*)?$/);
  await expect(page.locator("#demo-title")).toBeVisible();
});

const paths = {
  overview: { ids: ["heatlens", "gridscout", "drought"], title: "HeatLens Germany", invitation: "Get in touch" },
  risk: { ids: ["heatlens", "drought", "gridscout"], title: "Rivers across borders", invitation: "hydrology and spatial risk" },
  ml: { ids: ["drought", "gridscout", "heatlens"], title: "Drought prediction", invitation: "forecasting and validation" },
  tools: { ids: ["gridscout", "heatlens", "drought"], title: "GridScout", invitation: "decision tools" }
};

async function checkPath(page, focus) {
  const { ids, title, invitation } = paths[focus];
  await expect(page.locator('#focus-choices button[aria-pressed="true"]')).toHaveAttribute("data-focus", focus);
  expect(await page.locator("#project-list > article").evaluateAll(nodes => nodes.map(node => node.id))).toEqual(ids);
  await expect(page.locator("#project-list article:first-child h3")).toHaveText(title);
  await expect(page.locator("#contact-title")).toContainText(invitation);
  await expect(page.locator("#project-list .primary:visible")).toHaveCount(3);
  await expect(page.locator("#heatlens > figure")).toHaveAttribute("id", focus === "risk" ? "munich-map" : "heatlens-screen");
  await expect(page.locator("#heatlens .primary")).toHaveAttribute("href", focus === "risk"
    ? "./heatwave-demo.html?lang=en&level=district&state=DE2&district=DE212&detail=technical" : "./heatwave-demo.html");
}

for (const width of [320, 360, 390, 430, 600, 768, 1024, 1366]) {
  test(`all four reading paths fit ${width}px and keep the first action in reach`, async ({ page }) => {
    const height = width >= 1024 ? 768 : 844;
    await page.setViewportSize({ width, height });
    const requests = [];
    page.on("request", r => requests.push(new URL(r.url()).pathname));
    await page.goto("/index.html");
    const choices = page.locator("#focus-choices button");
    await expect(choices).toHaveCount(4);
    await expect(page.locator("h1")).toHaveText("Yuting He");
    const ids = await page.locator("[id]").evaluateAll(nodes => nodes.map(node => node.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["top", "projects", "heatlens", "gridscout", "research", "experience", "education", "skills", "contact"]) {
      expect(ids).toContain(id);
    }
    const boxes = await choices.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect()));
    expect(boxes.every(box => box.height >= 44)).toBe(true);
    expect(new Set(boxes.map(box => box.y)).size).toBe(width < 760 ? 2 : 1);
    for (const focus of Object.keys(paths)) {
      const button = page.locator(`[data-focus="${focus}"]`);
      await button.click();
      await checkPath(page, focus);
      await expect(button).toBeFocused();
      // Include lazy screenshots and the overlap map even when their note is collapsed.
      // Scrolling to each image would invalidate the first-screen checks below.
      const decoded = await page.locator(".hero img, #project-list img").evaluateAll(async images =>
        Promise.all(images.map(async image => {
          image.loading = "eager";
          await image.decode();
          return new URL(image.currentSrc).pathname.split("/").pop();
        })));
      expect(decoded).toContain(width <= 640 ? "hero-mobile.webp" : "hero-desktop.webp");
      expect(decoded).toContain("munich-overlap.svg");
      for (const project of ["gridscout-replay", "heatlens-workbench"]) {
        expect(decoded).toContainEqual(expect.stringMatching(new RegExp("^" + project + "(-small)?\\.webp$")));
      }
      const positions = await choices.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect()));
      expect(positions.map(({ x, width, height }) => [x, width, height])).toEqual(
        boxes.map(({ x, width, height }) => [x, width, height]));
      await expectNoHorizontalOverflow(page);
      const primary = page.locator("#project-list article:first-child .primary");
      if (width === 390 || width === 1366) {
        const box = await primary.boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        expect(await page.evaluate(() => scrollY)).toBe(0);
      }
    }
    expect(requests.some(path => /assets\/live|leaflet|heatwave-.*\.js/.test(path))).toBe(false);
  });
}

test("focus links preserve unrelated state, restore history and ignore unknown inputs", async ({ page }) => {
  await page.goto("/index.html?from=cv&focus=__proto__#projects");
  await checkPath(page, "overview");
  await page.locator('[data-focus="ml"]').click();
  await expect(page).toHaveURL(/\?from=cv&focus=ml#projects$/);
  await expect(page.locator("#focus-status")).toContainText("Drought prediction");
  const count = await page.evaluate(() => history.length);
  await page.locator('[data-focus="ml"]').click();
  expect(await page.evaluate(() => history.length)).toBe(count);
  await page.reload();
  await checkPath(page, "ml");
  await page.locator('[data-focus="tools"]').click();
  await page.locator('[data-focus="overview"]').click();
  await expect(page).toHaveURL(/\?from=cv#projects$/);
  await page.goBack();
  await checkPath(page, "tools");
  await page.goBack();
  await checkPath(page, "ml");
  await page.goForward();
  await checkPath(page, "tools");
  await page.goto("/index.html?focus=");
  await checkPath(page, "overview");
  await page.evaluate(() => {
    for (const key of ["risk", "ml", "tools", "risk", "overview"]) document.querySelector('[data-focus="' + key + '"]').click();
  });
  await checkPath(page, "overview");
  await expect(page.locator("#heatlens .secondary")).toHaveAttribute("href", "#heatlens-note");
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("keyboard and shared URLs reach the right article, study note and evidence", async ({ page }) => {
  await page.goto("/index.html?focus=ml#gridscout");
  await checkPath(page, "ml");
  await expect(page.locator("#gridscout-title")).toBeInViewport();
  const header = await page.locator(".site-header").boundingBox();
  expect((await page.locator("#gridscout-title").boundingBox()).y).toBeGreaterThan(header.height);
  await page.locator('[data-focus="risk"]').focus();
  await page.keyboard.press("Space");
  await checkPath(page, "risk");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await checkPath(page, "ml");
  await expect(page.locator('[data-focus="ml"]')).toBeFocused();
  await page.locator("#drought .primary").click();
  await expect(page.locator("#research")).toBeInViewport();
  await expect(page.locator("#research")).toContainText("CAMELS-DE");
  await page.reload();
  await expect(page.locator("#research")).toBeInViewport();
  await expect(page.locator("#drought .secondary")).toHaveAttribute("href", "./assets/Yuting_He_CV.pdf#page=2");
  await page.locator("#research .diagram-link").click();
  await expect(page.locator("#validation-design")).toBeFocused();
  await expect(page.locator("#validation-design figcaption")).toContainText("Conceptual");
  await expect(page.locator("#validation-design .validation")).toBeInViewport();
  await page.goto("/index.html?focus=tools");
  await page.locator("#gridscout .secondary").click();
  await expect(page.locator("#gridscout-note")).toBeInViewport();
  await page.locator("#gridscout .primary").click();
  await expect(page.locator("#play-toggle")).toBeEnabled();
  await expect(page.locator("#evidence-link")).toBeEnabled();
});

test("the two inspection examples match their received evidence in the mission replay", async ({ page }) => {
  await page.goto("/index.html?focus=tools#gridscout-note");
  const note = page.locator("#gridscout-note");
  await expect(note).toBeVisible();
  await expect(note).toContainText("LINE_058");
  await expect(note).toContainText("T+51");
  await expect(note).toContainText("beyond Drone 4’s viewing radius");
  await expect(note.locator("caption")).toContainText("LINE_015 · T+82");
  const estimates = await note.locator(".replay-evidence td").allTextContents();
  expect(estimates).toHaveLength(3);
  await note.getByRole("link", { name: /Replay the mission/ }).click();
  await page.locator('[data-chapter="4"]').click();
  await expect(page.locator("#story-what")).toContainText("LINE_058 stays Unknown");
  await page.locator('[data-chapter="5"]').click();
  await expect(page.locator("#story-why")).toContainText("LINE_015 lies beyond its nearby viewing radius");
  await expect(page.locator("#story-what")).toContainText("after the LINE_058 image result");
  await expect(page.locator('[data-chapter="5"]')).toContainText("Dispatch Drone 5");
  await page.locator('[data-chapter="8"]').click();
  const metrics = page.locator("#story-metric");
  await expect(metrics).toContainText("Continue monitoring");
  for (const estimate of estimates) await expect(metrics).toContainText(estimate);
  await page.locator("#evidence-link").click();
  await expect(page.locator("#dashboard-context")).toContainText("LINE_015 · T+82");
});

test("enlarged content fits narrow screens and keeps note headings in view", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/index.html?focus=ml");
  await page.evaluate(() => {
    document.documentElement.style.zoom = "200%";
    for (const note of document.querySelectorAll("details")) note.open = true;
  });
  await expect(page.locator(".site-header")).toHaveCSS("position", "relative");
  await expectNoHorizontalOverflow(page);
  await page.locator("#drought .primary").click();
  await expect(page.locator("#research h4")).toBeInViewport();
  await expect(page.locator("#research")).toBeFocused();
  await page.evaluate(() => { document.documentElement.style.zoom = ""; });
  await expect(page.locator(".site-header")).toHaveCSS("position", "sticky");
  await page.locator("#research .diagram-link").click();
  const diagram = await page.locator("#validation-design").boundingBox();
  expect(diagram.y).toBeGreaterThan((await page.locator(".site-header").boundingBox()).height);
});

test("the selected interest has a non-colour cue when system colours override button fills", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/index.html?focus=risk#projects");
  const selected = page.locator('#focus-choices [aria-pressed="true"]');
  await expect(selected).toHaveCSS("text-decoration-line", "underline");
  await selected.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(selected).toHaveAttribute("data-focus", "ml");
  await expect(selected).toHaveCSS("text-decoration-line", "underline");
  await expect(page.locator('[data-focus="risk"]')).toHaveCSS("text-decoration-line", "none");
});

test("the climate path opens Munich with the correct district and evidence mode", async ({ page }) => {
  await page.goto("/index.html?focus=risk");
  await checkPath(page, "risk");
  await expect.poll(() => page.locator("#munich-map img").evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  const overlaps = await (await page.request.get("/assets/basin-nuts3-crosswalk.json")).json();
  const munich = overlaps.filter(row => row.NUTS_ID === "DE212");
  expect(munich).toHaveLength(8);
  const largest = munich.sort((a, b) => b.overlap_km2 - a.overlap_km2)[0];
  const share = (100 * largest.overlap_km2 / largest.district_area_km2).toFixed(1) + "%";
  await page.locator("#heatlens summary").click();
  const method = page.locator("#heatlens-note");
  await expect(method).toContainText(largest.overlap_km2.toFixed(1) + " km²");
  await expect(method).toContainText(largest.district_area_km2.toFixed(1) + " km²");
  await expect(method).toContainText(share + " of the district");
  await expect(page.locator("#munich-map img")).toHaveAttribute("alt", new RegExp(largest.HYBAS_ID));
  await page.locator("#heatlens .primary").click();
  await expect(page.locator("#location-search")).toBeEnabled();
  await expect(page.locator("#region-title")).toContainText("München");
  await expect(page.locator('[data-detail="technical"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/district=DE212/);
});

test("the static document preserves the full overview and the research note", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false, viewport: { width: 320, height: 720 } });
  try {
    await page.goto("/index.html?focus=tools");
    await expect(page.locator("#focus-choices")).toBeHidden();
    await expect(page.locator("#projects-title")).toHaveText("Selected work");
    await expect(page.locator("#project-list h3")).toHaveText(["HeatLens Germany", "GridScout", "Drought prediction"]);
    await expect(page.locator("#heatlens .primary")).toHaveAttribute("href", "./heatwave-demo.html");
    await expect(page.locator("#gridscout .primary")).toHaveAttribute("href", "./watt-hackathon/index.html");
    await page.locator("#drought .primary").click();
    await expect(page.locator("#research")).toBeVisible();
    await page.locator("#research .diagram-link").click();
    await expect(page.locator("#validation-design")).toBeInViewport();
    await expectNoHorizontalOverflow(page);
  } finally { await page.close(); }
});
