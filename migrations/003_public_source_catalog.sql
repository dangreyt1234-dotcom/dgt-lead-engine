-- Shared, owner-imported public-source snapshots. No customer workspace data
-- is stored here. Apply once after 002_shared_rate_limits.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS dgt_source_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_key text NOT NULL,
  source_version text NOT NULL,
  source_url text NOT NULL,
  license_notice text NOT NULL,
  status text NOT NULL,
  imported_rows bigint NOT NULL DEFAULT 0,
  rejected_rows bigint NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  error_summary text,
  CONSTRAINT dgt_source_snapshots_source_version_unique UNIQUE (source_key, source_version),
  CONSTRAINT dgt_source_snapshots_source_check CHECK (source_key IN ('osm','companies_house','usaspending','census_cbp')),
  CONSTRAINT dgt_source_snapshots_status_check CHECK (status IN ('importing','active','retired','failed')),
  CONSTRAINT dgt_source_snapshots_imported_rows_check CHECK (imported_rows >= 0),
  CONSTRAINT dgt_source_snapshots_rejected_rows_check CHECK (rejected_rows >= 0)
);

CREATE TABLE IF NOT EXISTS dgt_source_active_snapshots (
  source_key text NOT NULL,
  snapshot_id uuid NOT NULL REFERENCES dgt_source_snapshots(id) ON DELETE CASCADE,
  activated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dgt_source_active_snapshots_pkey PRIMARY KEY (source_key),
  CONSTRAINT dgt_source_active_snapshots_snapshot_id_key UNIQUE (snapshot_id),
  CONSTRAINT dgt_source_active_snapshots_source_check CHECK (source_key IN ('osm','companies_house','usaspending','census_cbp'))
);

CREATE TABLE IF NOT EXISTS dgt_source_entities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id uuid NOT NULL REFERENCES dgt_source_snapshots(id) ON DELETE CASCADE,
  source_key text NOT NULL,
  source_record_id text NOT NULL,
  company text NOT NULL,
  industry text NOT NULL DEFAULT '',
  country_code text NOT NULL,
  region text NOT NULL DEFAULT '',
  locality text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  website text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  latitude double precision,
  longitude double precision,
  source_url text NOT NULL,
  evidence text NOT NULL,
  source_updated_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dgt_source_entities_snapshot_record_unique UNIQUE (snapshot_id, source_record_id),
  CONSTRAINT dgt_source_entities_source_check CHECK (source_key IN ('osm','companies_house','usaspending')),
  CONSTRAINT dgt_source_entities_country_check CHECK (country_code IN ('GB','US')),
  CONSTRAINT dgt_source_entities_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CONSTRAINT dgt_source_entities_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);
CREATE INDEX IF NOT EXISTS dgt_source_entities_snapshot_idx
  ON dgt_source_entities(snapshot_id, source_key);
CREATE INDEX IF NOT EXISTS dgt_source_entities_country_idx
  ON dgt_source_entities(country_code, lower(region), lower(locality));
CREATE INDEX IF NOT EXISTS dgt_source_entities_search_idx
  ON dgt_source_entities USING gin
  (to_tsvector('simple', coalesce(company,'') || ' ' || coalesce(industry,'') || ' ' || coalesce(evidence,'')));

CREATE TABLE IF NOT EXISTS dgt_source_market_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id uuid NOT NULL REFERENCES dgt_source_snapshots(id) ON DELETE CASCADE,
  source_record_id text NOT NULL,
  country_code text NOT NULL DEFAULT 'US',
  region text NOT NULL,
  locality text NOT NULL DEFAULT '',
  industry_code text NOT NULL,
  industry text NOT NULL,
  reference_year integer NOT NULL,
  establishments bigint,
  employees bigint,
  annual_payroll_thousands bigint,
  source_url text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dgt_source_metrics_snapshot_record_unique UNIQUE (snapshot_id, source_record_id),
  CONSTRAINT dgt_source_metrics_country_check CHECK (country_code = 'US'),
  CONSTRAINT dgt_source_metrics_year_check CHECK (reference_year BETWEEN 1900 AND 2200),
  CONSTRAINT dgt_source_metrics_establishments_check CHECK (establishments IS NULL OR establishments >= 0),
  CONSTRAINT dgt_source_metrics_employees_check CHECK (employees IS NULL OR employees >= 0),
  CONSTRAINT dgt_source_metrics_payroll_check CHECK (annual_payroll_thousands IS NULL OR annual_payroll_thousands >= 0)
);
CREATE INDEX IF NOT EXISTS dgt_source_metrics_snapshot_region_idx
  ON dgt_source_market_metrics(snapshot_id, lower(region), lower(locality));
CREATE INDEX IF NOT EXISTS dgt_source_metrics_industry_idx
  ON dgt_source_market_metrics(snapshot_id, lower(industry), reference_year);

COMMIT;
