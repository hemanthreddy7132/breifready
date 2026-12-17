-- Round 3: Cloud Version History, Client Approvals, Live Workspace, and Secure Device Pairing
CREATE TABLE IF NOT EXISTS cloud_projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_token_hash BYTEA UNIQUE NOT NULL,
  client_token_hash BYTEA UNIQUE NOT NULL,
  title TEXT NOT NULL,
  latest_version INTEGER NOT NULL DEFAULT 1,
  sync_seq INTEGER NOT NULL DEFAULT 1,
  approval_status TEXT NOT NULL DEFAULT 'draft',
  approved_version INTEGER,
  chain_json JSONB NOT NULL,
  private_notes TEXT NOT NULL DEFAULT '',
  progress_updates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  client_answers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_unread_events INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cloud_projects_expires_at ON cloud_projects (expires_at);

CREATE TABLE IF NOT EXISTS project_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES cloud_projects(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  decision TEXT NOT NULL,
  client_name TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_approvals_project_id ON project_approvals (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS paired_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES cloud_projects(id) ON DELETE CASCADE,
  device_token_hash BYTEA UNIQUE NOT NULL,
  device_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_paired_devices_project_id ON paired_devices (project_id);

CREATE TABLE IF NOT EXISTS pairing_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES cloud_projects(id) ON DELETE CASCADE,
  code_hash BYTEA UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  requested_device_name TEXT NOT NULL DEFAULT '',
  claim_secret_hash BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pairing_sessions_project_id ON pairing_sessions (project_id);
CREATE INDEX IF NOT EXISTS idx_pairing_sessions_expires_at ON pairing_sessions (expires_at);
