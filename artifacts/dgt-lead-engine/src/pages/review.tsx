import { useMemo, useState } from "react";
import { ClipboardCheck } from "lucide-react";
import { EmptyState, ErrorPanel, PageHeader, PageSkeleton, Panel, ReadOnlyNote } from "@/components/app/bits";
import { LeadTable } from "@/components/app/lead-table";
import { LeadEditor } from "@/components/app/lead-editor";
import { useWorkspace } from "@/lib/api";
import { LeadSheet } from "./leads";
import { useIsMobile } from "@/hooks/use-mobile";

export default function Review() {
  const { ws, isLoading, error, refetch, canEdit } = useWorkspace();
  const [view, setView] = useState<"review" | "qualified">("review");
  const [selId, setSelId] = useState<string>();
  const mobile = useIsMobile();
  const leads = ws?.leads;
  const queue = useMemo(() => (leads ?? []).filter((l) => l.status === view).sort((a, b) => b.score - a.score), [leads, view]);
  if (isLoading) return <PageSkeleton />;
  if (error || !ws) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  const sel = queue.find((l) => l.id === selId) ?? (mobile ? undefined : queue[0]);

  return (
    <>
      <PageHeader eyebrow="Step 3" title="Review queue">Check the evidence, set a legal basis, then decide. Contacted requires a note about how you reached them outside this app.</PageHeader>
      {!canEdit && <div className="mb-4"><ReadOnlyNote /></div>}
      <div className="mb-4 inline-flex rounded-lg border border-input bg-card p-1">
        {(["review", "qualified"] as const).map((v) => <button key={v} type="button" onClick={() => { setView(v); setSelId(undefined); }} data-testid={`toggle-${v}`} className={`rounded-md px-3 py-1.5 text-sm capitalize transition-colors ${view === v ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>{v === "review" ? `Needs review (${ws.summary.review})` : `Qualified (${ws.summary.qualified})`}</button>)}
      </div>
      {queue.length === 0 ? (
        <EmptyState icon={<ClipboardCheck className="h-5 w-5" />} title={view === "review" ? "Queue is clear" : "Nothing qualified yet"}>
          {view === "review" ? "New and imported leads land here. Add some from Find leads." : "Qualify leads from the review queue to use them in campaign drafts."}
        </EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
          <LeadTable leads={queue} selectedId={sel?.id} onSelect={(l) => setSelId(l.id)} />
          {!mobile && sel && <Panel title={sel.company} className="self-start lg:sticky lg:top-6"><LeadEditor lead={sel} canEdit={canEdit} onDeleted={() => setSelId(undefined)} /></Panel>}
        </div>
      )}
      {mobile && <LeadSheet lead={sel} canEdit={canEdit} onClose={() => setSelId(undefined)} />}
    </>
  );
}
