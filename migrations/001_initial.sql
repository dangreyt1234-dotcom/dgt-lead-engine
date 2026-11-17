-- PostgreSQL 15+. Apply once to a NEW self-hosted database using psql.
-- Never run this automatically at app startup or against managed production.
BEGIN;
CREATE TABLE IF NOT EXISTS dgt_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dgt_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject text NOT NULL UNIQUE,
  workspace_id uuid NOT NULL REFERENCES dgt_workspaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK(role IN ('owner','editor','viewer')),
  label text NOT NULL
);
CREATE INDEX IF NOT EXISTS dgt_memberships_workspace_idx ON dgt_memberships(workspace_id);
CREATE TABLE IF NOT EXISTS dgt_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  workspace_id uuid NOT NULL REFERENCES dgt_workspaces(id) ON DELETE CASCADE,
  role text NOT NULL CHECK(role IN ('editor','viewer')),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS dgt_invites_workspace_idx ON dgt_invites(workspace_id);
COMMIT;
