import test from "node:test";
import assert from "node:assert/strict";
import { protectWrites, trustedProxySetting } from "../middlewares/security";
import type { Request, Response } from "express";

function check(method: string, origin?: string, contentType = "application/json") {
  let status = 200; let nextCalled = false;
  const headers: Record<string, string | undefined> = { host: "app.example", origin, "content-type": contentType, "content-length": method === "GET" ? "0" : "12" };
  const req = { method, headers, protocol: "https", get: (k: string) => headers[k.toLowerCase()], is: (v: string) => headers["content-type"] === v } as unknown as Request;
  const res = { status: (code: number) => { status = code; return res; }, json: () => res } as unknown as Response;
  protectWrites(req, res, () => { nextCalled = true; });
  return { status, nextCalled };
}
test("CSRF checks refuse missing/cross-origin writes and non-JSON bodies", () => {
  const old = process.env.APP_ORIGIN;
  process.env.APP_ORIGIN = "https://app.example";
  try {
    assert.equal(check("POST").status, 403);
    assert.equal(check("PUT", "https://attacker.example").status, 403);
    assert.equal(check("POST", "https://app.example", "text/plain").status, 415);
    assert.ok(check("POST", "https://app.example").nextCalled);
    assert.ok(check("GET").nextCalled);
  } finally {
    if (old === undefined) delete process.env.APP_ORIGIN; else process.env.APP_ORIGIN = old;
  }
});

test("production proxy trust requires explicit IP addresses or CIDRs", () => {
  assert.throws(() => trustedProxySetting({ NODE_ENV: "production" } as NodeJS.ProcessEnv), /requires TRUST_PROXY/);
  assert.throws(() => trustedProxySetting({ NODE_ENV: "production", TRUST_PROXY: "1" } as NodeJS.ProcessEnv), /explicit proxy IPs/);
  assert.throws(() => trustedProxySetting({ NODE_ENV: "production", TRUST_PROXY: "*" } as NodeJS.ProcessEnv), /explicit proxy IPs/);
  assert.deepEqual(
    trustedProxySetting({ NODE_ENV: "production", TRUST_PROXY: "127.0.0.1,10.20.0.0/16" } as NodeJS.ProcessEnv),
    ["127.0.0.1", "10.20.0.0/16"],
  );
  assert.equal(trustedProxySetting({ NODE_ENV: "development" } as NodeJS.ProcessEnv), false);
});
