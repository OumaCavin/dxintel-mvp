# Requirement traceability

Every binding requirement in the approved proposal is listed here with the artefact that implements it, the test that exercises it, and its state. The state is honest: a requirement marked partial or planned is not claimed as delivered.

## Modules

| Requirement | Artefact | Test | State |
| --- | --- | --- | --- |
| Patient triage intelligence: rank the presumptive queue, never decide who does not have TB | [../server/engine.js](../server/engine.js), worklist in [../public/app.js](../public/app.js) | [engine.test.js](../tests/engine.test.js), [api.test.js](../tests/api.test.js) | Implemented |
| Specimen intelligence: pre-analytical checks, invalid-risk flagging, routing to the laboratory that can finish soonest | [../server/api.js](../server/api.js) route handler, [../server/db.js](../server/db.js) specimen table | [api.test.js](../tests/api.test.js) | Implemented, routing only |
| Laboratory intelligence: instrument utilisation, stock, invalid rates, dispatch channel | [../server/db.js](../server/db.js) instrument table, dashboard in [../public/app.js](../public/app.js) | [api.test.js](../tests/api.test.js) | Implemented, read only |
| Referral intelligence: pickup manifests, transit times, remote specimen logging | specimen record and transit method in [../server/db.js](../server/db.js) | none | Planned |
| Every output is a worklist with reason codes that a clinician accepts, reorders or overrides | [../server/engine.js](../server/engine.js) reason code registry, decision route in [../server/api.js](../server/api.js) | [engine.test.js](../tests/engine.test.js) | Implemented |
| A named clinician decides; the system never advances a person into treatment | decision route records the actor and the reason | [api.test.js](../tests/api.test.js) | Implemented |
| No diagnostic output; molecular rapid diagnostic tests remain the confirmatory standard | engine emits an ordering and reason codes only | [engine.test.js](../tests/engine.test.js) asserts no diagnostic wording | Implemented |

## Decision engine

| Requirement | Artefact | Test | State |
| --- | --- | --- | --- |
| The national algorithm stays authoritative and is the fallback | [../server/engine.js](../server/engine.js) national order function | [engine.test.js](../tests/engine.test.js) | Implemented |
| Missing or stale inputs degrade to the national order instead of a confident ranking | freshness rules in [../server/engine.js](../server/engine.js) | [engine.test.js](../tests/engine.test.js) | Implemented |
| The engine mode is displayed, so a clinician can tell how a recommendation was produced | engine mode on every worklist row | [api.test.js](../tests/api.test.js) | Implemented |
| Every recommendation carries the engine mode, model version, timestamp and contributing features | priority score, reason codes and features stored per case | [api.test.js](../tests/api.test.js) | Implemented |
| Calibration and subgroup release gates | documented in [05-model-card.md](05-model-card.md) | none | Planned |
| A learned ranking model replaces the rule weights only after it beats the baseline on held-out retrospective data | model adapter seam in [../server/engine.js](../server/engine.js) | [engine.test.js](../tests/engine.test.js) asserts no model mode is produced | Interface only, no model |
| The CAD threshold is selected per facility and re-validated on change | threshold stored per facility in [../server/db.js](../server/db.js) | [engine.test.js](../tests/engine.test.js) | Implemented |
| The CAD score is not applied below 15 years, where it is under validation | age check in [../server/engine.js](../server/engine.js) | [engine.test.js](../tests/engine.test.js) | Implemented |

## Delivery surfaces

| Surface | Artefact | State |
| --- | --- | --- |
| Facility worklist for the focal point | worklist view in [../public/app.js](../public/app.js) | Implemented |
| County dashboard for the coordinator | dashboard view in [../public/app.js](../public/app.js) | Implemented |
| Audit console for supervisors | audit view, gated by role | Implemented |
| Courier and routing view for riders | routing route in [../server/api.js](../server/api.js) | Partial |
| Partner export, monthly and de-identified | national baseline endpoint | Planned |

## Data and access

| Requirement | Artefact | State |
| --- | --- | --- |
| Record schemas for presumptive cases, specimens, instrument events and network nodes | [../server/db.js](../server/db.js) | Implemented |
| Schemas are versioned and additive | schema version in the schema_meta table | Implemented |
| No patient-identifiable data leaves the facility boundary without an agreement and consent | no export path is implemented | Enforced by absence |
| Role-based access, with a focal point, a county coordinator and a supervisor | scope in [../server/auth.js](../server/auth.js) | Implemented |
| A complete audit trail of reads and writes, including overrides and mode changes | audit table and append helper | Implemented for decisions |
| Quarterly aggregates never drive a live decision | ingestion design in [01-architecture.md](01-architecture.md) | Implemented by design |
| The data sharing agreement, the research licence and the institutional ethics review are in place before any data is requested | [04-data-access-and-governance.md](04-data-access-and-governance.md) | Documented, not yet obtained |

## Non-functional requirements

| Requirement | Artefact | State |
| --- | --- | --- |
| A full worklist renders in under two seconds on a mid-range Android device with no network | not met: the client needs the network | Planned, with an offline store |
| Health data encrypted in transit and at rest | TLS at the platform, encrypted platform disk | Platform, not application |
| Reproducible from the stored inputs | reason codes, features and engine mode stored per case | Implemented |
| The platform degrades to read-only when downstream systems are unavailable | not implemented | Planned |
| Every recommendation logged and reproducible | audit log | Implemented for decisions |

## What is deliberately absent

No diagnostic model, no notification registry, no commodity management, no patient risk score, no autonomous recommendation to a patient. These are boundaries of the approved proposal, and the test suite checks that the engine cannot produce a diagnostic statement.
