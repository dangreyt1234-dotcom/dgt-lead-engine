import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Plus, Sparkles, X } from "lucide-react";
import { useAnalyseBusiness, useSaveProfile, useSaveTargets, type Analysis, type Profile } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { ErrorPanel, Field, InlineError, PageHeader, PageSkeleton, Panel, ReadOnlyNote } from "@/components/app/bits";
import { useRefresh, useWorkspace } from "@/lib/api";

function Chips({ label, items, onChange, disabled, quick }: { label: string; items: string[]; onChange: (v: string[]) => void; disabled?: boolean; quick?: string[] }) {
  const [v, setV] = useState("");
  const add = (x: string) => { const t = x.trim(); if (t && !items.some((i) => i.toLowerCase() === t.toLowerCase())) onChange([...items, t]); setV(""); };
  const key = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(v); } };
  const slug = label.toLowerCase();
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide">{label} <span className="font-mono text-muted-foreground">({items.length})</span></p>
      <div className="flex min-h-10 flex-wrap gap-1.5">
        {items.map((i) => (
          <span key={i} className="rise inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 py-1 pl-3 pr-1 text-sm dark:bg-accent/15">
            {i}{!disabled && <button type="button" aria-label={`Remove ${i}`} onClick={() => onChange(items.filter((x) => x !== i))} className="rounded-full p-0.5 hover:bg-primary/20" data-testid={`button-remove-${slug}-${i}`}><X className="h-3 w-3" /></button>}
          </span>
        ))}
        {!items.length && <span className="text-sm text-muted-foreground">None yet.</span>}
      </div>
      {!disabled && (
        <div className="flex gap-2">
          <Input value={v} onChange={(e) => setV(e.target.value)} onKeyDown={key} placeholder={`Add ${slug.replace(/s$/, "")} and press Enter`} data-testid={`input-add-${slug}`} />
          <Button type="button" variant="outline" size="icon" aria-label={`Add ${slug}`} onClick={() => add(v)} data-testid={`button-add-${slug}`}><Plus className="h-4 w-4" /></Button>
        </div>
      )}
      {!disabled && quick && <div className="flex flex-wrap gap-1.5">{quick.filter((q) => !items.includes(q)).map((q) => <button key={q} type="button" onClick={() => add(q)} className="rounded-full border border-dashed border-input px-2.5 py-0.5 text-xs hover:border-primary hover:bg-muted" data-testid={`button-quick-${q}`}>+ {q}</button>)}</div>}
    </div>
  );
}

