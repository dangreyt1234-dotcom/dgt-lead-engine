import type { PoolClient } from "pg";
import { DomainError, audit, type Document } from "./model";
import { addLead, cleanLead } from "./leads";

export const LEAD_SOURCE_KEYS = ["osm", "companies_house", "usaspending"] as const;
export type LeadSourceKey = (typeof LEAD_SOURCE_KEYS)[number];
export type CatalogSourceKey = LeadSourceKey | "census_cbp";

const SOURCE_INFO: Record<CatalogSourceKey, { label: string; description: string; license: string; homepage: string; kind: "company" | "market" }> = {
  osm: {
    label: "OpenStreetMap",
    description: "Business names and public map tags from owner-imported regional extracts. Coverage depends on the extract.",
    license: "Open Database Licence (ODbL) 1.0; attribution required, with share-alike obligations for adapted databases.",
    homepage: "https://www.openstreetmap.org/copyright",
    kind: "company",
  },
  companies_house: {
    label: "UK Companies House",
    description: "Live UK company register snapshot. It does not include a general business email or prove a company is a good prospect.",
    license: "Open Government Licence v3.0; retain source attribution and check the current dataset terms.",
    homepage: "https://download.companieshouse.gov.uk/en_output.html",
    kind: "company",
  },
  usaspending: {
    label: "USASpending.gov",
    description: "US federal award recipients only; it is not a complete US business directory.",
    license: "US federal award data; retain source attribution and the award-page link.",
    homepage: "https://www.usaspending.gov/",
    kind: "company",
  },
  census_cbp: {
    label: "US Census County Business Patterns",
    description: "Aggregate establishment and employment counts for market context. Counts are not individual leads.",
    license: "US federal statistical data; cite the Census Bureau and reference year.",
    homepage: "https://www.census.gov/programs-surveys/cbp.html",
    kind: "market",
  },
};

type Queryable = Pick<PoolClient, "query">;
type Targeting = Pick<Document["analysis"], "confirmed" | "industries" | "keywords" | "regions" | "companyTypes" | "excludeTerms">;
type OfferProfile = Pick<Document["profile"], "description" | "services" | "icp">;
type SearchRequest = { region: string; industry?: string; sources: LeadSourceKey[]; limit: number; includeWeak?: boolean };
export const WEAK_SCORE = 45;
type SearchTerm = { value: string; label: string };

const INDUSTRY_ALIASES: Array<{ match: RegExp; terms: string[] }> = [
  { match: /hospitality|hotel|restaurant|cater|touris|travel|accommodation/, terms: ["hotel", "restaurant", "cafe", "pub", "bar", "accommodation", "catering", "tourism"] },
  { match: /construction|building|contractor|property maintenance/, terms: ["construction", "builder", "contractor", "plumbing", "electrician", "roofing"] },
  { match: /health|medical|dental|care home|wellbeing/, terms: ["healthcare", "medical", "dental", "clinic", "pharmacy", "care home"] },
  { match: /education|training|school|tutor/, terms: ["education", "school", "training", "tutoring"] },
  { match: /technology|software|information technology|\bit\b|computer|digital/, terms: ["technology", "software", "information technology", "computer systems", "data processing"] },
  { match: /manufactur|industrial|factory/, terms: ["manufacturing", "factory", "industrial"] },
  { match: /retail|e.?commerce|shop|store/, terms: ["retail", "shop", "store", "e-commerce"] },
  { match: /marketing|advertis|public relations|design|creative|professional service/, terms: ["marketing", "advertising", "public relations", "design", "consultancy"] },
  { match: /account|finance|insurance|bank|financial/, terms: ["accounting", "financial services", "insurance", "banking"] },
  { match: /logistic|freight|warehouse|transport/, terms: ["logistics", "freight", "warehousing", "transport"] },
  { match: /agricultur|farm|fishing|forestry/, terms: ["agriculture", "farm", "fishing", "forestry"] },
  { match: /real estate|property|estate agent|letting/, terms: ["real estate", "property", "estate agency", "letting"] },
];

