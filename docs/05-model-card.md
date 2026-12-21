# Model card

This card describes the decision engine as shipped. The learned ranking model does not exist yet, so the card covers the rules baseline and the specification the future model must meet.

## Name and version

| Field | Value |
| --- | --- |
| Component | DxIntel decision engine, rules baseline |
| Version | 0.1.0 |
| Engine modes shipped | rules, fallback |
| Engine modes not shipped | model |
| Model weights | None. The rules are explicit and readable in [../server/engine.js](../server/engine.js) |
| Training data | None. No model is trained |
| Model version string | Not applicable, because no model produces output |

## Intended use

DxIntel is a decision-support layer for the Kenya tuberculosis diagnostic cascade. It ranks presumptive cases for investigation inside the national algorithm, routes specimens, surfaces laboratory capacity and tracks the referral pathway. It is used by a facility TB focal point, supervised by the county TB coordinator.

## Out of scope

DxIntel does not diagnose, does not issue a clinical conclusion, does not replace the national algorithm, does not replace computer-aided detection products, does not manage commodities, does not act as a notification registry, and does not predict anything about an individual beyond the order of diagnostic work.

## Inputs

The symptom screen and the identification time are required. HIV status, CAD score, body mass index, previous tuberculosis, contact history, stock position, instrument status and transport capacity are optional, and each carries a freshness tolerance. Absent and stale are different states and are reported differently.

## Outputs

An ordering with a priority score, reason codes with their sources, the engine mode and the contributing features. The priority score is a position in a queue, not a probability of disease.

## Known limitations

- The rules encode national guidance as published, and the national guidance is updated. The rule set needs review against each new edition.
- The CAD threshold is not validated for this population. The Operational Handbook for CAD and CXR Introduction 2026 requires facility-specific calibration studies at start, and no such study has been run for the two counties.
- Published CAD specificity is lowest in older people and those with previous tuberculosis, so the imaging signal is weakest exactly where the two counties carry their heaviest burden.
- The rules are clinician-agreed weights in intent and code constants in practice. They have not been through the clinician-agreement process the proposal describes, and that process needs the partner context call.
- No subgroup release gate is implemented yet.

## Fairness and subgroup performance

The release gate in the approved proposal blocks scale-out when any subgroup performs more than five percentage points below the population on sensitivity, with subgroups defined by age band, HIV status, sex and previous tuberculosis history. It is specified here and implemented in the next build. The engine itself withholds a stale or unknown HIV status rather than treating it as negative, because the national co-infection rate is 25 percent and higher in the two counties.

## Evaluation

The endpoints are operational, not academic: investigation rate, valid result rate, specimen-to-result turnaround and treatment initiation rate, each against the facility's own pre-pilot baseline, which the partner extracts because county rows are not published. Model-level metrics are release gates rather than the headline. The analysis plan is registered before the first live week.

## Ethical considerations

The platform never reaches a patient. Every recommendation goes to a named clinician who accepts, reorders or overrides it. An override requires a reason and is treated as a signal about the model rather than a compliance failure. If a finding suggests active tuberculosis in a person whose record does not reflect it, the escalation protocol applies and the system never acts on it itself.

## Limitations in the evidence

County diagnostic capacity for Kisumu and Siaya is not published, so no county baseline is asserted anywhere in this repository. The national cascade figures are national. The pilot has not run, so no performance claim is made.
