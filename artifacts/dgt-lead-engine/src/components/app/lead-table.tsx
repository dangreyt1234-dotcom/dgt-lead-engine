import type { Lead } from "@workspace/api-client-react";
import { ScoreDial, StatusBadge } from "./bits";
import { cn } from "@/lib/utils";

export function LeadTable({ leads, selectedId, onSelect }: { leads: Lead[]; selectedId?: string; onSelect: (l: Lead) => void }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-card-border bg-card">
      {leads.map((l) => (
        <li key={l.id}>
          <button type="button" onClick={() => onSelect(l)} data-testid={`row-lead-${l.id}`}
            className={cn("grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors md:grid-cols-[2fr_1.2fr_1fr_auto_auto]", selectedId === l.id ? "bg-accent/15" : "hover:bg-muted/60")}>
            <span className="min-w-0"><span className="block truncate font-semibold">{l.company}</span><span className="block truncate font-mono text-[11px] text-muted-foreground">{l.email || l.website || "no inbox"}</span></span>
            <span className="hidden truncate text-sm text-muted-foreground md:block">{l.industry || "—"}</span>
            <span className="hidden truncate text-sm text-muted-foreground md:block">{l.location || "—"}</span>
            <span className="hidden md:block"><ScoreDial score={l.score} /></span>
            <StatusBadge status={l.status} />
          </button>
        </li>
      ))}
    </ul>
  );
}
