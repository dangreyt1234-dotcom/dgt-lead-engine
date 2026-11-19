import { randomUUID } from "node:crypto";
import type { Campaign } from "@workspace/api-zod";
import { DomainError, audit, now, type Document } from "./model";
import { analyse } from "./analysis";
import { duplicate, isGeneralBusinessInbox, isSuppressed, setLeadEmail, updateLead } from "./leads";
import { acceptContactEmail, findContactEmails, type PageFetcher } from "./contact-finder";
import { suggestDraft } from "./draft";

export const MAX_READY = 10;       // emails prepared per run
const MAX_SITES = 30;              // websites read per run
const DEADLINE_MS = 80_000;
const CONCURRENCY = 5;
const limitedCompany = /\b(ltd|limited|llp|plc|inc|llc|corp|corporation|co\.)\b/i;
export const looksLikeLimitedCompany = (name: string) => limitedCompany.test(name);

export type Candidate = { id: string; company: string; website: string; email: string; location: string; qualityScore: number };
export type Skipped = { company: string; website: string; reason: string };
export type Found = { candidate: Candidate; email: string; pageUrl: string };
export type Skips = { alreadyHave: number; noWebsiteOrEmail: number; noEmailPublished: number; failed: number };

// Business types worth emailing when the owner sells to freelancers, studios, agencies, consultants and coaches.
const CREATIVE_TYPES = ["design", "designer", "design agency", "creative agency", "marketing agency", "advertising agency", "digital agency", "advertising_agency", "graphic_design", "web design", "design studio", "creative studio", "branding", "copywriting", "copywriter", "consulting", "consultant", "coaching", "coach", "photography", "video production", "software", "developer", "freelance", "digital", "media"];
// Earlier versions of the list. Targeting made only of these terms is refreshed; anything the owner edited is kept.
const OLD_AUTO_TYPES = ["studio", "agency", "advertising", "marketing", "web", "creative", "video", "photography", "branding", "design", "designer", "digital", "media", "software", "developer", "freelance", "copywriting", "copywriter", "consulting", "consultant", "coaching", "coach"];
// Businesses that are never a fit for that audience (high street, hospitality, recruitment, care, travel, property, fitness, public bodies).
const HIGH_STREET_EXCLUDES = ["hairdresser", "hair", "barber", "beauty", "salon", "nails", "spa", "shop", "store", "cafe", "bar", "pub", "restaurant", "takeaway", "bakery", "florist", "butcher", "gift", "farm",
  "recruitment", "recruiter", "staffing", "employment", "care", "nursing", "travel", "letting", "lettings", "estate", "property", "pilates", "yoga", "fitness", "gym", "dance", "bureau", "advice", "council", "parking", "charity", "church", "school", "college", "hotel", "insurance", "mortgage", "bank", "solicitors", "dental", "dentist", "surgery", "pharmacy", "garage"];

/** Makes sure targeting exists and is confirmed, without discarding anything the owner already chose. */
export function prepareTargeting(doc: Document) {
  if (doc.profile.name.trim().length < 2 || `${doc.profile.description}${doc.profile.services}${doc.profile.icp}`.trim().length < 20) {
    throw new DomainError("Fill in your business name and describe what you offer on the Business page first. Autopilot works from that.", 409);
  }
  if (!doc.analysis.industries.length) {
    const fresh = analyse(doc.profile);
    doc.analysis = { ...fresh, companyTypes: doc.analysis.companyTypes ?? [], excludeTerms: doc.analysis.excludeTerms ?? [] };
  }
  const text = `${doc.profile.description} ${doc.profile.services} ${doc.profile.icp}`.toLowerCase();
  const current = doc.analysis.companyTypes ?? [];
  if ((!current.length || current.every(t => OLD_AUTO_TYPES.includes(t) || CREATIVE_TYPES.includes(t))) && /freelanc|agenc|studio|consult|coach|copywrit|designer/.test(text)) {
    doc.analysis.companyTypes = CREATIVE_TYPES;
    doc.analysis.excludeTerms = [...new Set([...(doc.analysis.excludeTerms ?? []), ...HIGH_STREET_EXCLUDES.filter(t => !new RegExp(`\\b${t}`).test(text))])];
  }
  doc.analysis.confirmed = true;
}