function normalized(value: unknown): string {
  return String(value ?? "").trim().toLocaleLowerCase("en");
}

function countryCodes(regions: string[]): string[] {
  const codes = new Set<string>();
  for (const region of regions) {
    const key = normalized(region);
    if (["uk", "gb", "great britain", "united kingdom", "england", "scotland", "wales", "northern ireland"].includes(key)) codes.add("GB");
    if (["us", "usa", "united states", "united states of america"].includes(key)) codes.add("US");
  }
  return [...codes];
}

function isCountryWide(region: string): boolean {
  return ["uk", "gb", "great britain", "united kingdom", "england", "scotland", "wales", "northern ireland",
    "us", "usa", "united states", "united states of america"].includes(normalized(region));
}

function sourceInfo(sourceKey: CatalogSourceKey) {
  return { sourceKey, ...SOURCE_INFO[sourceKey] };
}

export async function getSourceStatuses(client: Queryable) {
  const { rows } = await client.query<{
    source_key: CatalogSourceKey;
    source_version: string;
    imported_rows: string | number;
    rejected_rows: string | number;
    completed_at: Date | null;
    activated_at: Date;
  }>(
    `SELECT active.source_key, snap.source_version, snap.imported_rows, snap.rejected_rows,
            snap.completed_at, active.activated_at
       FROM dgt_source_active_snapshots active
       JOIN dgt_source_snapshots snap ON snap.id=active.snapshot_id AND snap.status='active'
      ORDER BY active.source_key`,
  );
  const active = new Map(rows.map((row) => [row.source_key, row]));
  return (Object.keys(SOURCE_INFO) as CatalogSourceKey[]).map((sourceKey) => {
    const current = active.get(sourceKey);
    return {
      ...sourceInfo(sourceKey),
      enabled: Boolean(current),
      version: current?.source_version ?? null,
      importedRows: Number(current?.imported_rows ?? 0),
      rejectedRows: Number(current?.rejected_rows ?? 0),
      importedAt: current?.completed_at?.toISOString() ?? null,
      activatedAt: current?.activated_at?.toISOString() ?? null,
    };
  });
}

const OFFER_STOP = new Set(["that", "with", "from", "this", "your", "their", "they", "have", "help", "business", "businesses", "company", "companies",
  "provide", "services", "service", "customers", "customer", "clients", "client", "about", "into", "more", "want", "need", "them", "which", "using",
  "products", "product", "sell", "selling", "people", "work", "works", "small", "online", "good", "high", "quality", "best"]);

/** Words and phrases from the customer's own services / ideal customer text, used to judge how close a company is to what they sell. */
export function offerTerms(profile: OfferProfile | undefined): string[] {
  if (!profile) return [];
  const phrases = `${profile.services}\n${profile.icp}`.split(/[\n,;]+/).map((p) => p.trim().toLocaleLowerCase("en")).filter((p) => p.length >= 4 && p.length <= 60 && p.split(/\s+/).length <= 4);
  const words = `${profile.services} ${profile.icp} ${profile.description}`.toLocaleLowerCase("en").match(/[a-z][a-z-]{3,}/g) ?? [];
  return [...new Set([...phrases, ...words.filter((w) => !OFFER_STOP.has(w))])].slice(0, 60);
}

