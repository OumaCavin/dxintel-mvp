# Decision engine

The engine ranks the presumptive queue. It is a transparent rules baseline, it is the fallback for the learned model that does not yet exist, and it never produces a diagnostic statement.

## What the engine is allowed to say

The output is an ordering with reason codes. A priority score is a position in a queue, not a probability of disease, and it is never presented as one. The worklist shows the score, the reason codes, the engine mode and the contributing features, and the client shows them in those terms.

## Engine modes

| Mode | Meaning | When it is used |
| --- | --- | --- |
| `rules` | The rules baseline produced the order | Required inputs are present and fresh |
| `fallback` | The national algorithm order was used | The symptom screen or the identification time is missing or stale |
| `model` | A learned ranking model produced the order | Never in this build, because no model ships |

The mode is on every row, because a clinician cannot tell the difference from the interface alone and the mode is the difference between an intelligent order and the current practice order.

## Required and optional inputs

The symptom screen and the identification time are required. Without them the item falls back to the national algorithm order, which is the national algorithm's own handling of a cough: fast-track the coughers, then the youngest, then the earliest.

HIV status and the CAD score are optional, and they are treated differently when they are not usable. A stale HIV result is withheld and a stale CAD score is withheld, because using a stale value would be worse than not using it. An unknown HIV status is shown as unknown rather than treated as negative, because the national co-infection rate is 25 percent nationally and higher in the two pilot counties, and a silent negative would push people with HIV down a queue they should rise in.

A stale feature is reported, so the reader can see that the ordering was made without it.

## Freshness tolerances

| Feature | Tolerance | Consequence when exceeded |
| --- | --- | --- |
| Symptom screen | 24 hours | Fallback to the national algorithm order |
| HIV status | 30 days | Reason code withheld, feature flagged |
| CAD score | 30 days | Reason code withheld, feature flagged |
| Stock position | 24 hours | Feasibility signal withheld |
| Transport capacity | 24 hours | Feasibility signal withheld |

A feature that was never captured is absent, not stale. Absent and stale are different states and they are reported differently.

## Reason codes

Every reason code carries the national guidance it came from. The codes are in [../server/engine.js](../server/engine.js) and the source string is part of the code, so it travels with the output into the interface.

| Code | Effect | Source |
| --- | --- | --- |
| `COUGH_FAST_TRACK` | Raised | All coughers are fast-tracked for assessment by a clinician, Integrated Guidelines 2026 |
| `PLHIV_PRIORITY` | Raised | People living with HIV are a priority group, Integrated Guidelines 2026 |
| `PAEDIATRIC_PRIORITY` | Raised | Children under 15 are a priority group and CAD use in children is under validation, Integrated Guidelines 2026 |
| `PREVIOUS_TB` | Raised | Older people and those with previous TB had the lowest CAD specificity, Mungai et al. 2022 |
| `CONTACT_HISTORY` | Raised | History of contact with a person with TB or a chronic cough, Integrated Guidelines 2026 |
| `LOW_BMI` | Raised | BMI below 18.5 or a Z score below minus 2, Integrated Guidelines 2026 |
| `CAD_ABOVE_THRESHOLD` | Raised | CAD score above the calibrated threshold for that facility, Operational Handbook 2026 |
| `CAD_NOT_APPLICABLE` | Reported, not raised | AI-assisted chest X-ray interpretation is recommended for 15 and above, Integrated Guidelines 2026 |
| `EXTENDED_SYMPTOMS` | Raised | Duration of symptoms supports the clinical classification, Integrated Guidelines 2026 |
| `SPECIMEN_AT_RISK` | Raised | Pre-analytical handling drives instrument-side invalidity, NLTLP Annual Report 2024 |
| `NO_FUNCTIONING_INSTRUMENT` | Lowered | Molecular rapid diagnostic tests remain the confirmatory standard, Integrated Guidelines 2026 |
| `TRANSPORT_UNAVAILABLE` | Lowered | Specimens are sent to the laboratory for collection after classification, Integrated Guidelines 2026 |
| `FALLBACK_NATIONAL_ORDER` | Reported | The national algorithm order was used, Integrated Guidelines 2026 |

Two codes lower a score on purpose. A case at a facility with no working instrument or no cartridges cannot be investigated there, and a case with no pickup capacity cannot be sent. A decision-support system that ignores feasibility produces a queue nobody can act on, which is the failure mode the approved proposal was written against.

## The CAD threshold

The threshold is a property of the facility, stored with the facility, with the date it was last calibrated. It is not a constant in the code.

The default of 60 matches the national operating threshold at the CAD4TB sites in 2025, where 8.0 percent of 43,158 people screened scored above 60. The published operating envelope for 95 percent sensitivity is a threshold of 55, with specificity of 83.3 percent. Neither replaces local calibration: the Operational Handbook for CAD and CXR Introduction 2026 states that a universal score cannot be used, that facility-specific calibration is required at start, that the cut-off can differ between regions within one country, and that settings must be re-validated after any system update, software upgrade or provider change. The handbook also states that ROC and precision-recall curves must not be used to set the threshold, so the calibration study is a local study and not a derivation from a national curve.

## Rules in the national algorithm

The national algorithm order is the floor the platform never goes below. It fast-tracks coughers, then the youngest, then the earliest identified. When the intelligence layer is unavailable, that order is what happens, and the platform says so rather than pretending.

## What a clinician sees

Each row carries the position, the case identifier and facility, the clinical features used, the CAD score against the threshold and the calibration date, the priority score, the reason codes with their sources on hover, the engine mode, the status and the decision buttons. Accepting a case moves it to in progress, an override requires a reason, and both are written to the audit log with the actor and the time. An override is treated as a signal about the model rather than a compliance failure, which is why the reason is mandatory.

## What this build does not do

There is no learned model, so no output carries the model mode. There is no calibration or subgroup gate in code, only the specification in [05-model-card.md](05-model-card.md). There is no offline store, so the client needs the network, which is a departure from the proposal's offline tolerance requirement and is listed as planned in the traceability matrix.
