// Synthetic demo data.
//
// Everything here is generated. There is no patient-identifiable data, no real
// health information and no extract from a national system. Facility names are
// illustrative, and the counties are the two counties the pilot will cover
// because the schema needs them to be meaningful.
//
// The national cascade baselines are published figures, cited to their source.

export const CASCADE_BASELINES = {
  source: "NLTLP Annual Report 2025, published November 2026",
  url: "https://nltp.co.ke/wp-content/uploads/2026/11/Annual_Report_2025.pdf",
  year: 2025,
  figures: {
    screened_for_tb: 37941918,
    presumptive_identified: 945876,
    presumptive_investigated: 566315,
    diagnosed_with_tb: 79521,
    bacteriologically_confirmed: 58516,
    clinically_diagnosed: 21005,
    started_on_treatment: 56935,
    investigation_rate: 0.6,
    confirmation_rate: 0.14,
    linkage_rate: 0.76,
    never_investigated: 379561,
    confirmed_not_started: 22586
  },
  comparison_year: {
    year: 2024,
    url: "https://nltp.co.ke/wp-content/uploads/2026/11/Annual-Report-2024_Final-Draft-.pdf",
    presumptive_identified: 1171802,
    presumptive_investigated: 587395,
    investigation_rate: 0.5,
    linkage_rate: 0.72
  }
};

export const CAD_SITES_2025 = {
  source: "NLTLP Annual Report 2025",
  screened: 43158,
  positive_above_60: 3439,
  positive_share: 0.08,
  investigated: 9104,
  bacteriologically_confirmed: 1154,
  clinically_diagnosed: 673,
  cases_detected: 1827,
  confirmation_rate_range: [0.3, 0.37]
};

export const CAD_OPERATING_ENVELOPE = {
  source: "Mungai et al., PLOS Global Public Health 2022;2(11):e0001272",
  url: "https://journals.plos.org/globalpublichealth/article?id=10.1371/journal.pgph.0001272",
  participants: 63050,
  analysable_images: 61848,
  bacteriologically_confirmed: 298,
  threshold_for_95_percent_sensitivity: 55,
  sensitivity: 0.95,
  specificity: 0.833,
  note: "Lowest specificity in older people and those with previous TB. Thresholds are re-validated per facility."
};

const HOUR = 3600000;
const DAY = 86400000;

function hoursAgo(n, base) {
  return new Date(base - n * HOUR).toISOString();
}
function daysAgo(n, base) {
  return new Date(base - n * DAY).toISOString();
}

