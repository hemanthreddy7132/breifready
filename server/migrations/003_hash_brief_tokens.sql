-- Migration 003: saved-brief tokens are stored as SHA-256 hashes, like questionnaire tokens
-- (Round 3, Stage 6).
--
-- Backward compatible with the code deployed before it, which still writes and reads
-- briefs.token in plain text:
--   * token_hash is added and backfilled for every existing row;
--   * a trigger fills token_hash whenever a row is written with a plain token, so links saved by
--     the old code during the deploy also work with the new code;
--   * briefs.token stays (now nullable): the old code keeps working until the new code replaces it.
-- The new code writes only token_hash (token is NULL) and looks links up by hash.
-- Safe to run more than once. Rows saved before this migration keep their plain token until they
-- expire (at most 30 days); nothing reads it any more.

ALTER TABLE briefs ADD COLUMN IF NOT EXISTS token_hash BYTEA;

UPDATE briefs
SET token_hash = sha256(convert_to(token, 'UTF8'))
WHERE token_hash IS NULL AND token IS NOT NULL;

CREATE OR REPLACE FUNCTION briefs_fill_token_hash() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.token IS NOT NULL THEN
    NEW.token_hash := sha256(convert_to(NEW.token, 'UTF8'));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS briefs_fill_token_hash ON briefs;
CREATE TRIGGER briefs_fill_token_hash
  BEFORE INSERT OR UPDATE OF token ON briefs
  FOR EACH ROW EXECUTE FUNCTION briefs_fill_token_hash();

ALTER TABLE briefs ALTER COLUMN token DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_briefs_token_hash ON briefs (token_hash);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'briefs_token_hash_valid') THEN
    ALTER TABLE briefs ADD CONSTRAINT briefs_token_hash_valid
      CHECK (token_hash IS NOT NULL AND octet_length(token_hash) = 32);
  END IF;
END;
$$;
