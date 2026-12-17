-- Migration 002: shareable client questionnaires (Round 3, Stage 3).
-- Backward compatible: only adds new tables and indexes; 001 (briefs) is untouched, and code
-- that does not know these tables keeps working. Safe to run more than once.
--
-- Tokens are never stored: only SHA-256 hashes (32 bytes) of the client and owner tokens.

CREATE TABLE IF NOT EXISTS questionnaires (
  id BIGSERIAL PRIMARY KEY,
  client_token_hash BYTEA NOT NULL,
  owner_token_hash BYTEA NOT NULL,
  title TEXT NOT NULL,
  note TEXT NULL,
  questions_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  answered_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  reopened_count INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT questionnaires_client_hash_len CHECK (octet_length(client_token_hash) = 32),
  CONSTRAINT questionnaires_owner_hash_len CHECK (octet_length(owner_token_hash) = 32),
  CONSTRAINT questionnaires_title_len CHECK (char_length(title) BETWEEN 1 AND 120),
  CONSTRAINT questionnaires_note_len CHECK (note IS NULL OR char_length(note) <= 1000)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_questionnaires_client_token_hash ON questionnaires (client_token_hash);
CREATE UNIQUE INDEX IF NOT EXISTS idx_questionnaires_owner_token_hash ON questionnaires (owner_token_hash);
CREATE INDEX IF NOT EXISTS idx_questionnaires_expires_at ON questionnaires (expires_at);

CREATE TABLE IF NOT EXISTS questionnaire_answers (
  id BIGSERIAL PRIMARY KEY,
  questionnaire_id BIGINT NOT NULL REFERENCES questionnaires (id) ON DELETE CASCADE,
  answers_json JSONB NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_questionnaire_answers_questionnaire_id ON questionnaire_answers (questionnaire_id, submitted_at DESC);
