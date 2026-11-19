import { Link } from "wouter";
import { ArrowUpRight, Check } from "lucide-react";
import { AuditList, ErrorPanel, PageHeader, PageSkeleton, Panel } from "@/components/app/bits";
import { useWorkspace } from "@/lib/api";
import { SendingPanel } from "@/components/app/sending-panel";
import { AutopilotPanel } from "@/components/app/autopilot-panel";

export default function Dashboard() {
  const { ws, isLoading, error, refetch } = useWorkspace();
  if (isLoading) return <PageSkeleton />;
  if (error || !ws) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  const s = ws.summary;
  const stats = [["Sourced", s.sourced, "/leads"], ["In review", s.review, "/review"], ["Qualified", s.qualified, "/review"], ["Contacted", s.contacted, "/leads"], ["Suppressed", s.suppressed, "/settings"], ["Drafts", s.campaigns, "/campaigns"]] as const;
  const steps = [
    { done: !!ws.profile.name, t: "Save your business profile", href: "/business" },
    { done: ws.analysis.confirmed, t: "Analyse and confirm target industries & regions", href: "/business" },
    { done: s.sourced > 0, t: "Add or import your first researched leads", href: "/leads" },
    { done: s.qualified > 0, t: "Qualify a lead with evidence", href: "/review" },
    { done: s.campaigns > 0, t: "Draft a campaign from qualified leads", href: "/campaigns" },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  return (
    <>
      <PageHeader eyebrow={ws.name} title={ws.profile.name ? `${ws.profile.name}, at a glance` : "Your workspace"}>Counts below are your real records. Nothing here is estimated.</PageHeader>
      <div className="mb-6 space-y-6"><AutopilotPanel canRun={ws.role !== "viewer"} /><SendingPanel isOwner={ws.role === "owner"} /></div>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-6">
        {stats.map(([l, v, h], i) => (
          <Link key={l} href={h} className="rise group bg-card p-4 transition-colors hover:bg-muted" style={{ animationDelay: `${i * 40}ms` }} data-testid={`stat-${l.toLowerCase().replace(/ /g, "-")}`}>
            <p className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{l}<ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" /></p>
            <p className="font-display mt-2 text-4xl font-extrabold tabular-nums">{v}</p>
          </Link>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <Panel title="Getting started" aside={<span className="font-mono text-xs text-muted-foreground">{doneCount}/{steps.length}</span>}>
          <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full origin-left bg-accent transition-transform duration-700" style={{ transform: `scaleX(${doneCount / steps.length})` }} /></div>
          <ol className="space-y-1">
            {steps.map((st, i) => (
              <li key={st.t}>
                <Link href={st.href} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted" data-testid={`link-step-${i}`}>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border font-mono text-[11px] ${st.done ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>{st.done ? <Check className="h-3.5 w-3.5" /> : i + 1}</span>
                  <span className={st.done ? "text-muted-foreground line-through" : "font-medium"}>{st.t}</span>
                </Link>
              </li>
            ))}
          </ol>
          {ws.role === "viewer" && <p className="mt-3 text-xs text-muted-foreground">You are a viewer in this workspace.</p>}
        </Panel>
        <Panel title="Recent activity"><AuditList entries={ws.audit} limit={8} /></Panel>
      </div>
    </>
  );
}
