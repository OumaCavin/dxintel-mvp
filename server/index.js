// The HTTP server: static files, the JSON API and the page routes.

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "./db.js";
import { createApi } from "./api.js";
import { applySecurityHeaders, sendJson, sendError } from "./http.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const publicDir = resolve(here, "..", "public");

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json"
};

export function createApp(options = {}) {
  const dbFile = options.dbFile ?? process.env.DATABASE_FILE ?? "./data/dxintel.db";
  const secureCookies = options.secureCookies ?? process.env.SECURE_COOKIES !== "false";
  const sessionDays = options.sessionDays ?? Number(process.env.SESSION_DAYS ?? 7);
  const store = options.store ?? createStore(dbFile);
  const api = createApi({ store, secureCookies, sessionDays, clock: options.clock });

  const server = createServer(async (req, res) => {
    applySecurityHeaders(res);

    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/") || url.pathname === "/healthz") {
      await api.handle(req, res);
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      sendError(res, 405, "method_not_allowed", "That method is not supported here.");
      return;
    }

    const requested = url.pathname === "/" ? "/index.html" : url.pathname;
    const target = resolve(join(publicDir, normalize(requested)));
    if (!target.startsWith(publicDir)) {
      sendError(res, 403, "forbidden", "That path is outside the public directory.");
      return;
    }

    try {
      const info = await stat(target);
      if (!info.isFile()) throw new Error("not a file");
      const body = await readFile(target);
      res.writeHead(200, {
        "Content-Type": CONTENT_TYPES[extname(target)] ?? "application/octet-stream",
        "Content-Length": body.length,
        "Cache-Control": "no-cache"
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    }
  });

  return {
    server,
    store,
    api,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          store.close();
          resolve();
        });
      })
  };
}
