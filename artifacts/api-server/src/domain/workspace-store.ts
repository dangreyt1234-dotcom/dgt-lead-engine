import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import type { PoolClient } from "pg";
import { emptyDocument, DomainError, pruneExpired, audit, type Document } from "./model";

export type Role = "owner" | "editor" | "viewer";
export type Context = { id: string; memberId: string; role: Role; subject: string; doc: Document; client: PoolClient };
export type Permission = "read" | "write" | "owner";
export function authorize(role: Role, permission: Permission): void {
  if ((permission === "owner" && role !== "owner") || (permission === "write" && role === "viewer")) throw new DomainError("Your workspace role does not allow this action. Ask the workspace owner.", 403);
}
// No route accepts a tenant ID. Authentication subject always resolves membership.
// All document reads/writes are joined to that membership and serialized per workspace.
export async function inWorkspace<T>(subject: string, permission: Permission, fn: (ctx: Context) => Promise<T> | T): Promise<T> {
  if (!subject) throw new DomainError("Sign in to access your workspace.", 401);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [subject]);
    let result = await client.query("SELECT w.id, w.document, m.id AS member_id, m.role FROM dgt_workspaces w JOIN dgt_memberships m ON m.workspace_id=w.id WHERE m.subject=$1 FOR UPDATE OF w,m", [subject]);
    if (!result.rows.length) {
      const id = randomUUID();
      const doc = emptyDocument();
      audit(doc, "Workspace created", "Private workspace · no imported data");
      await client.query("INSERT INTO dgt_workspaces(id,document) VALUES($1,$2)", [id, JSON.stringify(doc)]);
      await client.query("INSERT INTO dgt_memberships(id,subject,workspace_id,role,label) VALUES($1,$2,$3,'owner','Workspace owner')", [randomUUID(), subject, id]);
      result = await client.query("SELECT w.id,w.document,m.id AS member_id,m.role FROM dgt_workspaces w JOIN dgt_memberships m ON m.workspace_id=w.id WHERE m.subject=$1 FOR UPDATE OF w,m", [subject]);
    }
    const row = result.rows[0]!;
    authorize(row.role, permission);
    const ctx: Context = { id: row.id, memberId: row.member_id, role: row.role, subject, doc: row.document, client };
    pruneExpired(ctx.doc);
    const value = await fn(ctx);
    // Same membership guard on persistence protects against cross-tenant writes.
    await client.query("UPDATE dgt_workspaces w SET document=$1 WHERE w.id=$2 AND EXISTS (SELECT 1 FROM dgt_memberships m WHERE m.workspace_id=w.id AND m.subject=$3)", [JSON.stringify(ctx.doc), ctx.id, subject]);
    await client.query("COMMIT");
    return value;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally { client.release(); }
}
export async function members(ctx: Context) {
  const result = await ctx.client.query("SELECT id,label,role FROM dgt_memberships WHERE workspace_id=$1 ORDER BY role,id", [ctx.id]);
  return result.rows as Array<{ id: string; label: string; role: string }>;
}

/** For the background sender only: runs against one workspace by id. Never reachable from a request. */
export async function inWorkspaceById<T>(id: string, fn: (doc: Document) => Promise<T> | T): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("SELECT document FROM dgt_workspaces WHERE id=$1 FOR UPDATE", [id]);
    if (!result.rows[0]) { await client.query("ROLLBACK"); throw new DomainError("Workspace not found.", 404); }
    const doc = result.rows[0].document as Document;
    const value = await fn(doc);
    await client.query("UPDATE dgt_workspaces SET document=$1 WHERE id=$2", [JSON.stringify(doc), id]);
    await client.query("COMMIT");
    return value;
  } catch (e) { await client.query("ROLLBACK").catch(() => undefined); throw e; } finally { client.release(); }
}
export async function workspacesWithQueue(): Promise<string[]> {
  const { rows } = await pool.query("SELECT id FROM dgt_workspaces WHERE document @? '$.campaigns[*] ? (@.status == \"queued\")'");
  return rows.map(r => r.id as string);
}
