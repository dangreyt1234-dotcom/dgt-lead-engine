import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { deps, decryptSecret, encryptSecret, getMailbox, isPublicIp, saveMailbox, sendVerificationCode, verifyCode, isSenderVerified } from "../domain/mailbox";
import { emptyDocument } from "../domain/model";
import { cleanLead, addLead, updateLead } from "../domain/leads";
import { approvalCurrent, approveCampaign, revokeApproval } from "../domain/campaigns";

process.env["MAIL_ENCRYPTION_KEY"] = "ab".repeat(32);
const input = { fromEmail: "Owner@Example.com", smtpHost: "smtp.example.com", smtpPort: 465, username: "owner@example.com", password: "app-password-1234" };

async function withWorkspace(fn: (id: string, sent: Array<Record<string, any>>) => Promise<void>) {
  const id = randomUUID();
  await pool.query("INSERT INTO dgt_workspaces(id,document) VALUES($1,'{}')", [id]);
  const sent: Array<Record<string, any>> = [];
  const original = { ...deps };
  deps.lookup = async () => ["93.184.216.34"];
  deps.createTransport = () => ({ sendMail: async (m) => { sent.push(m); return {}; } });
  try { await fn(id, sent); }
  finally { Object.assign(deps, original); await pool.query("DELETE FROM dgt_workspaces WHERE id=$1", [id]); }
}

test("secrets are encrypted, bound to their workspace and never readable with another one", () => {
  const stored = encryptSecret("hunter2", "ws-a");
  assert.doesNotMatch(stored, /hunter2/);
  assert.equal(decryptSecret(stored, "ws-a"), "hunter2");
  assert.throws(() => decryptSecret(stored, "ws-b"), /decrypted/);
  const saved = process.env["MAIL_ENCRYPTION_KEY"]; delete process.env["MAIL_ENCRYPTION_KEY"];
  assert.throws(() => encryptSecret("x", "ws-a"), /MAIL_ENCRYPTION_KEY/);
  process.env["MAIL_ENCRYPTION_KEY"] = saved;
});

test("private and internal addresses are refused as mail servers", async () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.20.0.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ["93.184.216.34", "142.250.80.5", "2606:4700::1111"]) assert.equal(isPublicIp(ip), true, ip);
  await withWorkspace(async (id) => {
    deps.lookup = async () => ["127.0.0.1"];
    await assert.rejects(() => saveMailbox(id, input), /not a public/);
    deps.lookup = async () => ["93.184.216.34"];
    await assert.rejects(() => saveMailbox(id, { ...input, smtpHost: "127.0.0.1" }), /name such as/);
    await assert.rejects(() => saveMailbox(id, { ...input, smtpPort: 22 }), /port/i);
  });
});

test("saved mailbox hides the password, stores it encrypted and the code flow verifies the owner", async () => {
  await withWorkspace(async (id, sent) => {
    const status = await saveMailbox(id, input);
    assert.equal(status.fromEmail, "owner@example.com");
    assert.equal(JSON.stringify(status).includes("app-password"), false);
    const { rows } = await pool.query("SELECT password_enc FROM dgt_mailboxes WHERE workspace_id=$1", [id]);
    assert.doesNotMatch(rows[0].password_enc, /app-password/);

    assert.equal(await isSenderVerified(id), false);
    await sendVerificationCode(id);
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!["to"], "owner@example.com"); // only ever the owner's own address
    const code = /code is (\d{6})/.exec(String(sent[0]!["text"]))![1]!;
    await assert.rejects(() => sendVerificationCode(id), /minute/); // spacing
    const wrong = code === "000000" ? "111111" : "000000";
    await assert.rejects(() => verifyCode(id, wrong), /not right/);
    assert.equal((await verifyCode(id, code)).verified, true);
    assert.equal(await isSenderVerified(id), true);

    // changing any connection detail removes verification
    assert.equal((await saveMailbox(id, { ...input, username: "other@example.com" })).verified, false);
    assert.equal((await getMailbox(id)).configured, true);
  });
});

test("five wrong codes lock the code out, even the right one", async () => {
  await withWorkspace(async (id, sent) => {
    await saveMailbox(id, input);
    await sendVerificationCode(id);
    const code = /code is (\d{6})/.exec(String(sent[0]!["text"]))![1]!;
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await assert.rejects(() => verifyCode(id, wrong), /not right/);
    await assert.rejects(() => verifyCode(id, code), /no active code/i);
  });
});

test("mail server errors become plain messages without leaking details", async () => {
  await withWorkspace(async (id) => {
    await saveMailbox(id, input);
    deps.createTransport = () => ({ sendMail: async () => { throw Object.assign(new Error("535 secret app-password-1234 bad"), { code: "EAUTH" }); } });
    await assert.rejects(() => sendVerificationCode(id), (e: Error) => /app password/.test(e.message) && !e.message.includes("1234"));
  });
});

function campaignDoc() {
  const doc = emptyDocument();
  const lead = addLead(doc, cleanLead({ company: "Harbour Hotel", email: "info@harbour.example", website: "https://harbour.example", location: "Brighton, UK", industry: "Hospitality", sourceUrl: "https://harbour.example/about", serviceFit: "Runs corporate packages", evidence: "Reviewed: public site lists corporate hotel packages for groups.", legalBasis: "legitimate_interest_review" }), "test");
  updateLead(doc, lead.id, { status: "qualified" });
  doc.campaigns.push({ id: "c1", name: "Test", subject: "Hello there", body: "A message body for approval.", leadIds: [lead.id], status: "draft", createdAt: new Date().toISOString(), history: [] });
  return doc;
}

test("approval needs a verified mailbox, sender details and an eligible recipient, and covers the exact message", () => {
  const doc = campaignDoc();
  assert.throws(() => approveCampaign(doc, "c1", false), /verify your mailbox/);
  assert.throws(() => approveCampaign(doc, "c1", true), /sender name/);
  Object.assign(doc.settings, { senderName: "Acme", postalAddress: "1 High St, Lewes", privacyUrl: "https://acme.example/privacy" });
  assert.throws(() => approveCampaign(doc, "nope", true), /not found/);
  const c = approveCampaign(doc, "c1", true);
  assert.equal(c.status, "approved");
  assert.equal(approvalCurrent(c), true);
  c.body += " edited";
  assert.equal(approvalCurrent(c), false); // any edit cancels the approval
  c.body = c.body.replace(" edited", "");
  assert.equal(revokeApproval(doc, "c1").status, "draft");
  assert.throws(() => revokeApproval(doc, "c1"), /not approved/);
  doc.suppressions.length = 0;
  doc.leads[0]!.status = "rejected";
  assert.throws(() => approveCampaign(doc, "c1", true), /No eligible/);
});

test("saving inside the locked workspace transaction does not hang", async () => {
  const { inWorkspace } = await import("../domain/workspace-store");
  const subject = `lock-test-${randomUUID()}`;
  const deps0 = { ...deps }; deps.lookup = async () => ["93.184.216.34"];
  let wid = "";
  try {
    const status = await Promise.race([
      inWorkspace(subject, "owner", async ctx => { wid = ctx.id; return saveMailbox(ctx.id, input, ctx.client); }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("save hung")), 5000)),
    ]);
    assert.equal(status.configured, true);
  } finally {
    Object.assign(deps, deps0);
    if (wid) await pool.query("DELETE FROM dgt_workspaces WHERE id=$1", [wid]);
  }
});
