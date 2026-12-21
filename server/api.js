// The JSON API.
//
// Every read is scoped to the signed-in user's role: a focal point sees one
// facility, a county coordinator sees a county, a supervisor sees everything.
// Every decision writes an audit record, and no endpoint returns a diagnostic
// statement about a person.

import { randomBytes } from "node:crypto";
import { rank, REASON_CODES } from "./engine.js";
import { hashPassword, verifyPassword, verifyAgainstUnknown, newSessionId, scopeFor, mayDecide, mayViewAudit } from "./auth.js";
import { parseCookies, sessionCookie, clearSessionCookie, sendJson, sendError, readJsonBody, sameOrigin } from "./http.js";
import { CASCADE_BASELINES, CAD_SITES_2025, CAD_OPERATING_ENVELOPE } from "./fixtures.js";

const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const SIGNUP_MAX_PER_WINDOW = 30;

export function createApi({ store, secureCookies, sessionDays = 7, clock = () => new Date() }) {
  const failures = new Map();
  const signups = new Map();

  const throttleKey = (req, identifier) => (req.socket.remoteAddress ?? "local") + "|" + identifier;

  function isThrottled(map, key, limit) {
    const entry = map.get(key);
    if (!entry) return false;
    if (clock().getTime() - entry.start > THROTTLE_WINDOW_MS) {
      map.delete(key);
      return false;
    }
    return entry.count >= limit;
  }

  function recordFailure(map, key) {
    const entry = map.get(key);
    const now = clock().getTime();
    if (!entry || now - entry.start > THROTTLE_WINDOW_MS) {
      map.set(key, { count: 1, start: now });
      return;
    }
    entry.count += 1;
  }

  function currentUser(req) {
    const sid = parseCookies(req.headers.cookie).sid;
    if (!sid) return null;
    const session = store.findSession(sid);
    if (!session) return null;
    if (Date.parse(session.expires_at) < clock().getTime()) {
      store.deleteSession(sid);
      return null;
    }
    return store.findUserById(session.user_id);
  }

  function requireUser(req, res) {
    const user = currentUser(req);
    if (!user) {
      sendError(res, 401, "unauthenticated", "Sign in to use this endpoint.");
      return null;
    }
    return user;
  }

  function issueSession(res, user) {
    const sid = newSessionId();
    const now = clock();
    const expires = new Date(now.getTime() + sessionDays * 86400000);
    store.createSession(sid, user.id, now.toISOString(), expires.toISOString());
    res.setHeader("Set-Cookie", sessionCookie(sid, { secure: secureCookies, maxAgeSeconds: sessionDays * 86400 }));
    return sid;
  }

  function publicUser(user) {
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
      facility_id: user.facility_id,
      county: user.county
    };
  }

  function recompute(scope) {
    const rows = store.cases(scope);
    const parsed = rows.map((row) => ({
      ...row,
      symptom_screen: JSON.parse(row.symptom_screen),
      previous_tb: Boolean(row.previous_tb)
    }));
    const facilityIds = [...new Set(parsed.map((c) => c.facility_id))];
    const facilities = new Map(facilityIds.map((id) => [id, store.facility(id)]));
    const specimenByCase = new Map(store.specimens(scope).map((s) => [s.case_id, s]));

    const ranked = rank(parsed, {
      clock: clock(),
      facility: null,
      model: null
    });

    // Rank per facility, because feasibility signals are facility-scoped.
    const perFacility = new Map();
    for (const row of parsed) {
      if (!perFacility.has(row.facility_id)) perFacility.set(row.facility_id, []);
      perFacility.get(row.facility_id).push(row);
    }

    const byFacility = new Map();
    for (const [facilityId, list] of perFacility) {
      const facility = facilities.get(facilityId);
      const result = rank(list, {
        clock: clock(),
        facility: facility ? { ...facility, has_functioning_instrument: Boolean(facility.has_functioning_instrument), transport_available: Boolean(facility.transport_available) } : null,
        model: null
      });
      for (const item of result) {
        byFacility.set(item.case_id, item);
      }
    }

    const ordered = [...byFacility.values()].sort((a, b) => {
      const sa = a.priority_score;
      const sb = b.priority_score;
      if (sa === null && sb === null) return 0;
      if (sa === null) return 1;
      if (sb === null) return -1;
      return sb - sa;
    });

    const detailed = ordered.map((item, index) => {
      const row = parsed.find((c) => c.case_id === item.case_id);
      const facility = facilities.get(row.facility_id);
      const specimen = specimenByCase.get(row.case_id) ?? null;
      return {
        position: index + 1,
        case_id: item.case_id,
        facility_id: row.facility_id,
        facility_name: facility?.name ?? null,
        county: row.county,
        zone_id: row.zone_id,
        identified_at: row.identified_at,
        age_band: row.age_band,
        sex: row.sex,
        hiv_status: row.hiv_status,
        previous_tb: row.previous_tb,
        cad_score: row.cad_score,
        cad_threshold: facility?.cad_threshold ?? null,
        cad_calibrated_at: facility?.cad_calibrated_at ?? null,
        priority_score: item.priority_score,
        reason_codes: item.reason_codes,
        reason_details: item.reason_codes
          .filter((code) => REASON_CODES[code])
          .map((code) => ({ code, label: REASON_CODES[code].label, source: REASON_CODES[code].source })),
        engine_mode: item.engine_mode,
        degraded: item.degraded,
        features: item.features,
        status: row.status,
        specimen_id: specimen?.specimen_id ?? null,
        invalid_risk: specimen?.invalid_risk ?? null,
        override_by: row.override_by,
        override_reason: row.override_reason,
        override_at: row.override_at
      };
    });

    for (const item of detailed) {
      store.updateRanking(item.case_id, {
        priorityScore: item.priority_score,
        reasonCodes: item.reason_codes,
        engineMode: item.engine_mode
      });
    }

    return detailed;
  }

  const routes = [];
  const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

  route("GET", "/healthz", async (req, res) => {
    sendJson(res, 200, { ok: true, service: "dxintel-mvp" });
  });

  route("GET", "/api/me", async (req, res) => {
    sendJson(res, 200, { user: publicUser(currentUser(req)) });
  });

  route("POST", "/api/auth/signup", async (req, res) => {
    if (!sameOrigin(req)) return sendError(res, 403, "cross_origin", "Cross-origin requests are refused.");
    const ip = req.socket.remoteAddress ?? "local";
    if (isThrottled(signups, ip, SIGNUP_MAX_PER_WINDOW)) {
      return sendError(res, 429, "throttled", "Too many accounts created from this address. Try again later.");
    }
    const body = await readJsonBody(req);
    const email = String(body.email ?? "").trim().toLowerCase();
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const role = ["focal_point", "county_coordinator", "supervisor"].includes(body.role) ? body.role : "focal_point";
    const facilityId = body.facility_id ? String(body.facility_id) : null;
    const county = body.county ? String(body.county) : null;

    if (!email || !email.includes("@")) return sendError(res, 400, "invalid_email", "An email address is required.");
    if (!username || username.length < 3) return sendError(res, 400, "invalid_username", "A username of at least three characters is required.");
    if (!password || password.length < 8) return sendError(res, 400, "invalid_password", "A password of at least eight characters is required.");
    if (store.findUserByEmail(email) || store.findUserByUsername(username)) {
      return sendError(res, 409, "account_exists", "That email or username is already registered.");
    }
    if (role === "focal_point" && !facilityId) {
      return sendError(res, 400, "missing_facility", "A focal point must be attached to a facility.");
    }

    const passwordHash = await hashPassword(password);
    const userId = store.createUser({
      email,
      username,
      passwordHash,
      role,
      facilityId,
      county,
      at: clock().toISOString()
    });
    recordFailure(signups, ip);
    const user = store.findUserById(userId);
    issueSession(res, user);
    store.appendAudit({
      at: clock().toISOString(),
      actor: email,
      action: "account_created",
      entity: "user",
      entityId: String(userId),
      detail: { role }
    });
    sendJson(res, 201, { user: publicUser(user) });
  });

  route("POST", "/api/auth/login", async (req, res) => {
    if (!sameOrigin(req)) return sendError(res, 403, "cross_origin", "Cross-origin requests are refused.");
    const body = await readJsonBody(req);
    const identifier = String(body.identifier ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const key = throttleKey(req, identifier);
    if (isThrottled(failures, key, LOGIN_MAX_FAILURES)) {
      return sendError(res, 429, "throttled", "Too many failed attempts. Try again later.");
    }
    if (!identifier || !password) {
      return sendError(res, 400, "missing_fields", "An identifier and a password are required.");
    }
    const user = store.findUserByEmail(identifier) ?? store.findUserByUsername(identifier);
    const ok = user ? await verifyPassword(password, user.password_hash) : await verifyAgainstUnknown(password);
    if (!ok) {
      recordFailure(failures, key);
      return sendError(res, 401, "invalid_credentials", "Those credentials were not recognised.");
    }
    failures.delete(key);
    issueSession(res, user);
    store.appendAudit({
      at: clock().toISOString(),
      actor: user.email,
      action: "signed_in",
      entity: "user",
      entityId: String(user.id),
      detail: {}
    });
    sendJson(res, 200, { user: publicUser(user) });
  });

  route("POST", "/api/auth/logout", async (req, res) => {
    const sid = parseCookies(req.headers.cookie).sid;
    if (sid) store.deleteSession(sid);
    res.setHeader("Set-Cookie", clearSessionCookie({ secure: secureCookies }));
    sendJson(res, 200, { signed_out: true });
  });

  route("GET", "/api/worklist", async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const scope = scopeFor(user);
    const items = recompute(scope);
    sendJson(res, 200, {
      items,
      scope,
      notice: "This is a ranked worklist for investigation. It is not a diagnosis and it does not replace the national algorithm."
    });
  });

  route("POST", "/api/cases/:caseId/decide", async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    if (!mayDecide(user)) return sendError(res, 403, "forbidden", "This role cannot record a decision.");
    const body = await readJsonBody(req);
    const decision = String(body.decision ?? "");
    const allowed = ["accept", "override", "decline"];
    if (!allowed.includes(decision)) {
      return sendError(res, 400, "invalid_decision", "The decision must be accept, override or decline.");
    }
    const caseId = req.params.caseId;
    const scope = scopeFor(user);
    const row = store.case(caseId);
    if (!row) return sendError(res, 404, "not_found", "That case is not in your scope.");
    if (scope.facilityId && row.facility_id !== scope.facilityId) {
      return sendError(res, 404, "not_found", "That case is not in your scope.");
    }
    if (scope.county && !scope.facilityId && row.county !== scope.county) {
      return sendError(res, 404, "not_found", "That case is not in your scope.");
    }
    const reason = String(body.reason ?? "").trim();
    if (decision === "override" && reason.length < 3) {
      return sendError(res, 400, "reason_required", "An override needs a reason.");
    }
    const at = clock().toISOString();
    const status = decision === "accept" ? "in_progress" : decision === "decline" ? "closed" : "queued";
    store.decideCase(caseId, { status, userId: user.id, reason: reason || null, at });
    store.appendAudit({
      at,
      actor: user.email,
      action: "case_" + decision,
      entity: "presumptive_case",
      entityId: caseId,
      detail: { reason: reason || null, status }
    });
    sendJson(res, 200, { case_id: caseId, status, recorded_at: at });
  });

  route("GET", "/api/dashboard", async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const scope = scopeFor(user);
    const facilities = store.facilities(scope);
    const events = store.instrumentEvents(scope);
    const specimens = store.specimens(scope);
    const cases = store.cases(scope);
    const invalid = events.filter((e) => e.result_state === "invalid" || e.result_state === "error").length;
    const detected = events.filter((e) => e.result_state === "detected").length;
    const queued = cases.filter((c) => c.status === "queued").length;
    const turnaround = specimens
      .filter((s) => s.collected_at && s.received_at)
      .map((s) => (Date.parse(s.received_at) - Date.parse(s.collected_at)) / 3600000);
    sendJson(res, 200, {
      scope,
      facilities: facilities.map((f) => ({
        node_id: f.node_id,
        name: f.name,
        county: f.county,
        tier: f.tier,
        platforms: JSON.parse(f.platforms),
        capacity_per_day: f.capacity_per_day,
        stock_cartridges: f.stock_cartridges,
        has_functioning_instrument: Boolean(f.has_functioning_instrument),
        cad_threshold: f.cad_threshold,
        cad_calibrated_at: f.cad_calibrated_at,
        transport_available: Boolean(f.transport_available)
      })),
      laboratory: {
        runs: events.length,
        invalid_results: invalid,
        invalid_rate: events.length ? invalid / events.length : null,
        detected,
        detected_rate: events.length ? detected / events.length : null,
        dispatched_via_tibulims: events.filter((e) => e.dispatched_via === "TIBULIMS").length
      },
      queue: { open: queued, total: cases.length },
      turnaround_hours_median: turnaround.length ? median(turnaround) : null,
      national_baseline: CASCADE_BASELINES,
      cad_operating_envelope: CAD_OPERATING_ENVELOPE,
      cad_sites_2025: CAD_SITES_2025
    });
  });

  route("GET", "/api/specimens", async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const scope = scopeFor(user);
    sendJson(res, 200, { specimens: store.specimens(scope) });
  });

  route("POST", "/api/specimens/:specimenId/route", async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    const scope = scopeFor(user);
    const specimen = store.specimen(req.params.specimenId);
    if (!specimen) return sendError(res, 404, "not_found", "That specimen is not in your scope.");
    const labs = store.facilities(scope).filter((f) => f.has_functioning_instrument && f.stock_cartridges > 0);
    if (!labs.length) {
      return sendError(res, 409, "no_capacity", "No laboratory with stock and a working instrument is available.");
    }
    // Route to the laboratory that can finish soonest: capacity first, then
    // the fewest cartridges in stock, then the identifier for stability.
    const rankedLabs = [...labs].sort((a, b) => {
      const sa = a.capacity_per_day ?? 0;
      const sb = b.capacity_per_day ?? 0;
      if (sa !== sb) return sb - sa;
      if (a.stock_cartridges !== b.stock_cartridges) return b.stock_cartridges - a.stock_cartridges;
      return a.node_id.localeCompare(b.node_id);
    });
    const target = rankedLabs[0];
    store.upsertSpecimen({
      ...specimen,
      target_lab_id: target.node_id,
      transit_method: target.tier === "2" ? "health_worker" : "rider"
    });
    store.appendAudit({
      at: clock().toISOString(),
      actor: user.email,
      action: "specimen_routed",
      entity: "specimen",
      entityId: specimen.specimen_id,
      detail: { target_lab_id: target.node_id }
    });
    sendJson(res, 200, { specimen_id: specimen.specimen_id, target_lab_id: target.node_id });
  });

  route("GET", "/api/audit", async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return;
    if (!mayViewAudit(user)) {
      return sendError(res, 403, "forbidden", "This role cannot read the audit log.");
    }
    sendJson(res, 200, { entries: store.audit(200) });
  });

  route("GET", "/api/baselines", async (req, res) => {
    sendJson(res, 200, {
      cascade: CASCADE_BASELINES,
      cad_sites_2025: CAD_SITES_2025,
      cad_operating_envelope: CAD_OPERATING_ENVELOPE
    });
  });

  function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname;
    for (const entry of routes) {
      if (entry.method !== req.method) continue;
      const names = [];
      const pattern = entry.pattern.replace(/:([A-Za-z]+)/g, (_, name) => {
        names.push(name);
        return "([^/]+)";
      });
      const match = pathname.match(new RegExp("^" + pattern + "$"));
      if (!match) continue;
      req.params = {};
      names.forEach((name, index) => {
        req.params[name] = decodeURIComponent(match[index + 1]);
      });
      try {
        await entry.handler(req, res);
      } catch (error) {
        if (!res.headersSent) {
          sendError(res, error.status ?? 500, "server_error", error.message ?? "The request could not be completed.");
        }
      }
      return;
    }
    sendError(res, 404, "not_found", "No route matches that path.");
  }

  return { handle, currentUser, recompute };
}
