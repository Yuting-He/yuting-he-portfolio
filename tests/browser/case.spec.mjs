import { test, expect } from "@playwright/test";

test("the saved Munich case works independently of today’s forecast, clock and live map", async ({ page }) => {
  const unexpected = [];
  page.on("pageerror", error => unexpected.push(error.message));
  page.on("request", r => {
    if (r.url().includes("/assets/live/") || !r.url().startsWith("http://127.0.0.1:")) unexpected.push(r.url());
  });
  await page.clock.setFixedTime(new Date("2031-07-08T11:00:00Z"));
  await page.goto("/heatlens-case.html");
  const result = page.getByRole("status");
  await expect(result).toContainText("Guidance paused");
  for (const [time, status, age] of [["11:52", "available", "6 h 02 min"], ["13:50", "available", "8 h 00 min"],
    ["13:51", "paused", "8 h 01 min"]]) {
    const button = page.getByRole("button", { name: time });
    await button.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(result).toContainText(time + " · Guidance " + status);
    await expect(result).toContainText(age);
  }
  for (const [role, score] of [["Farmers", "16"], ["Residents", "11"]]) {
    await page.getByRole("button", { name: role }).press("Space");
    const figure = page.getByRole("figure");
    await expect(figure).toHaveCount(1);
    await expect(figure).toContainText(role + " · " + score + " / 100");
    await figure.scrollIntoViewIfNeeded();
    await expect.poll(() => figure.locator("img").evaluate(i => i.naturalWidth)).toBe(1120);
    expect(await figure.locator("img").evaluate(img => img.naturalHeight === Number(img.getAttribute("height")))).toBe(true);
  }
  await page.locator("summary").click();
  for (const width of [1440, 900, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(unexpected).toEqual([]);
});

test("case stays readable when scripts are disabled", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL, viewport: { width: 320, height: 680 } });
  try {
    await page.goto("/heatlens-case.html");
    await expect(page.getByRole("figure")).toHaveCount(2);
    await expect(page.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("13:51 · Guidance paused");
    await expect(page.locator("#story")).toContainText("exactly eight hours old");
  } finally { await page.close(); }
});

test("a shared visit restores the clock and role, and the return link keeps the selected interest", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/index.html?from=cv&focus=ml#heatlens-note");
  await page.getByRole("link", { name: "Replay a forecast expiry" }).click();
  await expect(page).toHaveURL(/heatlens-case\.html\?focus=ml$/, { timeout: 2000 });
  await page.getByRole("button", { name: "13:50" }).click();
  await page.getByRole("button", { name: "Farmers" }).click();
  const saved = new URL(page.url());
  expect(saved.searchParams.get("visit")).toBe("13:50");
  expect(saved.searchParams.get("role")).toBe("farmers");
  await page.reload();
  await expect(page.getByRole("status")).toContainText("13:50 · Guidance available");
  await expect(page.getByRole("figure")).toContainText("Farmers · 16");
  await page.getByRole("link", { name: "Back to the portfolio" }).click();
  await expect(page).toHaveURL(/index\.html\?focus=ml#heatlens-note$/);
  await expect(page.locator('[data-focus="ml"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#heatlens-note h4")).toBeInViewport();
  await page.goto("/heatlens-case.html?focus=constructor&visit=19:20&role=invalid&return=https://example.com");
  await expect(page.getByRole("status")).toContainText("13:51 · Guidance paused");
  await expect(page.getByRole("figure")).toContainText("Residents · 11");
  await expect(page.locator("header .name")).toHaveAttribute("href", "./index.html#heatlens-note");
});

test("portfolio, saved case and workbench method link both ways", async ({ page }) => {
  await page.route("https://**/*", route => route.abort());
  await page.goto("/index.html#heatlens-note");
  await page.locator("#heatlens-note a[href='./heatlens-case.html']").click();
  await page.getByRole("link", { name: "Read the method" }).click();
  await expect(page.locator("#method .method-grid")).toBeVisible();
  await page.locator("#method a[href='./heatlens-case.html']").click();
  await page.getByRole("link", { name: "Back to the portfolio" }).click();
  await expect(page.locator("#heatlens-note")).toBeVisible();
  await expect(page).toHaveURL(/#heatlens-note$/);
});
