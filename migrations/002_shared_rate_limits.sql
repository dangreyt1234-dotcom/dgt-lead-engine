-- Shared request counters for API instances using the same PostgreSQL database.
-- Apply once after 001_initial.sql; never run automatically at application startup.
BEGIN;
CREATE TABLE IF NOT EXISTS dgt_rate_limits (
  scope text NOT NULL,
  rate_key text NOT NULL,
  total_hits integer NOT NULL CHECK (total_hits >= 0),
  reset_at timestamptz NOT NULL,
  PRIMARY KEY (scope, rate_key)
);
CREATE INDEX IF NOT EXISTS dgt_rate_limits_reset_at_idx ON dgt_rate_limits(reset_at);
COMMIT;
