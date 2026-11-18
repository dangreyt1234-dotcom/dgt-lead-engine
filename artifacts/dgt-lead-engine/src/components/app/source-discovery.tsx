import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight, Check, Database, Globe2, MapPin, Search, ShieldCheck,
} from "lucide-react";
import {
  useGetSourceStatuses, useImportSourceLead, useSearchPublicSources,
  type SourceSearchResponse,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Panel, InlineError } from "@/components/app/bits";
import { useRefresh } from "@/lib/api";
import type { WorkspaceState } from "@workspace/api-client-react";

const COMPANY_SOURCES = [
  { key: "osm", label: "OpenStreetMap" },
  { key: "companies_house", label: "Companies House" },
  { key: "usaspending", label: "USASpending.gov" },
] as const;

type SourceKey = (typeof COMPANY_SOURCES)[number]["key"];

function formatCount(value: number | null) {
  return value === null ? "Not reported" : new Intl.NumberFormat().format(value);
}

function sourceName(key: string) {
  return COMPANY_SOURCES.find((source) => source.key === key)?.label ?? key;
}

export function SourceDiscovery({ workspace, canEdit }: { workspace: WorkspaceState; canEdit: boolean }) {
  const statusesQuery = useGetSourceStatuses({ query: { staleTime: 60_000, refetchInterval: 60_000 } });
  const searchMutation = useSearchPublicSources();
  const importMutation = useImportSourceLead();
  const refresh = useRefresh();
  const [region, setRegion] = useState(workspace.analysis.regions[0] ?? "");
  const [industry, setIndustry] = useState(workspace.analysis.industries[0] ?? "");
  const [includeWeak, setIncludeWeak] = useState(false);
  const [selectedSources, setSelectedSources] = useState<SourceKey[]>([]);
  const [result, setResult] = useState<SourceSearchResponse>();
  const [added, setAdded] = useState<string[]>([]);
  const statuses = result?.sourceStatuses ?? statusesQuery.data?.sources ?? [];
  const companyStatuses = useMemo(
    () => statuses.filter((source) => source.kind === "company"),
    [statuses],
  );
  const activeSources = companyStatuses.filter((source) => source.enabled);
  const regionKey = workspace.analysis.regions.join("\u0000");
  const industryKey = workspace.analysis.industries.join("\u0000");

  useEffect(() => {
    setRegion(workspace.analysis.regions[0] ?? "");
    setIndustry(workspace.analysis.industries[0] ?? "");
  // Refresh only when the confirmed target values change, not on each workspace refetch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionKey, industryKey]);

  useEffect(() => {
    setSelectedSources(activeSources.map((source) => source.sourceKey).filter((key): key is SourceKey =>
      COMPANY_SOURCES.some((source) => source.key === key),
    ));
  // Defaults are applied when the source catalog first loads, not after each search.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusesQuery.data?.sources]);

  const search = () => {
    if (!region || !selectedSources.length) return;
    setAdded([]);
    searchMutation.mutate({
      data: {
        region,
        ...(industry ? { industry } : {}),
        sources: selectedSources,
        limit: 50,
        includeWeak,
      },
    }, { onSuccess: setResult });
  };

  const toggleSource = (source: SourceKey) => {
    setSelectedSources((current) => current.includes(source)
      ? current.filter((item) => item !== source)
      : [...current, source]);
  };

  const onImport = (candidate: SourceSearchResponse["results"][number]) => {
    const recordIds = candidate.sources.map((citation) => citation.recordId).slice(0, 3);
    importMutation.mutate({ data: { recordIds } }, {
      onSuccess: async () => {
        setAdded((current) => [...current, candidate.id]);
        await refresh.workspace();
      },
    });
  };

  return (
    <div className="space-y-4">
      <Panel title="Free public-source discovery" aside={<span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2 py-1 text-[11px] font-medium text-primary"><ShieldCheck className="h-3.5 w-3.5" />No paid lead provider</span>}>
        <p className="mb-4 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Search owner-imported public datasets using your confirmed industries and regions. Results keep source links, snapshot dates and fit reasons. No emails are sent, no websites are crawled, and no contacts are invented.
        </p>
        {!workspace.analysis.confirmed && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
            Confirm your industries and regions on the Business page before searching.
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-foreground/80" htmlFor="source-region">Confirmed region</label>
            <select id="source-region" value={region} onChange={(event) => setRegion(event.target.value)} disabled={!workspace.analysis.regions.length} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              {workspace.analysis.regions.map((item) => <option key={item} value={item}>{item}</option>)}
              {!workspace.analysis.regions.length && <option value="">No confirmed regions</option>}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-foreground/80" htmlFor="source-industry">Confirmed industry</label>
            <select id="source-industry" value={industry} onChange={(event) => setIndustry(event.target.value)} disabled={!workspace.analysis.industries.length} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              {workspace.analysis.industries.length > 1 && <option value="">All confirmed industries</option>}
              {workspace.analysis.industries.map((item) => <option key={item} value={item}>{item}</option>)}
              {!workspace.analysis.industries.length && <option value="">No confirmed industries</option>}
            </select>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {COMPANY_SOURCES.map((source) => {
            const status = companyStatuses.find((item) => item.sourceKey === source.key);
            return (
              <label key={source.key} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${selectedSources.includes(source.key) ? "border-primary/50 bg-primary/5" : "border-border bg-background"} ${!status?.enabled ? "opacity-60" : ""}`}>
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-primary"
                  checked={selectedSources.includes(source.key)}
                  disabled={!status?.enabled}
                  onChange={() => toggleSource(source.key)}
                  aria-label={`Search ${source.label}`}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{source.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {status?.enabled ? `${formatCount(status.importedRows)} records · ${status.version}` : "Owner data import needed"}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Data is stored in the owner-controlled database. Public-source coverage and terms vary; review the attribution shown on each result.
          </p>
          <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={includeWeak} onChange={(e) => setIncludeWeak(e.target.checked)} data-testid="checkbox-include-weak" />Include weak matches</label>
          <Button onClick={search} disabled={!workspace.analysis.confirmed || !selectedSources.length || searchMutation.isPending} className="shrink-0">
            <Search className="h-4 w-4" />
            {searchMutation.isPending ? "Searching…" : "Search selected sources"}
          </Button>
        </div>
        <InlineError error={searchMutation.error} />
        {statusesQuery.isError && <InlineError error={statusesQuery.error} />}
      </Panel>

      {activeSources.length === 0 && (
        <Panel title="Source data is not loaded yet">
          <div className="flex gap-3">
            <Database className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>The app does not silently download or send searches to a third-party lead company. The owner loads public snapshots with the documented streaming import command.</p>
              <p>OpenStreetMap imports must come from an owner-controlled regional extract; Companies House and USASpending provide company records; Census is shown only as aggregate market context.</p>
              <p>Import commands and current license notes are in the project README. Keep source files outside Git and follow each dataset’s attribution and reuse terms.</p>
            </div>
          </div>
        </Panel>
      )}

      {result && (
        <>
          <Panel title={`Company candidates · ${result.results.length}`}>
            <p className="mb-4 text-sm text-muted-foreground">{result.message}</p>
            {result.results.length === 0 ? (
              <div className="rounded-lg border border-dashed border-input p-6 text-center text-sm text-muted-foreground">
                No matching rows in the current snapshots. Check whether the owner has imported this region or broaden your confirmed target terms.
              </div>
            ) : (
              <div className="space-y-3">
                {result.results.map((candidate) => {
                  const isAdded = added.includes(candidate.id);
                  return (
                    <article key={candidate.id} className="rounded-xl border border-border bg-background p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <h3 className="font-display text-lg font-bold">{candidate.company}</h3>
                          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{candidate.location || candidate.countryCode}</span>
                            {candidate.industry && <span>{candidate.industry}</span>}
                            {candidate.email && <span>{candidate.email}</span>}
                            {candidate.website && <span className="max-w-full break-all">{candidate.website}</span>}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="rounded-md bg-primary/10 px-2 py-1 font-mono text-xs text-primary">{candidate.qualityScore}/100 match to your offer</span>
                          <Button size="sm" variant={isAdded ? "secondary" : "default"} disabled={!canEdit || isAdded || importMutation.isPending} onClick={() => onImport(candidate)}>
                            {isAdded ? <><Check className="h-4 w-4" />In review</> : "Add to review"}
                          </Button>
                        </div>
                      </div>
                      <div className="mt-3 rounded-lg bg-muted/50 px-3 py-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Why it matched</p>
                        <ul className="mt-1 list-inside list-disc space-y-0.5 text-sm">
                          {candidate.scoreReasons.map((reason) => <li key={reason}>{reason}</li>)}
                        </ul>
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {candidate.sources.map((citation) => (
                          <div key={citation.recordId} className="rounded-lg border border-border/70 p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold">{sourceName(citation.sourceKey)} · {citation.sourceVersion}</span>
                              <a href={citation.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-primary hover:underline">
                                Source <ArrowUpRight className="h-3 w-3" />
                              </a>
                            </div>
                            <p className="mt-1 leading-relaxed text-muted-foreground">{citation.evidence}</p>
                            <p className="mt-2 leading-relaxed text-muted-foreground">{citation.licenseNotice}</p>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {!canEdit && <p className="mt-3 text-xs text-muted-foreground">Viewer access can search but cannot add records to the workspace review queue.</p>}
            <InlineError error={importMutation.error} />
          </Panel>

          <Panel title={`US market context · ${result.marketContext.length}`}>
            <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
              Census figures are aggregate business counts, not company leads. They are not mixed into the review queue.
            </p>
            {!result.marketContext.length ? (
              <p className="rounded-lg border border-dashed border-input p-4 text-sm text-muted-foreground">No matching Census snapshot was loaded for this US target.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {result.marketContext.map((item) => (
                  <article key={`${item.region}-${item.locality}-${item.industryCode}-${item.referenceYear}`} className="rounded-lg border border-border p-3">
                    <p className="font-semibold">{item.industry}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{[item.locality, item.region].filter(Boolean).join(", ")} · {item.referenceYear}</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                      <div><span className="block font-mono text-lg">{formatCount(item.establishments)}</span><span className="text-xs text-muted-foreground">establishments</span></div>
                      <div><span className="block font-mono text-lg">{formatCount(item.employees)}</span><span className="text-xs text-muted-foreground">employees</span></div>
                    </div>
                    <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline">Census source <ArrowUpRight className="h-3 w-3" /></a>
                  </article>
                ))}
              </div>
            )}
          </Panel>

        </>
      )}

      {statuses.length > 0 && (
        <Panel title="Dataset availability and attribution">
          <div className="grid gap-2 sm:grid-cols-2">
            {statuses.map((source) => (
              <div key={source.sourceKey} className="rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{source.label}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-mono uppercase ${source.enabled ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>{source.enabled ? "Loaded" : "Not loaded"}</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{source.description}</p>
                <p className="mt-2 text-xs leading-relaxed">{source.license}</p>
                <a href={source.homepage} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline">Dataset terms <ArrowUpRight className="h-3 w-3" /></a>
                {source.enabled && <p className="mt-1 text-[11px] text-muted-foreground">Snapshot {source.version} · {formatCount(source.importedRows)} records · loaded {source.importedAt ? new Date(source.importedAt).toLocaleDateString() : "date unavailable"}</p>}
              </div>
            ))}
          </div>
          <p className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Globe2 className="h-3.5 w-3.5" />
            OpenStreetMap data © OpenStreetMap contributors, available under ODbL.
          </p>
        </Panel>
      )}
    </div>
  );
}
