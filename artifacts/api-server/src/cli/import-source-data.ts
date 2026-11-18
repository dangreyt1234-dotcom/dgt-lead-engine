import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import { parse as parseCsv } from "csv-parse";
import { pool } from "@workspace/db";
import { isGeneralBusinessInbox } from "../domain/leads";
import type { CatalogSourceKey, LeadSourceKey } from "../domain/source-catalog";
import { readOsmPbf } from "./osm-pbf";

type CompanyRecord = {
  sourceRecordId: string; company: string; industry: string; countryCode: "GB" | "US";
  region: string; locality: string; postalCode: string; website: string; email: string;
  latitude: number | null; longitude: number | null; sourceUrl: string; evidence: string;
  sourceUpdatedAt: Date | null;
};
type MarketMetric = {
  sourceRecordId: string; region: string; locality: string; industryCode: string; industry: string;
  referenceYear: number; establishments: number | null; employees: number | null;
  annualPayrollThousands: number | null; sourceUrl: string;
};

const SOURCE_META: Record<CatalogSourceKey, { url: string; license: string }> = {
  osm: {
    url: "https://www.openstreetmap.org/copyright",
    license: "OpenStreetMap data © OpenStreetMap contributors, available under ODbL 1.0; attribution and share-alike obligations apply to adapted databases.",
  },
  companies_house: {
    url: "https://download.companieshouse.gov.uk/en_output.html",
    license: "Companies House Free Company Data Product; Open Government Licence v3.0. Check current source terms before each refresh.",
  },
  usaspending: {
    url: "https://www.usaspending.gov/",
    license: "USAspending.gov federal award recipient data; preserve source links and attribution. Award records are not a complete business directory.",
  },
  census_cbp: {
    url: "https://www.census.gov/programs-surveys/cbp.html",
    license: "U.S. Census Bureau County Business Patterns aggregate statistics; cite the Census Bureau and reference year.",
  },
};

function help() {
  console.log(`Import an owner-downloaded public source CSV into the shared catalog.

Required:
  --source=osm|companies_house|usaspending|census_cbp
  --file=/private/path/to/source.csv
  --version=YYYY-MM or a source snapshot identifier
  Optional: --max-rows=N (bounded to 10,000,000)

Examples:
  pnpm --filter @workspace/api-server run source:import -- --source=companies_house --file=/private/data/BasicCompanyData.csv --version=2026-11
  pnpm --filter @workspace/api-server run source:import -- --source=osm --file=/private/data/osm-businesses.csv --version=uk-2026-11 --country=GB
  pnpm --filter @workspace/api-server run source:import -- --source=usaspending --file=/private/data/award-recipients.csv --version=fy2026-q4
  pnpm --filter @workspace/api-server run source:import -- --source=census_cbp --file=/private/data/cbp.csv --version=2023

OSM accepts the regional .osm.pbf file as downloaded (for example from download.geofabrik.de or extract.bbbike.org), or a normalized CSV exported from an owner-controlled regional extract. Supported columns include id/@id/osm_id,
name, shop/amenity/office/craft/tourism, addr:city, addr:state/addr:county, addr:postcode,
website/contact:website, email/contact:email, lat, lon and timestamp. No shared Overpass endpoint is used.
The other sources accept their official CSV headers. This process streams rows and keeps files outside the repository.`);
}

function argsOf(argv: string[]) {
  const result: Record<string, string> = {};
  const inputs = argv[0] === "--" ? argv.slice(1) : argv;
  for (let i = 0; i < inputs.length; i++) {
    const value = inputs[i]!;
    if (!value.startsWith("--")) throw new Error(`Unexpected argument: ${value}`);
    const eq = value.indexOf("=");
    if (eq > 0) result[value.slice(2, eq)] = value.slice(eq + 1);
    else {
      const key = value.slice(2);
      if (key === "help") { result.help = "true"; continue; }
      const next = inputs[i + 1];
      if (!next || next.startsWith("--")) throw new Error(`Missing value for --${key}`);
      result[key] = next; i++;
    }
  }
  return result;
}

