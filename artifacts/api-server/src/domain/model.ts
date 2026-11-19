import { randomUUID, createHash } from "node:crypto";
import type { Profile, Analysis, Lead, Campaign, Settings, Suppression, AuditEntry } from "@workspace/api-zod";

export type Document = {
  version: 1;
  profile: Profile;
  analysis: Analysis;
  leads: Lead[];
  campaigns: Campaign[];
  settings: Settings;
  suppressions: Suppression[];
  suppressionHashes: string[];
  audit: AuditEntry[];
  sending?: SendingState;
};
export type SendingState = { plan: "solo" | "team" | "agency"; dailyLimit: number; paused: boolean; failures: number; log: Array<{ at: string; leadId: string; campaignId: string }> };
export class DomainError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const now = () => new Date().toISOString();
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const emailKey = (email: string) => hash(email.trim().toLowerCase());
export function emptyDocument(): Document {
  return {
    version: 1,
    profile: { name: "", website: "", location: "", description: "", services: "", icp: "" },
    analysis: { industries: [], keywords: [], regions: ["United Kingdom", "United States"], rationale: "", confirmed: false },
    leads: [], campaigns: [], suppressions: [], suppressionHashes: [], audit: [],
    settings: { retentionDays: 180, senderName: "", postalAddress: "", privacyUrl: "", legalNotes: "" },
  };
}
export function audit(doc: Document, action: string, detail = ""): AuditEntry {
  // IDs/counts only: do not put email addresses, imported text or campaign bodies into audit logs.
  const entry = { id: randomUUID(), action, detail, createdAt: now() };
  doc.audit.unshift(entry);
  doc.audit = doc.audit.slice(0, 500);
  return entry;
}
export function pruneExpired(doc: Document, at = Date.now()): number {
  const cutoff = at - doc.settings.retentionDays * 86400000;
  const expired = new Set(doc.leads.filter(l => Date.parse(l.createdAt) < cutoff).map(l => l.id));
  doc.leads = doc.leads.filter(l => !expired.has(l.id));
  for (const c of doc.campaigns) c.leadIds = c.leadIds.filter(id => !expired.has(id));
  doc.campaigns = doc.campaigns.filter(c => Date.parse(c.createdAt) >= cutoff);
  doc.audit = doc.audit.filter(a => Date.parse(a.createdAt) >= cutoff);
  // Keep the hash to prevent recontact; erase readable suppression address/reason after retention.
  doc.suppressions = doc.suppressions.map(s => Date.parse(s.createdAt) < cutoff ? { ...s, email: "Retained opt-out hash", reason: "Opt-out protection retained" } : s);
  if (expired.size) audit(doc, "Retention applied", `${expired.size} expired leads removed`);
  return expired.size;
}
export function summary(doc: Document) {
  const count = (status: string) => doc.leads.filter(l => l.status === status).length;
  return { sourced: doc.leads.length, qualified: count("qualified"), review: count("review"), contacted: count("contacted"), suppressed: doc.suppressionHashes.length, campaigns: doc.campaigns.length };
}
