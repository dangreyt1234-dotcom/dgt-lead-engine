import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { Copy, Download, KeyRound, Lock, Trash2, UserMinus } from "lucide-react";
import { useAddMember, useAddSuppression, useApplyRetention, useDeleteWorkspace, useJoinWorkspace, useRemoveMember, useSaveSettings, type InviteResult, type Settings as S } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { AuditList, ErrorPanel, Field, InlineError, PageHeader, PageSkeleton, Panel } from "@/components/app/bits";
import { fmtDate, useRefresh, useWorkspace } from "@/lib/api";
import { MailboxPanel } from "@/components/app/mailbox-panel";

const apiBase = import.meta.env.BASE_URL.replace(/\/$/, "");
const OwnerOnly = () => <p className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3 w-3" />Only the workspace owner can change this.</p>;

function Typed({ phrase, label, onConfirm, pending, testid }: { phrase: string; label: string; onConfirm: () => void; pending: boolean; testid: string }) {
  const [v, setV] = useState("");
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={`Type ${phrase}`} className="font-mono" aria-label={`Type ${phrase} to confirm`} data-testid={`input-${testid}`} />
      <Button variant="destructive" disabled={v !== phrase || pending} onClick={onConfirm} data-testid={`button-${testid}`}><Trash2 className="mr-1.5 h-4 w-4" />{pending ? "Working…" : label}</Button>
    </div>
  );
}

