// Start the server: read the configuration, seed an empty database, listen.

import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { createApp } from "./index.js";
import { seedDemo } from "../scripts/seed.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const dbFile = process.env.DATABASE_FILE ?? "./data/dxintel.db";
const secureCookies = process.env.SECURE_COOKIES !== "false";
const sessionDays = Number(process.env.SESSION_DAYS ?? 7);

await mkdir(dirname(dbFile), { recursive: true });

const app = createApp({ dbFile, secureCookies, sessionDays });

if (process.env.DEMO_SEED !== "false") {
  const result = await seedDemo(app.store, {
    email: process.env.DEMO_EMAIL ?? "coordinator@dxbridge.ai",
    username: process.env.DEMO_USERNAME ?? "coordinator",
    password: process.env.DEMO_PASSWORD ?? "Dxintel!2026",
    role: process.env.DEMO_ROLE ?? "county_coordinator",
    county: process.env.DEMO_COUNTY ?? "Kisumu"
  });
  if (result.created) {
    console.log("seeded synthetic demo data and the demo account " + (result.user?.email ?? ""));
  }
}

app.server.listen(port, host, () => {
  console.log("dxintel mvp listening on http://" + host + ":" + port);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    app.close().then(
      () => process.exit(0),
      () => process.exit(1)
    );
  });
}
