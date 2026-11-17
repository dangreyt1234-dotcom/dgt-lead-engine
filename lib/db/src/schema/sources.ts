import {
  bigint,
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const sourceSnapshotsTable = pgTable("dgt_source_snapshots", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceKey: text("source_key").notNull(),
  sourceVersion: text("source_version").notNull(),
  sourceUrl: text("source_url").notNull(),
  licenseNotice: text("license_notice").notNull(),
  status: text("status").notNull(),
  importedRows: bigint("imported_rows", { mode: "number" }).notNull().default(0),
  rejectedRows: bigint("rejected_rows", { mode: "number" }).notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  errorSummary: text("error_summary"),
}, (table) => [
  unique("dgt_source_snapshots_source_version_unique").on(table.sourceKey, table.sourceVersion),
  check("dgt_source_snapshots_source_check", sql`${table.sourceKey} in ('osm','companies_house','usaspending','census_cbp')`),
  check("dgt_source_snapshots_status_check", sql`${table.status} in ('importing','active','retired','failed')`),
  check("dgt_source_snapshots_imported_rows_check", sql`${table.importedRows} >= 0`),
  check("dgt_source_snapshots_rejected_rows_check", sql`${table.rejectedRows} >= 0`),
]);

export const sourceActiveSnapshotsTable = pgTable("dgt_source_active_snapshots", {
  sourceKey: text("source_key").notNull(),
  snapshotId: uuid("snapshot_id").notNull().references(() => sourceSnapshotsTable.id, { onDelete: "cascade" }).unique(),
  activatedAt: timestamp("activated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.sourceKey], name: "dgt_source_active_snapshots_pkey" }),
  check("dgt_source_active_snapshots_source_check", sql`${table.sourceKey} in ('osm','companies_house','usaspending','census_cbp')`),
]);

export const sourceEntitiesTable = pgTable("dgt_source_entities", {
  id: uuid("id").defaultRandom().primaryKey(),
  snapshotId: uuid("snapshot_id").notNull().references(() => sourceSnapshotsTable.id, { onDelete: "cascade" }),
  sourceKey: text("source_key").notNull(),
  sourceRecordId: text("source_record_id").notNull(),
  company: text("company").notNull(),
  industry: text("industry").notNull().default(""),
  countryCode: text("country_code").notNull(),
  region: text("region").notNull().default(""),
  locality: text("locality").notNull().default(""),
  postalCode: text("postal_code").notNull().default(""),
  website: text("website").notNull().default(""),
  email: text("email").notNull().default(""),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  sourceUrl: text("source_url").notNull(),
  evidence: text("evidence").notNull(),
  sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("dgt_source_entities_snapshot_record_unique").on(table.snapshotId, table.sourceRecordId),
  index("dgt_source_entities_snapshot_idx").on(table.snapshotId, table.sourceKey),
  index("dgt_source_entities_country_idx").on(table.countryCode, sql`lower(${table.region})`, sql`lower(${table.locality})`),
  index("dgt_source_entities_search_idx").using(
    "gin",
    sql`to_tsvector('simple', coalesce(${table.company},'') || ' ' || coalesce(${table.industry},'') || ' ' || coalesce(${table.evidence},''))`,
  ),
  check("dgt_source_entities_source_check", sql`${table.sourceKey} in ('osm','companies_house','usaspending')`),
  check("dgt_source_entities_country_check", sql`${table.countryCode} in ('GB','US')`),
  check("dgt_source_entities_latitude_check", sql`${table.latitude} IS NULL OR ${table.latitude} BETWEEN -90 AND 90`),
  check("dgt_source_entities_longitude_check", sql`${table.longitude} IS NULL OR ${table.longitude} BETWEEN -180 AND 180`),
]);

export const sourceMarketMetricsTable = pgTable("dgt_source_market_metrics", {
  id: uuid("id").defaultRandom().primaryKey(),
  snapshotId: uuid("snapshot_id").notNull().references(() => sourceSnapshotsTable.id, { onDelete: "cascade" }),
  sourceRecordId: text("source_record_id").notNull(),
  countryCode: text("country_code").notNull().default("US"),
  region: text("region").notNull(),
  locality: text("locality").notNull().default(""),
  industryCode: text("industry_code").notNull(),
  industry: text("industry").notNull(),
  referenceYear: integer("reference_year").notNull(),
  establishments: bigint("establishments", { mode: "number" }),
  employees: bigint("employees", { mode: "number" }),
  annualPayrollThousands: bigint("annual_payroll_thousands", { mode: "number" }),
  sourceUrl: text("source_url").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("dgt_source_metrics_snapshot_record_unique").on(table.snapshotId, table.sourceRecordId),
  index("dgt_source_metrics_snapshot_region_idx").on(table.snapshotId, sql`lower(${table.region})`, sql`lower(${table.locality})`),
  index("dgt_source_metrics_industry_idx").on(table.snapshotId, sql`lower(${table.industry})`, table.referenceYear),
  check("dgt_source_metrics_country_check", sql`${table.countryCode} = 'US'`),
  check("dgt_source_metrics_year_check", sql`${table.referenceYear} BETWEEN 1900 AND 2200`),
  check("dgt_source_metrics_establishments_check", sql`${table.establishments} IS NULL OR ${table.establishments} >= 0`),
  check("dgt_source_metrics_employees_check", sql`${table.employees} IS NULL OR ${table.employees} >= 0`),
  check("dgt_source_metrics_payroll_check", sql`${table.annualPayrollThousands} IS NULL OR ${table.annualPayrollThousands} >= 0`),
]);
