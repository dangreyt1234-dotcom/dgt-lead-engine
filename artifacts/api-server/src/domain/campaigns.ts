import type { Campaign } from "@workspace/api-zod";
import { type Document, DomainError, audit, now } from "./model";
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
