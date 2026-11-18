import { useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Rocket } from "lucide-react";
import { useRunAutopilot } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useRefresh } from "@/lib/api";
import { InlineError, Panel } from "@/components/app/bits";

export function AutopilotPanel({ canRun }: { canRun: boolean }) {
  const run = useRunAutopilot();
  const refresh = useRefresh();
  const { toast } = useToast();
  const [ok, setOk] = useState(false);
  const r = run.data;
  return (
    <Panel title="Autopilot">
      <p className="text-sm">One press finds matching companies from your loaded data, reads each company's own website for a public contact inbox, and writes a tailored email for each. <strong>Nothing is sent.</strong> You look at the results afterwards.</p>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <Checkbox checked={ok} onCheckedChange={(v) => setOk(v === true)} className="mt-0.5" data-testid="checkbox-autopilot-confirm" />
        <span>I confirm I have considered my legal basis for contacting these businesses (for example legitimate interest) and I am responsible for who I email.</span>
      </label>
      <Button className="mt-3" disabled={!canRun || !ok || run.isPending} onClick={() => run.mutate({ data: { confirmLegal: true } }, { onSuccess: (d) => { refresh.workspace(); refresh.previews(); toast({ title: "Autopilot finished", description: d.message }); } })} data-testid="button-run-autopilot">
        <Rocket className="mr-1.5 h-4 w-4" />{run.isPending ? "Working… this can take a minute or two" : "Run Autopilot"}
      </Button>
      {!canRun && <p className="mt-2 text-xs text-muted-foreground">Only editors and owners can run Autopilot.</p>}
      <InlineError error={run.error} />
      {r && (
        <div className="mt-4 space-y-3" data-testid="autopilot-result">
          <p className="text-sm font-semibold">{r.message}</p>
          <p className="text-xs text-muted-foreground">Checked {r.searched} matches. {r.alreadyHave} already in your list. {r.noEmailPublished} had no public inbox. {r.failed} could not be prepared.</p>
          {r.ready.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {r.ready.map((x) => (
                <li key={x.leadId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0"><span className="block truncate font-semibold">{x.company}</span><span className="block truncate font-mono text-xs text-muted-foreground">{x.email}</span></span>
                  {x.companyTypeUnconfirmed && <span className="inline-flex items-center gap-1 text-xs"><AlertTriangle className="h-3.5 w-3.5" />Company type unconfirmed</span>}
                </li>
              ))}
            </ul>
          )}
          {r.skipped.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-semibold">Skipped, and why</p>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {r.skipped.map((x, i) => (
                  <li key={i} className="px-3 py-2 text-sm"><span className="block font-semibold">{x.company}</span><span className="block text-xs text-muted-foreground">{x.reason}</span>{x.website && <a href={x.website} target="_blank" rel="noreferrer noopener" className="text-xs text-primary underline dark:text-accent">{x.website}</a>}</li>
                ))}
              </ul>
            </div>
          )}
          {r.ready.length > 0 && <Link href="/campaigns" className="inline-block text-sm font-semibold text-primary underline-offset-2 hover:underline dark:text-accent">Review the drafts</Link>}
        </div>
      )}
    </Panel>
  );
}
