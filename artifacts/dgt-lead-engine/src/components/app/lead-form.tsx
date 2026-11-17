import { useState, type FormEvent } from "react";
import { useCreateLead, type LeadInput, type LeadInputLegalBasis } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { LEGAL_LABEL, useRefresh } from "@/lib/api";
import { Field, InlineError } from "./bits";

const EMPTY: LeadInput = { company: "", email: "", website: "", location: "", industry: "", sourceUrl: "", serviceFit: "", evidence: "", legalBasis: "not_assessed" };

export function LegalSelect({ value, onChange, id, disabled }: { value: string; onChange: (v: LeadInputLegalBasis) => void; id?: string; disabled?: boolean }) {
  return (
    <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as LeadInputLegalBasis)} data-testid="select-legal-basis"
      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
      {Object.entries(LEGAL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export function LeadForm({ disabled }: { disabled?: boolean }) {
  const [f, setF] = useState<LeadInput>(EMPTY);
  const create = useCreateLead();
  const refresh = useRefresh();
  const { toast } = useToast();
  const set = (k: keyof LeadInput) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ data: f }, { onSuccess: (l) => { setF(EMPTY); refresh.workspace(); toast({ title: "Lead added to review", description: `${l.company} scored ${l.score}.` }); } });
  };
  return (
    <form onSubmit={submit} className="grid gap-4 md:grid-cols-2">
      <Field label="Company *" htmlFor="lf-company"><Input id="lf-company" required minLength={2} value={f.company} onChange={set("company")} disabled={disabled} data-testid="input-lead-company" /></Field>
      <Field label="General business inbox" htmlFor="lf-email" hint="Optional. Only info@ / hello@ style inboxes — never a named person."><Input id="lf-email" type="email" value={f.email} onChange={set("email")} disabled={disabled} data-testid="input-lead-email" /></Field>
      <Field label="Website" htmlFor="lf-web"><Input id="lf-web" value={f.website} onChange={set("website")} disabled={disabled} placeholder="https://" data-testid="input-lead-website" /></Field>
      <Field label="Location" htmlFor="lf-loc"><Input id="lf-loc" value={f.location} onChange={set("location")} disabled={disabled} placeholder="Bristol, UK" data-testid="input-lead-location" /></Field>
      <Field label="Industry" htmlFor="lf-ind"><Input id="lf-ind" value={f.industry} onChange={set("industry")} disabled={disabled} data-testid="input-lead-industry" /></Field>
      <Field label="Source URL" htmlFor="lf-src" hint="Where you found this. Keeps provenance auditable."><Input id="lf-src" value={f.sourceUrl} onChange={set("sourceUrl")} disabled={disabled} data-testid="input-lead-source" /></Field>
      <Field label="Why they fit your service" htmlFor="lf-fit"><Textarea id="lf-fit" rows={3} value={f.serviceFit} onChange={set("serviceFit")} disabled={disabled} data-testid="input-lead-fit" /></Field>
      <Field label="Evidence you observed" htmlFor="lf-ev"><Textarea id="lf-ev" rows={3} value={f.evidence} onChange={set("evidence")} disabled={disabled} data-testid="input-lead-evidence" /></Field>
      <Field label="Legal basis" htmlFor="lf-legal"><LegalSelect id="lf-legal" value={f.legalBasis} onChange={(v) => setF((p) => ({ ...p, legalBasis: v }))} disabled={disabled} /></Field>
      <div className="flex flex-col justify-end gap-2">
        <InlineError error={create.error} />
        <Button type="submit" disabled={disabled || create.isPending} data-testid="button-add-lead">{create.isPending ? "Saving…" : "Add to review queue"}</Button>
      </div>
    </form>
  );
}
