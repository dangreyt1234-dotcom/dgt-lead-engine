import { useState, type ChangeEvent } from "react";
import { FileUp, ScanSearch, ShieldCheck } from "lucide-react";
import { useImportLeads, type ImportResult } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { CSV_HEADERS, useRefresh } from "@/lib/api";
import { InlineError } from "./bits";

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2" data-testid={`import-stat-${label.toLowerCase().replaceAll(" ", "-")}`}>
      <p className={`font-display text-2xl font-extrabold tabular-nums ${tone ?? ""}`}>{value}</p>
      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{label}</p>
    </div>
  );
}

export function ImportReport({ r }: { r: ImportResult }) {
  return (
    <div className="space-y-3" data-testid="import-report">
      <div className={`rounded-lg px-3 py-2 text-sm ${r.dryRun ? "bg-accent/20" : "bg-primary text-primary-foreground"}`}>
        <span className="font-mono text-[10px] uppercase tracking-wider">{r.dryRun ? "Dry run — nothing saved" : "Imported"}</span>
        <p>{r.message}</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Stat label="Rows read" value={r.total} />
        <Stat label="Accepted" value={r.accepted} tone="text-primary dark:text-accent" />
        <Stat label="Duplicates" value={r.duplicates} />
        <Stat label="Suppressed" value={r.suppressed} />
        <Stat label="Errors" value={r.errors.length} tone={r.errors.length ? "text-destructive" : ""} />
      </div>
      {r.errors.length > 0 && (
        <ul className="max-h-36 space-y-1 overflow-auto rounded-lg border border-destructive/30 bg-destructive/5 p-3 font-mono text-xs text-destructive">
          {r.errors.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}
      {r.preview.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-muted font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              <tr><th className="p-2">Company</th><th className="p-2">Email</th><th className="p-2">Location</th><th className="p-2">Industry</th><th className="p-2">Source</th></tr>
            </thead>
            <tbody>
              {r.preview.map((l, i) => (
                <tr key={i} className="border-t border-border"><td className="p-2 font-medium">{l.company}</td><td className="p-2 font-mono">{l.email || "—"}</td><td className="p-2">{l.location}</td><td className="p-2">{l.industry}</td><td className="max-w-[200px] truncate p-2 text-muted-foreground">{l.sourceUrl}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function CsvImport({ legacy, disabled }: { legacy: boolean; disabled?: boolean }) {
  const [csv, setCsv] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState<ImportResult | null>(null);
  const imp = useImportLeads();
  const refresh = useRefresh();
  const { toast } = useToast();

  const changeCsv = (v: string) => { setCsv(v); setResult(null); setConfirm(""); setDone(null); imp.reset(); };
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) changeCsv(await f.text());
    e.target.value = "";
  };
  const dryRun = () => imp.mutate({ data: { csv, dryRun: true, legacy } }, { onSuccess: (r) => setResult(r) });
  const commit = () => imp.mutate({ data: { csv, dryRun: false, legacy, confirmation: "IMPORT" } }, {
    onSuccess: (r) => { setDone(r); setResult(null); setConfirm(""); setCsv(""); refresh.workspace(); toast({ title: "Import complete", description: r.message }); },
  });

  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap gap-2 font-mono text-[10px] uppercase tracking-wider">
        {["Paste or upload", "Dry run", "Type IMPORT", "Import"].map((s, i) => {
          const step = done ? 4 : result ? (confirm === "IMPORT" ? 3 : 2) : csv ? 1 : 0;
          return <li key={s} className={`rounded-full border px-2.5 py-1 transition-colors ${i < step ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}>{i + 1}. {s}</li>;
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-input bg-card px-3 py-2 text-sm hover:bg-muted ${disabled ? "pointer-events-none opacity-50" : ""}`}>
          <FileUp className="h-4 w-4" /> Choose .csv file
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} disabled={disabled || imp.isPending} data-testid="input-csv-file" />
        </label>
        <Button variant="ghost" size="sm" type="button" disabled={disabled || imp.isPending} onClick={() => changeCsv(CSV_HEADERS + "\n")} data-testid="button-csv-template">Insert header row</Button>
      </div>
      <Textarea value={csv} onChange={(e) => changeCsv(e.target.value)} disabled={disabled || imp.isPending} maxLength={1000000} rows={8} spellCheck={false}
        placeholder={`${CSV_HEADERS}\nNorthwind Joinery,hello@northwind.example,https://northwind.example,Leeds UK,Joinery,https://northwind.example/about,Needs quoting workflow,Hiring estimator per careers page,legitimate_interest_review`}
        className="font-mono text-xs" data-testid="input-csv" />
      <p className="text-xs text-muted-foreground">Exact headers required: <code className="font-mono">{CSV_HEADERS}</code>. Leave email blank unless it is a general business inbox (info@, hello@). Editing the text clears any earlier preview.</p>
      <Button onClick={dryRun} disabled={disabled || !csv.trim() || imp.isPending} variant="outline" data-testid="button-dry-run"><ScanSearch className="mr-2 h-4 w-4" />{imp.isPending && !result ? "Checking…" : "Run dry run"}</Button>
      <InlineError error={imp.error} />
      {result && (
        <div className="space-y-4 rounded-xl border border-accent/60 bg-accent/5 p-4">
          <ImportReport r={result} />
          {result.accepted > 0 && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1">
                <label htmlFor={`confirm-${legacy}`} className="text-xs font-semibold">Type <span className="font-mono">IMPORT</span> to add {result.accepted} {legacy ? "legacy " : ""}lead{result.accepted === 1 ? "" : "s"} to the review queue</label>
                <Input id={`confirm-${legacy}`} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="font-mono" autoComplete="off" data-testid="input-import-confirm" />
              </div>
              <Button onClick={commit} disabled={confirm !== "IMPORT" || imp.isPending} data-testid="button-confirm-import"><ShieldCheck className="mr-2 h-4 w-4" />{imp.isPending ? "Importing…" : "Confirm import"}</Button>
            </div>
          )}
        </div>
      )}
      {done && <ImportReport r={done} />}
    </div>
  );
}