function field(row: Record<string, unknown>, ...names: string[]) {
  const entries = new Map(Object.entries(row).map(([key, value]) => [key.toLowerCase().replace(/[^a-z0-9]/g, ""), String(value ?? "").trim()]));
  for (const name of names) {
    const value = entries.get(name.toLowerCase().replace(/[^a-z0-9]/g, ""));
    if (value) return value;
  }
  return "";
}

function bounded(value: string, length: number) { return value.trim().slice(0, length); }

function safeWebUrl(value: string) {
  let candidate = value.trim();
  if (!candidate) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  try {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname.includes(".")) return "";
    return url.toString().slice(0, 500);
  } catch { return ""; }
}

function snapshotDate(version: string): Date | null {
  const value = /^\d{4}-\d{2}$/.test(version) ? `${version}-01` : version;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function numeric(value: string): number | null {
  if (!value || !/^-?\d+(?:\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function integer(value: string): number | null {
  const parsed = numeric(value);
  return parsed !== null && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function coordinates(row: Record<string, unknown>) {
  const latitude = numeric(field(row, "lat", "latitude"));
  const longitude = numeric(field(row, "lon", "lng", "longitude"));
  return {
    latitude: latitude !== null && latitude >= -90 && latitude <= 90 ? latitude : null,
    longitude: longitude !== null && longitude >= -180 && longitude <= 180 ? longitude : null,
  };
}

const US_STATES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY", "DC",
]);
const US_STATE_NAMES = new Set([
  "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii",
  "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan",
  "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york",
  "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota",
  "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming", "district of columbia",
]);

function organizationRecipient(name: string, type: string) {
  const personOnly = /\b(individual|person|sole proprietor|natural person)\b/i.test(type);
  const organizationType = /\b(business|organization|organisation|corporation|nonprofit|non-profit|institution)\b/i.test(type);
  if (personOnly && !organizationType) return false;
  if (organizationType && !personOnly) return true;
  return /\b(incorporated|inc\.?|limited|ltd\.?|llc|l\.l\.c\.|corp\.?|corporation|company|co\.|llp|plc|lp|university|college|foundation|association)\b/i.test(name);
}

export function parseCompany(source: LeadSourceKey, row: Record<string, unknown>, version: string, osmCountry?: string): CompanyRecord | null {
  const date = snapshotDate(version);
  if (source === "osm") {
    const company = bounded(field(row, "name", "name:en", "company"), 200);
    const idValue = field(row, "source_record_id", "@id", "osm_id", "id");
    const typed = idValue.match(/^(node|way|relation)\/(\d+)$/i);
    const idType = typed?.[1]?.toLowerCase() || field(row, "@type", "osm_type", "type").toLowerCase() || "node";
    const idNumber = typed?.[2] || idValue.match(/\d+/)?.[0] || "";
    if (!company || !idNumber || !["node", "way", "relation"].includes(idType)) return null;
    const sourceRecordId = `${idType}/${idNumber}`;
    const tags = ["shop", "amenity", "office", "craft", "tourism", "leisure", "healthcare", "industrial"]
      .map((key) => field(row, key)).filter(Boolean);
    const industry = bounded(field(row, "industry", "category", "sector") || tags.join(" · "), 300);
    const country = field(row, "addr:country", "country_code", "country") || osmCountry || "";
    const countryCode = /^(GB|UK|GBR|UNITED KINGDOM)$/i.test(country) ? "GB" : /^(US|USA|UNITED STATES|UNITED STATES OF AMERICA)$/i.test(country) ? "US" : "";
    if (countryCode !== "GB" && countryCode !== "US") return null;
    const region = bounded(field(row, "addr:state", "addr:county", "county", "region", "state") || (countryCode === "GB" ? "United Kingdom" : "United States"), 160);
    const locality = bounded(field(row, "addr:city", "city", "town", "suburb", "locality"), 160);
    const postalCode = bounded(field(row, "addr:postcode", "postcode", "postal_code"), 40);
    const website = safeWebUrl(field(row, "contact:website", "website", "url"));
    const sourceMailbox = field(row, "contact:email", "email");
    const email = isGeneralBusinessInbox(sourceMailbox) ? sourceMailbox.toLowerCase() : "";
    const { latitude, longitude } = coordinates(row);
    const evidence = bounded(
      `OpenStreetMap regional extract records ${company}${industry ? ` with public category "${industry}"` : ""}${locality || region ? ` at ${[locality, region].filter(Boolean).join(", ")}` : ""}. Source tags are not independently verified.`,
      4000,
    );
    return {
      sourceRecordId, company, industry, countryCode, region, locality, postalCode, website, email,
      latitude, longitude,
      sourceUrl: `https://www.openstreetmap.org/${sourceRecordId}`,
      evidence, sourceUpdatedAt: snapshotDate(field(row, "timestamp", "updated_at")) ?? date,
    };
  }
  if (source === "companies_house") {
    const company = bounded(field(row, "CompanyName", "company_name"), 200);
    const number = bounded(field(row, "CompanyNumber", "company_number", "company number"), 80).toUpperCase();
    const status = field(row, "CompanyStatus", "company_status", "status");
    if (!company || !number || (status && !/^active\b/i.test(status))) return null;
    const sic = ["SICCode.SicText_1", "SICCode.SicText_2", "SICCode.SicText_3", "SICCode.SicText_4"]
      .map((key) => field(row, key)).find(Boolean) || field(row, "industry", "sic");
    const locality = bounded(field(row, "RegAddress.PostTown", "registered_address_post_town", "post_town"), 160);
    const region = bounded(field(row, "RegAddress.County", "registered_address_county", "county") || "United Kingdom", 160);
    const postalCode = bounded(field(row, "RegAddress.PostCode", "registered_address_postcode", "postcode"), 40);
    const sourceUrl = `https://find-and-update.company-information.service.gov.uk/company/${encodeURIComponent(number)}`;
    return {
      sourceRecordId: number, company, industry: bounded(sic, 300), countryCode: "GB", region, locality, postalCode,
      website: "", email: "", latitude: null, longitude: null, sourceUrl,
      evidence: bounded(`Companies House monthly live-company snapshot lists ${company} (${number})${status ? ` as "${status}"` : ""}${sic ? ` with SIC description "${sic}"` : ""}${locality || region ? ` and registered address ${[locality, region, postalCode].filter(Boolean).join(", ")}` : ""}. Snapshot entry is not independently verified.`, 4000),
      sourceUpdatedAt: date,
    };
  }
  const company = bounded(field(row, "Recipient Name", "recipient_name", "Recipient Name (Reported)", "recipient"), 200);
  const awardId = bounded(field(row, "Award ID", "award_id_fain", "fain", "award_id"), 200);
  const recipientType = field(row, "Recipient Type", "recipient_type", "recipient_category");
  if (!company || !awardId || !organizationRecipient(company, recipientType)) return null;
  const recipientCountry = field(row, "Recipient Location Country Code", "recipient_location_country_code", "Country Code");
  if (recipientCountry && !/^(US|USA|UNITED STATES|UNITED STATES OF AMERICA)$/i.test(recipientCountry)) return null;
  const city = bounded(field(row, "Recipient Location City Name", "recipient_city_name", "recipient_city"), 160);
  const state = bounded(field(row, "Recipient Location State Name", "recipient_state_name", "recipient_state"), 160);
  const postalCode = bounded(field(row, "Recipient Location ZIP5", "recipient_location_zip5", "recipient_zip_code", "zip"), 40);
  if (!recipientCountry && !US_STATES.has(state.toUpperCase()) && !US_STATE_NAMES.has(state.toLowerCase()) && !/^\d{5}(?:-\d{4})?$/.test(postalCode)) return null;
  const uei = bounded(field(row, "Recipient UEI", "recipient_uei", "uei"), 80);
  const identity = uei ? `uei:${uei}:${state}:${postalCode}` : `${company}|${state}|${city}|${postalCode}`.toLowerCase();
  const sourceRecordId = `recipient:${createHash("sha256").update(identity).digest("hex").slice(0, 40)}`;
  const naicsCode = field(row, "NAICS Code", "naics_code");
  const naicsDescription = field(row, "NAICS Description", "naics_description", "industry", "sector");
  const industry = bounded([naicsCode && `NAICS ${naicsCode}`, naicsDescription].filter(Boolean).join(": "), 300);
  const sourceUrl = `https://www.usaspending.gov/award/${encodeURIComponent(awardId)}`;
  const location = [city, state, postalCode].filter(Boolean).join(", ");
  return {
    sourceRecordId, company, industry, countryCode: "US", region: state || "United States", locality: city, postalCode,
    website: "", email: "", latitude: null, longitude: null, sourceUrl,
    evidence: bounded(`USASpending.gov federal award record ${awardId} names the organization ${company}${industry ? ` in ${industry}` : ""}${location ? ` at ${location}` : ""}. Recipient record is not independently verified and does not represent all US businesses.`, 4000),
    sourceUpdatedAt: snapshotDate(field(row, "Action Date", "action_date", "Last Modified Date")) ?? date,
  };
}

export function parseMarketMetric(row: Record<string, unknown>, version: string): MarketMetric | null {
  const yearValue = field(row, "YEAR", "YEAR_EST", "reference_year") || version.slice(0, 4);
  const referenceYear = integer(yearValue);
  const state = field(row, "STATE_NAME", "state_name", "state");
  const region = bounded(state || field(row, "NAME", "region"), 160);
  const locality = bounded(field(row, "COUNTY_NAME", "county_name", "COUNTY", "county", "locality"), 160);
  const industryCode = bounded(field(row, "NAICS2022", "NAICS2017", "NAICS2012", "NAICS", "industry_code"), 80);
  const industry = bounded(field(row, "NAICS2022_LABEL", "NAICS2017_LABEL", "NAICS2012_LABEL", "NAICS_LABEL", "industry"), 300);
  if (!referenceYear || !region || !industryCode || !industry) return null;
  const sourceRecordId = [referenceYear, field(row, "STATE", "state"), field(row, "COUNTY", "county"), industryCode].join(":");
  return {
    sourceRecordId, region, locality, industryCode, industry, referenceYear,
    establishments: integer(field(row, "ESTAB", "ESTABLISHMENTS", "establishments")),
    employees: integer(field(row, "EMP", "EMPLOYMENT", "employees")),
    annualPayrollThousands: integer(field(row, "PAYANN", "PAYANNTHS", "ANNUAL_PAYROLL_THOUSANDS", "annual_payroll_thousands")),
    sourceUrl: "https://www.census.gov/programs-surveys/cbp.html",
  };
}

async function beginSnapshot(source: CatalogSourceKey, version: string) {
  const { rows } = await pool.query<{ id: string; status: string }>(
    "SELECT id,status FROM dgt_source_snapshots WHERE source_key=$1 AND source_version=$2",
    [source, version],
  );
  if (rows[0]?.status === "active") throw new Error(`Snapshot ${version} for ${source} is already published. Choose a new source version to refresh it.`);
  if (rows[0]) {
    await pool.query(
      "UPDATE dgt_source_snapshots SET status='importing', imported_rows=0, rejected_rows=0, error_summary=NULL, completed_at=NULL, started_at=now() WHERE id=$1",
      [rows[0].id],
    );
    return rows[0].id;
  }
  const meta = SOURCE_META[source];
  const { rows: inserted } = await pool.query<{ id: string }>(
    `INSERT INTO dgt_source_snapshots(source_key,source_version,source_url,license_notice,status)
     VALUES($1,$2,$3,$4,'importing') RETURNING id`,
    [source, version, meta.url, meta.license],
  );
  return inserted[0]!.id;
}

async function insertCompanyBatch(snapshotId: string, source: LeadSourceKey, batch: CompanyRecord[]) {
  if (!batch.length) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const values: unknown[] = [];
    const tuples = batch.map((item, index) => {
      const offset = index * 16;
      values.push(snapshotId, source, item.sourceRecordId, item.company, item.industry, item.countryCode,
        item.region, item.locality, item.postalCode, item.website, item.email, item.latitude, item.longitude,
        item.sourceUrl, item.evidence, item.sourceUpdatedAt);
      return `(${Array.from({ length: 16 }, (_, column) => `$${offset + column + 1}`).join(",")})`;
    });
    await client.query(
      `INSERT INTO dgt_source_entities(snapshot_id,source_key,source_record_id,company,industry,country_code,region,locality,postal_code,website,email,latitude,longitude,source_url,evidence,source_updated_at)
       VALUES ${tuples.join(",")}
       ON CONFLICT(snapshot_id,source_record_id) DO UPDATE SET
         company=EXCLUDED.company, industry=EXCLUDED.industry, country_code=EXCLUDED.country_code,
         region=EXCLUDED.region, locality=EXCLUDED.locality, postal_code=EXCLUDED.postal_code,
         website=EXCLUDED.website, email=EXCLUDED.email, latitude=EXCLUDED.latitude,
         longitude=EXCLUDED.longitude, source_url=EXCLUDED.source_url, evidence=EXCLUDED.evidence,
         source_updated_at=EXCLUDED.source_updated_at, imported_at=now()`,
      values,
    );
    await client.query("UPDATE dgt_source_snapshots SET imported_rows=imported_rows+$2 WHERE id=$1", [snapshotId, batch.length]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function insertMetricsBatch(snapshotId: string, batch: MarketMetric[]) {
  if (!batch.length) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const values: unknown[] = [];
    const tuples = batch.map((item, index) => {
      const offset = index * 11;
      values.push(snapshotId, item.sourceRecordId, "US", item.region, item.locality, item.industryCode,
        item.industry, item.referenceYear, item.establishments, item.employees, item.annualPayrollThousands);
      return `(${Array.from({ length: 11 }, (_, column) => `$${offset + column + 1}`).join(",")},'https://www.census.gov/programs-surveys/cbp.html')`;
    });
    await client.query(
      `INSERT INTO dgt_source_market_metrics(snapshot_id,source_record_id,country_code,region,locality,industry_code,industry,reference_year,establishments,employees,annual_payroll_thousands,source_url)
       VALUES ${tuples.join(",")}
       ON CONFLICT(snapshot_id,source_record_id) DO UPDATE SET region=EXCLUDED.region, locality=EXCLUDED.locality,
         industry_code=EXCLUDED.industry_code, industry=EXCLUDED.industry, reference_year=EXCLUDED.reference_year,
         establishments=EXCLUDED.establishments, employees=EXCLUDED.employees,
         annual_payroll_thousands=EXCLUDED.annual_payroll_thousands, source_url=EXCLUDED.source_url, imported_at=now()`,
      values,
    );
    await client.query("UPDATE dgt_source_snapshots SET imported_rows=imported_rows+$2 WHERE id=$1", [snapshotId, batch.length]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function publishSnapshot(source: CatalogSourceKey, snapshotId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const countTable = source === "census_cbp" ? "dgt_source_market_metrics" : "dgt_source_entities";
    const count = await client.query<{ count: string }>(`SELECT count(*)::text AS count FROM ${countTable} WHERE snapshot_id=$1`, [snapshotId]);
    const importedRows = Number(count.rows[0]?.count ?? 0);
    if (!importedRows) throw new Error("No valid rows were imported; an empty source snapshot cannot be published.");
    await client.query("UPDATE dgt_source_snapshots SET status='retired' WHERE source_key=$1 AND status='active'", [source]);
    await client.query(
      "UPDATE dgt_source_snapshots SET status='active', completed_at=now(), imported_rows=$2, error_summary=NULL WHERE id=$1",
      [snapshotId, importedRows],
    );
    await client.query(
      `INSERT INTO dgt_source_active_snapshots(source_key,snapshot_id,activated_at) VALUES($1,$2,now())
       ON CONFLICT(source_key) DO UPDATE SET snapshot_id=EXCLUDED.snapshot_id, activated_at=EXCLUDED.activated_at`,
      [source, snapshotId],
    );
    await client.query(
      `DELETE FROM dgt_source_snapshots
        WHERE source_key=$1 AND status IN ('retired','failed')
          AND id NOT IN (SELECT id FROM dgt_source_snapshots WHERE source_key=$1 AND status='retired' ORDER BY started_at DESC LIMIT 1)`,
      [source],
    );
    await client.query("COMMIT");
    return importedRows;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}

async function markFailed(snapshotId: string, error: unknown) {
  const detail = error instanceof Error ? error.message : "Unknown import failure";
  await pool.query("UPDATE dgt_source_snapshots SET status='failed', error_summary=$2 WHERE id=$1", [snapshotId, bounded(detail, 1000)]);
}

async function main() {
  const args = argsOf(process.argv.slice(2));
  if (args.help) { help(); return; }
  const source = args.source as CatalogSourceKey | undefined;
  const file = args.file ? resolve(args.file) : "";
  const version = bounded(args.version ?? "", 100);
  if (!source || !SOURCE_META[source]) throw new Error("Set --source to osm, companies_house, usaspending or census_cbp.");
  if (!file || !version) throw new Error("Both --file and --version are required.");
  const country = args.country?.toUpperCase();
  if (source === "osm" && country !== "GB" && country !== "US") throw new Error("For OSM imports, set --country=GB or --country=US.");
  if (source !== "osm" && country) throw new Error("--country is only used by OSM regional extract imports.");
  const rowCaps: Record<CatalogSourceKey, number> = {
    osm: 2_000_000,
    companies_house: 7_000_000,
    usaspending: 10_000_000,
    census_cbp: 1_000_000,
  };
  const maxRows = args["max-rows"] ? Number(args["max-rows"]) : rowCaps[source];
  if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 10_000_000) throw new Error("--max-rows must be an integer from 1 to 10,000,000.");
  const lockKey = `dgt-source-import:${source}`;
  const lockClient = await pool.connect();
  try { await lockClient.query("SELECT pg_advisory_lock(hashtext($1))", [lockKey]); }
  catch (error) { lockClient.release(); throw error; }
  let snapshotId: string | undefined;
  let seen = 0;
  let rejected = 0;
  const companyBatch: CompanyRecord[] = [];
  const metricBatch: MarketMetric[] = [];
  try {
    snapshotId = await beginSnapshot(source, version);
    const isPbf = /\.pbf$/i.test(file);
    if (isPbf && source !== "osm") throw new Error(".pbf files can only be used with --source=osm.");
    const parser = isPbf ? readOsmPbf(file) : createReadStream(file).pipe(parseCsv({ columns: true, bom: true, skip_empty_lines: true, relax_quotes: true, relax_column_count: true }));
    for await (const value of parser) {
      if (seen >= maxRows) throw new Error(`Import stopped at the configured ${maxRows.toLocaleString()} row limit; the previous published snapshot remains active.`);
      seen++;
      const row = value as Record<string, unknown>;
      if (source === "census_cbp") {
        const metric = parseMarketMetric(row, version);
        if (metric) metricBatch.push(metric); else rejected++;
        if (metricBatch.length >= 500) { await insertMetricsBatch(snapshotId, metricBatch.splice(0)); }
      } else {
        const record = parseCompany(source, row, version, country);
        if (record) companyBatch.push(record); else rejected++;
        if (companyBatch.length >= 500) { await insertCompanyBatch(snapshotId, source, companyBatch.splice(0)); }
      }
      if (seen % 50000 === 0) console.log(`Read ${seen.toLocaleString()} rows; ${rejected.toLocaleString()} rejected.`);
    }
    if (source === "census_cbp") await insertMetricsBatch(snapshotId, metricBatch);
    else await insertCompanyBatch(snapshotId, source, companyBatch);
    if (rejected) await pool.query("UPDATE dgt_source_snapshots SET rejected_rows=$2 WHERE id=$1", [snapshotId, rejected]);
    const importedRows = await publishSnapshot(source, snapshotId);
    console.log(`Published ${source} snapshot ${version}: ${importedRows.toLocaleString()} records; ${rejected.toLocaleString()} rejected of ${seen.toLocaleString()} rows (limit ${maxRows.toLocaleString()}).`);
  } catch (error) {
    if (snapshotId) await markFailed(snapshotId, error);
    throw error;
  } finally {
    try { await lockClient.query("SELECT pg_advisory_unlock(hashtext($1))", [lockKey]); }
    finally { lockClient.release(); }
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  main().catch(async (error) => {
    console.error(error instanceof Error ? error.message : "Source import failed.");
    await pool.end();
    process.exitCode = 1;
  }).finally(async () => {
    if (process.exitCode === 0 || process.exitCode === undefined) await pool.end();
  });
}
