import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspacesTable } from "./workspaces";

// One outgoing mailbox per workspace. The password is stored encrypted and never returned by the API.
export const mailboxesTable = pgTable("dgt_mailboxes", {
  workspaceId: uuid("workspace_id").references(() => workspacesTable.id, { onDelete: "cascade" }).primaryKey(),
  fromEmail: text("from_email").notNull(),
  smtpHost: text("smtp_host").notNull(),
  smtpPort: integer("smtp_port").notNull(),
  username: text("username").notNull(),
  passwordEnc: text("password_enc").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  codeHash: text("code_hash"),
  codeExpiresAt: timestamp("code_expires_at", { withTimezone: true }),
  codeAttempts: integer("code_attempts").notNull().default(0),
  codeSentAt: timestamp("code_sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