/** Drops companies already in the workspace or without any way to find an inbox. */
export function pickCandidates(doc: Document, results: Candidate[]): { picked: Candidate[]; skips: Skips } {
  const skips: Skips = { alreadyHave: 0, noWebsiteOrEmail: 0, noEmailPublished: 0, failed: 0 };
  const seen = new Set<string>(); const picked: Candidate[] = [];
  for (const c of [...results].sort((a, b) => b.qualityScore - a.qualityScore)) {
    if (seen.has(c.id)) continue; seen.add(c.id);
    const input = { company: c.company, email: c.email, website: c.website, location: c.location } as Parameters<typeof duplicate>[0];
    if (doc.leads.some(l => duplicate(l, input)) || isSuppressed(doc, c.email)) { skips.alreadyHave++; continue; }
    if (!c.website && !isGeneralBusinessInbox(c.email)) { skips.noWebsiteOrEmail++; continue; }
    picked.push(c);
  }
  return { picked: picked.slice(0, MAX_SITES), skips };
}

/** Reads websites outside any database lock. Never guesses addresses. */
export async function findEmails(picked: Candidate[], fetcher?: PageFetcher, deadlineMs = DEADLINE_MS): Promise<{ found: Found[]; noEmail: number; skipped: Skipped[] }> {
  const found: Found[] = []; const skipped: Skipped[] = []; let noEmail = 0; let next = 0;
  const stopAt = Date.now() + deadlineMs;
  const worker = async () => {
    while (next < picked.length && found.length < MAX_READY && Date.now() < stopAt) {
      const c = picked[next++]!;
      if (isGeneralBusinessInbox(c.email)) { found.push({ candidate: c, email: c.email.toLowerCase(), pageUrl: "" }); continue; }
      try {
        const r = await findContactEmails(c.website, fetcher);
        const hit = r.candidates[0];
        if (hit) found.push({ candidate: c, email: acceptContactEmail(c.website, hit.email), pageUrl: hit.pageUrl }); else { noEmail++; skipped.push({ company: c.company, website: c.website, reason: r.ignoredPersonal ? "Only personal-looking addresses were published, so none were used. Try their contact page yourself." : r.pagesRead ? "No general email address is published on their site (often a contact form only)." : "Their website could not be read." }); }
      } catch { noEmail++; skipped.push({ company: c.company, website: c.website, reason: "Their website could not be read." }); }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { found: found.slice(0, MAX_READY), noEmail, skipped: skipped.slice(0, 30) };
}

export type Ready = { leadId: string; company: string; email: string; campaignId: string; companyTypeUnconfirmed: boolean };

/** Turns found companies into qualified leads with a tailored draft each. Sends nothing. */
export function prepareDrafts(doc: Document, found: Found[], importLead: (id: string) => Promise<{ id: string }>): Promise<{ ready: Ready[]; failed: number }> {
  return (async () => {
    const ready: Ready[] = []; let failed = 0;
    for (const f of found) {
      if (doc.campaigns.length >= 200) break;
      try {
        const imported = await importLead(f.candidate.id);
        let lead = doc.leads.find(l => l.id === imported.id)!;
        if (!lead.email) lead = setLeadEmail(doc, lead.id, f.email, f.pageUrl || lead.sourceUrl);
        const unconfirmed = !looksLikeLimitedCompany(lead.company);
        const note = unconfirmed ? "\nAutopilot note: company type is not confirmed as a limited company. If it is a sole trader or partnership, consent may be needed." : "";
        lead.evidence = `${lead.evidence}\nAutopilot: legitimate-interest review recorded on the owner's confirmation.${note}`.slice(0, 4000);
        updateLead(doc, lead.id, { status: "qualified", legalBasis: "legitimate_interest_review" });
        const draft = suggestDraft(doc, lead.id);
        const campaign: Campaign = { name: draft.name, subject: draft.subject, body: draft.body, leadIds: [lead.id], id: randomUUID(), status: "draft", createdAt: now(), history: [audit(doc, "Campaign draft created", "Autopilot · no email sent")] };
        doc.campaigns.unshift(campaign);
        ready.push({ leadId: lead.id, company: lead.company, email: lead.email, campaignId: campaign.id, companyTypeUnconfirmed: unconfirmed });
      } catch { failed++; }
    }
    return { ready, failed };
  })();
}
