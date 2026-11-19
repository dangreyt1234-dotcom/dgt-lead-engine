import { useState } from "react";
import { Link } from "wouter";
import { Send } from "lucide-react";
import { getGetSendingQueryKey, useGetSending, usePauseSending, useResumeSending, useSaveSending, useStartSending } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useRefresh } from "@/lib/api";
import { InlineError, Panel } from "@/components/app/bits";

const PLANS = [["solo", "Solo", "1,000 / month"], ["team", "Team", "5,000 / month"], ["agency", "Agency", "15,000 / month"]] as const;

export function SendingPanel({ isOwner }: { isOwner: boolean }) {
  const qc = useQueryClient();
  const q = useGetSending({ query: { refetchInterval: 15000 } });
  const start = useStartSending(); const save = useSaveSending(); const pause = usePauseSending(); const resume = useResumeSending();
  const refresh = useRefresh(); const { toast } = useToast();
  const [ok, setOk] = useState(false); const [unconfirmed, setUnconfirmed] = useState(false);
  const [daily, setDaily] = useState<string>("");
  const s = q.data;
  if (!s) return null;
  const reload = () => { qc.invalidateQueries({ queryKey: getGetSendingQueryKey() }); refresh.workspace(); refresh.previews(); };
  return (
    <Panel title="Send the emails">
      <p className="text-sm">Approves every ready draft and sends them from your own mailbox, <strong>one every minute or two</strong>, never more than your daily limit. Each email carries your name, postal address and an opt-out line, and is re-checked against your opt-out list just before it goes.</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {([["Today", `${s.sentToday} / ${s.dailyLimit}`], ["This month", `${s.sentMonth} / ${s.monthlyLimit}`], ["Waiting", String(s.queued + s.sending)], ["Sent", String(s.sent)]] as const).map(([l, v]) => (
          <div key={l} className="rounded-lg bg-muted p-2"><dd className="font-display text-sm font-bold" data-testid={`sending-${l.toLowerCase().replace(/ /g, "-")}`}>{v}</dd><dt className="font-mono text-[10px] uppercase text-muted-foreground">{l}</dt></div>
        ))}
      </dl>
      {s.missing.length > 0 && <ul className="mt-3 list-disc pl-5 text-sm">{s.missing.map(m => <li key={m}>{m}</li>)}<li><Link href="/settings" className="font-semibold text-primary underline dark:text-accent">Open Settings</Link></li></ul>}
      {isOwner && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">Plan
              <select className="mt-1 block h-9 rounded-md border border-input bg-background px-2 text-sm" value={s.plan} onChange={(e) => save.mutate({ data: { plan: e.target.value as "solo", dailyLimit: s.dailyLimit } }, { onSuccess: reload })} data-testid="select-plan">
                {PLANS.map(([v, n, l]) => <option key={v} value={v}>{n} · {l}</option>)}
              </select>
            </label>
            <label className="text-xs">Emails per day (max 500)
              <Input className="mt-1 w-28" inputMode="numeric" value={daily || String(s.dailyLimit)} onChange={(e) => setDaily(e.target.value.replace(/\D/g, ""))} data-testid="input-daily-limit" />
            </label>
            <Button type="button" variant="outline" disabled={save.isPending || !daily} onClick={() => save.mutate({ data: { plan: s.plan, dailyLimit: Math.max(1, Math.min(500, Number(daily))) } }, { onSuccess: () => { setDaily(""); reload(); toast({ title: "Daily limit saved" }); } })}>Save limit</Button>
          </div>
          <p className="text-xs text-muted-foreground">A new mailbox sends best when it starts small. Raise the daily limit gradually.</p>
          <label className="flex items-start gap-2 text-sm"><Checkbox checked={unconfirmed} onCheckedChange={(v) => setUnconfirmed(v === true)} className="mt-0.5" />
            <span>Also include companies whose type is unconfirmed (could be sole traders, who may need consent first).</span></label>
          <label className="flex items-start gap-2 text-sm"><Checkbox checked={ok} onCheckedChange={(v) => setOk(v === true)} className="mt-0.5" data-testid="checkbox-send-confirm" />
            <span>I have read the drafts on the Campaigns page and I approve sending them from my mailbox.</span></label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!ok || start.isPending || s.missing.length > 0} onClick={() => start.mutate({ data: { confirm: true, includeUnconfirmed: unconfirmed } }, { onSuccess: (r) => { setOk(false); reload(); toast({ title: "Sending started", description: r.message }); } })} data-testid="button-start-sending"><Send className="mr-1.5 h-4 w-4" />{start.isPending ? "Queuing…" : "Approve and send"}</Button>
            {s.paused ? <Button variant="outline" onClick={() => resume.mutate(undefined, { onSuccess: reload })}>Resume sending</Button> : (s.queued + s.sending > 0 && <Button variant="outline" onClick={() => pause.mutate(undefined, { onSuccess: reload })}>Pause sending</Button>)}
          </div>
          {s.paused && <p className="text-sm font-semibold">Sending is paused.</p>}
          <InlineError error={start.error ?? save.error ?? pause.error ?? resume.error} />
        </div>
      )}
      {!isOwner && <p className="mt-3 text-xs text-muted-foreground">Only the workspace owner can start sending.</p>}
    </Panel>
  );
}
