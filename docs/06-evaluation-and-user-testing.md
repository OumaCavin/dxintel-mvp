# Evaluation and user testing

## Endpoints

The endpoints are operational. A model that improves an image classifier while the investigation rate stays at fifty percent has changed nothing for a patient.

| Endpoint | Definition | Baseline |
| --- | --- | --- |
| Investigation rate | Presumptive cases with a specimen submitted, over presumptive cases recorded, per facility per month | The facility's own pre-pilot baseline, extracted with the partner |
| Valid result rate | Results that are detected or not detected, over all runs completed, per platform | Platform baseline |
| Specimen-to-result turnaround | Median and 90th percentile hours from collection to result availability | Facility baseline |
| Treatment initiation rate | Confirmed cases starting treatment within the national standard interval, over confirmed cases notified | National 76 percent in 2025 |
| Override rate | Recommendations changed or rejected by a clinician, over recommendations made, reported with the reason codes | Treated as a model signal, not a compliance metric |

## Validation sequence

| Stage | Data | Question answered | Status |
| --- | --- | --- | --- |
| 1. Offline imaging validation | Public 2016 Kenya National TB Prevalence Survey chest X-rays | Does the imaging component reproduce the published envelope in a Kenyan population? | Possible now, no permissions needed |
| 2. Retrospective cascade replay | De-identified programme extracts, 2021 to 2024 | Would the ordering have changed outcomes, and where would it have failed? | Blocked on the data sharing agreement |
| 3. Prospective pilot | 8 to 12 facilities in Kisumu and Siaya | Does the cascade move in a live workflow? | Blocked on permissions and shadow mode |
| 4. Scale decision | Pilot data plus county aggregates | Should the platform extend beyond the pilot facilities? | Not started |

The retrospective replay is the first item at risk of delay, because it waits on permissions the team does not control. It is requested at the partner context call rather than after it.

## The window

The stage 6 deadline is 2027-03-21 14:32 UTC, ninety days from the stage 5 close. The pilot sequence needs four weeks of shadow mode and twelve weeks of live operation, which is sixteen weeks and does not fit. The submission therefore rests on stage 1, on stage 2 if the permissions clear, and on a shortened shadow period of two weeks. Early live data joins them only if the permissions land in January, and the repository does not promise it will.

The consequence for the code is that everything which does not need permissions is built now, and everything which does is instrumented so that it can start the day the paperwork does.

## User testing

The stage requires the MVP to be tested with users. The plan has three parts.

| Session | Who | What is observed | What is recorded |
| --- | --- | --- | --- |
| Walkthrough | 3 to 5 TB focal points | Whether the reason codes explain the order without a second conversation | Task completion, questions asked, features that were ignored |
| Shadow period | Focal points at the pilot facilities | Whether the worklist is acted on or ignored, and why | Override rate, override reasons, time to first decision |
| Feedback review | County TB coordinators | Whether the dashboard answers the questions they actually ask | Feature requests, and the reasons behind them |

The instruments are a task script for the walkthrough, a structured override reason list for the shadow period, and a short interview guide for the feedback review. Every override reason is already captured by the application, so the shadow period data is a by-product of normal use rather than a parallel exercise.

## What counts as success in the first ninety days

- The rules baseline reproduces the published cascade figures within tolerance on the retrospective replay, and the replay identifies at least one plausible failure mode per module.
- Every recommendation carries reason codes, an engine mode and an audit record.
- The fallback path is exercised and behaves: sparse or stale inputs return the national algorithm order, and the interface says so.
- Focal points can explain the order in their own words after a walkthrough, without the team present.
- The model card, the evaluation plan and the data access document are published with the repository.
