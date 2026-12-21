// Seed the database with the synthetic demo dataset and a demo account.
//
// The dataset is generated, not extracted. It contains no patient-identifiable
// data and no real health information.

import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { createStore } from "../server/db.js";
import { hashPassword } from "../server/auth.js";
import { buildDemoData } from "../server/fixtures.js";

export async function seedDemo(store, { email, username, password, role = "county_coordinator", county = "Kisumu", facilityId = "SYN-FAC-001" }) {
  const existing = store.findUserByEmail(email);
  const now = new Date().toISOString();

  for (const facility of buildDemoData().facilities) {
    store.upsertFacility(facility);
  }

  const data = buildDemoData();
  for (const record of data.cases) store.upsertCase(record);
  for (const specimen of data.specimens) store.upsertSpecimen(specimen);
  for (const event of data.instrumentEvents) store.upsertInstrumentEvent(event);

  if (existing) return { created: false, user: existing };

  const passwordHash = await hashPassword(password);
  const userId = store.createUser({
    email,
    username,
    passwordHash,
    role,
    facilityId: role === "focal_point" ? facilityId : null,
    county,
    at: now
  });
  store.appendAudit({
    at: now,
    actor: email,
    action: "demo_seeded",
    entity: "user",
    entityId: String(userId),
    detail: { synthetic: true }
  });
  return { created: true, user: store.findUserById(userId) };
}

if (import.meta.url === "file://" + process.argv[1]) {
  const dbFile = process.env.DATABASE_FILE ?? "./data/dxintel.db";
  await mkdir(dirname(dbFile), { recursive: true });
  const store = createStore(dbFile);
  const result = await seedDemo(store, {
    email: process.env.DEMO_EMAIL ?? "coordinator@dxbridge.ai",
    username: process.env.DEMO_USERNAME ?? "coordinator",
    password: process.env.DEMO_PASSWORD ?? "Dxintel!2026"
  });
  console.log(result.created ? "seeded" : "already seeded", dbFile);
  store.close();
}
