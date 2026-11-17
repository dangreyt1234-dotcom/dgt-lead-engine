import { useEffect, useState } from "react";
import { Ban, CheckCircle2, ExternalLink, PhoneOutgoing, Trash2, XCircle } from "lucide-react";
import { useDeleteLead, useUpdateLead, type Lead, type LeadUpdateLegalBasis, type LeadUpdateStatus } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { fmtDate, useRefresh } from "@/lib/api";
import { AuditList, Field, InlineError, ScoreDial, StatusBadge } from "./bits";
import { LegalSelect } from "./lead-form";

export function LeadEditor({ lead, canEdit, onDeleted }: { lead: Lead; canEdit: boolean; onDeleted?: () => void }) {
  const [evidence, setEvidence] = useState(lead.evidence);
  const [fit, setFit] = useState(lead.serviceFit);
  const [legal, setLegal] = useState<LeadUpdateLegalBasis>(lead.legalBasis);
  const [note, setNote] = useState("");
  const update = useUpdateLead();
  const del = useDeleteLead();
  const refresh = useRefresh();
  const { toast } = useToast();

  useEffect(() => { setEvidence(lead.evidence); setFit(lead.serviceFit); setLegal(lead.legalBasis); setNote(""); update.reset(); }, [lead.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const checks: [string, boolean][] = [
    ["General inbox recorded", !!lead.email], ["Source URL", !!lead.sourceUrl], ["Industry", !!lead.industry], ["Location", !!lead.location],
    ["Evidence 20+ characters", evidence.trim().length >= 20], ["Service fit 10+ characters", fit.trim().length >= 10], ["Legal basis assessed", legal !== "not_assessed"],
  ];
  const ready = checks.every((c) => c[1]);
  const noteOk = note.trim().length >= 10;
  const dirty = evidence !== lead.evidence || fit !== lead.serviceFit || legal !== lead.legalBasis;
  const send = (status?: LeadUpdateStatus) => {
    update.mutate({ id: lead.id, data: { evidence, serviceFit: fit, legalBasis: legal, ...(status ? { status } : {}), ...(note.trim() ? { note: note.trim() } : {}) } }, {
      onSuccess: (l) => { setNote(""); refresh.workspace(); refresh.previews(); toast({ title: status ? `Marked ${status}` : "Changes saved", description: l.company }); },
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={lead.status} /><ScoreDial score={lead.score} />
        {lead.website && <a href={lead.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline dark:text-accent">Website <ExternalLink className="h-3 w-3" /></a>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {[["Inbox", lead.email || "None recorded"], ["Location", lead.location || "—"], ["Industry", lead.industry || "—"], ["Added", fmtDate(lead.createdAt)]].map(([k, v]) => (
          <div key={k}><dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{k}</dt><dd className="break-words">{v}</dd></div>
        ))}
      </dl>
      <div className="rounded-lg border border-border bg-muted/50 p-3 text-xs">
        <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Provenance</p>
        <p className="mt-1" data-testid="text-provenance">{lead.provenance}</p>
        {lead.sourceUrl && <a href={lead.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 block truncate font-mono text-primary hover:underline dark:text-accent">{lead.sourceUrl}</a>}
      </div>
      {lead.scoreReasons.length > 0 && (
        <div>
          <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Why this score</p>
          <ul className="space-y-1 text-sm">{lead.scoreReasons.map((r, i) => <li key={i} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{r}</li>)}</ul>
        </div>
      )}
      <Field label="Evidence" htmlFor={`ev-${lead.id}`}><Textarea id={`ev-${lead.id}`} rows={3} value={evidence} onChange={(e) => setEvidence(e.target.value)} disabled={!canEdit} data-testid="input-edit-evidence" /></Field>
      <Field label="Service fit" htmlFor={`fit-${lead.id}`}><Textarea id={`fit-${lead.id}`} rows={2} value={fit} onChange={(e) => setFit(e.target.value)} disabled={!canEdit} data-testid="input-edit-fit" /></Field>
      <Field label="Legal basis" htmlFor={`lb-${lead.id}`} hint="Guidance only — confirm your own basis under UK GDPR / PECR or CAN-SPAM as applicable."><LegalSelect id={`lb-${lead.id}`} value={legal} onChange={setLegal} disabled={!canEdit} /></Field>
      <Field label="Note (10+ characters, required for contacted)" htmlFor={`note-${lead.id}`} hint="Record how you reached them outside this app, e.g. 'Called reception 14 Mar, sent brochure from Outlook'."><Input id={`note-${lead.id}`} value={note} onChange={(e) => setNote(e.target.value)} disabled={!canEdit} data-testid="input-edit-note" /></Field>
      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Qualification checklist</p>
        <ul className="grid grid-cols-1 gap-1 text-xs sm:grid-cols-2">{checks.map(([t, ok]) => <li key={t} className={`flex items-center gap-1.5 ${ok ? "" : "text-muted-foreground"}`}><span className={`h-2 w-2 rounded-full ${ok ? "bg-primary dark:bg-accent" : "border border-input"}`} />{t}</li>)}</ul>
      </div>
      <InlineError error={update.error ?? del.error} />
      {canEdit && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={!dirty || update.isPending} onClick={() => send()} data-testid="button-save-lead" className="col-span-2">Save edits</Button>
          <Button disabled={update.isPending || !ready} title={!ready ? "Complete the checklist to qualify" : undefined} onClick={() => send("qualified")} data-testid="button-qualify"><CheckCircle2 className="mr-1.5 h-4 w-4" />Qualify</Button>
          <Button variant="outline" disabled={update.isPending} onClick={() => send("rejected")} data-testid="button-reject"><XCircle className="mr-1.5 h-4 w-4" />Reject</Button>
          <Button variant="outline" disabled={update.isPending || !noteOk} title={!noteOk ? "Add a 10+ character note describing the external contact" : undefined} onClick={() => send("contacted")} data-testid="button-contacted"><PhoneOutgoing className="mr-1.5 h-4 w-4" />Contacted</Button>
          <Button variant="outline" className="text-destructive" disabled={update.isPending} onClick={() => send("suppressed")} data-testid="button-suppress"><Ban className="mr-1.5 h-4 w-4" />Suppress</Button>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="ghost" className="col-span-2 text-destructive" data-testid="button-delete-lead"><Trash2 className="mr-1.5 h-4 w-4" />Delete lead</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader><AlertDialogTitle>Delete {lead.company}?</AlertDialogTitle><AlertDialogDescription>The record and its history are removed. Use Suppress instead if they should never be re-imported.</AlertDialogDescription></AlertDialogHeader>
              <AlertDialogFooter><AlertDialogCancel>Keep</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" data-testid="button-confirm-delete-lead"
                onClick={() => del.mutate({ id: lead.id }, { onSuccess: () => { refresh.workspace(); toast({ title: "Lead deleted" }); onDeleted?.(); } })}>Delete</AlertDialogAction></AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      <div><p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Record history</p><AuditList entries={lead.history} /></div>
    </div>
  );
}
