import { Router, type RequestHandler } from "express";
import { subjectOf } from "../lib/auth";
import { rateLimit } from "express-rate-limit";
import { randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  GetWorkspaceResponse, SaveProfileBody, SaveProfileResponse, AnalyseBusinessResponse,
  SaveTargetsBody, SaveTargetsResponse, CreateLeadBody, CreateLeadResponse,
  UpdateLeadParams, UpdateLeadBody, UpdateLeadResponse, DeleteLeadParams,
  ImportLeadsBody, ImportLeadsResponse, SaveCampaignBody, SaveCampaignResponse, SuggestCampaignDraftBody, SuggestCampaignDraftResponse,
  PreviewCampaignParams, PreviewCampaignResponse, DeleteCampaignParams,
  AddSuppressionBody, SaveSettingsBody, SaveSettingsResponse, ApplyRetentionBody,
  AddMemberBody, AddMemberResponse, JoinWorkspaceBody, RemoveMemberParams,
  DeleteWorkspaceBody, ExportRecordsQueryParams,
  RecordCampaignActivityParams, RecordCampaignActivityBody, RecordCampaignActivityResponse,
  GetSourceStatusesResponse, SearchPublicSourcesBody, SearchPublicSourcesResponse,
  ImportSourceLeadBody, ImportSourceLeadResponse,
  FindLeadEmailParams, FindLeadEmailResponse, SaveLeadEmailParams, SaveLeadEmailBody, SaveLeadEmailResponse,
  RunAutopilotBody, RunAutopilotResponse,
  GetSendingResponse, SaveSendingBody, SaveSendingResponse, StartSendingBody, StartSendingResponse, PauseSendingResponse, ResumeSendingResponse,
  SaveMailboxBody, SaveMailboxResponse, GetMailboxResponse, VerifyMailboxBody, VerifyMailboxResponse, SendMailboxTestResponse, DeleteMailboxResponse,
  ApproveCampaignParams, ApproveCampaignResponse, RevokeCampaignApprovalParams, RevokeCampaignApprovalResponse,
} from "@workspace/api-zod";
import { inWorkspace, members, type Permission, type Context } from "../domain/workspace-store";
import { audit, hash, now, DomainError, summary } from "../domain/model";
import { analyse } from "../domain/analysis";
import { recordExternalActivity, approveCampaign, revokeApproval, approvalCurrent } from "../domain/campaigns";
import { prepareTargeting, pickCandidates, findEmails, prepareDrafts, type Candidate } from "../domain/autopilot";
import { findContactEmails, acceptContactEmail } from "../domain/contact-finder";
import { getMailbox, saveMailbox, deleteMailbox, sendVerificationCode, verifyCode, isSenderVerified } from "../domain/mailbox";
import { sendingStatus, configureSending, queueCampaigns, setPaused } from "../domain/sending";
import { suggestDraft } from "../domain/draft";
import { addLead, cleanLead, updateLead, importCsv, suppress, eligible, validateUrl, exportCsv, scoreLead, setLeadEmail } from "../domain/leads";
import { getSourceStatuses, searchPublicSources, importPublicCandidate } from "../domain/source-catalog";
import { rateLimitStore, workspaceRateLimitKey } from "../lib/rateLimit";

