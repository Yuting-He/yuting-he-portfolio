import test from "node:test";
import assert from "node:assert/strict";
import { actionsFor, AUDIENCES, evidenceConfidence, guidancePlan, RECOMMENDATION_POLICY_VERSION } from "../heatwave-model.js";
import { plainActionsFor, plainDecisionNote, plainLanguageSignals } from "../heatwave-language.js";
import { plainActionsForDe, plainDecisionNoteDe, plainLanguageSignalsDe, technicalGuidanceForDe } from "../heatwave-language-de.js";
import { confidenceLabel } from "../heatwave-i18n.js";

const sample = { available: true, heatScore: 0, dryStressScore: 10, wetStressScore: 36,
  completeness: 100, spatialCoverage: 100, impactScore: 12, farmGoal: "irrigation", gardenGoal: "watering" };
const ids = items => items.map(item => item.id);

for (const audience of Object.keys(AUDIENCES)) {
  for (const [status, opts] of [
    ["current", { dateKind: "today" }], ["historical", { dateKind: "past", stale: true }],
    ["paused", { dateKind: "today", stale: true }], ["current", { dateKind: "future" }]
  ]) {
    test(`${audience} · ${opts.dateKind} · ${status} shares action order across languages and detail modes`, () => {
      const plan = guidancePlan(sample, audience, opts);
      assert.equal(plan.policyVersion, RECOMMENDATION_POLICY_VERSION);
      assert.equal(plan.status, status);
      const variants = [plainActionsFor(sample, audience, opts), plainActionsForDe(sample, audience, opts),
        actionsFor(sample, audience, opts).actions, technicalGuidanceForDe(sample, audience, opts).actions];
      assert.equal(plan.actionIds.length > 0, status === "current");
      assert.equal(new Set(plan.actionIds).size, plan.actionIds.length);
      for (const actions of variants) {
        assert.deepEqual(ids(actions), plan.actionIds);
        assert.ok(actions.every(item => item.text && item.category && !/undefined|NaN/.test(item.text)));
      }
      if (status === "current") assert.notEqual(variants[0][0].text, variants[1][0].text);
    });
  }
}

test("the two December wet cases lead with rainfall, then weak and close signals resolve consistently", () => {
  for (const wetStressScore of [36, 35]) {
    const m = { ...sample, wetStressScore };
    assert.match(plainActionsFor(m, "residents")[0].text, /rainfall/);
    assert.match(plainActionsForDe(m, "residents")[0].text, /Niederschlag/);
    assert.equal(guidancePlan(m, "residents").actionIds[0], "residents.wet");
  }
  assert.equal(guidancePlan({ ...sample, wetStressScore: 34 }, "residents").signal, "routine");
  assert.equal(guidancePlan({ ...sample, heatScore: 38 }, "residents").reason, "close");
  assert.equal(guidancePlan({ ...sample, heatScore: 38 }, "residents").signal, "wet");
  assert.equal(guidancePlan({ ...sample, heatScore: 39 }, "residents").signal, "heat");
  assert.equal(guidancePlan({ ...sample, heatScore: 35, wetStressScore: 34 }, "residents").signal, "heat");
  assert.equal(guidancePlan(sample, "municipal").actionIds[0], "official");
});

test("qualified official warnings precede user focus but cannot override missing or expired data", () => {
  const options = { heatWarningCount: 1, rainWarningCount: 1 };
  for (const audience of Object.keys(AUDIENCES)) {
    const plan = guidancePlan(sample, audience, options);
    assert.equal(plan.actionIds[0], "warning.both");
    assert.equal(plan.actionIds.filter(id => id.startsWith("warning.")).length, 1);
    for (const invalid of [{ available: false }, { wetStressScore: null }, { dryStressScore: NaN }]) {
      assert.deepEqual(guidancePlan({ ...sample, ...invalid }, audience, options).actionIds, []);
    }
    assert.deepEqual(guidancePlan(sample, audience, { ...options, stale: true }).actionIds, []);
  }
  assert.equal(guidancePlan(sample, "farmers", options).actionIds[1], "farm.irrigation");
});