export default function Settings() {
  const { ws, isLoading, error, refetch, isOwner } = useWorkspace();
  const [s, setS] = useState<S | null>(null);
  const init = useRef<string | null>(null);
  const [supEmail, setSupEmail] = useState(""); const [supReason, setSupReason] = useState("");
  const [invite, setInvite] = useState<InviteResult | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const save = useSaveSettings(); const sup = useAddSuppression(); const ret = useApplyRetention();
  const add = useAddMember(); const join = useJoinWorkspace(); const rm = useRemoveMember(); const delWs = useDeleteWorkspace();
  const refresh = useRefresh(); const { toast } = useToast(); const [, nav] = useLocation();
  useEffect(() => { if (ws && init.current !== ws.id) { init.current = ws.id; setS(ws.settings); } }, [ws]);
  if (isLoading || (ws && !s)) return <PageSkeleton />;
  if (error || !ws || !s) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  const both = () => { refresh.workspace(); refresh.previews(); };

  const saveSettings = (e: FormEvent) => { e.preventDefault(); save.mutate({ data: { ...s, retentionDays: Number(s.retentionDays) } }, { onSuccess: (r) => { setS(r); both(); toast({ title: "Settings saved" }); } }); };
  const addSup = (e: FormEvent) => { e.preventDefault(); sup.mutate({ data: { email: supEmail, reason: supReason } }, { onSuccess: () => { setSupEmail(""); setSupReason(""); both(); toast({ title: "Address suppressed" }); } }); };

  return (
    <>
      <PageHeader eyebrow={ws.name} title="Settings & privacy">Sender details, suppression, retention, team access and your data. Guidance here is not legal certification.</PageHeader>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Sender & privacy details">
          {!isOwner && <OwnerOnly />}
          <form onSubmit={saveSettings} className="space-y-4">
            <Field label="Sender name" htmlFor="s-sender"><Input id="s-sender" value={s.senderName} onChange={(e) => setS({ ...s, senderName: e.target.value })} disabled={!isOwner} data-testid="input-sender-name" /></Field>
            <Field label="Postal address" htmlFor="s-addr" hint="Shown in every campaign preview footer."><Textarea id="s-addr" rows={2} value={s.postalAddress} onChange={(e) => setS({ ...s, postalAddress: e.target.value })} disabled={!isOwner} data-testid="input-postal-address" /></Field>
            <Field label="Privacy notice URL" htmlFor="s-priv"><Input id="s-priv" value={s.privacyUrl} onChange={(e) => setS({ ...s, privacyUrl: e.target.value })} disabled={!isOwner} data-testid="input-privacy-url" /></Field>
            <Field label="Retention (days, 7–1095)" htmlFor="s-ret" hint="Saving a shorter period permanently removes older leads, drafts and audit entries on the next workspace refresh. Export first. Opt-out hashes remain."><Input id="s-ret" type="number" min={7} max={1095} value={s.retentionDays} onChange={(e) => setS({ ...s, retentionDays: Number(e.target.value) })} disabled={!isOwner} data-testid="input-retention-days" /></Field>
            <Field label="Legal notes" htmlFor="s-notes"><Textarea id="s-notes" rows={3} value={s.legalNotes} onChange={(e) => setS({ ...s, legalNotes: e.target.value })} disabled={!isOwner} data-testid="input-legal-notes" /></Field>
            <InlineError error={save.error} />
            {isOwner && <Button type="submit" disabled={save.isPending} data-testid="button-save-settings">{save.isPending ? "Saving…" : "Save settings"}</Button>}
          </form>
        </Panel>

        {isOwner && <MailboxPanel />}

        <Panel title={`Suppression list (${ws.suppressions.length})`}>
          {!isOwner && <OwnerOnly />}
          {isOwner && (
            <form onSubmit={addSup} className="mb-4 space-y-2">
              <Input type="email" required placeholder="address@company.example" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} data-testid="input-suppress-email" />
              <div className="flex gap-2"><Input required minLength={3} placeholder="Reason, e.g. asked not to be contacted" value={supReason} onChange={(e) => setSupReason(e.target.value)} data-testid="input-suppress-reason" /><Button type="submit" disabled={sup.isPending} data-testid="button-add-suppression">Suppress</Button></div>
              <InlineError error={sup.error} />
            </form>
          )}
          {ws.suppressions.length === 0 ? <p className="text-sm text-muted-foreground">No suppressed addresses. Suppressed addresses are excluded from imports and drafts.</p> : (
            <ul className="max-h-64 divide-y divide-border overflow-auto rounded-lg border border-border text-sm">
              {ws.suppressions.map((x) => <li key={x.id} className="px-3 py-2"><p className="font-mono text-xs">{x.email}</p><p className="text-xs text-muted-foreground">{x.reason} · {fmtDate(x.createdAt)}</p></li>)}
            </ul>
          )}
        </Panel>

        <Panel title="Team & roles">
          <ul className="mb-4 divide-y divide-border rounded-lg border border-border">
            {ws.members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid={`row-member-${m.id}`}>
                <span className="flex-1 truncate">{m.label}</span><span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{m.role}</span>
                {isOwner && m.role !== "owner" && <Button variant="ghost" size="icon" aria-label={`Remove ${m.label}`} disabled={rm.isPending} onClick={() => rm.mutate({ id: m.id }, { onSuccess: () => { refresh.workspace(); toast({ title: "Member removed" }); } })} data-testid={`button-remove-member-${m.id}`}><UserMinus className="h-4 w-4" /></Button>}
              </li>
            ))}
          </ul>
          <InlineError error={rm.error} />
          {isOwner ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">Create a one-time join code and share it privately.</p>
              <div className="flex gap-2">
                {(["editor", "viewer"] as const).map((r) => <Button key={r} variant="outline" disabled={add.isPending} onClick={() => add.mutate({ data: { role: r } }, { onSuccess: (res) => { setInvite(res); refresh.workspace(); } })} data-testid={`button-invite-${r}`}><KeyRound className="mr-1.5 h-4 w-4" />{r} code</Button>)}
              </div>
              <InlineError error={add.error} />
              {invite && (
                <div className="rise rounded-lg border border-accent bg-accent/10 p-3">
                  <div className="flex items-center gap-2"><code className="flex-1 break-all font-mono text-xs" data-testid="text-invite-code">{invite.code}</code>
                    <Button size="icon" variant="ghost" aria-label="Copy code" onClick={() => { navigator.clipboard?.writeText(invite.code); toast({ title: "Code copied" }); }} data-testid="button-copy-code"><Copy className="h-4 w-4" /></Button></div>
                  <p className="mt-1 text-xs text-muted-foreground">Single use. Expires {fmtDate(invite.expiresAt)}.</p>
                </div>
              )}
            </div>
          ) : <OwnerOnly />}
          <div className="mt-5 border-t border-border pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide">Join another workspace</p>
            <p className="mb-2 text-xs text-muted-foreground">Only possible from an empty personal workspace (no profile name, leads or drafts).</p>
            <div className="flex gap-2"><Input value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="Paste join code" className="font-mono" data-testid="input-join-code" />
              <Button disabled={joinCode.trim().length < 20 || join.isPending} onClick={() => join.mutate({ data: { code: joinCode.trim() } }, { onSuccess: () => { setJoinCode(""); refresh.workspace(); toast({ title: "Joined workspace" }); nav("/dashboard"); } })} data-testid="button-join">Join</Button></div>
            <InlineError error={join.error} />
          </div>
        </Panel>

        <Panel title="Plan & billing" aside={<span className="rounded-full bg-accent/30 px-2 py-0.5 font-mono text-[10px] uppercase">Mock</span>}>
          <div className="rounded-lg border border-dashed border-input p-4">
            <p className="font-display text-xl font-bold">Early access</p>
            <p className="text-sm text-muted-foreground">No charges. Billing is {ws.billingEnabled ? "enabled" : "not enabled"} for this workspace.</p>
          </div>
          <ul className="mt-3 space-y-1 text-sm">{[["Solo", "£19 / mo · 1,000 emails"], ["Team", "£49 / mo · 5,000 emails"], ["Agency", "Custom · 15,000 emails"]].map(([n, p]) => <li key={n} className="flex justify-between border-b border-dashed border-border py-1.5"><span>{n}</span><span className="font-mono text-muted-foreground">{p} · planned</span></li>)}</ul>
          <Button className="mt-3 w-full" variant="outline" disabled data-testid="button-upgrade">Upgrade unavailable — illustrative, not billable</Button>
        </Panel>

        <Panel title="Your data">
          <p className="mb-3 text-sm text-muted-foreground">Owners can take everything with them. Exports include leads with evidence, provenance and history.</p>
          <div className="flex flex-wrap gap-2">
            <a href={`${apiBase}/api/export?format=csv`} download className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted" data-testid="link-settings-export-csv"><Download className="h-4 w-4" />Export CSV</a>
            <a href={`${apiBase}/api/export?format=json`} download className="inline-flex items-center gap-1.5 rounded-md border border-input px-3 py-2 text-sm hover:bg-muted" data-testid="link-settings-export-json"><Download className="h-4 w-4" />Export JSON</a>
          </div>
          <div className="mt-5 border-t border-border pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide">Apply retention now</p>
            <p className="mb-2 text-xs text-muted-foreground">Deletes records older than {ws.settings.retentionDays} days.</p>
            {isOwner ? <><Typed phrase="DELETE EXPIRED" label="Apply" testid="apply-retention" pending={ret.isPending} onConfirm={() => ret.mutate({ data: { confirmation: "DELETE EXPIRED" } }, { onSuccess: (r) => { both(); toast({ title: "Retention applied", description: r.message }); } })} /><InlineError error={ret.error} /></> : <OwnerOnly />}
          </div>
        </Panel>

        <Panel title="Audit history" className="lg:col-span-2"><div className="max-h-96 overflow-auto"><AuditList entries={ws.audit} /></div></Panel>

        <section className="rounded-xl border-2 border-destructive/50 bg-destructive/5 p-5 lg:col-span-2">
          <h2 className="font-display text-lg font-bold text-destructive">Delete workspace</h2>
          <p className="mb-3 text-sm">Permanently removes all leads, drafts, suppressions, members and audit history. Export first if you need a copy. Your sign-in account remains with the identity provider. Returning creates an empty workspace.</p>
          {isOwner ? <><Typed phrase="DELETE WORKSPACE" label="Delete everything" testid="delete-workspace" pending={delWs.isPending} onConfirm={() => delWs.mutate({ data: { confirmation: "DELETE WORKSPACE" } }, { onSuccess: () => { init.current = null; refresh.workspace(); toast({ title: "Workspace deleted" }); nav("/dashboard"); } })} /><InlineError error={delWs.error} /></> : <OwnerOnly />}
        </section>
      </div>
    </>
  );
}
