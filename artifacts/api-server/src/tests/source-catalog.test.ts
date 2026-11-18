import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "@workspace/db";
import { parseCompany, parseMarketMetric } from "../cli/import-source-data";
import { importPublicCandidate, isExcluded, mergeSourceRows, offerTerms, searchPublicSources } from "../domain/source-catalog";
import { emptyDocument } from "../domain/model";

test("OpenStreetMap CSV rows retain source evidence and discard named email addresses", () => {
  const record = parseCompany("osm", {
    id: "way/405",
    name: "Harbour Bakery",
    shop: "bakery",
    "addr:city": "Bristol",
    "addr:county": "Somerset",
    "addr:postcode": "BS1 4AA",
    website: "harbour.example",
    email: "owner@harbour.example",
  }, "uk-2026-11", "GB");
  assert.ok(record);
  assert.equal(record.company, "Harbour Bakery");
  assert.equal(record.sourceUrl, "https://www.openstreetmap.org/way/405");
  assert.equal(record.website, "https://harbour.example/");
  assert.equal(record.email, "");
  assert.match(record.evidence, /bakery/);
  assert.equal(record.countryCode, "GB");
});

test("Companies House CSV mapping keeps the live register page and SIC evidence", () => {
  const record = parseCompany("companies_house", {
    CompanyName: "Northstar Design Ltd",
    CompanyNumber: "08123456",
    CompanyStatus: "Active",
    "SICCode.SicText_1": "62020 - Information technology consultancy activities",
    "RegAddress.PostTown": "Leeds",
    "RegAddress.County": "West Yorkshire",
    "RegAddress.PostCode": "LS1 1AA",
  }, "2026-11");
  assert.ok(record);
  assert.equal(record.countryCode, "GB");
  assert.equal(record.sourceUrl, "https://find-and-update.company-information.service.gov.uk/company/08123456");
  assert.match(record.industry, /62020/);
  assert.equal(parseCompany("companies_house", { CompanyName: "Closed Ltd", CompanyNumber: "09999999", CompanyStatus: "Dissolved" }, "2026-11"), null);
});

test("USAspending rows are deduplicated by recipient identity, not award ID", () => {
  const row = {
    "Award ID": "CONT_AWD_100",
    "Recipient Name": "Cedar Systems LLC",
    "Recipient UEI": "ABC123XYZ",
    "Recipient Location City Name": "Austin",
    "Recipient Location State Name": "Texas",
    "Recipient Location ZIP5": "73301",
    "NAICS Code": "541512",
    "NAICS Description": "Computer Systems Design Services",
  };
  const first = parseCompany("usaspending", row, "fy2026-q4");
  const second = parseCompany("usaspending", { ...row, "Award ID": "CONT_AWD_101" }, "fy2026-q4");
  assert.ok(first && second);
  assert.equal(first.sourceRecordId, second.sourceRecordId);
  assert.match(first.sourceUrl, /CONT_AWD_100/);
  assert.equal(first.email, "");
  assert.match(first.evidence, /federal award/);
});

test("Census CSV mapping produces aggregate market metrics, never a lead", () => {
  const metric = parseMarketMetric({
    YEAR: "2023",
    STATE: "48",
    STATE_NAME: "Texas",
    COUNTY: "453",
    COUNTY_NAME: "Travis County",
    NAICS2022: "541512",
    NAICS2022_LABEL: "Computer Systems Design Services",
    ESTAB: "1350",
    EMP: "24000",
    PAYANN: "3200000",
  }, "2023");
  assert.ok(metric);
  assert.equal(metric.region, "Texas");
  assert.equal(metric.locality, "Travis County");
  assert.equal(metric.establishments, 1350);
  assert.equal(metric.employees, 24000);
  assert.match(metric.sourceUrl, /census.gov/);
});

test("public-source search deduplicates websites but keeps cross-source citations", () => {
  const rows = [
    {
      id: "a", source_key: "osm", source_record_id: "node/100", company: "Harbour Bakery",
      industry: "bakery", country_code: "GB", region: "Somerset", locality: "Bristol",
      website: "https://harbour.example", email: "", source_url: "https://www.openstreetmap.org/node/100",
      evidence: "OSM map category is bakery.", source_version: "gb-2026-11", license_notice: "ODbL",
    },
    {
      id: "b", source_key: "companies_house", source_record_id: "08123456", company: "Harbour Bakery Ltd",
      industry: "Bakery activities", country_code: "GB", region: "Somerset", locality: "Bristol",
      website: "https://www.harbour.example", email: "", source_url: "https://find-and-update.company-information.service.gov.uk/company/08123456",
      evidence: "Companies House lists a bakery SIC.", source_version: "2026-11", license_notice: "OGL",
    },
  ];
  const merged = mergeSourceRows(rows);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]!.sources.length, 2);
  assert.equal(merged[0]!.sources[0]!.recordId, "a");
});

