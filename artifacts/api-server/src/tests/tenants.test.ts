import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { inWorkspace } from "../domain/workspace-store";
import { addLead, updateLead } from "../domain/leads";
import { DomainError } from "../domain/model";

test("PostgreSQL tenant isolation: separate accounts cannot read/update each other's records; writes roll back", async () => {
  const subjects = ["test_a_" + randomUUID(), "test_b_" + randomUUID()];
  let leadId = "";
  try {
    const a = await inWorkspace(subjects[0]!, "write", ctx => {
      const lead = addLead(ctx.doc, { company: "Synthetic tenant test", email: "", website: "", location: "", industry: "", sourceUrl: "", serviceFit: "", evidence: "", legalBasis: "not_assessed" }, "automated synthetic test");
      leadId = lead.id;
      return ctx.id;
    });
    const b = await inWorkspace(subjects[1]!, "read", ctx => {
      assert.equal(ctx.doc.leads.length, 0);
      assert.throws(() => updateLead(ctx.doc, leadId, { status: "rejected" }), /not found/);
      return ctx.id;
    });
    assert.notEqual(a, b);
    await assert.rejects(inWorkspace(subjects[1]!, "write", ctx => {
      ctx.doc.profile.name = "must roll back";
      throw new DomainError("Rollback test");
    }), /Rollback test/);
    await inWorkspace(subjects[1]!, "read", ctx => { assert.equal(ctx.doc.profile.name, ""); });
    await inWorkspace(subjects[0]!, "read", ctx => { assert.equal(ctx.doc.leads[0]!.id, leadId); });
    await assert.rejects(inWorkspace("", "read", () => undefined), /Sign in/);
  } finally {
    // Delete only workspaces owned by the synthetic test subjects.
    await pool.query("DELETE FROM dgt_workspaces WHERE id IN (SELECT workspace_id FROM dgt_memberships WHERE subject=ANY($1::text[]))", [subjects]);
    await pool.end();
  }
});
