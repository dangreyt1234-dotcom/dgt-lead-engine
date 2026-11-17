import { createHash } from "node:crypto";
import type { ClientRateLimitInfo, Store } from "express-rate-limit";
import { pool } from "@workspace/db";

type RateLimitRow = { total_hits: number; reset_at: Date };

/**
 * PostgreSQL-backed store shared by API instances using the same database.
 * The scope separates independent limiters; the key is hashed so account IDs
 * and client IPs are not stored in the rate-limit table.
 */
export class PostgresRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private windowMs = 60_000;
  private lastCleanupAt = 0;

  constructor(private readonly scope: string) {
    if (!/^[a-z0-9_-]{1,64}$/i.test(scope)) throw new Error("Invalid rate-limit scope.");
    this.prefix = `postgres:${scope}:`;
  }

  init(options: { windowMs: number }) {
    this.windowMs = options.windowMs;
  }

  private key(value: string) {
    return createHash("sha256").update(value).digest("hex");
  }

  async get(value: string): Promise<ClientRateLimitInfo | undefined> {
    const result = await pool.query<RateLimitRow>(
      `SELECT total_hits, reset_at FROM dgt_rate_limits
       WHERE scope=$1 AND rate_key=$2 AND reset_at > now()`,
      [this.scope, this.key(value)],
    );
    const row = result.rows[0];
    return row ? { totalHits: row.total_hits, resetTime: new Date(row.reset_at) } : undefined;
  }

  async increment(value: string): Promise<ClientRateLimitInfo> {
    // Keep old keys from accumulating forever without doing a cleanup query on
    // every request. Each scope is cleaned independently by whichever instance
    // next receives traffic after the interval.
    if (Date.now() - this.lastCleanupAt >= 10 * 60_000) {
      this.lastCleanupAt = Date.now();
      await pool.query("DELETE FROM dgt_rate_limits WHERE scope=$1 AND reset_at <= now()", [this.scope]);
    }
    const result = await pool.query<RateLimitRow>(
      `INSERT INTO dgt_rate_limits(scope, rate_key, total_hits, reset_at)
       VALUES($1, $2, 1, now() + ($3 * interval '1 millisecond'))
       ON CONFLICT(scope, rate_key) DO UPDATE SET
         total_hits = CASE
           WHEN dgt_rate_limits.reset_at <= now() THEN 1
           ELSE dgt_rate_limits.total_hits + 1
         END,
         reset_at = CASE
           WHEN dgt_rate_limits.reset_at <= now() THEN now() + ($3 * interval '1 millisecond')
           ELSE dgt_rate_limits.reset_at
         END
       RETURNING total_hits, reset_at`,
      [this.scope, this.key(value), this.windowMs],
    );
    const row = result.rows[0]!;
    return { totalHits: row.total_hits, resetTime: new Date(row.reset_at) };
  }

  async decrement(value: string): Promise<void> {
    await pool.query(
      `UPDATE dgt_rate_limits SET total_hits=GREATEST(total_hits - 1, 0)
       WHERE scope=$1 AND rate_key=$2 AND reset_at > now()`,
      [this.scope, this.key(value)],
    );
  }

  async resetKey(value: string): Promise<void> {
    await pool.query("DELETE FROM dgt_rate_limits WHERE scope=$1 AND rate_key=$2", [this.scope, this.key(value)]);
  }

  async resetAll(): Promise<void> {
    await pool.query("DELETE FROM dgt_rate_limits WHERE scope=$1", [this.scope]);
  }
}

export function workspaceRateLimitKey(authenticatedUserId: string): string {
  if (!authenticatedUserId) throw new Error("Authenticated user ID is required for workspace rate limiting.");
  return `user:${authenticatedUserId}`;
}

export const useSharedRateLimits = (): boolean => {
  const configured = process.env.RATE_LIMIT_STORE;
  if (process.env.NODE_ENV === "production") {
    if (configured !== "postgres") {
      throw new Error("Production requires RATE_LIMIT_STORE=postgres; local in-memory limits are not safe across instances.");
    }
    return true;
  }
  if (configured && configured !== "memory" && configured !== "postgres") {
    throw new Error("RATE_LIMIT_STORE must be either memory or postgres.");
  }
  return configured === "postgres";
};

export async function verifyRateLimitStore(): Promise<void> {
  if (!useSharedRateLimits()) return;
  await pool.query("SELECT 1 FROM dgt_rate_limits LIMIT 1");
}

export function rateLimitStore(scope: string): Store | undefined {
  return useSharedRateLimits() ? new PostgresRateLimitStore(scope) : undefined;
}
