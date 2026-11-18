import type { SuggestedDraft } from "@workspace/api-zod";
import { type Document, DomainError } from "./model";
import { eligible } from "./leads";

const clean = (value: string, max: number) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/** Pick a short topic phrase from the customer's own saved services (first service listed that overlaps the lead's evidence). */
function pickService(services: string, haystack: string): string | undefined {
  const items = services.split(/[\n,;]+/).map(s => clean(s, 80)).filter(s => s.length >= 3);
  const text = haystack.toLowerCase();
  return items.find(item => item.toLowerCase().split(/\s+/).filter(w => w.length > 3).some(w => text.includes(w))) ?? items[0];
}

/**
 * Builds an editable draft from the customer's saved business profile and one lead's cited evidence.
 * No network or AI call. Nothing from the lead's evidence is quoted as fact: it only selects the angle,
 * and web text is never copied into the message.
 */
export function suggestDraft(doc: Document, leadId: string): SuggestedDraft {
  const lead = doc.leads.find(l => l.id === leadId);
  if (!lead) throw new DomainError("Lead not found in your workspace.", 404);
  if (!eligible(lead, doc)) throw new DomainError("Only qualified, fully reviewed, non-suppressed leads can have a draft suggested.", 409);
  const { profile } = doc;
  const businessName = clean(profile.name, 80);
  const offer = clean(profile.description, 300);
  if (!businessName || (!offer && !clean(profile.services, 10))) {
    throw new DomainError("Complete your business name and description or services in the Business profile first.", 409);
  }
  const company = clean(lead.company, 80);
  const service = pickService(profile.services, `${lead.serviceFit} ${lead.industry} ${lead.evidence}`);
  const icp = clean(profile.icp, 160);
  const fit = clean(lead.serviceFit, 200);

  const basis = [
    `Your business: ${businessName}`,
    service ? `Offer angle taken from your saved services: ${service}` : "No services saved, so the draft uses your description only.",
    `Why this company: ${fit}`,
    `Source recorded for this lead: ${clean(lead.sourceUrl, 200)}`,
  ];
  const warnings = ["Read and edit this draft before saving. It does not claim anything about the company beyond your own review notes."];
  if (!service) warnings.push("Add services to your Business profile for a sharper message.");
  if (!doc.settings.postalAddress || !doc.settings.senderName) warnings.push("Complete sender name and postal address in Settings.");

  const lines = [
    `Hello ${company} team,`,
    "",
    `I'm writing from ${businessName}${offer ? `. ${offer.replace(/[.\s]+$/, "")}.` : "."}`,
    "",
    service
      ? `Based on what we found about ${company} (${fit.replace(/[.\s]+$/, "")}), we thought our work in ${service} could be relevant to you.`
      : `Based on what we found about ${company} (${fit.replace(/[.\s]+$/, "")}), we thought this could be relevant to you.`,
  ];
  if (icp) lines.push("", `We usually help ${icp.replace(/[.\s]+$/, "")}.`);
  lines.push("", "Would it be useful if I sent a little more detail?");
  return {
    name: `Draft for ${company}`.slice(0, 120),
    subject: (service ? `${service} for ${company}` : `Introduction from ${businessName}`).slice(0, 115),
    body: lines.join("\n"),
    basis, warnings,
  };
}
