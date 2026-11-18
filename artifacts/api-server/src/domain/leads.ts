import { randomUUID } from "node:crypto";
import { parse } from "csv-parse/sync";
import { CreateLeadBody } from "@workspace/api-zod";
import type { LeadInput, Lead, LeadUpdate, ImportResult } from "@workspace/api-zod";
import { DomainError, type Document, emailKey, now, audit } from "./model";

const generalMailbox = /^(info|hello|contact|sales|enquiries|inquiries|office|team|support|bookings|booking|admin|business|partnerships|marketing|reception|services|quotes|customerservice|reservations)([._+-][a-z0-9-]+)?$/i;
const freeMail = /@(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|aol|protonmail|proton)\./i;
export function isGeneralBusinessInbox(email: string): boolean {
  const value = email.trim().toLowerCase();
  return Boolean(value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && generalMailbox.test(value.split("@")[0]!) && !freeMail.test(value));
}
export function validateUrl(value: string, field: string): void {
  if (!value) return;
  try {
    const u = new URL(value);
    if (!["http:", "https:"].includes(u.protocol) || u.username || u.password || !u.hostname.includes(".")) throw new Error();
  } catch { throw new DomainError(`${field} must be a full http:// or https:// URL with no embedded credentials.`); }
}
export function cleanLead(value: unknown): LeadInput {
  const lead = CreateLeadBody.parse(value);
  for (const key of Object.keys(lead) as Array<keyof LeadInput>) lead[key] = lead[key].trim() as never;
  if (lead.company.length < 2) throw new DomainError("Enter a company name with at least two characters.");
  lead.email = lead.email.toLowerCase();
  validateUrl(lead.website, "Website");
  validateUrl(lead.sourceUrl, "Source URL");
  if (lead.email && !isGeneralBusinessInbox(lead.email)) {
    throw new DomainError("Use a public general business inbox such as info@company.com, not a named person or personal email service. Leave email blank if unknown.");
  }
  return lead;
}
function domain(value: string): string {
  try { return new URL(value).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}
export function duplicate(a: LeadInput, b: LeadInput): boolean {
  return Boolean((a.email && a.email.toLowerCase() === b.email.toLowerCase()) ||
    (domain(a.website) && domain(a.website) === domain(b.website)) ||
    (a.company.trim().toLowerCase() === b.company.trim().toLowerCase() && a.location.trim().toLowerCase() === b.location.trim().toLowerCase()));
}
export function scoreLead(input: LeadInput, doc: Document) {
  let score = 0;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => { score += points; reasons.push(`+${points} ${reason}`); };
  if (input.sourceUrl) add(20, "Source URL supplied (not independently verified)");
  if (input.evidence.length >= 20) add(20, "Explanatory evidence supplied");
  if (input.serviceFit.length >= 10) add(15, "Service-fit explanation supplied");
  if (input.email) add(10, "General business inbox supplied");
  if (input.website) add(5, "Company website supplied");
  if (input.location) add(5, "Business location recorded");
  if (input.legalBasis !== "not_assessed") add(5, "Legal-basis review recorded by user");
  if (doc.analysis.confirmed && doc.analysis.industries.some(i => i.toLowerCase() === input.industry.toLowerCase())) add(10, "Industry matches confirmed targets");
  if (doc.analysis.confirmed && doc.analysis.keywords.some(k => `${input.industry} ${input.serviceFit} ${input.evidence}`.toLowerCase().includes(k.toLowerCase()))) add(10, "Evidence text matches a confirmed keyword");
  return { score, scoreReasons: reasons };
}
export const isSuppressed = (doc: Document, email: string) => Boolean(email && doc.suppressionHashes.includes(emailKey(email)));
export function addLead(doc: Document, input: LeadInput, provenance: string): Lead {
  if (doc.leads.length >= 10000) throw new DomainError("Workspace limit reached (10,000 leads). Export and remove unneeded records before importing more.", 409);
  if (isSuppressed(doc, input.email)) throw new DomainError("This address is on your suppression list and cannot be re-imported or contacted.", 409);
  if (doc.leads.some(l => duplicate(l, input))) throw new DomainError("A matching email, company website, or company and location already exists in this workspace.", 409);
  const lead: Lead = { ...input, ...scoreLead(input, doc), id: randomUUID(), status: "review", provenance, createdAt: now(), updatedAt: now(), history: [] };
  lead.history.unshift(audit(doc, "Lead added", lead.id));
  doc.leads.unshift(lead);
  return lead;
}
export function suppress(doc: Document, email: string, reason: string): void {
  if (isSuppressed(doc, email)) return;
  doc.suppressionHashes.push(emailKey(email));
  doc.suppressions.unshift({ id: randomUUID(), email, reason, createdAt: now() });
  for (const l of doc.leads.filter(l => l.email.toLowerCase() === email.toLowerCase())) {
    l.status = "suppressed"; l.updatedAt = now();
    l.history.unshift(audit(doc, "Lead suppressed", l.id));
  }
  audit(doc, "Suppression recorded", "Address blocked from imports, qualification and campaign eligibility");
}
export function eligible(lead: Lead, doc: Document): boolean {
  return lead.status === "qualified" && !isSuppressed(doc, lead.email) && Boolean(lead.email && lead.sourceUrl && lead.evidence.length >= 20 && lead.serviceFit.length >= 10 && lead.location && lead.industry && lead.legalBasis !== "not_assessed");
}
export function updateLead(doc: Document, id: string, patch: LeadUpdate): Lead {
  const lead = doc.leads.find(l => l.id === id);
  if (!lead) throw new DomainError("Lead not found in your workspace.", 404);
  if (lead.status === "suppressed" || isSuppressed(doc, lead.email)) throw new DomainError("Suppressed leads cannot be requalified or marked contacted. Delete the record if no longer required.", 409);
  const { note, status, ...fields } = patch;
  Object.assign(lead, fields);
  if (status === "suppressed") {
    if (!lead.email) throw new DomainError("No email to suppress. Reject this incomplete lead instead.");
    suppress(doc, lead.email, "Suppressed during lead review");
  } else if (status) {
    if (["qualified", "contacted"].includes(status) && !eligible({ ...lead, status: "qualified" }, doc)) throw new DomainError("To qualify, add a general business email, source URL, location, industry, evidence (20+ characters), service fit (10+ characters), and record a legal-basis review.");
    if (status === "contacted" && (!note || note.trim().length < 10)) throw new DomainError("Add a note of at least 10 characters explaining the separate, external contact. DGT never sends emails.");
    lead.status = status;
  }
  Object.assign(lead, scoreLead(lead, doc), { updatedAt: now() });
  if (lead.status === "qualified" && !eligible(lead, doc)) lead.status = "review";
  lead.history.unshift(audit(doc, status === "contacted" ? "External contact recorded" : "Lead reviewed", lead.id));
  lead.history = lead.history.slice(0, 50);
  // Contact evidence is held on the lead, not the audit stream.
  if (note) lead.evidence = `${lead.evidence}\nReview note: ${note.trim()}`.slice(0, 4000);
  return lead;
}
const headers = ["company", "email", "website", "location", "industry", "sourceUrl", "serviceFit", "evidence", "legalBasis"] as const;
const aliases: Record<string, string> = { sourceurl: "sourceUrl", source_url: "sourceUrl", servicefit: "serviceFit", service_fit: "serviceFit", legalbasis: "legalBasis", legal_basis: "legalBasis", company_name: "company", name: "company" };
export function importCsv(doc: Document, csv: string, dryRun: boolean, legacy: boolean): ImportResult {
  let rows: Record<string, string>[];
  try {
    rows = parse(csv, { bom: true, columns: (cols: string[]) => {
      const normalized = cols.map(c => aliases[c.trim().toLowerCase()] ?? c.trim().toLowerCase());
      if (new Set(normalized).size !== normalized.length || !normalized.includes("company")) throw new Error("CSV requires unique headers including company");
      return normalized;
    }, skip_empty_lines: true, trim: true, max_record_size: 16000 });
  } catch { throw new DomainError("CSV could not be read. Use unique column headers including company, comma separators and quotes around values containing commas."); }
  if (rows.length > 1000 || !rows.length) throw new DomainError("Import between 1 and 1,000 CSV rows at a time.");
  const result: ImportResult = { total: rows.length, accepted: 0, duplicates: 0, suppressed: 0, errors: [], preview: [], dryRun, message: "" };
  const accepted: LeadInput[] = [];
  rows.forEach((row, index) => {
    try {
      const value = Object.fromEntries(headers.map(h => [h, row[h] ?? (h === "legalBasis" ? "not_assessed" : "")]));
      // Legacy history is unverified: never import a qualified/contacted status.
      const input = cleanLead(value);
      if (isSuppressed(doc, input.email)) { result.suppressed++; return; }
      if ([...doc.leads, ...accepted].some(l => duplicate(l, input))) { result.duplicates++; return; }
      accepted.push(input);
    } catch (error) {
      result.errors.push(`Row ${index + 2}: ${error instanceof DomainError ? error.message : "Invalid fields or values. Check company, field lengths and legalBasis."}`);
    }
  });
  if (doc.leads.length + accepted.length > 10000) throw new DomainError("This import would exceed the 10,000 lead workspace limit.");
  result.accepted = accepted.length;
  result.preview = accepted.slice(0, 10);
  if (!dryRun) {
    for (const input of accepted) addLead(doc, input, legacy ? "Sanitized legacy CSV · user-confirmed import" : "User-provided CSV import");
    audit(doc, legacy ? "Legacy import confirmed" : "CSV import confirmed", `${accepted.length} added; ${result.duplicates} duplicates; ${result.suppressed} suppressed`);
  }
  result.message = `${dryRun ? "Dry run: no data saved." : "Import saved."} ${accepted.length} ${dryRun ? "ready" : "added"}, ${result.duplicates} duplicates skipped, ${result.suppressed} suppressed, ${result.errors.length} invalid. All added records enter review.`;
  return result;
}
export function exportCsv(leads: Lead[]): string {
  const cols = [...headers, "id", "score", "scoreReasons", "status", "provenance", "createdAt", "updatedAt"] as const;
  const escape = (v: unknown) => {
    let s = Array.isArray(v) ? v.join("; ") : String(v ?? "");
    if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula injection
    return `"${s.replaceAll('"', '""')}"`;
  };
  return "\uFEFF" + [cols.join(","), ...leads.map(l => cols.map(c => escape(l[c])).join(","))].join("\r\n");
}

/** Records a general inbox found on the company's own site, with the page it came from kept as evidence. */
export function setLeadEmail(doc: Document, id: string, email: string, pageUrl: string): Lead {
  const lead = doc.leads.find(l => l.id === id);
  if (!lead) throw new DomainError("Lead not found in your workspace.", 404);
  validateUrl(pageUrl, "Page URL");
  if (isSuppressed(doc, email)) throw new DomainError("This address is on your suppression list and cannot be used.", 409);
  if (doc.leads.some(l => l.id !== id && l.email && l.email.toLowerCase() === email)) throw new DomainError("Another lead in your workspace already uses this address.", 409);
  lead.email = email;
  lead.evidence = `${lead.evidence}\nContact email ${email} published at ${pageUrl}`.slice(0, 4000);
  Object.assign(lead, scoreLead(lead, doc), { updatedAt: now() });
  lead.history.unshift(audit(doc, "Contact email found on company site", lead.id));
  lead.history = lead.history.slice(0, 50);
  return lead;
}
