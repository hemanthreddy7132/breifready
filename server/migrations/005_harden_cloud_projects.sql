-- Round 3 Security Hardening (idempotent follow-up migration for existing and clean databases):
-- 1. Drop plaintext issued_device_token column if present from earlier 004.
-- 2. Ensure sync_seq exists for optimistic concurrency on metadata-only updates.
-- 3. Add 32-byte SHA-256 token hash length checks and status/decision enum CHECK constraints.

ALTER TABLE pairing_sessions DROP COLUMN IF EXISTS issued_device_token;
ALTER TABLE cloud_projects ADD COLUMN IF NOT EXISTS sync_seq INTEGER NOT NULL DEFAULT 1;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cloud_projects_owner_token_hash_len') THEN
    ALTER TABLE cloud_projects
      ADD CONSTRAINT cloud_projects_owner_token_hash_len CHECK (octet_length(owner_token_hash) = 32);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cloud_projects_client_token_hash_len') THEN
    ALTER TABLE cloud_projects
      ADD CONSTRAINT cloud_projects_client_token_hash_len CHECK (octet_length(client_token_hash) = 32);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cloud_projects_approval_status_valid') THEN
    ALTER TABLE cloud_projects
      ADD CONSTRAINT cloud_projects_approval_status_valid
      CHECK (approval_status IN ('draft', 'pending_approval', 'approved', 'clarification_requested'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_approvals_decision_valid') THEN
    ALTER TABLE project_approvals
      ADD CONSTRAINT project_approvals_decision_valid
      CHECK (decision IN ('acknowledged', 'clarification_requested'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'paired_devices_token_hash_len') THEN
    ALTER TABLE paired_devices
      ADD CONSTRAINT paired_devices_token_hash_len CHECK (octet_length(device_token_hash) = 32);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pairing_sessions_code_hash_len') THEN
    ALTER TABLE pairing_sessions
      ADD CONSTRAINT pairing_sessions_code_hash_len CHECK (octet_length(code_hash) = 32);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pairing_sessions_claim_secret_hash_len') THEN
    ALTER TABLE pairing_sessions
      ADD CONSTRAINT pairing_sessions_claim_secret_hash_len
      CHECK (claim_secret_hash IS NULL OR octet_length(claim_secret_hash) = 32);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'pairing_sessions_status_valid') THEN
    ALTER TABLE pairing_sessions
      ADD CONSTRAINT pairing_sessions_status_valid
      CHECK (status IN ('open', 'pending_approval', 'approved', 'denied', 'claimed', 'expired'));
  END IF;
END
$$;
