import type { Campaign } from "@workspace/api-zod";
import { type Document, DomainError, audit, hash, now } from "./model";
import { eligible } from "./leads";

/** CRM bookkeeping only. There is deliberately no provider/send call here. */
export function recordExternalActivity(doc: Document, id: string, note: string): Campaign {
  const campaign = doc.campaigns.find(c => c.id === id);
  if (!campaign) throw new DomainError("Campaign not found in your workspace.", 404);
  if (campaign.status === "external_sent") throw new DomainError("External activity is already recorded for this campaign.", 409);
  if (note.trim().length < 10) throw new DomainError("Describe the existing external activity in at least 10 characters.");
  const recipients = campaign.leadIds.map(id => doc.leads.find(l => l.id === id));
  if (!recipients.length || recipients.some(l => !l || !eligible(l, doc))) throw new DomainError("A recipient is no longer qualified or is suppressed. This campaign cannot be recorded as externally contacted.", 409);
  const entry = audit(doc, "External campaign activity recorded", `${campaign.id} · self-reported by user; DGT did not send`);
  campaign.status = "external_sent";
  campaign.history.unshift(entry);
  for (const lead of recipients) {
    if (!lead) continue;
    lead.status = "contacted"; lead.updatedAt = now();
    lead.evidence = `${lead.evidence}\nExternal activity note: ${note.trim()}`.slice(0, 4000);
    lead.history.unshift(audit(doc, "External contact recorded", lead.id));
  }
  return campaign;
}

/** The approval covers exactly this subject and body. Any later change makes the stored hash stale. */
export const messageHash = (c: Pick<Campaign, "subject" | "body">) => hash(`${c.subject}\n${c.body}`);
export const approvalCurrent = (c: Campaign) => Boolean(c.approvedHash && c.approvedHash === messageHash(c));

/** Approval records intent only. It does not send anything. */
export function approveCampaign(doc: Document, id: string, senderVerified: boolean): Campaign {
  const campaign = doc.campaigns.find(c => c.id === id);
  if (!campaign) throw new DomainError("Campaign not found in your workspace.", 404);
  if (campaign.status === "external_sent") throw new DomainError("This campaign was already recorded as contacted outside DGT.", 409);
  if (!senderVerified) throw new DomainError("Connect and verify your mailbox in Settings before approving a message.", 409);
  const { senderName, postalAddress, privacyUrl } = doc.settings;
  if (!senderName.trim() || !postalAddress.trim() || !privacyUrl.trim()) throw new DomainError("Add your sender name, postal address and privacy URL in Settings first. Every email must carry them.", 409);
  const eligibleCount = campaign.leadIds.filter(id => { const l = doc.leads.find(l => l.id === id); return l && eligible(l, doc); }).length;
  if (!eligibleCount) throw new DomainError("No eligible recipients remain, so there is nothing to approve.", 409);
  const entry = audit(doc, "Campaign message approved", `${campaign.id} · message ${messageHash(campaign).slice(0, 12)} · nothing sent`);
  campaign.approvedHash = messageHash(campaign);
  campaign.approvedAt = now();
  campaign.status = "approved";
  campaign.history.unshift(entry);
  return campaign;
}
export function revokeApproval(doc: Document, id: string): Campaign {
  const campaign = doc.campaigns.find(c => c.id === id);
  if (!campaign) throw new DomainError("Campaign not found in your workspace.", 404);
  if (!campaign.approvedHash) throw new DomainError("This campaign is not approved.", 409);
  const entry = audit(doc, "Campaign approval removed", campaign.id);
  delete campaign.approvedHash; delete campaign.approvedAt;
  campaign.status = "draft";
  campaign.history.unshift(entry);
  return campaign;
}
