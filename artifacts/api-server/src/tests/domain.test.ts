import test from "node:test";
import assert from "node:assert/strict";
import { analyse } from "../domain/analysis";
import { emptyDocument, pruneExpired } from "../domain/model";
import { cleanLead, addLead, importCsv, suppress, updateLead, exportCsv, eligible } from "../domain/leads";
import { authorize } from "../domain/workspace-store";
import { outboundGate } from "../connectors/contracts";
import { recordExternalActivity } from "../domain/campaigns";

const lead = () => cleanLead({
  company: "Example Prospect", email: "info@prospect.example", website: "https://prospect.example",
  location: "London, United Kingdom", industry: "Hospitality",
  sourceUrl: "https://prospect.example/about", serviceFit: "Needs help with corporate travel services",
  evidence: "User-supplied example: public business site describes corporate hotel packages.",
  legalBasis: "legitimate_interest_review",
});
test("analyse works without a website and fails meaningfully without a description", () => {
  const doc = emptyDocument();
  assert.throws(() => analyse(doc.profile), /20 characters/);
  doc.profile.description = "We help independent hotels attract corporate travel bookings.";
  const result = analyse(doc.profile);
  assert.ok(result.industries.includes("Hospitality"));
  assert.ok(result.keywords.length > 0);
  assert.deepEqual(result.regions, ["United Kingdom", "United States"]);
  assert.equal(result.confirmed, false);
});
test("dedup covers email casing, website and company/location", () => {
  const doc = emptyDocument(); addLead(doc, lead(), "test");
  assert.throws(() => addLead(doc, cleanLead({ ...lead(), email: "INFO@PROSPECT.EXAMPLE" }), "test"), /matching/);
  assert.throws(() => addLead(doc, { ...lead(), email: "sales@other.example" }, "test"), /matching/);
  assert.throws(() => addLead(doc, { ...lead(), email: "", website: "" }, "test"), /matching/);
});
test("CSV preview makes no changes, import deduplicates and reports invalid rows", () => {
  const doc = emptyDocument();
  const csv = "company,email,website,location,industry,sourceUrl,serviceFit,evidence,legalBasis\nExample,info@one.example,https://one.example,UK,Hospitality,https://one.example/about,Travel support,The company describes business travel packages,not_assessed\nExample duplicate,INFO@ONE.EXAMPLE,https://two.example,UK,,,,,\nBad,named.person@company.example,,,,,,,not_assessed";
  const preview = importCsv(doc, csv, true, true);
  assert.equal(doc.leads.length, 0);
  // Empty legal basis is invalid; explicitly valid duplicate below tests duplicate skip.
  assert.equal(preview.accepted, 1);
  assert.ok(preview.errors.length > 0);
  const confirmed = importCsv(doc, csv, false, true);
  assert.equal(confirmed.accepted, 1);
  assert.equal(doc.leads[0]!.status, "review");
  assert.match(doc.leads[0]!.provenance, /legacy/);
  const again = importCsv(doc, csv, false, true);
  assert.equal(again.accepted, 0);
  assert.equal(again.duplicates, 1);
});
test("CSV quoted commas and BOM are parsed", () => {
  const doc = emptyDocument();
  const report = importCsv(doc, '\uFEFFcompany,email\n"Example, Incorporated",info@quoted.example', true, false);
  assert.equal(report.accepted, 1);
  assert.equal(report.preview[0]!.company, "Example, Incorporated");
});
test("suppression blocks reimport, qualification, previews and survives record deletion", () => {
  const doc = emptyDocument();
  const l = addLead(doc, lead(), "test");
  updateLead(doc, l.id, { status: "qualified" });
  assert.ok(eligible(l, doc));
  suppress(doc, l.email, "Recipient opt-out");
  assert.equal(l.status, "suppressed");
  assert.ok(!eligible(l, doc));
  assert.throws(() => updateLead(doc, l.id, { status: "qualified" }), /Suppressed/);
  doc.leads = [];
  assert.throws(() => addLead(doc, lead(), "test"), /suppression/);
  const report = importCsv(doc, "company,email\nExample,info@prospect.example", false, false);
  assert.equal(report.suppressed, 1);
  assert.equal(report.accepted, 0);
});
test("named/personal mailboxes and unsafe URLs are rejected", () => {
  assert.throws(() => cleanLead({ ...lead(), email: "jane@prospect.example" }), /general business/);
  assert.throws(() => cleanLead({ ...lead(), email: "info@gmail.com" }), /general business/);
  assert.throws(() => cleanLead({ ...lead(), sourceUrl: "javascript:alert(1)" }), /full http/);
  assert.throws(() => cleanLead({ ...lead(), website: "https://user:pass@company.example" }), /credentials/);
});
test("qualification needs evidence and no real sending can be enabled", () => {
  const doc = emptyDocument(); const l = addLead(doc, { ...lead(), evidence: "" }, "test");
  assert.throws(() => updateLead(doc, l.id, { status: "qualified" }), /To qualify/);
  updateLead(doc, l.id, { evidence: lead().evidence, status: "qualified" });
  assert.throws(() => outboundGate(doc, { leadId: l.id, campaignId: "example", approvalId: "example" }), /not implemented/);
  assert.throws(() => updateLead(doc, l.id, { status: "contacted" }), /external contact/);
});
test("retention deletes expired leads/drafts but retains suppression protection", () => {
  const doc = emptyDocument(); const l = addLead(doc, lead(), "test");
  suppress(doc, l.email, "Opt-out");
  l.createdAt = "2000-01-01T00:00:00.000Z";
  doc.suppressions[0]!.createdAt = l.createdAt;
  assert.equal(pruneExpired(doc), 1);
  assert.equal(doc.leads.length, 0);
  assert.equal(doc.suppressionHashes.length, 1);
  assert.equal(doc.suppressions[0]!.email, "Retained opt-out hash");
});
test("CSV export guards spreadsheet formulas and preserves multiline evidence", () => {
  const doc = emptyDocument(); const l = addLead(doc, { ...lead(), company: "=HYPERLINK(1)", evidence: 'A long evidence description\nwith "quotes".' }, "test");
  const csv = exportCsv([l]);
  assert.ok(csv.includes("\"'=HYPERLINK(1)\""));
  assert.ok(csv.includes('""quotes""'));
});
test("server-side roles prevent viewer writes and editor owner operations", () => {
  assert.throws(() => authorize("viewer", "write"), /role/);
  assert.throws(() => authorize("editor", "owner"), /role/);
  assert.doesNotThrow(() => authorize("owner", "owner"));
  assert.doesNotThrow(() => authorize("editor", "write"));
});
test("campaign sent history is explicitly external bookkeeping and rechecks suppression", () => {
  const doc = emptyDocument(); const l = addLead(doc, lead(), "test");
  updateLead(doc, l.id, { status: "qualified" });
  doc.campaigns.push({ id: "external-test", name: "Test", subject: "Example", body: "Example message", leadIds: [l.id], status: "draft", createdAt: new Date().toISOString(), history: [] });
  const campaign = recordExternalActivity(doc, "external-test", "External call already completed");
  assert.equal(campaign.status, "external_sent");
  assert.equal(l.status, "contacted");
  assert.match(campaign.history[0]!.detail, /DGT did not send/);
  assert.throws(() => recordExternalActivity(doc, "external-test", "External call already completed"), /already recorded/);
  const doc2 = emptyDocument(); const l2 = addLead(doc2, lead(), "test");
  updateLead(doc2, l2.id, { status: "qualified" });
  doc2.campaigns.push({ ...campaign, id: "blocked", status: "draft", leadIds: [l2.id] });
  suppress(doc2, l2.email, "Opted out before activity record");
  assert.throws(() => recordExternalActivity(doc2, "blocked", "External call already completed"), /suppressed/);
});
