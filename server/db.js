// SQLite storage for the DxIntel MVP.
//
// The record schemas follow the approved proposal: presumptive_case, specimen,
// instrument_event and network_node, plus an append-only audit log. Schemas are
// versioned and additive; a breaking change requires a new version and a
// migration note.
//
// The database holds no patient-identifiable data. Case identifiers are opaque,
// ages are stored as bands, and every record is facility-scoped.

import { DatabaseSync } from "node:sqlite";

const SCHEMA_VERSION = 1;

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS schema_meta (",
  "  key TEXT PRIMARY KEY,",
  "  value TEXT NOT NULL",
  ");",
  "",
  "CREATE TABLE IF NOT EXISTS users (",
  "  id INTEGER PRIMARY KEY AUTOINCREMENT,",
  "  email TEXT UNIQUE NOT NULL,",
  "  username TEXT UNIQUE NOT NULL,",
  "  password_hash TEXT NOT NULL,",
  "  role TEXT NOT NULL,",
  "  facility_id TEXT,",
  "  county TEXT,",
  "  created_at TEXT NOT NULL",
  ");",
  "",
  "CREATE TABLE IF NOT EXISTS sessions (",
  "  id TEXT PRIMARY KEY,",
  "  user_id INTEGER NOT NULL REFERENCES users(id),",
  "  created_at TEXT NOT NULL,",
  "  expires_at TEXT NOT NULL",
  ");",
  "",
  "CREATE TABLE IF NOT EXISTS facilities (",
  "  node_id TEXT PRIMARY KEY,",
  "  name TEXT NOT NULL,",
  "  node_type TEXT NOT NULL,",
  "  tier TEXT NOT NULL,",
  "  zone_id TEXT NOT NULL,",
  "  county TEXT NOT NULL,",
  "  platforms TEXT NOT NULL,",
  "  capacity_per_day INTEGER,",
  "  stock_cartridges INTEGER NOT NULL DEFAULT 0,",
  "  has_functioning_instrument INTEGER NOT NULL DEFAULT 1,",
  "  cad_threshold INTEGER NOT NULL DEFAULT 60,",
  "  cad_calibrated_at TEXT,",
  "  transport_available INTEGER NOT NULL DEFAULT 1",
  ");",
  "",
  "CREATE TABLE IF NOT EXISTS presumptive_cases (",
  "  case_id TEXT PRIMARY KEY,",
  "  facility_id TEXT NOT NULL REFERENCES facilities(node_id),",
  "  zone_id TEXT NOT NULL,",
  "  county TEXT NOT NULL,",
  "  identified_at TEXT NOT NULL,",
  "  age_band TEXT NOT NULL,",
  "  sex TEXT NOT NULL,",
  "  bmi REAL,",
  "  hiv_status TEXT NOT NULL DEFAULT 'unknown',",
  "  hiv_status_at TEXT,",
  "  previous_tb INTEGER NOT NULL DEFAULT 0,",
  "  symptom_screen TEXT NOT NULL,",
  "  cad_score REAL,",
  "  cad_at TEXT,",
  "  priority_score REAL,",
  "  reason_codes TEXT NOT NULL DEFAULT '[]',",
  "  engine_mode TEXT NOT NULL DEFAULT 'fallback',",
  "  status TEXT NOT NULL DEFAULT 'queued',",
  "  override_by INTEGER REFERENCES users(id),",
  "  override_reason TEXT,",
  "  override_at TEXT,",
  "  decided_at TEXT,",
  "  model_version TEXT",
  ");",
  "",
  "CREATE INDEX IF NOT EXISTS idx_cases_facility ON presumptive_cases(facility_id, status);",
  "",
  "CREATE TABLE IF NOT EXISTS specimens (",
  "  specimen_id TEXT PRIMARY KEY,",
  "  case_id TEXT NOT NULL REFERENCES presumptive_cases(case_id),",
  "  collected_at TEXT,",
  "  received_at TEXT,",
  "  quality_flags TEXT NOT NULL DEFAULT '[]',",
  "  target_lab_id TEXT,",
  "  transit_method TEXT,",
  "  invalid_risk REAL,",
  "  result_state TEXT NOT NULL DEFAULT 'pending'",
  ");",
  "",
  "CREATE TABLE IF NOT EXISTS instrument_events (",
  "  event_id TEXT PRIMARY KEY,",
  "  instrument_id TEXT NOT NULL,",
  "  platform TEXT NOT NULL,",
  "  facility_id TEXT NOT NULL REFERENCES facilities(node_id),",
  "  run_started TEXT,",
  "  run_completed TEXT,",
  "  result_state TEXT NOT NULL,",
  "  cartridge_lot TEXT,",
  "  dispatched_via TEXT",
  ");",
  "",
  "CREATE TABLE IF NOT EXISTS audit_log (",
  "  id INTEGER PRIMARY KEY AUTOINCREMENT,",
  "  at TEXT NOT NULL,",
  "  actor TEXT NOT NULL,",
  "  action TEXT NOT NULL,",
  "  entity TEXT NOT NULL,",
  "  entity_id TEXT NOT NULL,",
  "  detail TEXT NOT NULL DEFAULT '{}'",
  ");",
  "",
  "CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id);"
].join("\n");

