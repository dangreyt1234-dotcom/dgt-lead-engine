import { pgTable, text, uuid, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Business data lives in a versioned, portable JSON document. Membership and
// invitation boundaries remain relational and every access is tenant-scoped.
export const workspacesTable = pgTable("dgt_workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  document: jsonb("document").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
export const membershipsTable = pgTable("dgt_memberships", {
  id: uuid("id").defaultRandom().primaryKey(),
  subject: text("subject").notNull().unique(),
  workspaceId: uuid("workspace_id").references(() => workspacesTable.id, { onDelete: "cascade" }).notNull(),
  role: text("role").notNull(),
  label: text("label").notNull(),
});
export const invitesTable = pgTable("dgt_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  tokenHash: text("token_hash").notNull().unique(),
  workspaceId: uuid("workspace_id").references(() => workspacesTable.id, { onDelete: "cascade" }).notNull(),
  role: text("role").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
export const insertWorkspaceSchema = createInsertSchema(workspacesTable);
export const insertMembershipSchema = createInsertSchema(membershipsTable);
export const insertInviteSchema = createInsertSchema(invitesTable);
