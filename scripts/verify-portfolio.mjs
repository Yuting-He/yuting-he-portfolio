// Run after assemble-site.mjs. Serve only files from the assembled artifact,
// under the same subpath as GitHub Pages. Never rebuild a release during verification.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

const directory = resolve(process.argv[2] ?? fileURLToPath(new URL("../_site", import.meta.url)));
const listing = JSON.parse(await readFile(resolve(directory, "site-files.json"), "utf8"));
const paths = new Set(listing.files);
const prefix = "/yuting-he-portfolio/";
const cv = "assets/Yuting_He_CV.pdf";
assert.ok(paths.has(cv), "Missing public CV in site-files.json");
const pdf = await readFile(resolve(directory, cv));
assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
const errors = [];
const browser = await chromium.launch();
// Chromium handles <a download> outside Playwright's page routes, even in
// offline mode. Expose just this one file to the local download manager.
const downloadServer = createServer((request, response) => {
  if (request.url !== prefix + cv) return response.writeHead(404).end();
  response.writeHead(200, { "Content-Type": "application/pdf" }).end(pdf);
});

try {
  downloadServer.listen(0, "127.0.0.1");
  await once(downloadServer, "listening");
  const base = "http://127.0.0.1:" + downloadServer.address().port + prefix;
  const page = await browser.newPage({
    offline: true, serviceWorkers: "block", locale: "en-GB", timezoneId: "Europe/Berlin",
    reducedMotion: "reduce"
  });
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    // The map's external basemap isn't part of the artifact.
    if (url.origin === "https://tile.openstreetmap.org") return route.abort();
    const relative = url.pathname.slice(prefix.length) || "index.html";
    if (!url.href.startsWith(base) || !paths.has(relative)) {
      errors.push("Unexpected resource: " + url.href);
      return route.abort();
    }
    await route.fulfill({ path: resolve(directory, relative) });
  });

  async function openFocus(focus, project) {
    await page.goto(base + (focus === "overview" ? "" : "?focus=" + focus));
    await expect(page.locator('#focus-choices button[aria-pressed="true"]')).toHaveAttribute("data-focus", focus);
    const lead = page.locator("#project-list > article:first-child");
    await expect(lead).toHaveAttribute("id", project);
    await lead.locator(".primary").click();
  }

  await openFocus("overview", "heatlens");
  await expect(page.locator("#location-search")).toBeEnabled();

  await openFocus("risk", "heatlens");
  await expect(page.locator("#region-title")).toContainText("München");
  await expect(page.locator('[data-detail="technical"]')).toHaveAttribute("aria-pressed", "true");

  await openFocus("tools", "gridscout");
  await page.locator('[data-chapter="5"]').click();
  await expect(page.locator("#story-why")).toContainText("LINE_015");

  await openFocus("ml", "drought");
  await expect(page.locator("#research")).toBeInViewport();
  await expect(page.locator("#research")).toContainText("CAMELS-DE");
  await expect(page.locator("#drought .secondary")).toHaveAttribute("href", "./" + cv + "#page=2");
  await expect(page.locator("header nav a[href$='.pdf']")).toHaveAttribute("href", "./" + cv);

  await page.locator("header nav a[href='#contact']").click();
  await expect(page.locator("#contact-title")).toBeInViewport();
  // Verify outbound destinations without opening a mail client or contacting external sites.
  await expect(page.locator("#contact .email")).toHaveAttribute("href", "mailto:yutingh19@gmail.com");
  await expect(page.getByRole("link", { name: /LinkedIn/ })).toHaveAttribute("href", "https://www.linkedin.com/in/yuting-he-945473214/");
  const cvLink = page.locator("#contact a[download]");
  assert.equal(await cvLink.evaluate(link => link.href), base + cv);
  const download = page.waitForEvent("download");
  await cvLink.click();
  const downloaded = await readFile(await (await download).path());
  assert.ok(downloaded.equals(pdf), "Downloaded CV differs from the assembled PDF");
  assert.deepEqual(errors, []);
  console.log("Verified all four portfolio paths, both projects, the research note, contact links and the CV download offline.");
} finally {
  downloadServer.close();
  await browser.close();
}
