// Decision engine for the DxIntel MVP.
//
// The engine is a transparent rules baseline. It ranks the presumptive queue
// for investigation, it never issues a diagnosis, and it falls back to the
// national algorithm order whenever inputs are missing or stale.
//
// Sources encoded here, cited by the reason code registry:
//   [G1] Integrated Guidelines for Tuberculosis, Leprosy and Lung Conditions
//         2026, Ministry of Health, NLTP.
//   [G2] Operational Handbook for Computer-Aided Detection and Chest X-ray
//         Introduction 2026, Ministry of Health, NLTP.
//   [G3] TB Screening and Diagnostic Algorithm job aid, Ministry of Health,
//         NLTP.
//   [P1] Mungai et al. PLOS Global Public Health 2022;2(11):e0001272.
//
// A learned ranking model is not shipped. The adapter below is the seam where
// it will sit; until a retrospective dataset exists, no output can carry
// engine mode "model".

export const REASON_CODES = {
  COUGH_FAST_TRACK: {
    label: "Cough of any duration, fast-tracked for assessment",
    source: "[G1] All coughers are fast-tracked for assessment by a clinician.",
    weight: 40
  },
  PLHIV_PRIORITY: {
    label: "People living with HIV are prioritised for investigation",
    source: "[G1] LF-LAM is a complementary test for TB diagnosis in PLHIV only.",
    weight: 25
  },
  PAEDIATRIC_PRIORITY: {
    label: "Paediatric presumptive case",
    source: "[G1] Children under 15 are a priority group; CAD use in children is under validation.",
    weight: 25
  },
  PREVIOUS_TB: {
    label: "Previous tuberculosis, which lowers CAD specificity",
    source: "[P1] Older people and those with previous TB had the lowest CAD specificity.",
    weight: 12
  },
  CONTACT_HISTORY: {
    label: "Contact with a person with TB or a chronic cough",
    source: "[G1] History of contact with a person with TB or a chronic cough.",
    weight: 15
  },
  LOW_BMI: {
    label: "Low body mass index or poor weight gain",
    source: "[G1] BMI below 18.5 or a Z score below minus 2.",
    weight: 12
  },
  CAD_ABOVE_THRESHOLD: {
    label: "Chest X-ray CAD score above the calibrated threshold",
    source: "[G2] Thresholds are selected per facility and re-validated on change.",
    weight: 18
  },
  CAD_NOT_APPLICABLE: {
    label: "CAD not applicable below 15 years, where it is under validation",
    source: "[G1] AI-assisted chest X-ray interpretation is recommended for 15 and above.",
    weight: 0
  },
  EXTENDED_SYMPTOMS: {
    label: "Symptoms present for more than 14 days",
    source: "[G1] Duration of symptoms supports the clinical classification.",
    weight: 10
  },
  SPECIMEN_AT_RISK: {
    label: "Specimen at elevated risk of an invalid result",
    source: "[P1] Pre-analytical handling drives instrument-side invalidity.",
    weight: 8
  },
  NO_FUNCTIONING_INSTRUMENT: {
    label: "No functioning instrument or reagent stock at the facility",
    source: "[G1] Molecular rapid diagnostic tests remain the confirmatory standard.",
    weight: -30
  },
  TRANSPORT_UNAVAILABLE: {
    label: "No pickup capacity for the specimen today",
    source: "[G1] Specimens are sent to the laboratory for collection after classification.",
    weight: -10
  }
};

// Freshness tolerances per feature, in hours. A feature older than its
// tolerance is excluded from the ranking and reported as missing.
export const FRESHNESS_HOURS = {
  symptom_screen: 24,
  hiv_status: 720,
  cad_score: 720,
  stock: 24,
  transport: 24
};

// Default CAD threshold. The national operating threshold at CAD4TB sites in
// 2025 was a score above 60; the published operating envelope for 95 percent
// sensitivity is a threshold of 55. Neither replaces local calibration.
export const DEFAULT_CAD_THRESHOLD = 60;

const nowMs = (clock) => (clock ? clock.getTime() : Date.now());
const hoursSince = (iso, clock) => {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return Infinity;
  return (nowMs(clock) - t) / 3600000;
};

