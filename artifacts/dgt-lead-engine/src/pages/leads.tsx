import { useMemo, useState } from "react";
import { Database, Download, Search } from "lucide-react";
import type { Lead } from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, ErrorPanel, PageHeader, PageSkeleton, Panel, ReadOnlyNote } from "@/components/app/bits";
import { LeadForm } from "@/components/app/lead-form";
import { CsvImport } from "@/components/app/csv-import";
import { LeadTable } from "@/components/app/lead-table";
import { LeadEditor } from "@/components/app/lead-editor";
import { SourceDiscovery } from "@/components/app/source-discovery";
import { useWorkspace } from "@/lib/api";

const apiBase = import.meta.env.BASE_URL.replace(/\/$/, "");
const STATUSES = ["all", "review", "qualified", "contacted", "rejected", "suppressed"];

export function LeadSheet({ lead, canEdit, onClose }: { lead: Lead | undefined; canEdit: boolean; onClose: () => void }) {
  return (
    <Sheet open={!!lead} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {lead && (<>
          <SheetHeader className="mb-4 text-left"><SheetTitle className="font-display text-2xl">{lead.company}</SheetTitle><SheetDescription>Evidence, provenance and history for this record.</SheetDescription></SheetHeader>
          <LeadEditor lead={lead} canEdit={canEdit} onDeleted={onClose} />
        </>)}
      </SheetContent>
    </Sheet>
  );
}

export default function Leads() {
  const { ws, isLoading, error, refetch, canEdit } = useWorkspace();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [selId, setSelId] = useState<string>();
  const [tab, setTab] = useState("browse");
  const leads = ws?.leads;
  const filtered = useMemo(() => (leads ?? []).filter((l) => (status === "all" || l.status === status) &&
    [l.company, l.email, l.industry, l.location, l.website].join(" ").toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.score - a.score), [leads, q, status]);
  if (isLoading) return <PageSkeleton />;
  if (error || !ws) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  const sel = ws.leads.find((l) => l.id === selId);

  return (
    <>
      <PageHeader eyebrow="Step 2" title="Find leads" actions={<>
        <a href={`${apiBase}/api/export?format=csv`} download className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-2 text-sm hover:bg-muted" data-testid="link-export-csv"><Download className="h-4 w-4" />CSV</a>
        <a href={`${apiBase}/api/export?format=json`} download className="inline-flex items-center gap-1.5 rounded-md border border-input bg-card px-3 py-2 text-sm hover:bg-muted" data-testid="link-export-json"><Download className="h-4 w-4" />JSON</a>
      </>}>Search owner-loaded free public data, add a company you researched, or import a CSV. Saved records keep their sources and start in your review queue.</PageHeader>
      {!canEdit && <div className="mb-4"><ReadOnlyNote /></div>}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 flex w-full max-w-full justify-start overflow-x-auto">
          <TabsTrigger className="shrink-0" value="browse" data-testid="tab-browse">All leads ({ws.leads.length})</TabsTrigger>
          <TabsTrigger className="shrink-0" value="discover" data-testid="tab-discover">Free-source search</TabsTrigger>
          <TabsTrigger className="shrink-0" value="add" data-testid="tab-add">Add manually</TabsTrigger>
          <TabsTrigger className="shrink-0" value="import" data-testid="tab-import">Import CSV</TabsTrigger>
        </TabsList>
        <TabsContent value="browse">
          {ws.leads.length === 0 ? (
            <EmptyState icon={<Database className="h-5 w-5" />} title="No leads yet" action={canEdit ? <button className="rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={() => setTab("add")} data-testid="button-empty-add">Add your first lead</button> : undefined}>
              New workspaces are empty on purpose. Add a company you found, or import a CSV after a dry run.
            </EmptyState>
          ) : (<>
            <div className="mb-3 flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search company, inbox, industry, place" className="pl-9" data-testid="input-search-leads" /></div>
              <div className="flex gap-1 overflow-x-auto">
                {STATUSES.map((s) => <button key={s} type="button" onClick={() => setStatus(s)} data-testid={`filter-${s}`} className={`shrink-0 rounded-full border px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider transition-colors ${status === s ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-muted"}`}>{s}</button>)}
              </div>
            </div>
            {filtered.length ? <LeadTable leads={filtered} selectedId={selId} onSelect={(l) => setSelId(l.id)} /> : <p className="rounded-xl border border-dashed border-input p-8 text-center text-sm text-muted-foreground">No leads match these filters.</p>}
          </>)}
        </TabsContent>
        <TabsContent value="discover"><SourceDiscovery workspace={ws} canEdit={canEdit} /></TabsContent>
        <TabsContent value="add"><Panel title="Manual lead entry"><LeadForm disabled={!canEdit} /></Panel></TabsContent>
        <TabsContent value="import"><Panel title="CSV import"><CsvImport legacy={false} disabled={!canEdit} /></Panel></TabsContent>
      </Tabs>
      <LeadSheet lead={sel} canEdit={canEdit} onClose={() => setSelId(undefined)} />
    </>
  );
}
