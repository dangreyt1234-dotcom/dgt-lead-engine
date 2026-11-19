import test from "node:test";
import assert from "node:assert/strict";
import { emptyDocument } from "../domain/model";
import { addLead, cleanLead } from "../domain/leads";
import { findEmails, pickCandidates, prepareDrafts, prepareTargeting, looksLikeLimitedCompany, type Candidate } from "../domain/autopilot";
import type { PageFetcher } from "../domain/contact-finder";

const fetcher: PageFetcher = async url => {
  const pages: Record<string, string> = { "https://a.example/": '<a href="/contact">Contact</a>', "https://a.example/contact": "info@a.example", "https://b.example/": "no email here" };
  const body = pages[url.href];
  return body === undefined ? { status: 404, contentType: "text/html", body: "" } : { status: 200, contentType: "text/html", body };
};
const cand = (id: string, company: string, website: string, score = 70, email = ""): Candidate => ({ id, company, website, email, location: "Lewes, East Sussex, GB", qualityScore: score });

test("autopilot needs a described business, and confirms targeting without discarding the owner's choices", () => {
  const doc = emptyDocument();
  assert.throws(() => prepareTargeting(doc), /Business page/);
  doc.profile = { name: "DGT", website: "", location: "", description: "We sell travel products and holidays to freelancers.", services: "holidays", icp: "freelancers" };
  doc.analysis.excludeTerms = ["pub"];
  prepareTargeting(doc);
  assert.equal(doc.analysis.confirmed, true);
  assert.ok(doc.analysis.industries.length > 0);
  assert.ok(doc.analysis.excludeTerms?.includes("pub"));
});

test("existing leads, suppressed addresses and companies with no way to find an inbox are skipped, best first", () => {
  const doc = emptyDocument();
  addLead(doc, cleanLead({ company: "Known Ltd", email: "", website: "https://known.example", location: "Lewes, East Sussex, GB", industry: "x", sourceUrl: "https://known.example", serviceFit: "", evidence: "", legalBasis: "not_assessed" }), "t");
  const { picked, skips } = pickCandidates(doc, [cand("1", "Known Ltd", "https://known.example"), cand("2", "Nowhere Ltd", ""), cand("3", "Low", "https://low.example", 50), cand("4", "High", "https://high.example", 90)]);
  assert.deepEqual(picked.map(c => c.id), ["4", "3"]);
  assert.equal(skips.alreadyHave, 1); assert.equal(skips.noWebsiteOrEmail, 1);
});

test("emails come only from published addresses on the company's own site", async () => {
  const { found, noEmail } = await findEmails([cand("1", "A Ltd", "https://a.example"), cand("2", "B Ltd", "https://b.example"), cand("3", "C Ltd", "https://c.example", 70, "hello@c.example")], fetcher);
  assert.deepEqual(found.map(f => f.email).sort(), ["hello@c.example", "info@a.example"]);
  assert.equal(noEmail, 1);
});

test("ready drafts are qualified, tailored, flagged for unconfirmed company type, and nothing is sent", async () => {
  const doc = emptyDocument();
  doc.profile = { name: "DGT Destination", website: "", location: "", description: "We sell travel products to freelancers.", services: "holidays, travel insurance", icp: "freelancers" };
  prepareTargeting(doc);
  const mk = (id: string, company: string, email: string) => ({ candidate: cand(id, company, `https://${id}.example`), email, pageUrl: `https://${id}.example/contact` });
  const importLead = async (id: string) => addLead(doc, cleanLead({ company: id === "1" ? "Sea Cafe Ltd" : "Joe Bloggs", email: "", website: `https://${id}.example`, location: "Lewes, East Sussex, GB", industry: "Cafe", sourceUrl: `https://${id}.example/src`, serviceFit: "Matches confirmed target via public records.", evidence: "OpenStreetMap: cafe listed in Lewes.", legalBasis: "not_assessed" }), "t");
  const { ready, failed } = await prepareDrafts(doc, [mk("1", "Sea Cafe Ltd", "info@1.example"), mk("2", "Joe Bloggs", "hello@2.example")], importLead);
  assert.equal(failed, 0); assert.equal(ready.length, 2);
  assert.equal(ready[0]!.companyTypeUnconfirmed, false); assert.equal(ready[1]!.companyTypeUnconfirmed, true);
  assert.ok(doc.leads.every(l => l.status === "qualified" && l.email));
  assert.ok(doc.campaigns.every(c => c.status === "draft" && !c.approvedHash));
  assert.match(doc.campaigns[0]!.body, /DGT Destination/);
  assert.equal(looksLikeLimitedCompany("Acme Limited"), true); assert.equal(looksLikeLimitedCompany("Joe Bloggs"), false);
  const bad = await prepareDrafts(doc, [mk("9", "X", "info@9.example")], async () => { throw new Error("gone"); });
  assert.equal(bad.failed, 1);
});

test("prepareTargeting sets creative-business types and excludes high-street shops for freelancer audiences", () => {
  const doc = emptyDocument();
  doc.profile = { ...doc.profile, name: "DGT", description: "Templates for freelancers", services: "Scope and change request templates", icp: "Freelancers, small agencies, consultants and coaches" };
  prepareTargeting(doc);
  assert.ok(doc.analysis.companyTypes?.includes("design agency") && !doc.analysis.companyTypes.includes("agency"));
  assert.ok(doc.analysis.excludeTerms?.includes("hair") && doc.analysis.excludeTerms?.includes("shop"));
});

test("an older saved Autopilot type list is refreshed, and recruitment, travel and lettings agencies are excluded", () => {
  const doc = emptyDocument();
  doc.profile = { ...doc.profile, name: "DGT", description: "Templates for freelancers", services: "Scope templates", icp: "Freelancers, small agencies" };
  doc.analysis.industries = ["Professional services"];
  doc.analysis.companyTypes = ["studio", "agency", "design"];
  prepareTargeting(doc);
  assert.ok(!doc.analysis.companyTypes?.includes("agency"));
  for (const t of ["recruitment", "travel", "letting", "pilates"]) assert.ok(doc.analysis.excludeTerms?.includes(t), t);
});
