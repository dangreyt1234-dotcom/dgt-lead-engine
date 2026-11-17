import { check, index, integer, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const rateLimitsTable = pgTable("dgt_rate_limits", {
  scope: text("scope").notNull(),
  rateKey: text("rate_key").notNull(),
  totalHits: integer("total_hits").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.scope, table.rateKey], name: "dgt_rate_limits_pkey" }),
  index("dgt_rate_limits_reset_at_idx").on(table.resetAt),
  check("dgt_rate_limits_total_hits_check", sql`${table.totalHits} >= 0`),
]);
