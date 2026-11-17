import type { ReactNode } from "react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { errorMessage, fmtDate } from "@/lib/api";
import type { AuditEntry } from "@workspace/api-client-react";

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="rise mb-6 flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{eyebrow}</p>
        <h1 className="font-display mt-1 text-3xl font-extrabold md:text-4xl">{title}</h1>
        {children && <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

const STATUS: Record<string, string> = {
  review: "bg-accent/25 text-foreground border-accent/60",
  qualified: "bg-primary text-primary-foreground border-primary",
  rejected: "bg-muted text-muted-foreground border-border line-through",
  contacted: "bg-chart-3/15 text-chart-3 border-chart-3/40",
  suppressed: "bg-destructive/10 text-destructive border-destructive/40",
  draft: "bg-secondary text-secondary-foreground border-border",
};
export function StatusBadge({ status }: { status: string }) {
  return <span data-testid={`status-${status}`} className={cn("inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider", STATUS[status] ?? STATUS.draft)}>{status}</span>;
}

export function ScoreDial({ score }: { score: number }) {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <div className="flex items-center gap-2" title={`Fit score ${s} / 100`}>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-transform duration-500 origin-left" style={{ transform: `scaleX(${s / 100})` }} /></div>
      <span className="font-mono text-xs tabular-nums">{s}</span>
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="ledger-lines rounded-xl border border-dashed border-input bg-card/60 px-6 py-10 text-center">
      <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground">{icon}</div>
      <h3 className="font-display text-lg font-bold">{title}</h3>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorPanel({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-5 sm:flex-row sm:items-center">
      <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
      <p className="flex-1 text-sm">{errorMessage(error)}</p>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry} data-testid="button-retry"><RotateCw className="mr-1 h-3.5 w-3.5" />Retry</Button>}
    </div>
  );
}

export function InlineError({ error }: { error: unknown }) {
  if (!error) return null;
  return <p role="alert" className="text-sm text-destructive">{errorMessage(error)}</p>;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-64" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      <Skeleton className="h-64" />
    </div>
  );
}

export function Panel({ title, children, className, aside }: { title?: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <section className={cn("rounded-xl border border-card-border bg-card p-4 md:p-5", className)}>
      {title && <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-display text-base font-bold">{title}</h2>{aside}</div>}
      {children}
    </section>
  );
}

export function AuditList({ entries, limit }: { entries: AuditEntry[]; limit?: number }) {
  const list = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit ?? entries.length);
  if (!list.length) return <p className="text-sm text-muted-foreground">No activity recorded yet.</p>;
  return (
    <ol className="relative space-y-3 border-l border-border pl-4">
      {list.map((e) => (
        <li key={e.id} className="relative" data-testid={`audit-${e.id}`}>
          <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-accent ring-2 ring-card" />
          <p className="text-sm"><span className="font-mono text-[11px] uppercase tracking-wider text-primary dark:text-accent">{e.action}</span> <span className="text-foreground/90">{e.detail}</span></p>
          <p className="font-mono text-[11px] text-muted-foreground">{fmtDate(e.createdAt)}</p>
        </li>
      ))}
    </ol>
  );
}

export function ReadOnlyNote() {
  return <p className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">You have viewer access. Ask the workspace owner for editor access to make changes.</p>;
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-xs font-semibold uppercase tracking-wide text-foreground/80">{label}</label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