export function createStore(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  const version = db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get();
  if (!version) {
    db.prepare("INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
  }
  return new Store(db);
}

export class Store {
  constructor(db) {
    this.db = db;
  }

  close() {
    this.db.close();
  }

  createUser({ email, username, passwordHash, role, facilityId, county, at }) {
    const result = this.db
      .prepare(
        "INSERT INTO users (email, username, password_hash, role, facility_id, county, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(email, username, passwordHash, role, facilityId ?? null, county ?? null, at);
    return Number(result.lastInsertRowid);
  }

  findUserByEmail(email) {
    return this.db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  }

  findUserByUsername(username) {
    return this.db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  }

  findUserById(id) {
    return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  }

  createSession(id, userId, at, expiresAt) {
    this.db.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(id, userId, at, expiresAt);
  }

  findSession(id) {
    return this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
  }

  deleteSession(id) {
    this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  }

  deleteExpiredSessions(at) {
    this.db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(at);
  }

  upsertFacility(facility) {
    this.db
      .prepare(
        "INSERT INTO facilities (node_id, name, node_type, tier, zone_id, county, platforms, capacity_per_day, stock_cartridges, has_functioning_instrument, cad_threshold, cad_calibrated_at, transport_available) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(node_id) DO UPDATE SET name = excluded.name, node_type = excluded.node_type, tier = excluded.tier, zone_id = excluded.zone_id, county = excluded.county, platforms = excluded.platforms, capacity_per_day = excluded.capacity_per_day, stock_cartridges = excluded.stock_cartridges, has_functioning_instrument = excluded.has_functioning_instrument, cad_threshold = excluded.cad_threshold, cad_calibrated_at = excluded.cad_calibrated_at, transport_available = excluded.transport_available"
      )
      .run(
        facility.node_id,
        facility.name,
        facility.node_type ?? "facility",
        facility.tier ?? "3",
        facility.zone_id,
        facility.county,
        JSON.stringify(facility.platforms ?? []),
        facility.capacity_per_day ?? null,
        facility.stock_cartridges ?? 0,
        facility.has_functioning_instrument === false ? 0 : 1,
        facility.cad_threshold ?? 60,
        facility.cad_calibrated_at ?? null,
        facility.transport_available === false ? 0 : 1
      );
  }

  facilities(scope = {}) {
    if (scope.facilityId) {
      return this.db.prepare("SELECT * FROM facilities WHERE node_id = ? ORDER BY node_id").all(scope.facilityId);
    }
    if (scope.county) {
      return this.db.prepare("SELECT * FROM facilities WHERE county = ? ORDER BY node_id").all(scope.county);
    }
    return this.db.prepare("SELECT * FROM facilities ORDER BY node_id").all();
  }

  facility(nodeId) {
    return this.db.prepare("SELECT * FROM facilities WHERE node_id = ?").get(nodeId);
  }

  upsertCase(record) {
    this.db
      .prepare(
        "INSERT INTO presumptive_cases (case_id, facility_id, zone_id, county, identified_at, age_band, sex, bmi, hiv_status, hiv_status_at, previous_tb, symptom_screen, cad_score, cad_at, priority_score, reason_codes, engine_mode, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(case_id) DO UPDATE SET priority_score = excluded.priority_score, reason_codes = excluded.reason_codes, engine_mode = excluded.engine_mode"
      )
      .run(
        record.case_id,
        record.facility_id,
        record.zone_id,
        record.county,
        record.identified_at,
        record.age_band,
        record.sex,
        record.bmi ?? null,
        record.hiv_status ?? "unknown",
        record.hiv_status_at ?? null,
        record.previous_tb ? 1 : 0,
        JSON.stringify(record.symptom_screen ?? {}),
        record.cad_score ?? null,
        record.cad_at ?? null,
        record.priority_score ?? null,
        JSON.stringify(record.reason_codes ?? []),
        record.engine_mode ?? "fallback",
        record.status ?? "queued"
      );
  }

  cases(scope = {}, status) {
    const clauses = [];
    const params = [];
    if (scope.facilityId) {
      clauses.push("facility_id = ?");
      params.push(scope.facilityId);
    } else if (scope.county) {
      clauses.push("county = ?");
      params.push(scope.county);
    }
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
    return this.db.prepare("SELECT * FROM presumptive_cases" + where + " ORDER BY identified_at").all(...params);
  }

  case(caseId) {
    return this.db.prepare("SELECT * FROM presumptive_cases WHERE case_id = ?").get(caseId);
  }

  updateRanking(caseId, { priorityScore, reasonCodes, engineMode, modelVersion }) {
    this.db
      .prepare("UPDATE presumptive_cases SET priority_score = ?, reason_codes = ?, engine_mode = ?, model_version = ? WHERE case_id = ?")
      .run(priorityScore, JSON.stringify(reasonCodes), engineMode, modelVersion ?? null, caseId);
  }

  decideCase(caseId, { status, userId, reason, at }) {
    this.db
      .prepare(
        "UPDATE presumptive_cases SET status = ?, override_by = ?, override_reason = ?, override_at = ?, decided_at = ? WHERE case_id = ?"
      )
      .run(status, userId ?? null, reason ?? null, at, at, caseId);
  }

  upsertSpecimen(specimen) {
    this.db
      .prepare(
        "INSERT INTO specimens (specimen_id, case_id, collected_at, received_at, quality_flags, target_lab_id, transit_method, invalid_risk, result_state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(specimen_id) DO UPDATE SET collected_at = excluded.collected_at, received_at = excluded.received_at, quality_flags = excluded.quality_flags, target_lab_id = excluded.target_lab_id, transit_method = excluded.transit_method, invalid_risk = excluded.invalid_risk, result_state = excluded.result_state"
      )
      .run(
        specimen.specimen_id,
        specimen.case_id,
        specimen.collected_at ?? null,
        specimen.received_at ?? null,
        JSON.stringify(specimen.quality_flags ?? []),
        specimen.target_lab_id ?? null,
        specimen.transit_method ?? null,
        specimen.invalid_risk ?? null,
        specimen.result_state ?? "pending"
      );
  }

  specimens(scope = {}) {
    if (scope.facilityId) {
      return this.db
        .prepare(
          "SELECT s.* FROM specimens s JOIN presumptive_cases c ON c.case_id = s.case_id WHERE c.facility_id = ? ORDER BY s.specimen_id"
        )
        .all(scope.facilityId);
    }
    return this.db.prepare("SELECT * FROM specimens ORDER BY specimen_id").all();
  }

  specimen(specimenId) {
    return this.db.prepare("SELECT * FROM specimens WHERE specimen_id = ?").get(specimenId);
  }

  upsertInstrumentEvent(event) {
    this.db
      .prepare(
        "INSERT INTO instrument_events (event_id, instrument_id, platform, facility_id, run_started, run_completed, result_state, cartridge_lot, dispatched_via) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(event_id) DO UPDATE SET run_completed = excluded.run_completed, result_state = excluded.result_state, dispatched_via = excluded.dispatched_via"
      )
      .run(
        event.event_id,
        event.instrument_id,
        event.platform,
        event.facility_id,
        event.run_started ?? null,
        event.run_completed ?? null,
        event.result_state,
        event.cartridge_lot ?? null,
        event.dispatched_via ?? null
      );
  }

  instrumentEvents(scope = {}) {
    if (scope.facilityId) {
      return this.db.prepare("SELECT * FROM instrument_events WHERE facility_id = ? ORDER BY event_id").all(scope.facilityId);
    }
    return this.db.prepare("SELECT * FROM instrument_events ORDER BY event_id").all();
  }

  appendAudit({ at, actor, action, entity, entityId, detail }) {
    this.db
      .prepare("INSERT INTO audit_log (at, actor, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)")
      .run(at, actor, action, entity, entityId, JSON.stringify(detail ?? {}));
  }

  audit(limit = 100) {
    return this.db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?").all(limit);
  }
}