export function buildDemoData(now = Date.now()) {
  const facilities = [
    {
      node_id: "SYN-FAC-001",
      name: "Demo County Hospital",
      node_type: "hub_lab",
      tier: "4",
      zone_id: "SYN-ZONE-KIS",
      county: "Kisumu",
      platforms: ["GeneXpert Ultra", "TrueNat", "CAD4TB"],
      capacity_per_day: 120,
      stock_cartridges: 240,
      has_functioning_instrument: true,
      cad_threshold: 60,
      cad_calibrated_at: daysAgo(45, now),
      transport_available: true
    },
    {
      node_id: "SYN-FAC-002",
      name: "Demo District Health Centre",
      node_type: "facility",
      tier: "3",
      zone_id: "SYN-ZONE-KIS",
      county: "Kisumu",
      platforms: ["TrueNat"],
      capacity_per_day: 40,
      stock_cartridges: 65,
      has_functioning_instrument: true,
      cad_threshold: 60,
      cad_calibrated_at: daysAgo(120, now),
      transport_available: true
    },
    {
      node_id: "SYN-FAC-003",
      name: "Demo Sub-County Hospital",
      node_type: "facility",
      tier: "4",
      zone_id: "SYN-ZONE-SIA",
      county: "Siaya",
      platforms: ["GeneXpert Ultra"],
      capacity_per_day: 90,
      stock_cartridges: 12,
      has_functioning_instrument: true,
      cad_threshold: 60,
      cad_calibrated_at: daysAgo(20, now),
      transport_available: true
    },
    {
      node_id: "SYN-FAC-004",
      name: "Demo Health Post",
      node_type: "facility",
      tier: "2",
      zone_id: "SYN-ZONE-SIA",
      county: "Siaya",
      platforms: [],
      capacity_per_day: 0,
      stock_cartridges: 0,
      has_functioning_instrument: false,
      cad_threshold: 60,
      cad_calibrated_at: null,
      transport_available: false
    }
  ];

  const cases = [];
  const specimens = [];
  const instrumentEvents = [];

  const push = (record) => {
    cases.push(record);
    return record;
  };

  push({
    case_id: "SYN-CASE-001",
    facility_id: "SYN-FAC-001",
    zone_id: "SYN-ZONE-KIS",
    county: "Kisumu",
    identified_at: hoursAgo(3, now),
    age_band: "25-34",
    sex: "female",
    bmi: 19.4,
    hiv_status: "positive",
    hiv_status_at: daysAgo(30, now),
    previous_tb: false,
    symptom_screen: { cough: true, fever: true, night_sweats: true, weight_loss: false, chest_pain: false, difficulty_breathing: false, contact_history: true, days_symptoms: 21, at: hoursAgo(3, now) },
    cad_score: 72,
    cad_at: hoursAgo(20, now)
  });

  push({
    case_id: "SYN-CASE-002",
    facility_id: "SYN-FAC-001",
    zone_id: "SYN-ZONE-KIS",
    county: "Kisumu",
    identified_at: hoursAgo(6, now),
    age_band: "65+",
    sex: "male",
    bmi: 17.2,
    hiv_status: "unknown",
    hiv_status_at: null,
    previous_tb: true,
    symptom_screen: { cough: true, fever: false, night_sweats: true, weight_loss: true, chest_pain: false, difficulty_breathing: false, contact_history: false, days_symptoms: 35, at: hoursAgo(6, now) },
    cad_score: 58,
    cad_at: hoursAgo(30, now)
  });

  push({
    case_id: "SYN-CASE-003",
    facility_id: "SYN-FAC-002",
    zone_id: "SYN-ZONE-KIS",
    county: "Kisumu",
    identified_at: hoursAgo(2, now),
    age_band: "5-14",
    sex: "female",
    bmi: null,
    hiv_status: "negative",
    hiv_status_at: daysAgo(90, now),
    previous_tb: false,
    symptom_screen: { cough: true, fever: true, night_sweats: false, weight_loss: false, chest_pain: false, difficulty_breathing: false, contact_history: false, days_symptoms: 9, at: hoursAgo(2, now) },
    cad_score: 64,
    cad_at: hoursAgo(12, now)
  });

  push({
    case_id: "SYN-CASE-004",
    facility_id: "SYN-FAC-003",
    zone_id: "SYN-ZONE-SIA",
    county: "Siaya",
    identified_at: hoursAgo(26, now),
    age_band: "35-44",
    sex: "male",
    bmi: 21.0,
    hiv_status: "positive",
    hiv_status_at: daysAgo(45, now),
    previous_tb: false,
    symptom_screen: { cough: true, fever: false, night_sweats: false, weight_loss: true, chest_pain: true, difficulty_breathing: false, contact_history: true, days_symptoms: 16, at: hoursAgo(26, now) },
    cad_score: null,
    cad_at: null
  });

  // Stale symptom screen: the case degrades to the national algorithm order.
  push({
    case_id: "SYN-CASE-005",
    facility_id: "SYN-FAC-002",
    zone_id: "SYN-ZONE-KIS",
    county: "Kisumu",
    identified_at: daysAgo(2, now),
    age_band: "15-24",
    sex: "female",
    bmi: 20.2,
    hiv_status: "negative",
    hiv_status_at: daysAgo(120, now),
    previous_tb: false,
    symptom_screen: { cough: true, fever: false, night_sweats: false, weight_loss: false, chest_pain: false, difficulty_breathing: false, contact_history: false, days_symptoms: 10, at: daysAgo(3, now) },
    cad_score: 66,
    cad_at: daysAgo(2, now)
  });

  // A case at a facility with no instrument and no transport.
  push({
    case_id: "SYN-CASE-006",
    facility_id: "SYN-FAC-004",
    zone_id: "SYN-ZONE-SIA",
    county: "Siaya",
    identified_at: hoursAgo(10, now),
    age_band: "45-54",
    sex: "male",
    bmi: null,
    hiv_status: "unknown",
    hiv_status_at: null,
    previous_tb: false,
    symptom_screen: { cough: true, fever: true, night_sweats: false, weight_loss: false, chest_pain: false, difficulty_breathing: true, contact_history: false, days_symptoms: 12, at: hoursAgo(10, now) },
    cad_score: null,
    cad_at: null
  });

  specimens.push(
    {
      specimen_id: "SYN-SPEC-001",
      case_id: "SYN-CASE-001",
      collected_at: hoursAgo(2, now),
      received_at: null,
      quality_flags: [],
      target_lab_id: null,
      transit_method: null,
      invalid_risk: 0.12,
      result_state: "pending"
    },
    {
      specimen_id: "SYN-SPEC-002",
      case_id: "SYN-CASE-002",
      collected_at: hoursAgo(5, now),
      received_at: null,
      quality_flags: ["late_collection"],
      target_lab_id: null,
      transit_method: null,
      invalid_risk: 0.61,
      result_state: "pending"
    },
    {
      specimen_id: "SYN-SPEC-003",
      case_id: "SYN-CASE-003",
      collected_at: hoursAgo(1, now),
      received_at: null,
      quality_flags: [],
      target_lab_id: null,
      transit_method: null,
      invalid_risk: 0.08,
      result_state: "pending"
    }
  );

  const platforms = ["GeneXpert Ultra", "TrueNat"];
  let eventIndex = 0;
  for (const facility of facilities) {
    for (const platform of facility.platforms) {
      if (platform === "CAD4TB") continue;
      for (let run = 0; run < 6; run += 1) {
        eventIndex += 1;
        const invalid = facility.node_id === "SYN-FAC-002" && run % 3 === 0;
        const started = hoursAgo(12 + run * 7 + eventIndex, now);
        instrumentEvents.push({
          event_id: "SYN-EVT-" + String(eventIndex).padStart(4, "0"),
          instrument_id: facility.node_id + "-" + platform.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6),
          platform,
          facility_id: facility.node_id,
          run_started: started,
          run_completed: new Date(Date.parse(started) + 42 * 60000).toISOString(),
          result_state: invalid ? "invalid" : run % 5 === 0 ? "detected" : "not_detected",
          cartridge_lot: "LOT-" + (2026000 + eventIndex),
          dispatched_via: run % 4 === 0 ? "SMS" : "TIBULIMS"
        });
      }
    }
  }

  return { facilities, cases, specimens, instrumentEvents };
}
