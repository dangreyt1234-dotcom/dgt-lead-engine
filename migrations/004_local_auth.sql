-- PostgreSQL 15+. Optional: only needed when AUTH_PROVIDER=local (self-hosted login).
-- Apply after 001-003 using psql. Never run automatically at app startup.
BEGIN;
CREATE TABLE IF NOT EXISTS dgt_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  disabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dgt_users_email_lower CHECK (email = lower(email))
);
CREATE UNIQUE INDEX IF NOT EXISTS dgt_users_email_idx ON dgt_users(email);
CREATE TABLE IF NOT EXISTS dgt_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES dgt_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS dgt_sessions_user_idx ON dgt_sessions(user_id);
CREATE INDEX IF NOT EXISTS dgt_sessions_expiry_idx ON dgt_sessions(expires_at);
COMMIT;
