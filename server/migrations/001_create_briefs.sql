-- Migration 001: Create briefs table for optional "Save brief" persistence
CREATE TABLE IF NOT EXISTS briefs (
  id BIGSERIAL PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  brief_json JSONB NOT NULL,
  checklist_json JSONB NOT NULL,
  questions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  original_request TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX IF NOT EXISTS idx_briefs_token ON briefs (token);
CREATE INDEX IF NOT EXISTS idx_briefs_expires_at ON briefs (expires_at);
