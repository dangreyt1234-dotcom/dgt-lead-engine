-- PostgreSQL 15+. Stores each workspace's own outgoing mailbox (SMTP) connection.
-- Apply after 001-004 using psql. Never run automatically at app startup.
-- The password is stored encrypted (AES-256-GCM, key from MAIL_ENCRYPTION_KEY); it is never returned by the API.
BEGIN;
CREATE TABLE IF NOT EXISTS dgt_mailboxes (
  workspace_id uuid PRIMARY KEY REFERENCES dgt_workspaces(id) ON DELETE CASCADE,
  from_email text NOT NULL,
  smtp_host text NOT NULL,
  smtp_port integer NOT NULL CHECK (smtp_port IN (25, 465, 587, 2525)),
  username text NOT NULL,
  password_enc text NOT NULL,
  verified_at timestamptz,
  code_hash text,
  code_expires_at timestamptz,
  code_attempts integer NOT NULL DEFAULT 0,
  code_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
