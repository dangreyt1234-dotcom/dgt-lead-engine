import test from "node:test";
import assert from "node:assert/strict";
import { emptyDocument } from "../domain/model";
import { cleanLead, addLead, suppress, updateLead } from "../domain/leads";
import { suggestDraft } from "../domain/draft";

const input = () => cleanLead({
  company: "Harbour Hotel", email: "info@harbour.example", website: "https://harbour.example",
  location: "Brighton, United Kingdom", industry: "Hospitality",
  sourceUrl: "https://harbour.example/about", serviceFit: "Runs corporate hotel packages and meeting rooms",
  evidence: "Reviewed: public site lists corporate hotel packages and meeting rooms for groups.",
  legalBasis: "legitimate_interest_review",
});
function docWithQualifiedLead() {
  const doc = emptyDocument();
  doc.profile.name = "Acme Events";
  doc.profile.description = "We organise corporate away days for hotels and venues";
  doc.profile.services = "Corporate travel packages, Event planning";
  doc.profile.icp = "independent hotels and venues";
  const lead = addLead(doc, input(), "test");
  updateLead(doc, lead.id, { status: "qualified" });
  return { doc, lead };
}

test("draft uses the saved profile and the lead's reviewed fit, and lists what it was based on", () => {
  const { doc, lead } = docWithQualifiedLead();
  const d = suggestDraft(doc, lead.id);
  assert.match(d.body, /Harbour Hotel/);
  assert.match(d.body, /Acme Events/);
  assert.match(d.body, /Corporate travel packages/);
  assert.ok(d.basis.some(b => b.includes("https://harbour.example/about")));
  assert.doesNotMatch(d.body, /\bHi [A-Z][a-z]+,/); // never invents a named contact
});

test("draft refuses missing profile, unreviewed leads and suppressed addresses", () => {
  const { doc, lead } = docWithQualifiedLead();
  const bare = emptyDocument();
  const other = addLead(bare, input(), "test");
  assert.throws(() => suggestDraft(bare, other.id), /Only qualified/);
  const noProfile = structuredClone(doc); noProfile.profile.name = "";
  assert.throws(() => suggestDraft(noProfile, lead.id), /Business profile/);
  assert.throws(() => suggestDraft(doc, "00000000-0000-4000-8000-000000000000"), /not found/);
  suppress(doc, "info@harbour.example", "opt-out");
  assert.throws(() => suggestDraft(doc, lead.id), /Only qualified/);
});

test("control characters in saved text never reach the draft", () => {
  const { doc, lead } = docWithQualifiedLead();
  doc.profile.name = "Acme\r\nBcc: x@evil.example";
  const d = suggestDraft(doc, lead.id);
  assert.doesNotMatch(d.subject + d.body, /\r|\nBcc:/);
});
