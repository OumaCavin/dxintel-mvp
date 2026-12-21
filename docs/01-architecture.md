# Architecture

The platform is four layers: evidence ingestion, features and normalisation, the decision engine, and delivery. The rules engine is the baseline and the fallback; the learned ranking model sits behind an interface that no released build uses, because no retrospective dataset exists yet.

The diagrams below are stored as standalone Mermaid sources in [diagrams/](diagrams/), one file per view, and they render directly on GitHub.

## Layered architecture

```mermaid
flowchart TB
  subgraph L4["Layer 4 - Delivery"]
    Worklist["Facility worklist"]
    Dashboard["County dashboard"]
    CourierView["Courier and routing view"]
    AuditConsole["Audit console"]
  end

  subgraph L3["Layer 3 - Decision engine"]
    Rules["Rules engine with clinician-agreed weights"]
    Model["Multimodal fusion model - not shipped"]
    Fallback["Fallback to the national algorithm order"]
    Gates["Calibration and subgroup release gates"]
    Audit["Append-only audit log"]
  end

  subgraph L2["Layer 2 - Features and normalisation"]
    Clinical["Clinical features"]
    Imaging["Imaging and CAD features"]
    Lab["Laboratory features"]
    Ops["Operational features"]
    Fresh["Freshness flags"]
  end

  subgraph L1["Layer 1 - Evidence ingestion"]
    TIBUIn["TIBU extracts"]
    TIBULIMSIn["TIBULIMS instrument and CAD events"]
    KHIS2In["KHIS2 aggregates"]
    FacilityIn["Facility working data"]
    NetworkIn["Courier, stock and downtime records"]
  end

  L1 --> L2
  L2 --> L3
  L3 --> L4
  Model -.->|not released| Rules
  Fallback --> Rules
  Gates --> Rules
  Rules --> Audit
```

Source: [diagrams/01-layered-architecture.mmd](diagrams/01-layered-architecture.mmd).

## Decision engine

```mermaid
flowchart TD
  Start["Presumptive case in the register"] --> Check{"Symptom screen present and fresh?"}
  Check -->|no| Fallback["National algorithm order<br/>engine_mode = fallback"]
  Check -->|yes| Score["Rules baseline scoring"]
  Score --> Withhold{"Optional feature stale?"}
  Withhold -->|yes| Flag["Withhold that feature<br/>flag it on the worklist"]
  Withhold -->|no| Reasons["Reason codes attached"]
  Flag --> Reasons
  Reasons --> Rank["Ranked by priority score"]
  Rank --> Display["Worklist with reason codes,<br/>engine mode and audit trail"]
  Fallback --> Display
```

Source: [diagrams/02-decision-engine.mmd](diagrams/02-decision-engine.mmd).

The engine specification, including every reason code and its source, is in [03-decision-engine.md](03-decision-engine.md).

## Module views

### Patient triage intelligence

```mermaid
flowchart LR
  Register["Presumptive register"] --> Rules["Rules baseline"]
  Symptoms["Symptom screen"] --> Rules
  HIV["HIV status"] --> Rules
  CAD["CAD score and calibrated threshold"] --> Rules
  Clinical["Age band, BMI, previous TB, contact"] --> Rules
  Feasibility["Stock, instrument status, transport"] --> Rules
  Rules --> Queue["Ranked worklist with reason codes"]
  Queue --> Focal["Facility focal point accepts, reorders or overrides"]
  Focal --> Audit["Audit log"]
  Audit --> Review["Override pattern treated as model signal"]
```

Source: [diagrams/03-module-triage.mmd](diagrams/03-module-triage.mmd).

### Specimen intelligence

```mermaid
flowchart TD
  Collect["Specimen collected"] --> Checklist["Pre-analytical checklist"]
  Checklist --> Risk{"Invalid risk at or above 0.5?"}
  Risk -->|yes| FlagSpec["Quality flag raised"]
  Risk -->|no| Choose
  FlagSpec --> Choose["Choose the laboratory that can finish soonest"]
  Choose --> Capacity{"Capacity and stock available?"}
  Capacity -->|no| FallbackRoute["Hold and report the bottleneck"]
  Capacity -->|yes| Assign["Assign target laboratory and transit method"]
  Assign --> Track["Track collection, transit and receipt"]
  Track --> Turnaround["Turnaround and rejection recorded"]
```

Source: [diagrams/04-specimen-routing.mmd](diagrams/04-specimen-routing.mmd).

### Laboratory and referral intelligence

Laboratory intelligence reads instrument events, cartridge stock, downtime and dispatch channel from the same store, and surfaces them on the county dashboard. Referral intelligence tracks pickup manifests, transit method and hub receipt against the specimen record; the MVP writes the transit method and the target laboratory, and reports turnaround where both timestamps exist. Both modules are partial, and the traceability matrix in [02-requirement-traceability.md](02-requirement-traceability.md) says so.

## Data flow

```mermaid
flowchart LR
  TIBU["TIBU case-based extracts"] --> Norm["Normalisation and de-identification"]
  TIBULIMS["TIBULIMS instrument and CAD events"] --> Norm
  KHIS["KHIS2 quarterly aggregates"] --> Trend["Trend and reporting only"]
  Facility["Facility working data"] --> Norm
  Network["Courier, stock and downtime"] --> Norm
  Norm --> Features["Feature set with freshness flags"]
  Trend -.->|never used for live decisions| Features
  Features --> Engine["Decision engine"]
  Engine --> Audit["Audit log"]
```

Source: [diagrams/05-data-flow.mmd](diagrams/05-data-flow.mmd).

KHIS2 aggregates arrive quarterly and are never used for an operational decision. The engine works on the most recent extracts available and on the daily working data that facilities already generate.

## Governance

```mermaid
flowchart TD
  Cabinet["Cabinet Secretary, county health<br/>management teams and DNTLD-P"] -->|data sharing agreement| Team["DxBridge AI, processor with no standing right to patient data"]
  Team --> Purpose["Approved purpose only, no onward transfer"]
  Purpose --> Store["Facility-scoped store, encrypted at rest"]
  Store --> Work["Worklist, dashboard, audit console"]
  Store --> Export["De-identified aggregate export to the partner"]
  Work --> Escalate["Clinical escalation protocol<br/>through the named clinician on duty"]
  Export --> Report["Monthly partner reporting pack"]
```

Source: [diagrams/06-governance.mmd](diagrams/06-governance.mmd).

## Runtime shape

The server is Node 22 with the built-in HTTP server and the built-in SQLite module, and the application has no npm runtime dependencies and no build step. The store is a single SQLite file, so a deployment is one process and one file. The container runs as a non-root user, the health check follows the port the platform assigns, and the CI workflow runs the test suite on every push.

The client is plain HTML, CSS and JavaScript modules served by the same process. It renders a worklist, a dashboard and an audit console, and it sets every piece of text with textContent, so no record content is ever interpreted as markup.
