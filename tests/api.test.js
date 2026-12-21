// Tests for the HTTP API and the access rules around it.
//
// Every read is scoped by role, every decision writes an audit record, and no
// endpoint returns a diagnostic statement about a person.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/index.js";
import { seedDemo } from "../scripts/seed.js";

async function boot() {
  const dir = await mkdtemp(join(tmpdir(), "dxintel-test-"));
  const app = createApp({ dbFile: join(dir, "test.db"), secureCookies: false });
  await seedDemo(app.store, {
    email: "coordinator@dxbridge.ai",
    username: "coordinator",
    password: "Dxintel!2026",
    role: "county_coordinator",
    county: "Kisumu"
  });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + app.server.address().port;
  return { app, base, cleanup: async () => { await app.close(); await rm(dir, { recursive: true, force: true }); } };
}

function client(base) {
  let cookie = "";
  return async function call(path, options = {}) {
    const response = await fetch(base + path, {
      ...options,
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}), ...(options.headers ?? {}) },
      redirect: "manual"
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0];
    const text = await response.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { raw: text };
    }
    return { status: response.status, payload, headers: response.headers };
  };
}

test("the health endpoint answers", async () => {
  const { base, cleanup } = await boot();
  try {
    const response = await fetch(base + "/healthz");
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.ok, true);
  } finally {
    await cleanup();
  }
});

test("signed-out visitors get no data and are sent to the login page", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    const me = await call("/api/me");
    assert.equal(me.status, 200);
    assert.equal(me.payload.user, null);
    const worklist = await call("/api/worklist");
    assert.equal(worklist.status, 401);
  } finally {
    await cleanup();
  }
});

test("a wrong password is refused and the session cookie is not set", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    const result = await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "wrong-password" })
    });
    assert.equal(result.status, 401);
    assert.equal(result.payload.error.code, "invalid_credentials");
    const me = await call("/api/me");
    assert.equal(me.payload.user, null);
  } finally {
    await cleanup();
  }
});

test("the demo account signs in and sees a ranked worklist with reason codes", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    const login = await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    assert.equal(login.status, 200);
    assert.equal(login.payload.user.role, "county_coordinator");

    const worklist = await call("/api/worklist");
    assert.equal(worklist.status, 200);
    assert.ok(worklist.payload.items.length > 0);
    const first = worklist.payload.items[0];
    assert.ok(Array.isArray(first.reason_codes));
    assert.ok(["rules", "fallback", "model"].includes(first.engine_mode));
    const text = JSON.stringify(worklist.payload).toLowerCase();
    assert.ok(!text.includes("diagnosed with tb"), "the worklist must not state a diagnosis");
  } finally {
    await cleanup();
  }
});

test("the worklist is ordered and every entry carries an engine mode", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    const worklist = await call("/api/worklist");
    const items = worklist.payload.items;
    const scored = items.filter((i) => i.priority_score !== null).map((i) => i.priority_score);
    for (let i = 1; i < scored.length; i += 1) {
      assert.ok(scored[i - 1] >= scored[i], "the worklist must be ordered by priority");
    }
    for (const item of items) assert.ok(item.engine_mode, "every item carries an engine mode");
  } finally {
    await cleanup();
  }
});

test("a county coordinator sees one county and a focal point sees one facility", async () => {
  const { base, cleanup } = await boot();
  try {
    const coordinator = client(base);
    await coordinator("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    const countyList = await coordinator("/api/worklist");
    const counties = new Set(countyList.payload.items.map((i) => i.county));
    assert.deepEqual([...counties], ["Kisumu"]);

    const focal = client(base);
    await focal("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "focal@example.test",
        username: "focal",
        password: "Focal!2026",
        role: "focal_point",
        facility_id: "SYN-FAC-002",
        county: "Kisumu"
      })
    });
    const focalList = await focal("/api/worklist");
    const facilities = new Set(focalList.payload.items.map((i) => i.facility_id));
    assert.deepEqual([...facilities], ["SYN-FAC-002"]);
  } finally {
    await cleanup();
  }
});

test("a decision is recorded and written to the audit log", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    const worklist = await call("/api/worklist");
    const target = worklist.payload.items[0].case_id;

    const accept = await call("/api/cases/" + encodeURIComponent(target) + "/decide", {
      method: "POST",
      body: JSON.stringify({ decision: "accept" })
    });
    assert.equal(accept.status, 200);
    assert.equal(accept.payload.status, "in_progress");

    const audit = await call("/api/audit");
    assert.equal(audit.status, 200);
    const actions = audit.payload.entries.map((e) => e.action);
    assert.ok(actions.includes("case_accept"));
  } finally {
    await cleanup();
  }
});

test("an override without a reason is refused", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    const worklist = await call("/api/worklist");
    const target = worklist.payload.items[0].case_id;
    const result = await call("/api/cases/" + encodeURIComponent(target) + "/decide", {
      method: "POST",
      body: JSON.stringify({ decision: "override" })
    });
    assert.equal(result.status, 400);
    assert.equal(result.payload.error.code, "reason_required");
  } finally {
    await cleanup();
  }
});

test("a case outside the scope is not found", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "focal@example.test",
        username: "focal",
        password: "Focal!2026",
        role: "focal_point",
        facility_id: "SYN-FAC-002",
        county: "Kisumu"
      })
    });
    const result = await call("/api/cases/SYN-CASE-001/decide", {
      method: "POST",
      body: JSON.stringify({ decision: "accept" })
    });
    assert.equal(result.status, 404);
  } finally {
    await cleanup();
  }
});

test("the dashboard reports the national baseline with its source", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    const dashboard = await call("/api/dashboard");
    assert.equal(dashboard.status, 200);
    assert.ok(dashboard.payload.national_baseline.url.includes("Annual_Report_2025"));
    assert.equal(dashboard.payload.national_baseline.figures.presumptive_identified, 945876);
    assert.ok(dashboard.payload.facilities.length > 0);
  } finally {
    await cleanup();
  }
});

test("a specimen is routed to a laboratory that can finish it", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ identifier: "coordinator@dxbridge.ai", password: "Dxintel!2026" })
    });
    const route = await call("/api/specimens/SYN-SPEC-001/route", { method: "POST" });
    assert.equal(route.status, 200);
    assert.ok(route.payload.target_lab_id);
  } finally {
    await cleanup();
  }
});

test("the audit log is closed to a focal point", async () => {
  const { base, cleanup } = await boot();
  try {
    const call = client(base);
    await call("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({
        email: "focal@example.test",
        username: "focal",
        password: "Focal!2026",
        role: "focal_point",
        facility_id: "SYN-FAC-002",
        county: "Kisumu"
      })
    });
    const audit = await call("/api/audit");
    assert.equal(audit.status, 403);
  } finally {
    await cleanup();
  }
});

test("security headers are set on every response", async () => {
  const { base, cleanup } = await boot();
  try {
    const response = await fetch(base + "/healthz");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.ok(response.headers.get("content-security-policy").includes("default-src 'self'"));
  } finally {
    await cleanup();
  }
});
