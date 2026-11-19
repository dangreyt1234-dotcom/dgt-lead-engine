import type { Campaign } from "@workspace/api-zod";
import { audit, now, DomainError, type Document, type SendingState } from "./model";
import { eligible, isSuppressed } from "./leads";
import { approveCampaign, approvalCurrent } from "./campaigns";

export const PLAN_MONTHLY = { solo: 1000, team: 5000, agency: 15000 } as const;
export const MAX_DAILY = 500;
export const DEFAULT_DAILY = 20;
const MAX_LOG = 6000;
const MAX_FAILURES = 3;

export function sendingOf(doc: Document): SendingState {
  if (!doc.sending) doc.sending = { plan: "solo", dailyLimit: DEFAULT_DAILY, paused: false, failures: 0, log: [] };
  return doc.sending;
}
export function usage(doc: Document, at = new Date()) {
  const s = sendingOf(doc); const day = at.toISOString().slice(0, 10); const month = day.slice(0, 7);
  return { sentToday: s.log.filter(e => e.at.startsWith(day)).length, sentMonth: s.log.filter(e => e.at.startsWith(month)).length };
}
export function sendingStatus(doc: Document, mailboxVerified: boolean) {
  const s = sendingOf(doc); const u = usage(doc);
  const monthlyLimit = PLAN_MONTHLY[s.plan];
  const count = (status: string) => doc.campaigns.filter(c => c.status === status).length;
  const missing = [
    ...(mailboxVerified ? [] : ["Connect and verify your mailbox in Settings."]),
    ...(["senderName", "postalAddress", "privacyUrl"] as const).filter(k => !doc.settings[k].trim()).map(k => `Add your ${k === "senderName" ? "sender name" : k === "postalAddress" ? "postal address" : "privacy policy URL"} in Settings.`),
  ];
  return { plan: s.plan, monthlyLimit, sentMonth: u.sentMonth, dailyLimit: Math.min(s.dailyLimit, MAX_DAILY), sentToday: u.sentToday, queued: count("queued"), sending: count("sending"), sent: count("sent"), paused: s.paused, mailboxVerified, missing };
}
export function configureSending(doc: Document, input: { plan: SendingState["plan"]; dailyLimit: number }) {
  const s = sendingOf(doc);
  s.plan = input.plan; s.dailyLimit = Math.max(1, Math.min(MAX_DAILY, Math.floor(input.dailyLimit)));
  audit(doc, "Sending limits saved", `${s.plan} plan · ${s.dailyLimit} per day`);
}
export const isUnconfirmed = (doc: Document, c: Campaign) => c.leadIds.some(id => /company type is not confirmed/.test(doc.leads.find(l => l.id === id)?.evidence ?? ""));

/** Approves and queues every ready draft. Sending itself happens slowly in the background. */
export function queueCampaigns(doc: Document, senderVerified: boolean, includeUnconfirmed: boolean) {
  const missing = sendingStatus(doc, senderVerified).missing;
  if (missing.length) throw new DomainError(missing.join(" "), 409);
  const s = sendingOf(doc); const u = usage(doc);
  let room = PLAN_MONTHLY[s.plan] - u.sentMonth - doc.campaigns.filter(c => c.status === "queued" || c.status === "sending").length;
  const result = { queued: 0, skippedUnconfirmed: 0, skippedOther: 0, skippedPlanLimit: 0 };
  for (const c of [...doc.campaigns].reverse()) {
    if (c.status !== "draft" && c.status !== "approved") continue;
    const lead = c.leadIds.length === 1 ? doc.leads.find(l => l.id === c.leadIds[0]) : undefined;
    if (!lead || !eligible(lead, doc)) { result.skippedOther++; continue; }
    if (!includeUnconfirmed && isUnconfirmed(doc, c)) { result.skippedUnconfirmed++; continue; }
    if (room <= 0) { result.skippedPlanLimit++; continue; }
    if (!approvalCurrent(c)) approveCampaign(doc, c.id, senderVerified);
    c.status = "queued";
    c.history.unshift(audit(doc, "Campaign queued for sending", `${c.id} · owner confirmed batch`));
    room--; result.queued++;
  }
  s.paused = false; s.failures = 0;
  audit(doc, "Sending started", `${result.queued} queued · owner confirmed`);
  return result;
}
export function setPaused(doc: Document, paused: boolean) {
  sendingOf(doc).paused = paused; sendingOf(doc).failures = 0;
  audit(doc, paused ? "Sending paused" : "Sending resumed", "");
}
export function cancelQueue(doc: Document) {
  let n = 0;
  for (const c of doc.campaigns) if (c.status === "queued") { c.status = "approved"; n++; }
  sendingOf(doc).paused = true;
  audit(doc, "Sending queue cleared", `${n} campaigns returned to approved`);
  return n;
}

