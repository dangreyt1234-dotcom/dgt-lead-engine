import { useState, type FormEvent } from "react";
import { AlertTriangle, Mail, Trash2 } from "lucide-react";
import { getPreviewCampaignQueryKey, useApproveCampaign, useDeleteCampaign, usePreviewCampaign, useRevokeCampaignApproval, useSaveCampaign, useSuggestCampaignDraft, useRecordCampaignActivity, type Campaign } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { AuditList, EmptyState, ErrorPanel, Field, InlineError, PageHeader, PageSkeleton, Panel, ReadOnlyNote, StatusBadge } from "@/components/app/bits";
import { fmtDate, useRefresh, useWorkspace } from "@/lib/api";

function Preview({ c, canEdit, isOwner, onDeleted }: { c: Campaign; canEdit: boolean; isOwner: boolean; onDeleted: () => void }) {
  const pv = usePreviewCampaign(c.id, { query: { enabled: !!c.id, queryKey: getPreviewCampaignQueryKey(c.id) } });
  const del = useDeleteCampaign();
  const record = useRecordCampaignActivity();
  const approve = useApproveCampaign();
  const revoke = useRevokeCampaignApproval();
  const [externalNote, setExternalNote] = useState("");
  const [externalConfirmation, setExternalConfirmation] = useState("");
  const refresh = useRefresh();
  const { toast } = useToast();
  return (
    <Panel title={c.name} aside={<StatusBadge status={c.status} />}>
      {pv.isLoading ? <div className="h-48 animate-pulse rounded-lg bg-muted" /> : pv.error ? <ErrorPanel error={pv.error} onRetry={() => pv.refetch()} /> : pv.data && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-muted p-2" data-testid="preview-eligible"><p className="font-display text-2xl font-extrabold">{pv.data.eligible}</p><p className="font-mono text-[10px] uppercase text-muted-foreground">Eligible</p></div>
            <div className="rounded-lg bg-muted p-2" data-testid="preview-excluded"><p className="font-display text-2xl font-extrabold">{pv.data.excluded}</p><p className="font-mono text-[10px] uppercase text-muted-foreground">Excluded</p></div>
            <div className="rounded-lg bg-muted p-2" data-testid="preview-sending"><p className="font-display pt-1 text-sm font-bold">{pv.data.sendingEnabled ? "On" : "Off"}</p><p className="font-mono text-[10px] uppercase text-muted-foreground">Sending</p></div>
          </div>
          {pv.data.warnings.length > 0 && (
            <ul className="space-y-1.5 rounded-lg border border-accent bg-accent/10 p-3 text-sm" data-testid="list-warnings">
              {pv.data.warnings.map((w, i) => <li key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{w}</li>)}
            </ul>
          )}
          <div className="rounded-lg border border-border bg-background">
            <p className="border-b border-border px-4 py-2 text-sm"><span className="font-mono text-[10px] uppercase text-muted-foreground">Subject </span>{pv.data.subject}</p>
            <pre className="whitespace-pre-wrap px-4 py-3 font-sans text-sm leading-relaxed" data-testid="text-preview-body">{pv.data.body}</pre>
          </div>
          {isOwner && c.status !== "external_sent" && (
            <div className="rounded-lg border border-border p-3" data-testid="panel-approval">
              {pv.data.approvalCurrent ? (
                <>
                  <p className="text-sm font-semibold">Approved{pv.data.approvedAt ? ` · ${fmtDate(pv.data.approvedAt)}` : ""}</p>
                  <p className="mt-1 text-xs text-muted-foreground">You approved this exact subject and message. Any change cancels the approval. Sending is not switched on yet, so nothing has been sent.</p>
                  <Button className="mt-2" variant="outline" disabled={revoke.isPending} onClick={() => revoke.mutate({ id: c.id }, { onSuccess: () => { refresh.workspace(); refresh.previews(); toast({ title: "Approval removed" }); } })} data-testid="button-revoke-approval">Remove approval</Button>
                  <InlineError error={revoke.error} />
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold">Approve this message</p>
                  <p className="mt-1 text-xs text-muted-foreground">{pv.data.senderVerified ? "Records that you checked this exact message. It sends nothing yet." : "Connect and verify your mailbox in Settings before you can approve."}</p>
                  <Button className="mt-2" disabled={!pv.data.senderVerified || approve.isPending || pv.data.eligible === 0} onClick={() => approve.mutate({ id: c.id }, { onSuccess: () => { refresh.workspace(); refresh.previews(); toast({ title: "Message approved", description: "Nothing has been sent." }); } })} data-testid="button-approve-campaign">{approve.isPending ? "Approving…" : "Approve this message"}</Button>
                  <InlineError error={approve.error} />
                </>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">This is a draft for you to copy into your own email tool after your legal checks. DGT Lead Engine does not send messages.</p>
        </div>
      )}
      <div className="mt-5"><p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Draft history · created {fmtDate(c.createdAt)}</p><AuditList entries={c.history} /></div>
      {canEdit && c.status === "draft" && (
        <details className="mt-5 rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Record activity already completed outside DGT</summary>
          <p className="my-3 text-xs text-muted-foreground">Bookkeeping only. This does not send anything. Confirm only if you already contacted all selected recipients lawfully outside DGT. This marks them contacted and the campaign as externally sent.</p>
          <Field label="What happened outside DGT?" htmlFor={`external-${c.id}`}>
            <Textarea id={`external-${c.id}`} value={externalNote} onChange={e => setExternalNote(e.target.value)} maxLength={1000} placeholder="Describe the existing external activity" />
          </Field>
          <Field label="Type RECORD EXTERNAL ACTIVITY" htmlFor={`confirm-external-${c.id}`}>
            <Input id={`confirm-external-${c.id}`} value={externalConfirmation} onChange={e => setExternalConfirmation(e.target.value)} autoComplete="off" />
          </Field>
          <Button className="mt-3" variant="outline" disabled={record.isPending || externalNote.trim().length < 10 || externalConfirmation !== "RECORD EXTERNAL ACTIVITY"} onClick={() => record.mutate({ id: c.id, data: { note: externalNote, confirmation: "RECORD EXTERNAL ACTIVITY" } }, { onSuccess: () => { setExternalNote(""); setExternalConfirmation(""); refresh.workspace(); refresh.previews(); toast({ title: "External activity recorded", description: "DGT did not send any email." }); } })}>Record existing external activity</Button>
          <InlineError error={record.error} />
        </details>
      )}
      <InlineError error={del.error} />
      {canEdit && (
        <AlertDialog>
          <AlertDialogTrigger asChild><Button variant="ghost" className="mt-3 text-destructive" data-testid="button-delete-campaign"><Trash2 className="mr-1.5 h-4 w-4" />Delete draft</Button></AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Delete “{c.name}”?</AlertDialogTitle><AlertDialogDescription>Leads are not affected.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Keep</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" data-testid="button-confirm-delete-campaign" onClick={() => del.mutate({ id: c.id }, { onSuccess: () => { refresh.workspace(); toast({ title: "Draft deleted" }); onDeleted(); } })}>Delete</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </Panel>
  );
}

export default function Campaigns() {
  const { ws, isLoading, error, refetch, canEdit, isOwner } = useWorkspace();
  const [name, setName] = useState(""); const [subject, setSubject] = useState(""); const [body, setBody] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [selId, setSelId] = useState<string>();
  const save = useSaveCampaign();
  const suggest = useSuggestCampaignDraft();
  const [basis, setBasis] = useState<string[]>([]);
  const refresh = useRefresh();
  const { toast } = useToast();
  if (isLoading) return <PageSkeleton />;
  if (error || !ws) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  const qualified = ws.leads.filter((l) => l.status === "qualified");
  const sel = ws.campaigns.find((c) => c.id === selId);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ data: { name, subject, body, leadIds: ids } }, { onSuccess: (c) => { setName(""); setSubject(""); setBody(""); setIds([]); setSelId(c.id); refresh.workspace(); toast({ title: "Draft saved", description: "Preview shown below." }); } });
  };
  const suggestFor = () => suggest.mutate({ data: { leadId: ids[0]! } }, {
    onSuccess: (d) => { setName(d.name); setSubject(d.subject); setBody(d.body); setBasis([...d.basis, ...d.warnings]); toast({ title: "Draft suggested", description: "Read and edit it before saving. Nothing has been saved or sent." }); },
  });
  return (
    <>
      <PageHeader eyebrow="Step 4" title="Campaign drafts">Write a message for qualified leads and preview exactly who is excluded and why. No email is sent — sending is disabled.</PageHeader>
      {!canEdit && <div className="mb-4"><ReadOnlyNote /></div>}
      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Panel title="New draft">
          <form onSubmit={submit} className="space-y-4">
            <Field label="Draft name" htmlFor="c-name"><Input id="c-name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} data-testid="input-campaign-name" /></Field>
            <Field label="Subject" htmlFor="c-subj"><Input id="c-subj" required minLength={2} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={!canEdit} data-testid="input-campaign-subject" /></Field>
            <Field label="Body" htmlFor="c-body" hint="Your sender name, postal address and an opt-out line are appended in the preview from Settings."><Textarea id="c-body" required minLength={10} rows={6} value={body} onChange={(e) => setBody(e.target.value)} disabled={!canEdit} data-testid="input-campaign-body" /></Field>
            <div>
              <div className="mb-2 flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide">Qualified leads ({ids.length}/{qualified.length})</p>
                {qualified.length > 0 && canEdit && <button type="button" className="text-xs text-primary underline dark:text-accent" onClick={() => setIds(ids.length === qualified.length ? [] : qualified.map((l) => l.id))} data-testid="button-toggle-all">{ids.length === qualified.length ? "Clear" : "Select all"}</button>}</div>
              {qualified.length === 0 ? <p className="rounded-lg border border-dashed border-input p-4 text-sm text-muted-foreground">Qualify leads in the review queue first.</p> : (
                <ul className="max-h-56 divide-y divide-border overflow-auto rounded-lg border border-border">
                  {qualified.map((l) => (
                    <li key={l.id}><label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted">
                      <Checkbox checked={ids.includes(l.id)} disabled={!canEdit} onCheckedChange={(v) => setIds((p) => v ? [...p, l.id] : p.filter((x) => x !== l.id))} data-testid={`checkbox-lead-${l.id}`} />
                      <span className="flex-1 truncate">{l.company}</span><span className="font-mono text-[11px] text-muted-foreground">{l.email}</span>
                    </label></li>
                  ))}
                </ul>
              )}
            </div>
            {canEdit && (
              <div className="rounded-lg border border-dashed border-input p-3">
                <Button type="button" variant="outline" disabled={ids.length !== 1 || suggest.isPending} onClick={suggestFor} data-testid="button-suggest-draft">{suggest.isPending ? "Writing…" : "Suggest a tailored draft"}</Button>
                <p className="mt-2 text-xs text-muted-foreground">{ids.length === 1 ? "Writes an editable draft from your Business profile and this lead's reviewed notes. Free, built-in, nothing is sent." : "Tick exactly one qualified lead to write a company-specific draft."}</p>
                <InlineError error={suggest.error} />
                {basis.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground" data-testid="list-draft-basis">{basis.map((b) => <li key={b}>{b}</li>)}</ul>}
              </div>
            )}
            <InlineError error={save.error} />
            {canEdit && <Button type="submit" className="w-full" disabled={save.isPending || !ids.length} data-testid="button-save-campaign">{save.isPending ? "Saving…" : "Save draft & preview"}</Button>}
          </form>
        </Panel>
        <div className="space-y-6">
          <Panel title={`History (${ws.campaigns.length})`}>
            {ws.campaigns.length === 0 ? <EmptyState icon={<Mail className="h-5 w-5" />} title="No drafts yet">Saved drafts appear here with their preview and history.</EmptyState> : (
              <ul className="space-y-1">
                {[...ws.campaigns].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => (
                  <li key={c.id}><button type="button" onClick={() => setSelId(c.id)} data-testid={`row-campaign-${c.id}`} className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${selId === c.id ? "bg-accent/20" : "hover:bg-muted"}`}>
                    <span className="min-w-0"><span className="block truncate font-semibold">{c.name}</span><span className="font-mono text-[11px] text-muted-foreground">{c.leadIds.length} leads · {fmtDate(c.createdAt)}</span></span><StatusBadge status={c.status} />
                  </button></li>
                ))}
              </ul>
            )}
          </Panel>
          {sel && <Preview key={sel.id} c={sel} canEdit={canEdit} isOwner={isOwner} onDeleted={() => setSelId(undefined)} />}
        </div>
      </div>
    </>
  );
}