function wordIn(text: string, term: string, whole = false) {
  return new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${whole ? "(s|es)?($|[^a-z0-9])" : ""}`, "i").test(text);
}

/** True when the company name or category contains one of the customer's "never show" terms. */
export function isExcluded(row: Record<string, unknown>, excludeTerms: string[] | undefined) {
  const text = `${row.company ?? ""} ${row.industry ?? ""}`.toLocaleLowerCase("en");
  return (excludeTerms ?? []).some((term) => term.trim().length >= 2 && wordIn(text, term.trim().toLocaleLowerCase("en"), true));
}

function fitScore(row: Record<string, unknown>, terms: SearchTerm[], offer: string[], explicitTypes: boolean) {
  const company = String(row.company ?? "");
  const industry = String(row.industry ?? "");
  const evidence = String(row.evidence ?? "");
  const matched = terms.filter((term) => wordIn(`${company} ${industry}`.toLocaleLowerCase("en"), term.value.toLocaleLowerCase("en")));
  void evidence;
  const reasons = matched.slice(0, 3).map((term) => `Matches the company type "${term.label}" via "${term.value}" in source text`);
  const nameAndCategory = `${company} ${industry}`.toLocaleLowerCase("en");
  const offerMatched = offer.filter((term) => wordIn(nameAndCategory, term));
  reasons.push(...offerMatched.slice(0, 3).map((term) => `Name or category relates to what you sell: "${term}"`));
  let score = 20 + Math.min(50, matched.length * (explicitTypes ? 25 : 10)) + Math.min(30, offerMatched.length * 15);
  if (!offerMatched.length && offer.length) reasons.push("Nothing in this company's name or category relates to your services or ideal customer");
  if (row.website) { score += 5; reasons.push("Public company website is present in the source data"); }
  if (row.email) { score += 3; reasons.push("A general business inbox is present in the source data"); }
  if (row.locality || row.region) { score += 2; reasons.push("Business location is recorded in the source data"); }
  if (industry) reasons.push(`Source category: ${industry}`);
  return { score: Math.min(100, score), reasons };
}

/** Exact company types (when the customer chose some) replace the broad industry word lists; otherwise the broad lists apply. */
export function targetTerms(targeting: Pick<Targeting, "industries" | "keywords" | "companyTypes">, industries = targeting.industries): SearchTerm[] {
  const types = (targeting.companyTypes ?? []).map((t) => t.trim()).filter((t) => t.length >= 3);
  if (types.length) {
    const seen = new Set<string>();
    return types.map((t) => ({ value: t, label: t })).filter((t) => !seen.has(t.value.toLowerCase()) && seen.add(t.value.toLowerCase())).slice(0, 40);
  }
  return buildSearchTerms([...industries, ...targeting.keywords]);
}

function buildSearchTerms(targets: string[]): SearchTerm[] {
  const terms: SearchTerm[] = [];
  for (const target of targets) {
    const clean = target.trim();
    if (clean.length < 3) continue;
    terms.push({ value: clean, label: clean });
    const normalizedTarget = clean.toLocaleLowerCase("en");
    for (const group of INDUSTRY_ALIASES) {
      if (group.match.test(normalizedTarget)) {
        for (const value of group.terms) terms.push({ value, label: clean });
      }
    }
  }
  const seen = new Set<string>();
  return terms.filter((term) => {
    const key = term.value.toLocaleLowerCase("en");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 40);
}

export function candidateKey(row: Record<string, unknown>) {
  let domain = "";
  try { domain = new URL(String(row.website ?? "")).hostname.toLowerCase().replace(/^www\./, ""); } catch { /* no URL available */ }
  if (domain) return `domain:${domain}`;
  const company = normalized(row.company).replace(/[^a-z0-9]+/g, " ").trim();
  const location = normalized(row.locality || row.region).replace(/[^a-z0-9]+/g, " ").trim();
  return `${company}|${location}`;
}

function locationLabel(row: Record<string, unknown>) {
  return [row.locality, row.region, row.country_code].map((part) => String(part ?? "").trim()).filter(Boolean).join(", ");
}

export function mergeSourceRows(rows: Array<Record<string, unknown>>) {
  const merged = new Map<string, { record: Record<string, unknown>; sources: Array<Record<string, unknown>> }>();
  for (const row of rows) {
    const key = candidateKey(row);
    const cite = {
      recordId: row.id,
      sourceKey: row.source_key,
      sourceRecordId: row.source_record_id,
      label: SOURCE_INFO[row.source_key as LeadSourceKey].label,
      sourceUrl: row.source_url,
      licenseNotice: row.license_notice,
      sourceVersion: row.source_version,
      sourceUpdatedAt: row.source_updated_at ? new Date(row.source_updated_at as string).toISOString() : null,
      importedAt: row.imported_at ? new Date(row.imported_at as string).toISOString() : null,
      evidence: row.evidence,
    };
    const existing = merged.get(key);
    if (!existing) merged.set(key, { record: row, sources: [cite] });
    else {
      const newSourceKind = !existing.sources.some((source) => source.sourceKey === cite.sourceKey);
      if (existing.sources.length >= 3 || !newSourceKind) continue;
      existing.sources.push(cite);
      for (const field of ["email", "website", "industry"] as const) {
        if (!existing.record[field] && row[field]) existing.record[field] = row[field];
      }
      if (String(row.evidence ?? "").length > String(existing.record.evidence ?? "").length) existing.record.evidence = row.evidence;
    }
  }
  return [...merged.values()];
}

export async function searchPublicSources(client: Queryable, targeting: Targeting, request: SearchRequest, profile?: OfferProfile) {
  if (!targeting.confirmed) throw new DomainError("Review and confirm your target industries and regions before searching public sources.", 409);
  const region = targeting.regions.find((candidate) => normalized(candidate) === normalized(request.region));
  if (!region) throw new DomainError("Choose a region from your confirmed targeting. Save and confirm targeting first if you need another region.", 400);
  const industries = request.industry
    ? targeting.industries.filter((candidate) => normalized(candidate) === normalized(request.industry))
    : targeting.industries;
  if (request.industry && !industries.length) throw new DomainError("Choose an industry from your confirmed targeting.", 400);
  const selectedCountry = countryCodes([region]);
  const permittedCountries = selectedCountry.length ? selectedCountry : countryCodes(targeting.regions);
  if (!permittedCountries.length) permittedCountries.push("GB", "US");

  const terms = targetTerms(targeting, industries);
  if (!terms.length) throw new DomainError("Add an industry or keyword to your confirmed targeting before searching.", 400);
  const params: unknown[] = [request.sources, permittedCountries, region, isCountryWide(region)];
  const termClauses = terms.map((term) => {
    params.push(term.value);
    const p = `$${params.length}`;
    return `to_tsvector('simple', coalesce(e.company,'') || ' ' || coalesce(e.industry,'') || ' ' || coalesce(e.evidence,'')) @@ plainto_tsquery('simple', ${p})`;
  });
  const { rows } = await client.query(
    `SELECT e.id, e.source_key, e.source_record_id, e.company, e.industry, e.country_code,
            e.region, e.locality, e.postal_code, e.website, e.email, e.source_url, e.evidence,
            e.source_updated_at, e.imported_at, snap.source_version, snap.license_notice
       FROM dgt_source_entities e
       JOIN dgt_source_active_snapshots active ON active.snapshot_id=e.snapshot_id
       JOIN dgt_source_snapshots snap ON snap.id=e.snapshot_id AND snap.status='active'
      WHERE e.source_key = ANY($1::text[])
        AND e.country_code = ANY($2::text[])
        AND ($4::boolean OR lower(e.region) LIKE '%' || lower($3) || '%'
             OR lower(e.locality) LIKE '%' || lower($3) || '%'
             OR lower(e.postal_code) LIKE '%' || lower($3) || '%')
        AND (${termClauses.join(" OR ")})
      ORDER BY e.source_updated_at DESC NULLS LAST, e.imported_at DESC
      LIMIT 1000`,
    params,
  );

  const offer = offerTerms(profile);
  const kept = (rows as Array<Record<string, unknown>>).filter((row) => !isExcluded(row, targeting.excludeTerms));
  const excludedCount = rows.length - kept.length;
  const merged = mergeSourceRows(kept);
  let weakHidden = 0;
  const candidates = merged.map(({ record, sources }) => {
    const fit = fitScore(record, terms, offer, Boolean(targeting.companyTypes?.length));
    const scoreReasons = [...fit.reasons];
    return {
      id: String(record.id),
      company: String(record.company),
      industry: String(record.industry || industries[0] || ""),
      countryCode: String(record.country_code),
      location: locationLabel(record),
      website: String(record.website ?? ""),
      email: String(record.email ?? ""),
      qualityScore: fit.score,
      scoreReasons,
      sources,
    };
  }).filter((c) => {
    if (request.includeWeak || !offer.length || c.qualityScore >= WEAK_SCORE) return true;
    weakHidden++;
    return false;
  }).sort((a, b) => b.qualityScore - a.qualityScore || a.company.localeCompare(b.company)).slice(0, request.limit);

  const marketContext = await searchCensusContext(client, region, permittedCountries, industries, targeting.keywords);
  const statuses = await getSourceStatuses(client);
  return {
    results: candidates,
    marketContext,
    sourceStatuses: statuses,
    message: candidates.length
      ? `${candidates.length} company candidates from current public snapshots${excludedCount ? `; ${excludedCount} left out by your "never show" list` : ""}${weakHidden ? `; ${weakHidden} weak matches hidden` : ""}. The match score is a guide to how close a company is to what you sell, not a prediction. Review sources and evidence before saving.`
      : weakHidden ? `Only weak matches were found (${weakHidden} hidden). Tick "Include weak matches" to see them, or widen your company types.`
      : "No matching companies were found in the imported snapshots. Check source coverage or broaden your confirmed targeting.",
  };
}

async function searchCensusContext(client: Queryable, region: string, permittedCountries: string[], industries: string[], keywords: string[]) {
  if (!permittedCountries.includes("US")) return [];
  const terms = buildSearchTerms([...industries, ...keywords]);
  if (!terms.length) return [];
  const params: unknown[] = ["US", region, isCountryWide(region)];
  const termClauses = terms.map((term) => {
    params.push(term.value);
    const p = `$${params.length}`;
    return `(lower(m.industry) LIKE '%' || lower(${p}) || '%' OR lower(m.industry_code) = lower(${p}))`;
  });
  const { rows } = await client.query(
    `SELECT m.region, m.locality, m.industry_code, m.industry, m.reference_year,
            m.establishments, m.employees, m.annual_payroll_thousands, m.source_url,
            snap.source_version, snap.license_notice
       FROM dgt_source_market_metrics m
       JOIN dgt_source_active_snapshots active ON active.snapshot_id=m.snapshot_id AND active.source_key='census_cbp'
       JOIN dgt_source_snapshots snap ON snap.id=m.snapshot_id AND snap.status='active'
      WHERE m.country_code=$1
        AND ($3::boolean OR lower(m.region) LIKE '%' || lower($2) || '%'
             OR lower(m.locality) LIKE '%' || lower($2) || '%')
        AND (${termClauses.join(" OR ")})
      ORDER BY m.reference_year DESC, m.establishments DESC NULLS LAST
      LIMIT 10`,
    params,
  );
  return rows.map((row) => ({
    sourceKey: "census_cbp",
    label: SOURCE_INFO.census_cbp.label,
    region: row.region,
    locality: row.locality,
    industryCode: row.industry_code,
    industry: row.industry,
    referenceYear: row.reference_year,
    establishments: row.establishments === null ? null : Number(row.establishments),
    employees: row.employees === null ? null : Number(row.employees),
    annualPayrollThousands: row.annual_payroll_thousands === null ? null : Number(row.annual_payroll_thousands),
    sourceUrl: row.source_url,
    sourceVersion: row.source_version,
    licenseNotice: row.license_notice,
  }));
}

export async function importPublicCandidate(client: Queryable, doc: Document, recordIds: string[]) {
  if (!doc.analysis.confirmed) throw new DomainError("Confirm your target industries and regions before saving source results.", 409);
  const ids = [...new Set(recordIds)];
  if (!ids.length || ids.length > 3) throw new DomainError("Select one candidate with up to three source records.", 400);
  const { rows } = await client.query(
    `SELECT e.id, e.source_key, e.source_record_id, e.company, e.industry, e.country_code,
            e.region, e.locality, e.postal_code, e.website, e.email, e.source_url, e.evidence,
            e.source_updated_at, snap.source_version, snap.license_notice
       FROM dgt_source_entities e
       JOIN dgt_source_active_snapshots active ON active.snapshot_id=e.snapshot_id
       JOIN dgt_source_snapshots snap ON snap.id=e.snapshot_id AND snap.status='active'
      WHERE e.id = ANY($1::uuid[])`,
    [ids],
  );
  if (rows.length !== ids.length) throw new DomainError("This source result is no longer available. Search again for the current dataset.", 409);
  const records = rows as Array<Record<string, unknown>>;
  const base = records[0]!;
  const consistent = records.every((row) => candidateKey(row) === candidateKey(base));
  if (!consistent) throw new DomainError("Selected sources do not refer to the same company and location.", 400);
  const regionLabel = [base.locality, base.region, base.country_code].map((part) => String(part ?? "").trim()).filter(Boolean).join(", ");
  const allowedCountries = countryCodes(doc.analysis.regions);
  const regionMatches = doc.analysis.regions.some((target) =>
    countryCodes([target]).includes(String(base.country_code)) ||
    `${base.locality} ${base.region} ${base.country_code}`.toLocaleLowerCase("en").includes(normalized(target)),
  );
  if (!regionMatches || (allowedCountries.length && !allowedCountries.includes(String(base.country_code)))) {
    throw new DomainError("This company is outside your confirmed target regions. Search again.", 409);
  }
  const combinedSourceText = `${base.company} ${base.industry} ${base.evidence}`.toLocaleLowerCase("en");
  if (isExcluded(base, doc.analysis.excludeTerms)) throw new DomainError("This company is on your \"never show\" list. Search again.", 409);
  const matchedTerm = targetTerms(doc.analysis)
    .find((term) => combinedSourceText.includes(term.value.toLocaleLowerCase("en")));
  if (!matchedTerm) throw new DomainError("This company no longer matches your confirmed industries or keywords. Search again.", 409);
  const citations = records.map((row) => {
    const info = SOURCE_INFO[row.source_key as LeadSourceKey];
    return {
      sourceKey: row.source_key,
      sourceRecordId: row.source_record_id,
      label: info.label,
      sourceUrl: row.source_url,
      sourceVersion: row.source_version,
      licenseNotice: row.license_notice,
      evidence: row.evidence,
      sourceUpdatedAt: row.source_updated_at ? new Date(row.source_updated_at as string).toISOString() : null,
    };
  });
  const sourceUrl = String(base.source_url);
  const evidence = citations.map((citation) => `${citation.label}: ${citation.evidence}`).join("\n").slice(0, 4000);
  const serviceFit = `Matches confirmed target "${matchedTerm.label}" via source text "${matchedTerm.value}" in ${regionLabel}; fit is inferred from public records, not independently verified.`;
  const lead = addLead(doc, cleanLead({
    company: String(base.company),
    email: String(records.find((row) => row.email)?.email ?? ""),
    website: String(records.find((row) => row.website)?.website ?? ""),
    location: regionLabel,
    industry: String(base.industry || matchedTerm.label).slice(0, 160),
    sourceUrl,
    serviceFit,
    evidence,
    legalBasis: "not_assessed",
  }), citations.map((citation) =>
    `${citation.label} · snapshot ${citation.sourceVersion} · ${citation.sourceUrl} · ${citation.licenseNotice}`,
  ).join("\n"));
  audit(doc, "Public-source company added to review", `${citations.length} source record(s); status remains review`);
  return lead;
}