export default function Business() {
  const { ws, isLoading, error, refetch, canEdit } = useWorkspace();
  const [p, setP] = useState<Profile | null>(null);
  const [a, setA] = useState<Analysis | null>(null);
  const init = useRef<string | null>(null);
  const save = useSaveProfile();
  const analyse = useAnalyseBusiness();
  const targets = useSaveTargets();
  const refresh = useRefresh();
  const { toast } = useToast();

  useEffect(() => {
    if (ws && init.current !== ws.id) { init.current = ws.id; setP(ws.profile); setA(ws.analysis); }
  }, [ws]);

  if (isLoading || (ws && !p)) return <PageSkeleton />;
  if (error || !ws || !p || !a) return <ErrorPanel error={error} onRetry={() => refetch()} />;

  const set = (k: keyof Profile) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value });
  const saveAndAnalyse = () => save.mutate({ data: p }, {
    onSuccess: (saved) => { setP(saved); refresh.workspace(); analyse.mutate(undefined, { onSuccess: (res) => { setA(res); refresh.workspace(); toast({ title: "Analysis ready", description: "Review the suggestions, edit, then confirm." }); } }); },
  });
  const confirm = () => targets.mutate({ data: { ...a, confirmed: true } }, { onSuccess: (res) => { setA(res); refresh.workspace(); toast({ title: "Targets confirmed" }); } });
  const editA = (patch: Partial<Analysis>) => setA({ ...a, ...patch, confirmed: false });
  const busy = save.isPending || analyse.isPending;

  return (
    <>
      <PageHeader eyebrow="Step 1" title="Business profile">Tell the engine what you sell and who buys it. Analysis turns this into editable targets — it does not look anyone up.</PageHeader>
      {!canEdit && <div className="mb-4"><ReadOnlyNote /></div>}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Saved profile">
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Business name" htmlFor="bp-name"><Input id="bp-name" value={p.name} onChange={set("name")} disabled={!canEdit} data-testid="input-profile-name" /></Field>
              <Field label="Website" htmlFor="bp-web"><Input id="bp-web" value={p.website} onChange={set("website")} disabled={!canEdit} data-testid="input-profile-website" /></Field>
            </div>
            <Field label="Location" htmlFor="bp-loc"><Input id="bp-loc" value={p.location} onChange={set("location")} disabled={!canEdit} placeholder="Manchester, UK" data-testid="input-profile-location" /></Field>
            <Field label="What you do" htmlFor="bp-desc"><Textarea id="bp-desc" rows={3} value={p.description} onChange={set("description")} disabled={!canEdit} data-testid="input-profile-description" /></Field>
            <Field label="Services" htmlFor="bp-svc"><Textarea id="bp-svc" rows={2} value={p.services} onChange={set("services")} disabled={!canEdit} data-testid="input-profile-services" /></Field>
            <Field label="Ideal customer" htmlFor="bp-icp" hint="Size, sector, the trigger that makes them need you."><Textarea id="bp-icp" rows={3} value={p.icp} onChange={set("icp")} disabled={!canEdit} data-testid="input-profile-icp" /></Field>
            <InlineError error={save.error ?? analyse.error} />
            {canEdit && <Button onClick={saveAndAnalyse} disabled={busy} className="w-full" data-testid="button-save-analyse"><Sparkles className="mr-2 h-4 w-4" />{save.isPending ? "Saving…" : analyse.isPending ? "Analysing…" : "Save & analyse"}</Button>}
          </div>
        </Panel>
        <Panel title="Suggested targets" aside={<span className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${a.confirmed ? "bg-primary text-primary-foreground" : "bg-accent/30"}`} data-testid="status-targets">{a.confirmed ? "Confirmed" : "Unconfirmed"}</span>}>
          {analyse.isPending ? <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-muted" />)}</div> : (
            <div className="space-y-5">
              {a.rationale && <p className="rounded-lg border-l-4 border-accent bg-muted/60 p-3 text-sm" data-testid="text-rationale">{a.rationale}</p>}
              <Chips label="Industries" items={a.industries} onChange={(v) => editA({ industries: v })} disabled={!canEdit} />
              <Chips label="Keywords" items={a.keywords} onChange={(v) => editA({ keywords: v })} disabled={!canEdit} />
              <Chips label="Exact company types (optional: when set, only these are searched, e.g. hotel, venue, coworking)" items={a.companyTypes ?? []} onChange={(v) => editA({ companyTypes: v })} disabled={!canEdit} />
              <Chips label="Never show these (e.g. cafe, pub, takeaway)" items={a.excludeTerms ?? []} onChange={(v) => editA({ excludeTerms: v })} disabled={!canEdit} />
              <Chips label="Regions" items={a.regions} onChange={(v) => editA({ regions: v })} disabled={!canEdit} quick={["United Kingdom", "England", "Scotland", "Wales", "Northern Ireland", "United States", "London", "New York", "California", "Texas"]} />
              <InlineError error={targets.error} />
              {canEdit && <Button onClick={confirm} disabled={targets.isPending || a.confirmed} variant={a.confirmed ? "outline" : "default"} className="w-full" data-testid="button-confirm-targets">{targets.isPending ? "Saving…" : a.confirmed ? "Targets confirmed" : "Confirm these targets"}</Button>}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
