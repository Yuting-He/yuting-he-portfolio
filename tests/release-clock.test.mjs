import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { berlinDate, nextBerlinMidnight } from "../heatwave-freshness.js";
import { crossedMidnight, requestRecovery, waitForStableDay } from "../scripts/release-clock.mjs";
import { checkLiveFreshness } from "../scripts/check-live-freshness.mjs";

for (const [season, midnight] of [["winter", "2026-12-23T23:00:00Z"], ["summer", "2026-06-23T22:00:00Z"]]) {
  test(season + " Berlin midnight stops stale publication and permits only one recovery", async t => {
    const boundary = Date.parse(midnight);
    let now = boundary - 75_000;
    const generated = now;
    const iso = new Date(now).toISOString();
    const available = { status: "available", validAt: iso };
    const dates = Array.from({ length: 9 }, (_, i) =>
      new Date(Date.parse(berlinDate(now)) + (i - 2) * 86_400_000).toISOString().slice(0, 10));
    const data = { generatedAt: iso, forecast: { pastDays: 2, forecastDays: 7, dates },
      observations: { radolan: { ...available, periodEnd: iso }, dwdTemperature: { ...available, observedAt: iso } },
      soilMoisture: { ufz: available, dwd: available } };
    assert.equal(checkLiveFreshness(data, now).status, "ready");
    assert.equal(nextBerlinMidnight(now), boundary);
    await waitForStableDay({ now: () => now, wait: async delay => { now += delay; } });
    assert.equal(now, boundary + 1000);
    const after = checkLiveFreshness(data, boundary + 7000);
    assert.equal(after.status, "blocked");
    assert.equal(after.dateChanged, true);
    assert.equal(after.issues.length, 1);
    assert.equal(crossedMidnight(generated, now), true);
    const dir = await mkdtemp(join(tmpdir(), "heatlens-midnight-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const env = { GITHUB_REF: "refs/heads/main", GITHUB_RUN_ID: "514", GITHUB_EVENT_NAME: "schedule",
      HEATLENS_ATTEMPT: "primary", GITHUB_OUTPUT: join(dir, "outputs") };
    assert.equal(await requestRecovery(generated, now, env), true);
    for (const change of [{ HEATLENS_ATTEMPT: "recovery" }, { GITHUB_EVENT_NAME: "push" },
      { GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_REF: "refs/heads/fork" }]) {
      assert.equal(await requestRecovery(generated, now, { ...env, ...change }), false);
    }
    assert.equal(await requestRecovery(now, now + 60_000, env), false);
    assert.equal(await requestRecovery(generated, now + 12 * 3_600_000, env), false);
    assert.equal(await readFile(env.GITHUB_OUTPUT, "utf8"), "rollover=514-" + after.currentDate + "\n");
    // Relabelling an old input cannot pass as a freshly acquired window.
    assert.equal(checkLiveFreshness({ ...data, generatedAt: new Date(now).toISOString() }, now).status, "blocked");
    const reloaded = { ...data, generatedAt: new Date(now).toISOString(), forecast: { ...data.forecast,
      dates: dates.map(date => new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10)) } };
    assert.equal(checkLiveFreshness(reloaded, now).status, "ready");
  });
}

test("Berlin calendar recognises both daylight-saving transitions and skips an unnecessary wait", async () => {
  for (const [start, hours] of [["2026-03-28T23:00Z", 23], ["2026-10-24T22:00Z", 25]]) {
    const instant = Date.parse(start);
    assert.equal(nextBerlinMidnight(instant) - instant, hours * 3_600_000);
    await waitForStableDay({ now: () => instant, wait: async () => assert.fail("not close to midnight") });
  }
});