export type Outgoing = { campaignId: string; leadId: string; to: string; subject: string; text: string; fromName: string };
export function buildText(doc: Document, c: Pick<Campaign, "body">): string {
  const st = doc.settings;
  return `${c.body}\n\n${st.senderName}\n${st.postalAddress}\nPrivacy: ${st.privacyUrl}\nIf you would rather not hear from us, just reply "unsubscribe" and I will not contact you again.`;
}

/** Phase 1 (under the workspace lock): choose the next email and mark it "sending" so it can never go out twice. */
export function claimNext(doc: Document, at = new Date()): Outgoing | { wait: string } | null {
  const queued = doc.campaigns.filter(c => c.status === "queued");
  if (!queued.length) return null;
  const s = sendingOf(doc);
  if (s.paused) return { wait: "paused" };
  const u = usage(doc, at);
  if (u.sentToday >= Math.min(s.dailyLimit, MAX_DAILY)) return { wait: "daily limit reached" };
  if (u.sentMonth >= PLAN_MONTHLY[s.plan]) return { wait: "monthly plan limit reached" };
  for (const c of [...queued].reverse()) {
    const lead = c.leadIds.length === 1 ? doc.leads.find(l => l.id === c.leadIds[0]) : undefined;
    const bad = !lead || !eligible(lead, doc) || isSuppressed(doc, lead.email) || !approvalCurrent(c);
    if (bad) {
      c.status = "approved";
      c.history.unshift(audit(doc, "Email not sent", `${c.id} · recipient or message no longer cleared`));
      continue;
    }
    c.status = "sending";
    return { campaignId: c.id, leadId: lead.id, to: lead.email, subject: c.subject, text: buildText(doc, c), fromName: doc.settings.senderName };
  }
  return null;
}
/** Phase 3: record the outcome. */
export function finishSend(doc: Document, o: Outgoing, error?: string) {
  const c = doc.campaigns.find(x => x.id === o.campaignId); if (!c) return;
  const s = sendingOf(doc);
  if (error) {
    c.status = "approved"; s.failures++;
    c.history.unshift(audit(doc, "Email failed", `${c.id} · ${error}`.slice(0, 300)));
    if (s.failures >= MAX_FAILURES) { s.paused = true; audit(doc, "Sending paused", `${MAX_FAILURES} failures in a row. Check your mailbox, then resume.`); }
    return;
  }
  s.failures = 0;
  c.status = "sent";
  c.history.unshift(audit(doc, "Email sent", `${c.id} · to lead ${o.leadId}`));
  s.log.push({ at: now(), leadId: o.leadId, campaignId: c.id });
  if (s.log.length > MAX_LOG) s.log = s.log.slice(-MAX_LOG);
  const lead = doc.leads.find(l => l.id === o.leadId);
  if (lead) { lead.status = "contacted"; lead.updatedAt = now(); lead.history.unshift(audit(doc, "Email sent", lead.id)); }
}
