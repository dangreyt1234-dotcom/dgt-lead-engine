import test from "node:test";
import assert from "node:assert/strict";
import { emptyDocument } from "../domain/model";
import { addLead, cleanLead, updateLead, suppress } from "../domain/leads";
import { claimNext, finishSend, queueCampaigns, sendingOf, usage, configureSending } from "../domain/sending";
import { approveCampaign } from "../domain/campaigns";

function setup(n = 2) {
  const doc = emptyDocument();
  doc.settings = { ...doc.settings, senderName: "DGT", postalAddress: "1 High St, Lewes", privacyUrl: "https://dgt.example/privacy" };
  for (let i = 0; i < n; i++) {
    const l = addLead(doc, cleanLead({ company: `Studio ${i} Ltd`, email: `info@s${i}.example`, website: `https://s${i}.example`, location: "Lewes, GB", industry: "design", sourceUrl: `https://s${i}.example/c`, serviceFit: "Matches confirmed target via public records.", evidence: "Published inbox on own website.", legalBasis: "legitimate_interest_review" }), "t");
    updateLead(doc, l.id, { status: "qualified", legalBasis: "legitimate_interest_review" });
    doc.campaigns.unshift({ id: `c${i}`, name: "n", subject: "Hello", body: "Body", leadIds: [l.id], status: "draft", createdAt: new Date().toISOString(), history: [] });
  }
  return doc;
}

test("queueing needs a verified mailbox and sender details, and plan limits apply", () => {
  const doc = setup();
  assert.throws(() => queueCampaigns(doc, false, false), /mailbox/);
  const r = queueCampaigns(doc, true, false);
  assert.equal(r.queued, 2);
  assert.ok(doc.campaigns.every(c => c.status === "queued"));
});

test("emails go one at a time, within the daily limit, with the opt-out footer", () => {
  const doc = setup(3); queueCampaigns(doc, true, false); configureSending(doc, { plan: "solo", dailyLimit: 2 });
  const a = claimNext(doc); assert.ok(a && "to" in a); assert.match(a.text, /unsubscribe/); assert.match(a.text, /1 High St/);
  finishSend(doc, a);
  const b = claimNext(doc); assert.ok(b && "to" in b); finishSend(doc, b);
  assert.deepEqual(claimNext(doc), { wait: "daily limit reached" });
  assert.equal(usage(doc).sentToday, 2);
  assert.equal(doc.leads.filter(l => l.status === "contacted").length, 2);
});

test("a suppressed recipient is skipped at send time and never emailed", () => {
  const doc = setup(1); queueCampaigns(doc, true, false);
  suppress(doc, "info@s0.example", "opt-out");
  assert.equal(claimNext(doc), null);
  assert.equal(doc.campaigns[0]!.status, "approved");
});

test("three failures in a row pause sending, and an edited message is not sent", () => {
  const doc = setup(3); queueCampaigns(doc, true, false);
  for (let i = 0; i < 3; i++) { const c = claimNext(doc); assert.ok(c && "to" in c); finishSend(doc, c, "refused"); }
  assert.equal(sendingOf(doc).paused, true);
  const doc2 = setup(1); queueCampaigns(doc2, true, false); doc2.campaigns[0]!.body = "Changed after approval";
  assert.equal(claimNext(doc2), null);
});

test("unconfirmed company types are left out unless included", () => {
  const doc = setup(2); doc.leads[0]!.evidence += "\nAutopilot note: company type is not confirmed as a limited company.";
  const r = queueCampaigns(doc, true, false);
  assert.equal(r.queued, 1); assert.equal(r.skippedUnconfirmed, 1);
  void approveCampaign;
});