// National algorithm order. This is the fallback: the order in which the
// national algorithm would investigate cases when no intelligence layer is
// available. It is the floor the platform never goes below.
export function nationalOrder(cases) {
  return [...cases].sort((a, b) => {
    const aFast = a.symptom_screen?.cough ? 1 : 0;
    const bFast = b.symptom_screen?.cough ? 1 : 0;
    if (aFast !== bFast) return bFast - aFast;
    const aAge = ageRank(a.age_band);
    const bAge = ageRank(b.age_band);
    if (aAge !== bAge) return aAge - bAge;
    return Date.parse(a.identified_at) - Date.parse(b.identified_at);
  });
}

function ageRank(ageBand) {
  const order = ["0-4", "5-14", "15-24", "25-34", "35-44", "45-54", "55-64", "65+"];
  const index = order.indexOf(ageBand);
  return index === -1 ? order.length : index;
}

// Freshness report for one record. Returns the stale feature names.
export function staleFeatures(record, clock) {
  const stale = [];
  // A feature that was never captured is absent, not stale. Only a feature
  // that exists and has aged past its tolerance is stale.
  if (record.symptom_screen?.at && hoursSince(record.symptom_screen.at, clock) > FRESHNESS_HOURS.symptom_screen) {
    stale.push("symptom_screen");
  }
  if (record.hiv_status_at && hoursSince(record.hiv_status_at, clock) > FRESHNESS_HOURS.hiv_status) {
    stale.push("hiv_status");
  }
  if (record.cad_at && hoursSince(record.cad_at, clock) > FRESHNESS_HOURS.cad_score) {
    stale.push("cad_score");
  }
  return stale;
}

// The rules baseline ranking. Returns the priority score, the reason codes and
// the contributing features. The score is an ordering, never a probability of
// disease, and it is never a diagnostic claim.
export function scoreCase(record, context = {}) {
  const { clock, facility, thresholds } = context;
  const reasons = [];
  const features = {};
  let score = 0;

  const symptoms = record.symptom_screen ?? {};
  const ageBand = record.age_band;
  const isChild = ageRank(ageBand) <= 1;

  if (symptoms.cough) {
    score += REASON_CODES.COUGH_FAST_TRACK.weight;
    reasons.push("COUGH_FAST_TRACK");
    features.cough = true;
  }
  if (symptoms.fever) {
    score += 8;
    features.fever = true;
  }
  if (symptoms.night_sweats) {
    score += 8;
    features.night_sweats = true;
  }
  if (symptoms.weight_loss) {
    score += 6;
    features.weight_loss = true;
  }
  if (symptoms.chest_pain) {
    score += 4;
    features.chest_pain = true;
  }
  if (symptoms.difficulty_breathing) {
    score += 6;
    features.difficulty_breathing = true;
  }
  if (symptoms.contact_history) {
    score += REASON_CODES.CONTACT_HISTORY.weight;
    reasons.push("CONTACT_HISTORY");
    features.contact_history = true;
  }
  if (symptoms.days_symptoms > 14) {
    score += REASON_CODES.EXTENDED_SYMPTOMS.weight;
    reasons.push("EXTENDED_SYMPTOMS");
    features.days_symptoms = symptoms.days_symptoms;
  }
  if (record.bmi !== null && record.bmi !== undefined && record.bmi < 18.5) {
    score += REASON_CODES.LOW_BMI.weight;
    reasons.push("LOW_BMI");
    features.bmi = record.bmi;
  }

  // A stale HIV result is withheld rather than used, and an unknown result is
  // shown as unknown. Neither becomes a silent negative.
  const hivStale = (context.stale ?? []).includes("hiv_status");
  if (record.hiv_status === "positive" && !hivStale) {
    score += REASON_CODES.PLHIV_PRIORITY.weight;
    reasons.push("PLHIV_PRIORITY");
    features.hiv_status = "positive";
  } else if (record.hiv_status === "unknown" || hivStale) {
    features.hiv_status = record.hiv_status === "unknown" ? "unknown" : "stale";
  }

  if (isChild) {
    score += REASON_CODES.PAEDIATRIC_PRIORITY.weight;
    reasons.push("PAEDIATRIC_PRIORITY");
    features.paediatric = true;
  }

  if (record.previous_tb) {
    score += REASON_CODES.PREVIOUS_TB.weight;
    reasons.push("PREVIOUS_TB");
    features.previous_tb = true;
  }

  const threshold = thresholds?.cad_threshold ?? facility?.cad_threshold ?? DEFAULT_CAD_THRESHOLD;
  const cadStale = (context.stale ?? []).includes("cad_score");
  if (cadStale) {
    features.cad_score = null;
    features.cad_stale = true;
  } else if (record.cad_score !== null && record.cad_score !== undefined) {
    if (isChild) {
      reasons.push("CAD_NOT_APPLICABLE");
      features.cad_score = record.cad_score;
      features.cad_ignored = "child";
    } else if (record.cad_score >= threshold) {
      score += REASON_CODES.CAD_ABOVE_THRESHOLD.weight;
      reasons.push("CAD_ABOVE_THRESHOLD");
      features.cad_score = record.cad_score;
      features.cad_threshold = threshold;
    }
  }

  const specimen = context.specimen;
  if (specimen && specimen.invalid_risk >= 0.5) {
    score += REASON_CODES.SPECIMEN_AT_RISK.weight;
    reasons.push("SPECIMEN_AT_RISK");
    features.invalid_risk = specimen.invalid_risk;
  }

  if (facility) {
    if (!facility.has_functioning_instrument) {
      score += REASON_CODES.NO_FUNCTIONING_INSTRUMENT.weight;
      reasons.push("NO_FUNCTIONING_INSTRUMENT");
      features.has_functioning_instrument = false;
    }
    if (facility.stock_cartridges <= 0) {
      score += REASON_CODES.NO_FUNCTIONING_INSTRUMENT.weight;
      features.stock_cartridges = facility.stock_cartridges;
    }
  }
  if (context.transport_available === false) {
    score += REASON_CODES.TRANSPORT_UNAVAILABLE.weight;
    reasons.push("TRANSPORT_UNAVAILABLE");
    features.transport_available = false;
  }

  return { priority_score: score, reason_codes: reasons, features, threshold };
}

