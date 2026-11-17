import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { pool } from "@workspace/db";

process.env.AUTH_PROVIDER = "local";
process.env.APP_ORIGIN = "http://auth.test";
process.env.NODE_ENV ??= "development";

const { hashPassword, verifyPassword } = await import("../domain/local-auth");
const { default: authRouter, localSession } = await import("../routes/auth");
const { protectWrites } = await import("../middlewares/security");
const { subjectOf } = await import("../lib/auth");
const { inWorkspace } = await import("../domain/workspace-store");
const { ZodError } = await import("zod");
const { DomainError } = await import("../domain/model");

function appUnderTest() {
  const app = express();
  app.use(express.json());
  app.use("/api", ...localSession);
  app.use("/api", protectWrites);
  app.use("/api", authRouter);
  app.get("/api/whoami", (req, res) => { res.json({ subject: subjectOf(req) ?? null }); });
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof ZodError) { res.status(400).json({ error: "invalid" }); return; }
    if (err instanceof DomainError) { res.status(err.status).json({ error: err.message }); return; }
    res.status(500).json({ error: "failed" });
  });
  return app;
}

async function withServer<T>(fn: (base: string) => Promise<T>): Promise<T> {
  const server: Server = await new Promise(resolve => { const s = appUnderTest().listen(0, "127.0.0.1", () => resolve(s)); });
  try { return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

const post = (base: string, path: string, body: unknown, cookie = "", origin = "http://auth.test") =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

test("password hashes are salted, verify correctly and reject wrong passwords", async () => {
  const a = await hashPassword("correct horse battery");
  const b = await hashPassword("correct horse battery");
  assert.notEqual(a, b);
  assert.ok(!a.includes("correct horse"));
  assert.equal(await verifyPassword("correct horse battery", a), true);
  assert.equal(await verifyPassword("wrong password here", a), false);
  assert.equal(await verifyPassword("anything", "not-a-hash"), false);
});

test("local sign-up, sign-in, sign-out and separate workspaces per account", async () => {
  const emailA = `a-${randomUUID()}@example.test`;
  const emailB = `b-${randomUUID()}@example.test`;
  const password = "a long test password";
  try {
    await withServer(async base => {
      const upA = await post(base, "/api/auth/sign-up", { email: emailA, password });
      assert.equal(upA.status, 201);
      const cookieA = cookieOf(upA);
      assert.match(upA.headers.get("set-cookie") ?? "", /HttpOnly/i);
      assert.match(upA.headers.get("set-cookie") ?? "", /SameSite=Lax/i);
      const whoA = await (await fetch(base + "/api/whoami", { headers: { cookie: cookieA } })).json() as { subject: string | null };
      assert.match(whoA.subject ?? "", /^local:/);

      const upB = await post(base, "/api/auth/sign-up", { email: emailB, password });
      const cookieB = cookieOf(upB);
      const whoB = await (await fetch(base + "/api/whoami", { headers: { cookie: cookieB } })).json() as { subject: string | null };
      assert.notEqual(whoA.subject, whoB.subject);

      // Each account gets its own isolated workspace.
      const wsA = await inWorkspace(whoA.subject!, "write", ctx => { ctx.doc.profile.name = "Account A only"; return ctx.id; });
      const wsB = await inWorkspace(whoB.subject!, "read", ctx => { assert.equal(ctx.doc.profile.name, ""); return ctx.id; });
      assert.notEqual(wsA, wsB);

      // Duplicate registration, short passwords and bad emails are refused.
      assert.equal((await post(base, "/api/auth/sign-up", { email: emailA, password })).status, 409);
      assert.equal((await post(base, "/api/auth/sign-up", { email: `c-${randomUUID()}@example.test`, password: "short" })).status, 400);
      assert.equal((await post(base, "/api/auth/sign-up", { email: "not-an-email", password })).status, 400);

      // Wrong password and unknown email give the same generic answer.
      const wrong = await post(base, "/api/auth/sign-in", { email: emailA, password: "wrong password here" });
      const unknown = await post(base, "/api/auth/sign-in", { email: `x-${randomUUID()}@example.test`, password });
      assert.equal(wrong.status, 401);
      assert.equal(unknown.status, 401);
      assert.deepEqual(await wrong.json(), await unknown.json());

      // Cross-site writes are refused (CSRF protection).
      assert.equal((await post(base, "/api/auth/sign-in", { email: emailA, password }, "", "http://evil.test")).status, 403);

      // Valid sign-in works, forged cookies do not, sign-out ends the session.
      const inA = await post(base, "/api/auth/sign-in", { email: emailA, password });
      assert.equal(inA.status, 200);
      const fresh = cookieOf(inA);
      const forged = await (await fetch(base + "/api/whoami", { headers: { cookie: "dgt_session=" + "A".repeat(43) } })).json() as { subject: string | null };
      assert.equal(forged.subject, null);
      assert.equal((await post(base, "/api/auth/sign-out", {}, fresh)).status, 200);
      const after = await (await fetch(base + "/api/whoami", { headers: { cookie: fresh } })).json() as { subject: string | null };
      assert.equal(after.subject, null);
    });
  } finally {
    await pool.query(
      "DELETE FROM dgt_workspaces WHERE id IN (SELECT workspace_id FROM dgt_memberships WHERE subject IN (SELECT 'local:'||id::text FROM dgt_users WHERE email=ANY($1::text[])))",
      [[emailA, emailB]]);
    await pool.query("DELETE FROM dgt_users WHERE email=ANY($1::text[])", [[emailA, emailB]]);
    await pool.end();
  }
});