const router = Router();
router.use((req, res, next) => {
  if (!subjectOf(req)) { res.status(401).json({ error: "Sign in to access your private workspace." }); return; }
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use(rateLimit({
  windowMs: 60000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  store: rateLimitStore("workspace-user"),
  keyGenerator: req => workspaceRateLimitKey(subjectOf(req)!),
  message: { error: "Too many requests. Wait one minute and try again." },
}));
const run = (permission: Permission, fn: (ctx: Context, req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void> | void): RequestHandler =>
  async (req, res) => {
    // Do not tell the client a write succeeded until COMMIT has succeeded.
    let payload: unknown;
    let responseKind: "json" | "send" = "json";
    let status = 200;
    const deferred = new Proxy(res, {
      get(target, property) {
        if (property === "status") return (code: number) => { status = code; return deferred; };
        if (property === "json" || property === "send") return (data: unknown) => { payload = data; responseKind = property; return deferred; };
        if (property === "type") return (type: string) => { target.type(type); return deferred; };
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await inWorkspace(subjectOf(req)!, permission, ctx => fn(ctx, req, deferred));
    res.status(status);
    if (responseKind === "json") res.json(payload); else res.send(payload);
  };

router.get("/workspace", run("read", async (ctx, _req, res) => {
  res.json(GetWorkspaceResponse.parse({
    id: ctx.id, name: ctx.doc.profile.name || "My workspace", role: ctx.role,
    ...ctx.doc, suppressionHashes: undefined, members: await members(ctx),
    summary: summary(ctx.doc), sendingEnabled: true, billingEnabled: false,
  }));
}));
router.put("/profile", run("write", (ctx, req, res) => {
  const profile = SaveProfileBody.parse(req.body);
  if (profile.name.trim().length < 2) throw new DomainError("Enter your business name (at least two characters).");
  validateUrl(profile.website, "Website");
  ctx.doc.profile = profile;
  ctx.doc.analysis.confirmed = false;
  audit(ctx.doc, "Business profile saved", "Targeting needs review after profile changes");
  res.json(SaveProfileResponse.parse(profile));
}));
router.post("/profile/analyse", run("write", (ctx, _req, res) => {
  ctx.doc.analysis = analyse(ctx.doc.profile);
  audit(ctx.doc, "Business analysed", "Local description-based suggestions generated");
  res.json(AnalyseBusinessResponse.parse(ctx.doc.analysis));
}));
router.put("/targets", run("write", (ctx, req, res) => {
  const input = SaveTargetsBody.parse(req.body);
  const tidy = (list: string[]) => [...new Set(list.map(s => s.trim()).filter(Boolean))];
  const target = { ...input, industries: tidy(input.industries), keywords: tidy(input.keywords), companyTypes: tidy(input.companyTypes ?? []), excludeTerms: tidy(input.excludeTerms ?? []), regions: tidy(input.regions), rationale: input.rationale.slice(0, 4000) };
  if (!target.industries.length || !target.regions.length || target.industries.some(v => v.length > 160) || target.keywords.some(v => v.length > 160) || target.companyTypes.some(v => v.length > 160) || target.excludeTerms.some(v => v.length > 160) || target.regions.some(v => v.length > 160)) throw new DomainError("Choose at least one industry and one region. Keep each suggestion below 160 characters.");
  ctx.doc.analysis = target;
  for (const l of ctx.doc.leads) Object.assign(l, scoreLead(l, ctx.doc));
  audit(ctx.doc, target.confirmed ? "Targeting confirmed" : "Targeting saved", `${target.industries.length} industries; ${target.regions.length} regions`);
  res.json(SaveTargetsResponse.parse(target));
}));
router.post("/leads", run("write", (ctx, req, res) => {
  res.status(201).json(CreateLeadResponse.parse(addLead(ctx.doc, cleanLead(CreateLeadBody.parse(req.body)), "Manual entry · user-supplied public business information")));
}));
router.patch("/leads/:id", run("write", (ctx, req, res) => {
  const { id } = UpdateLeadParams.parse(req.params);
  res.json(UpdateLeadResponse.parse(updateLead(ctx.doc, id, UpdateLeadBody.parse(req.body))));
}));
router.post("/leads/:id/find-email", run("write", async (ctx, req, res) => {
  const { id } = FindLeadEmailParams.parse(req.params);
  const lead = ctx.doc.leads.find(l => l.id === id);
  if (!lead) throw new DomainError("Lead not found in your workspace.", 404);
  res.json(FindLeadEmailResponse.parse(await findContactEmails(lead.website)));
}));
router.post("/leads/:id/contact-email", run("write", (ctx, req, res) => {
  const { id } = SaveLeadEmailParams.parse(req.params);
  const input = SaveLeadEmailBody.parse(req.body);
  const lead = ctx.doc.leads.find(l => l.id === id);
  if (!lead) throw new DomainError("Lead not found in your workspace.", 404);
  res.json(SaveLeadEmailResponse.parse(setLeadEmail(ctx.doc, id, acceptContactEmail(lead.website, input.email), input.pageUrl)));
}));
router.delete("/leads/:id", run("write", (ctx, req, res) => {
  const { id } = DeleteLeadParams.parse(req.params);
  if (!ctx.doc.leads.some(l => l.id === id)) throw new DomainError("Lead not found in your workspace.", 404);
  ctx.doc.leads = ctx.doc.leads.filter(l => l.id !== id);
  for (const c of ctx.doc.campaigns) c.leadIds = c.leadIds.filter(l => l !== id);
  audit(ctx.doc, "Lead deleted", id);
  res.json({ message: "Lead removed. Any opt-out hash is retained to prevent recontact." });
}));
router.post("/imports", run("write", (ctx, req, res) => {
  const input = ImportLeadsBody.parse(req.body);
  if (!input.dryRun && input.confirmation !== "IMPORT") throw new DomainError("Preview the CSV, then confirm the import by sending confirmation IMPORT.");
  res.json(ImportLeadsResponse.parse(importCsv(ctx.doc, input.csv, input.dryRun, input.legacy)));
}));
router.get("/sources/status", run("read", async (ctx, _req, res) => {
  res.json(GetSourceStatusesResponse.parse({ sources: await getSourceStatuses(ctx.client) }));
}));
router.post("/sources/search", run("read", async (ctx, req, res) => {
  const input = SearchPublicSourcesBody.parse(req.body);
  await ctx.client.query("SET LOCAL statement_timeout = '5s'");
  res.json(SearchPublicSourcesResponse.parse(await searchPublicSources(ctx.client, ctx.doc.analysis, input, ctx.doc.profile)));
}));
router.post("/sources/import", run("write", async (ctx, req, res) => {
  const input = ImportSourceLeadBody.parse(req.body);
  for (const id of input.recordIds) z.string().uuid().parse(id);
  res.status(201).json(ImportSourceLeadResponse.parse(await importPublicCandidate(ctx.client, ctx.doc, input.recordIds)));
}));
const autopilotRunning = new Set<string>();
router.post("/autopilot", async (req, res) => {
  const subject = subjectOf(req)!;
  const { confirmLegal } = RunAutopilotBody.parse(req.body);
  if (!confirmLegal) throw new DomainError("Tick the confirmation box first.", 400);
  if (autopilotRunning.has(subject)) throw new DomainError("Autopilot is already running for your workspace. Wait for it to finish.", 409);
  autopilotRunning.add(subject);
  try {
    // 1) Search (database lock held briefly)
    const plan = await inWorkspace(subject, "write", async ctx => {
      prepareTargeting(ctx.doc);
      audit(ctx.doc, "Autopilot started", "Owner confirmed legitimate-interest review");
      await ctx.client.query("SET LOCAL statement_timeout = '8s'");
      const statuses = await getSourceStatuses(ctx.client);
      const sources = statuses.filter(x => x.kind === "company" && x.enabled && x.sourceKey !== "census_cbp").map(x => x.sourceKey) as Array<"osm" | "companies_house" | "usaspending">;
      if (!sources.length) throw new DomainError("No company data is loaded yet. Load a map file (such as your East Sussex extract) first, then run Autopilot.", 409);
      const all: Candidate[] = [];
      for (const region of ctx.doc.analysis.regions) {
        const found = await searchPublicSources(ctx.client, ctx.doc.analysis, { region, sources, limit: 100, includeWeak: false }, ctx.doc.profile).catch(() => null);
        for (const r of found?.results ?? []) all.push({ id: r.id, company: r.company, website: r.website, email: r.email, location: r.location, qualityScore: r.qualityScore });
      }
      return { searched: all.length, ...pickCandidates(ctx.doc, all) };
    });
    // 2) Read websites (no lock held)
    const { found, noEmail, skipped } = await findEmails(plan.picked);
    // 3) Save leads and drafts
    const result = await inWorkspace(subject, "write", async ctx => {
      const { ready, failed } = await prepareDrafts(ctx.doc, found, async id => importPublicCandidate(ctx.client, ctx.doc, [id]));
      audit(ctx.doc, "Autopilot finished", `${ready.length} drafts ready; nothing sent`);
      return { ready, failed };
    });
    const message = result.ready.length
      ? `${result.ready.length} tailored email${result.ready.length === 1 ? " is" : "s are"} ready for you to look at. Nothing has been sent.`
      : plan.searched ? "No company had a public contact inbox on its website this time. Try again after loading more data or widening your business description." : "No matching companies were found in your loaded data. Check your business description.";
    res.json(RunAutopilotResponse.parse({ ready: result.ready, searched: plan.searched, alreadyHave: plan.skips.alreadyHave, noEmailPublished: noEmail + plan.skips.noWebsiteOrEmail, failed: result.failed, skipped, message }));
  } finally { autopilotRunning.delete(subject); }
});
router.post("/campaigns", run("write", (ctx, req, res) => {
  const input = SaveCampaignBody.parse(req.body);
  if (ctx.doc.campaigns.length >= 200) throw new DomainError("Keep up to 200 draft campaigns. Remove unused drafts first.");
  input.leadIds = [...new Set(input.leadIds)];
  if (input.leadIds.some(id => !ctx.doc.leads.some(l => l.id === id))) throw new DomainError("A selected lead does not belong to your workspace.", 404);
  if (input.leadIds.some(id => !eligible(ctx.doc.leads.find(l => l.id === id)!, ctx.doc))) throw new DomainError("Select only qualified, fully reviewed, non-suppressed prospects. No messages have been sent.");
  const campaign = { ...input, id: randomUUID(), status: "draft", createdAt: now(), history: [audit(ctx.doc, "Campaign draft created", "No email sent")] };
  ctx.doc.campaigns.unshift(campaign);
  res.status(201).json(SaveCampaignResponse.parse(campaign));
}));
router.post("/campaigns/suggest", run("read", (ctx, req, res) => {
  const { leadId } = SuggestCampaignDraftBody.parse(req.body);
  res.json(SuggestCampaignDraftResponse.parse(suggestDraft(ctx.doc, leadId)));
}));
router.get("/sending", run("read", async (ctx, _req, res) => { res.json(GetSendingResponse.parse(sendingStatus(ctx.doc, await isSenderVerified(ctx.id)))); }));
router.put("/sending", run("owner", async (ctx, req, res) => { configureSending(ctx.doc, SaveSendingBody.parse(req.body)); res.json(SaveSendingResponse.parse(sendingStatus(ctx.doc, await isSenderVerified(ctx.id)))); }));
router.post("/sending/start", run("owner", async (ctx, req, res) => {
  const input = StartSendingBody.parse(req.body);
  if (!input.confirm) throw new DomainError("Tick the confirmation box first.", 400);
  const r = queueCampaigns(ctx.doc, await isSenderVerified(ctx.id), input.includeUnconfirmed);
  const parts = [r.queued ? `${r.queued} email${r.queued === 1 ? " is" : "s are"} queued and will go out slowly, one every minute or two, within your daily limit.` : "Nothing was queued."];
  if (r.skippedUnconfirmed) parts.push(`${r.skippedUnconfirmed} left out because the company type is unconfirmed.`);
  if (r.skippedPlanLimit) parts.push(`${r.skippedPlanLimit} left out because of your plan's monthly limit.`);
  if (r.skippedOther) parts.push(`${r.skippedOther} left out because the recipient is not cleared.`);
  res.json(StartSendingResponse.parse({ ...r, message: parts.join(" ") }));
}));
router.post("/sending/pause", run("owner", async (ctx, _req, res) => { setPaused(ctx.doc, true); res.json(PauseSendingResponse.parse(sendingStatus(ctx.doc, await isSenderVerified(ctx.id)))); }));
router.post("/sending/resume", run("owner", async (ctx, _req, res) => { setPaused(ctx.doc, false); res.json(ResumeSendingResponse.parse(sendingStatus(ctx.doc, await isSenderVerified(ctx.id)))); }));
router.get("/mailbox", run("owner", async (ctx, _req, res) => { res.json(GetMailboxResponse.parse(await getMailbox(ctx.id))); }));
router.put("/mailbox", run("owner", async (ctx, req, res) => {
  const input = SaveMailboxBody.parse(req.body);
  audit(ctx.doc, "Mailbox connection saved", "Password stored encrypted; verification reset");
  res.json(SaveMailboxResponse.parse(await saveMailbox(ctx.id, input, ctx.client)));
}));
router.delete("/mailbox", run("owner", async (ctx, _req, res) => {
  await deleteMailbox(ctx.id);
  audit(ctx.doc, "Mailbox connection removed", "");
  res.json(DeleteMailboxResponse.parse({ message: "Mailbox removed." }));
}));
router.post("/mailbox/test", run("owner", async (ctx, _req, res) => { res.json(SendMailboxTestResponse.parse(await sendVerificationCode(ctx.id))); }));
router.post("/mailbox/verify", run("owner", async (ctx, req, res) => {
  const { code } = VerifyMailboxBody.parse(req.body);
  const result = await verifyCode(ctx.id, code);
  audit(ctx.doc, "Mailbox verified", "Sender address confirmed by one-time code");
  res.json(VerifyMailboxResponse.parse(result));
}));
router.post("/campaigns/:id/approve", run("owner", async (ctx, req, res) => {
  const { id } = ApproveCampaignParams.parse(req.params);
  res.json(ApproveCampaignResponse.parse(approveCampaign(ctx.doc, id, await isSenderVerified(ctx.id))));
}));
router.post("/campaigns/:id/revoke-approval", run("owner", (ctx, req, res) => {
  const { id } = RevokeCampaignApprovalParams.parse(req.params);
  res.json(RevokeCampaignApprovalResponse.parse(revokeApproval(ctx.doc, id)));
}));
router.get("/campaigns/:id/preview", run("read", async (ctx, req, res) => {
  const { id } = PreviewCampaignParams.parse(req.params);
  const c = ctx.doc.campaigns.find(c => c.id === id);
  if (!c) throw new DomainError("Campaign not found in your workspace.", 404);
  const allowed = c.leadIds.filter(id => { const l = ctx.doc.leads.find(l => l.id === id); return l && eligible(l, ctx.doc); });
  const sender = ctx.doc.settings;
  res.json(PreviewCampaignResponse.parse({
    subject: c.subject,
    body: `${c.body}\n\n${sender.senderName || "[Add your business sender name]"}\n${sender.postalAddress || "[Add your physical postal address]"}\nPrivacy: ${sender.privacyUrl || "[Add privacy policy URL]"}\nTo opt out, reply “unsubscribe”. [Replies saying unsubscribe must be added to your opt-out list in Settings by you.]`,
    eligible: allowed.length, excluded: c.leadIds.length - allowed.length, sendingEnabled: true,
    senderVerified: await isSenderVerified(ctx.id), approvalCurrent: approvalCurrent(c), ...(c.approvedAt ? { approvedAt: c.approvedAt } : {}),
    warnings: [
      "Preview only. Approving records your decision about this exact message. Emails only go out when you press Approve and send on the Dashboard.",
      "Public availability is not consent. Review lawful basis, recipient business type and country-specific rules before any external contact.",
      "UK: PECR treats corporate subscribers differently from sole traders and some partnerships. Record a legitimate-interest assessment or applicable consent and provide transparency.",
      "US: use accurate headers and subjects, identify commercial messages, include a valid postal address and working opt-out; honour opt-outs within 10 business days.",
      ...(allowed.some(id => { const l = ctx.doc.leads.find(l => l.id === id); return l && /company type is not confirmed/.test(l.evidence); }) ? ["A recipient may be a sole trader or partnership (company type not confirmed). UK PECR generally needs their consent before unsolicited marketing email. Remove them from the campaign unless you are sure."] : []),
      ...(!sender.postalAddress || !sender.senderName || !sender.privacyUrl ? ["Complete sender name, postal address and privacy policy before considering any future sending integration."] : []),
    ],
  }));
}));
router.delete("/campaigns/:id", run("write", (ctx, req, res) => {
  const { id } = DeleteCampaignParams.parse(req.params);
  if (!ctx.doc.campaigns.some(c => c.id === id)) throw new DomainError("Campaign not found.", 404);
  ctx.doc.campaigns = ctx.doc.campaigns.filter(c => c.id !== id);
  audit(ctx.doc, "Campaign draft deleted", id);
  res.json({ message: "Draft deleted. No email was sent." });
}));
router.post("/campaigns/:id/activity", run("write", (ctx, req, res) => {
  const { id } = RecordCampaignActivityParams.parse(req.params);
  const { note } = RecordCampaignActivityBody.parse(req.body);
  res.json(RecordCampaignActivityResponse.parse(recordExternalActivity(ctx.doc, id, note)));
}));
router.post("/suppressions", run("owner", (ctx, req, res) => {
  const input = AddSuppressionBody.parse(req.body);
  suppress(ctx.doc, input.email.trim().toLowerCase(), input.reason);
  res.status(201).json({ message: "Address suppressed. Imports, qualification and campaign previews will enforce this opt-out." });
}));
router.put("/settings", run("owner", (ctx, req, res) => {
  ctx.doc.settings = SaveSettingsBody.parse(req.body);
  validateUrl(ctx.doc.settings.privacyUrl, "Privacy policy");
  audit(ctx.doc, "Privacy settings saved", `${ctx.doc.settings.retentionDays} day retention`);
  res.json(SaveSettingsResponse.parse(ctx.doc.settings));
}));
router.post("/retention", run("owner", (ctx, req, res) => {
  if (ApplyRetentionBody.parse(req.body).confirmation !== "DELETE EXPIRED") throw new DomainError("Confirm DELETE EXPIRED to permanently remove expired records.");
  // Expired data is purged on every workspace access; log the explicit operator request.
  audit(ctx.doc, "Retention reviewed", "Expired records removed on workspace access; opt-out hashes retained");
  res.json({ message: "Retention applied. Expired leads, drafts and audit entries are removed; opt-out hashes remain to prevent recontact." });
}));
router.get("/export", run("read", async (ctx, req, res) => {
  const { format } = ExportRecordsQueryParams.parse(req.query);
  audit(ctx.doc, "Workspace exported", format === "csv" ? "Lead CSV" : "Portable JSON");
  res.setHeader("Content-Disposition", `attachment; filename="dgt-export.${format}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (format === "csv") res.type("text/csv").send(exportCsv(ctx.doc.leads));
  else {
    const { suppressionHashes: _hashes, ...data } = ctx.doc;
    res.json({ format: "dgt-workspace-export", exportedAt: now(), workspaceId: ctx.id, ...data, suppressionHashes: _hashes, members: await members(ctx), sendingEnabled: false });
  }
}));
router.post("/members", run("owner", async (ctx, req, res) => {
  const { role } = AddMemberBody.parse(req.body);
  const code = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 86400000).toISOString();
  await ctx.client.query("DELETE FROM dgt_invites WHERE workspace_id=$1 AND expires_at < now()", [ctx.id]);
  const pending = await ctx.client.query("SELECT count(*)::int AS n FROM dgt_invites WHERE workspace_id=$1", [ctx.id]);
  if (pending.rows[0].n >= 20) throw new DomainError("Invite limit reached. Existing join codes expire after 24 hours.");
  await ctx.client.query("INSERT INTO dgt_invites(token_hash,workspace_id,role,expires_at) VALUES($1,$2,$3,$4)", [hash(code), ctx.id, role, expiresAt]);
  audit(ctx.doc, "Team join code created", `${role} role · expires in 24 hours`);
  res.status(201).json(AddMemberResponse.parse({ code, expiresAt }));
}));
router.post("/members/join", run("read", async (ctx, req, res) => {
  const { code } = JoinWorkspaceBody.parse(req.body);
  if (ctx.doc.leads.length || ctx.doc.campaigns.length || ctx.doc.profile.name) throw new DomainError("Join from an empty personal workspace. Export existing data first; joining never merges customer data.", 409);
  const invite = await ctx.client.query("SELECT workspace_id,role FROM dgt_invites WHERE token_hash=$1 AND expires_at>now() FOR UPDATE", [hash(code)]);
  if (!invite.rows[0]) throw new DomainError("Join code is invalid, expired or already used.", 404);
  const target = invite.rows[0];
  if (target.workspace_id === ctx.id) throw new DomainError("You already belong to this workspace.");
  await ctx.client.query("UPDATE dgt_memberships SET workspace_id=$1,role=$2,label='Team member' WHERE subject=$3 AND workspace_id=$4", [target.workspace_id, target.role, ctx.subject, ctx.id]);
  await ctx.client.query("DELETE FROM dgt_invites WHERE token_hash=$1 AND workspace_id=$2", [hash(code), target.workspace_id]);
  await ctx.client.query("DELETE FROM dgt_workspaces w WHERE w.id=$1 AND NOT EXISTS(SELECT 1 FROM dgt_memberships m WHERE m.workspace_id=w.id)", [ctx.id]);
  const targetDoc = await ctx.client.query("SELECT document FROM dgt_workspaces WHERE id=$1 FOR UPDATE", [target.workspace_id]);
  audit(targetDoc.rows[0].document, "Team member joined", `${target.role} access granted`);
  await ctx.client.query("UPDATE dgt_workspaces SET document=$1 WHERE id=$2", [JSON.stringify(targetDoc.rows[0].document), target.workspace_id]);
  res.json({ message: "Joined workspace. Refresh to load your team’s data." });
}));
router.delete("/members/:id", run("owner", async (ctx, req, res) => {
  const { id } = RemoveMemberParams.parse(req.params);
  z.string().uuid().parse(id);
  const result = await ctx.client.query("DELETE FROM dgt_memberships WHERE id=$1 AND workspace_id=$2 AND role<>'owner' RETURNING id", [id, ctx.id]);
  if (!result.rows.length) throw new DomainError("Team member not found, or owner cannot be removed.", 404);
  audit(ctx.doc, "Team access revoked", id);
  res.json({ message: "Membership revoked immediately. Their next request cannot access this workspace." });
}));
router.delete("/workspace", run("owner", async (ctx, req, res) => {
  if (DeleteWorkspaceBody.parse(req.body).confirmation !== "DELETE WORKSPACE") throw new DomainError("Type DELETE WORKSPACE to permanently delete this workspace and all its records.");
  await ctx.client.query("DELETE FROM dgt_workspaces w WHERE w.id=$1 AND EXISTS(SELECT 1 FROM dgt_memberships m WHERE m.workspace_id=w.id AND m.subject=$2 AND m.role='owner')", [ctx.id, ctx.subject]);
  res.json({ message: "Workspace and all records, memberships and invitations deleted. Your sign-in account remains with the identity provider. A later workspace visit creates an empty workspace." });
}));

export default router;