test("farm focus keeps the leading field check in both languages and both modes", () => {
  for (const farmGoal of ["overview", "workTiming", "irrigation", "fieldAccess"]) {
    const quiet = { ...sample, farmGoal, wetStressScore: 0 };
    for (const [field, value, check, en, de] of [
      ["heatScore", 95, "farm.workTiming", /heat exposure/, /Hitzebelastung/],
      ["dryStressScore", 35, "farm.irrigation", /dry patches/, /trockene Stellen/],
      ["wetStressScore", 35, "farm.fieldAccess", /standing water/, /stehendes Wasser/]
    ]) {
      const m = { ...quiet, [field]: value };
      const plan = guidancePlan(m, "farmers");
      assert.equal(plan.actionIds[0], "farm." + farmGoal);
      assert.ok(plan.actionIds.slice(0, 2).includes(check));
      assert.deepEqual(plan.actionIds.slice(-3), ["farm.visit", "official", "farm.limit"]);
      assert.equal(new Set(plan.actionIds).size, plan.actionIds.length);
      for (const [actions, cue] of [
        [plainActionsFor(m, "farmers"), en], [plainActionsForDe(m, "farmers"), de],
        [actionsFor(m, "farmers").actions, en], [technicalGuidanceForDe(m, "farmers").actions, de]
      ]) {
        assert.deepEqual(ids(actions), plan.actionIds);
        assert.match(actions.find(item => item.id === check).text, cue);
      }
      assert.doesNotMatch(plainActionsFor(quiet, "farmers").map(item => item.text).join(" "), en);
    }
  }
});

test("high wet stress still prompts a field access check when heat leads", () => {
  const m = { ...sample, heatScore: 90, wetStressScore: 55 };
  for (const [render, cue] of [[plainActionsFor, /heavy machinery/], [plainActionsForDe, /schweren Maschinen/]]) {
    for (const farmGoal of ["irrigation", "fieldAccess"]) {
      const actions = render({ ...m, farmGoal }, "farmers", { rainWarningCount: 1 });
      assert.deepEqual(ids(actions), ["warning.rain", "farm." + farmGoal, "farm.workTiming", "farm.visit", "farm.limit"]);
      assert.equal(actions.filter(item => cue.test(item.text)).length, 1);
    }
  }
});

test("a Berlin date change pauses actions without reporting a source expiry", () => {
  const midnight = { stale: true, sourceStale: false, dateChanged: true, dateKind: "today" };
  assert.equal(guidancePlan(sample, "farmers", midnight).status, "paused");
  for (const [signals, note, source] of [
    [plainLanguageSignals, plainDecisionNote, /sources/i],
    [plainLanguageSignalsDe, plainDecisionNoteDe, /Datenquelle/]
  ]) {
    const render = opts => [signals(sample, "farmers", "impact", opts).at(-1).text, note("farmers", opts)];
    for (const text of render(midnight)) {
      assert.match(text, /Berlin/);
      assert.doesNotMatch(text, source);
    }
    for (const text of render({ ...midnight, sourceStale: true })) assert.match(text, source);
    for (const text of render({ ...midnight, dateKind: "past", isRetrospective: true })) assert.doesNotMatch(text, /Berlin/);
  }
});

test("complete inputs alone cannot establish validation, and forecasts cannot use later measurements", () => {
  const matched = { ...sample, dwdObservedStationCount: 2, dwdObservedTmaxC: 5, temperatureValidationMaeC: 0.9,
    dwdObservationKind: "complete-day" };
  const preliminary = { ...matched, dwdObservationKind: "day-so-far" };
  for (const [m, dateKind, label, de] of [
    [sample, "past", "Validation unavailable", "Keine passende Validierung"],
    [matched, "past", "Matched observations", "Passende Beobachtungen"],
    [preliminary, "today", "Preliminary check", "Vorläufige Prüfung"],
    [matched, "future", "Forecast", "Vorhersage"]
  ]) {
    const evidence = evidenceConfidence(m, { dateKind });
    assert.equal(evidence.label, label);
    assert.equal(confidenceLabel("en", evidence), label);
    assert.equal(confidenceLabel("de", evidence), de);
  }
  assert.equal(evidenceConfidence(sample, { dateKind: "past" }).score, null);
  const incomplete = { ...sample, ensembleMemberCount: 20, ensemblePeakHourTemperatureSdC: 0 };
  assert.equal(evidenceConfidence(incomplete, { dateKind: "future" }).hasSpread, false);
  assert.match(plainLanguageSignals(incomplete, "residents", "impact", { dateKind: "future" }).at(-1).text, /unavailable/);
  assert.equal(evidenceConfidence({ ...incomplete, ensembleMaxHourlyPrecipitationSdMm: 0 }).hasSpread, true);
});
