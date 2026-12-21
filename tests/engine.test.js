// Tests for the decision engine.
//
// The engine is a rules baseline that ranks the presumptive queue. It must
// never turn sparse or stale inputs into a confident ranking, and it must
// never produce a diagnostic statement.

import test from "node:test";
import assert from "node:assert/strict";
import { rank, scoreCase, nationalOrder, staleFeatures, DEFAULT_CAD_THRESHOLD, REASON_CODES } from "../server/engine.js";

const clock = new Date("2026-12-21T12:00:00.000Z");
const hoursAgo = (n) => new Date(clock.getTime() - n * 3600000).toISOString();

function makeCase(overrides = {}) {
  return {
    case_id: "C-1",
    facility_id: "F-1",
    identified_at: hoursAgo(2),
    age_band: "25-34",
    sex: "female",
    bmi: 20,
    hiv_status: "negative",
    hiv_status_at: hoursAgo(24 * 30),
    previous_tb: false,
    symptom_screen: { cough: true, fever: false, night_sweats: false, weight_loss: false, chest_pain: false, difficulty_breathing: false, contact_history: false, days_symptoms: 5, at: hoursAgo(2) },
    cad_score: null,
    cad_at: null,
    ...overrides
  };
}

test("a cough is fast-tracked and carries its reason code", () => {
  const result = scoreCase(makeCase(), { clock });
  assert.ok(result.reason_codes.includes("COUGH_FAST_TRACK"));
  assert.ok(result.priority_score > 0);
});

test("people living with HIV, children and previous TB raise the ordering", () => {
  const base = scoreCase(makeCase(), { clock }).priority_score;
  const hiv = scoreCase(makeCase({ hiv_status: "positive" }), { clock }).priority_score;
  const child = scoreCase(makeCase({ age_band: "5-14" }), { clock }).priority_score;
  const previous = scoreCase(makeCase({ previous_tb: true }), { clock }).priority_score;
  assert.ok(hiv > base, "HIV priority raises the score");
  assert.ok(child > base, "paediatric priority raises the score");
  assert.ok(previous > base, "previous TB raises the score");
});

test("a CAD score below the threshold does not raise the score", () => {
  const below = scoreCase(makeCase({ cad_score: DEFAULT_CAD_THRESHOLD - 1, cad_at: hoursAgo(5) }), { clock });
  const above = scoreCase(makeCase({ cad_score: DEFAULT_CAD_THRESHOLD + 1, cad_at: hoursAgo(5) }), { clock });
  assert.ok(!below.reason_codes.includes("CAD_ABOVE_THRESHOLD"));
  assert.ok(above.reason_codes.includes("CAD_ABOVE_THRESHOLD"));
  assert.ok(above.priority_score > below.priority_score);
});

test("the CAD threshold is per facility, not a constant in the code", () => {
  const high = scoreCase(makeCase({ cad_score: 58, cad_at: hoursAgo(5) }), {
    clock,
    facility: { cad_threshold: 55 }
  });
  assert.ok(high.reason_codes.includes("CAD_ABOVE_THRESHOLD"));
});

test("CAD is not applied to children, where it is under validation", () => {
  const result = scoreCase(makeCase({ age_band: "5-14", cad_score: 90, cad_at: hoursAgo(5) }), { clock });
  assert.ok(!result.reason_codes.includes("CAD_ABOVE_THRESHOLD"));
  assert.ok(result.reason_codes.includes("CAD_NOT_APPLICABLE"));
});

test("a facility with no instrument or stock is deprioritised", () => {
  const facility = { has_functioning_instrument: false, stock_cartridges: 0 };
  const result = scoreCase(makeCase(), { clock, facility });
  assert.ok(result.reason_codes.includes("NO_FUNCTIONING_INSTRUMENT"));
  assert.ok(result.priority_score < scoreCase(makeCase(), { clock }).priority_score);
});

test("stale inputs degrade to the national algorithm order", () => {
  const stale = makeCase({
    case_id: "C-STALE",
    symptom_screen: { cough: true, at: hoursAgo(72) },
    identified_at: hoursAgo(72)
  });
  assert.deepEqual(staleFeatures(stale, clock), ["symptom_screen"]);

  const [entry] = rank([stale], { clock });
  assert.equal(entry.engine_mode, "fallback");
  assert.equal(entry.priority_score, null);
  assert.ok(entry.reason_codes.includes("FALLBACK_NATIONAL_ORDER"));
});

test("missing inputs degrade to the national algorithm order", () => {
  const broken = makeCase({ case_id: "C-BROKEN", symptom_screen: null });
  const [entry] = rank([broken], { clock });
  assert.equal(entry.engine_mode, "fallback");
  assert.deepEqual(entry.degraded.missing, ["symptom_screen"]);
});

test("the national order fast-tracks coughers and puts children first", () => {
  const child = makeCase({ case_id: "C-CHILD", age_band: "5-14", symptom_screen: { cough: false, at: hoursAgo(2) } });
  const adult = makeCase({ case_id: "C-ADULT", age_band: "35-44", symptom_screen: { cough: true, at: hoursAgo(2) } });
  const ordered = nationalOrder([child, adult]).map((c) => c.case_id);
  assert.deepEqual(ordered, ["C-ADULT", "C-CHILD"]);
});

test("no output is a diagnostic statement", () => {
  const result = scoreCase(makeCase({ hiv_status: "positive", cad_score: 90, cad_at: hoursAgo(2) }), { clock });
  const text = JSON.stringify(result).toLowerCase();
  for (const word of ["diagnos", "tb positive", "has tuberculosis", "disease"]) {
    assert.ok(!text.includes(word), "the engine must not describe disease: " + word);
  }
});

test("every reason code carries a source citation", () => {
  for (const [code, detail] of Object.entries(REASON_CODES)) {
    assert.ok(detail.source && detail.source.length > 10, code + " needs a source");
    assert.ok(detail.label && detail.label.length > 5, code + " needs a label");
  }
});

test("a learned model is never used because none ships", () => {
  const [entry] = rank([makeCase()], { clock, model: null });
  assert.equal(entry.engine_mode, "rules");
});
