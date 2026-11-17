import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { createServer, type Server } from "node:http";
import { rateLimit } from "express-rate-limit";
import { pool } from "@workspace/db";
import { PostgresRateLimitStore, useSharedRateLimits, workspaceRateLimitKey } from "../lib/rateLimit";

async function listen(app: express.Express): Promise<{ server: Server; url: string }> {
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

async function close(server: Server) {
  await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
}

test("production never falls back to a per-process rate-limit store", () => {
  const oldNodeEnv = process.env.NODE_ENV;
  const oldStore = process.env.RATE_LIMIT_STORE;
  try {
    process.env.NODE_ENV = "production";
    process.env.RATE_LIMIT_STORE = "memory";
    assert.throws(() => useSharedRateLimits(), /requires RATE_LIMIT_STORE=postgres/);
    process.env.RATE_LIMIT_STORE = "postgres";
    assert.equal(useSharedRateLimits(), true);
    process.env.NODE_ENV = "development";
    delete process.env.RATE_LIMIT_STORE;
    assert.equal(useSharedRateLimits(), false);
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldNodeEnv;
    if (oldStore === undefined) delete process.env.RATE_LIMIT_STORE; else process.env.RATE_LIMIT_STORE = oldStore;
  }
});

test("PostgreSQL rate limits are shared across instances and isolate authenticated users", async () => {
  await pool.query("SELECT 1 FROM dgt_rate_limits LIMIT 1");
  const scope = `test-${crypto.randomUUID()}`;
  const storeA = new PostgresRateLimitStore(scope);
  const storeB = new PostgresRateLimitStore(scope);
  const createTestApp = (store: PostgresRateLimitStore) => {
    const app = express();
    app.get("/", rateLimit({
      windowMs: 60_000,
      limit: 2,
      standardHeaders: false,
      legacyHeaders: false,
      store,
      keyGenerator: req => workspaceRateLimitKey(req.get("x-test-user") || ""),
    }), (_req, res) => res.sendStatus(200));
    return app;
  };
  const a = await listen(createTestApp(storeA));
  const b = await listen(createTestApp(storeB));
  const get = (url: string, user: string) => fetch(url, { headers: { "x-test-user": user } });
  try {
    assert.equal((await get(a.url, "verified-account-a")).status, 200);
    assert.equal((await get(b.url, "verified-account-a")).status, 200);
    assert.equal((await get(a.url, "verified-account-a")).status, 429, "the second API instance must observe the shared counter");
    assert.equal((await get(b.url, "verified-account-b")).status, 200, "a separate authenticated identity must have a separate counter");
  } finally {
    await Promise.all([close(a.server), close(b.server)]);
    await storeA.resetAll();
  }
});