// The ranking entry point. Decides the engine mode for each record.
//
//   "model"    the learned ranking model produced the order. Not shipped.
//   "rules"    the rules baseline produced the order.
//   "fallback" the national algorithm order was used, because inputs were
//              missing or stale, or because the model is unavailable.
export function rank(cases, context = {}) {
  const { clock, facility, model } = context;
  const stale = new Map();
  for (const c of cases) {
    stale.set(c.case_id, staleFeatures(c, clock));
  }

  const modelResult = model ? model.rank(cases, context) : null;

  const scored = cases.map((c) => {
    const reasons = stale.get(c.case_id) ?? [];
    const missing = [];
    if (!c.symptom_screen) missing.push("symptom_screen");
    if (!c.identified_at) missing.push("identified_at");

    // The symptom screen and the identification time are required. Without
    // them the item falls back to the national algorithm order. Optional
    // features that are stale are withheld from the ranking and reported.
    const usable = missing.length === 0 && !reasons.includes("symptom_screen");

    if (!usable) {
      // Missing or stale inputs degrade to current practice.
      return {
        case_id: c.case_id,
        priority_score: null,
        reason_codes: ["FALLBACK_NATIONAL_ORDER"],
        engine_mode: "fallback",
        degraded: { stale: reasons, missing },
        features: {}
      };
    }

    if (modelResult && modelResult.case_id === c.case_id) {
      return {
        case_id: c.case_id,
        priority_score: modelResult.priority_score,
        reason_codes: modelResult.reason_codes,
        engine_mode: "model",
        degraded: null,
        features: modelResult.features ?? {}
      };
    }

    const result = scoreCase(c, { ...context, stale: reasons });
    return {
      case_id: c.case_id,
      priority_score: result.priority_score,
      reason_codes: result.reason_codes,
      engine_mode: "rules",
      degraded: null,
      features: result.features
    };
  });

  // Fallback entries carry no score and sort by the national order.
  const fallbackOrder = new Map(nationalOrder(cases).map((c, index) => [c.case_id, index]));
  scored.sort((a, b) => {
    if (a.priority_score === null && b.priority_score === null) {
      return fallbackOrder.get(a.case_id) - fallbackOrder.get(b.case_id);
    }
    if (a.priority_score === null) return 1;
    if (b.priority_score === null) return -1;
    return b.priority_score - a.priority_score;
  });

  return scored;
}
