import type { RequestHandler } from "express";
import { isIP } from "node:net";
import { getClerkProxyHost } from "./clerkProxyMiddleware";

function isExplicitProxyAddress(value: string): boolean {
  const [address, prefix, extra] = value.split("/");
  if (extra !== undefined || !address || !isIP(address)) return false;
  if (prefix === undefined) return true;
  if (!/^\d+$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits >= 0 && bits <= (isIP(address) === 4 ? 32 : 128);
}

/**
 * Production accepts explicit trusted proxy addresses/CIDRs only. Hop counts
 * and wildcard trust are deliberately rejected because they can trust spoofed
 * forwarding headers when a request reaches the app by another path.
 */
export function trustedProxySetting(env: NodeJS.ProcessEnv = process.env): string[] | false {
  const configured = env.TRUST_PROXY?.trim();
  if (env.NODE_ENV === "production" && !configured) {
    throw new Error("Production requires TRUST_PROXY to list the exact trusted proxy IPs or CIDRs.");
  }
  if (!configured) return false;

  const entries = configured.split(",").map(value => value.trim()).filter(Boolean);
  if (!entries.length || entries.some(value => !isExplicitProxyAddress(value))) {
    throw new Error("TRUST_PROXY must contain explicit proxy IPs/CIDRs, not a hop count, hostname or wildcard.");
  }
  return entries;
}

// Strict origin checks are CSRF protection for cookie-authenticated writes.
// APP_ORIGIN must be explicitly configured outside the development proxy.
export const protectWrites: RequestHandler = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) { next(); return; }
  const origin = req.get("origin");
  let allowed = process.env.APP_ORIGIN;
  if (!allowed && process.env.NODE_ENV !== "production") {
    const host = getClerkProxyHost(req);
    const protocol = req.get("x-forwarded-proto")?.split(",")[0]?.trim() || req.protocol;
    if (host) allowed = `${protocol}://${host}`;
  }
  if (!allowed || !origin || origin !== allowed || req.get("sec-fetch-site") === "cross-site") {
    res.status(403).json({ error: "Security check failed. Open this app on its configured address and retry. On your own host set APP_ORIGIN to the exact https origin." }); return;
  }
  if (Number(req.get("content-length") || 0) > 0 && !req.is("application/json")) {
    res.status(415).json({ error: "Send JSON data. CSV files must be submitted through the import preview." }); return;
  }
  next();
};