test("public-source results are target-scoped and copy only into the supplied private workspace", async (t) => {
  const client = await pool.connect();
  const snapshotId = randomUUID();
  const entityId = randomUUID();
  const version = `test-${randomUUID()}`;
  await client.query("BEGIN");
  t.after(async () => {
    await client.query("ROLLBACK");
    client.release();
  });
  await client.query(
    `INSERT INTO dgt_source_snapshots(id,source_key,source_version,source_url,license_notice,status,imported_rows)
     VALUES($1,'osm',$2,'https://www.openstreetmap.org/copyright','ODbL test fixture','active',1)`,
    [snapshotId, version],
  );
  await client.query(
    `INSERT INTO dgt_source_active_snapshots(source_key,snapshot_id) VALUES('osm',$1)
     ON CONFLICT(source_key) DO UPDATE SET snapshot_id=EXCLUDED.snapshot_id`,
    [snapshotId],
  );
  await client.query(
    `INSERT INTO dgt_source_entities(id,snapshot_id,source_key,source_record_id,company,industry,country_code,region,locality,website,source_url,evidence)
     VALUES($1,$2,'osm','node/90001','Harbour Cafe','cafe','GB','Somerset','Bristol','https://harbour-cafe.example','https://www.openstreetmap.org/node/90001','OSM map category cafe at Bristol; public source row.')`,
    [entityId, snapshotId],
  );

  const doc = emptyDocument();
  doc.analysis = {
    confirmed: true,
    industries: ["Hospitality"],
    keywords: ["restaurant"],
    regions: ["United Kingdom"],
    rationale: "Approved test target.",
  };
  const result = await searchPublicSources(client, doc.analysis, { region: "United Kingdom", sources: ["osm"], limit: 10 });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0]!.sources[0]!.recordId, entityId);
  assert.match(result.results[0]!.scoreReasons.join(" "), /Hospitality/);

  // "Never show" removes it; a profile that sells something unrelated hides it as a weak match unless asked.
  const excluded = await searchPublicSources(client, { ...doc.analysis, excludeTerms: ["cafe"] }, { region: "United Kingdom", sources: ["osm"], limit: 10 });
  assert.equal(excluded.results.length, 0);
  const profile = { description: "We sell design templates", services: "Design templates, Brand kits", icp: "freelance designers" };
  const hidden = await searchPublicSources(client, doc.analysis, { region: "United Kingdom", sources: ["osm"], limit: 10 }, profile);
  assert.equal(hidden.results.length, 0);
  assert.match(hidden.message, /weak/i);
  const shown = await searchPublicSources(client, doc.analysis, { region: "United Kingdom", sources: ["osm"], limit: 10, includeWeak: true }, profile);
  assert.equal(shown.results.length, 1);
  assert.ok(shown.results[0]!.qualityScore < 45);
  const typed = await searchPublicSources(client, { ...doc.analysis, companyTypes: ["cafe"] }, { region: "United Kingdom", sources: ["osm"], limit: 10 }, profile);
  assert.equal(typed.results.length, 1);
  const wrongType = await searchPublicSources(client, { ...doc.analysis, companyTypes: ["hotel"] }, { region: "United Kingdom", sources: ["osm"], limit: 10 });
  assert.equal(wrongType.results.length, 0);

  const saved = emptyDocument();
  saved.analysis = doc.analysis;
  const lead = await importPublicCandidate(client, saved, [entityId]);
  assert.equal(lead.status, "review");
  assert.equal(saved.leads.length, 1);
  assert.equal(doc.leads.length, 0);
  assert.match(lead.provenance, /OpenStreetMap/);
  await assert.rejects(() => importPublicCandidate(client, saved, [entityId]), /matching/);
});

test("offer terms come from the customer's own services and never include filler words", () => {
  const terms = offerTerms({ description: "We sell good quality design templates", services: "Design templates, Brand kits", icp: "freelance designers" });
  assert.ok(terms.includes("design templates"));
  assert.ok(terms.includes("brand kits"));
  assert.ok(terms.includes("freelance"));
  assert.ok(!terms.includes("quality"));
  assert.deepEqual(offerTerms(undefined), []);
});

test("never-show terms match whole words only", () => {
  assert.equal(isExcluded({ company: "The Works Cafe", industry: "cafe" }, ["cafe"]), true);
  assert.equal(isExcluded({ company: "Publicity Ltd", industry: "marketing" }, ["pub"]), false);
  assert.equal(isExcluded({ company: "Harbour Hotel", industry: "hotel" }, []), false);
});
