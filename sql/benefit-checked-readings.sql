-- A document's checked reading, kept so a new server instance does not have to work it out again.
--
-- Reading a policy into the benefit table has two parts: the model reads the pages once (benefit_readings), and every time
-- the table is shown that stored reading is checked against the document's pages (lib/benefit-table/service.ts
-- checkStored). The check is a pure function of the stored reading, the document's pages, its name and the code. Until now
-- its result was remembered only in the memory of one server instance, so every cold instance (after a deploy or a quiet
-- hour) worked it out again for every document: about 4.8 s of the 5.4 s Payments took on its first load after idle, and the
-- same wait on Coverage, Home and Ask.
--
-- This table is the same memory, shared. One row per document: the checked reading, the hash of everything it was worked
-- out from (the reading, the pages' fingerprint, the document's id, name and people, as checkKey computes it) and the id of
-- the deploy whose code worked it out. A row is used only when its hash and deploy match what the server computes now, so a
-- re-read, an edited page, a renamed person or new code never find an old answer: it cannot be stale, only absent.
--
-- Written only by the server, through the trusted connection; browser sessions get no privilege at all. The row names its
-- document and is deleted with it (ON DELETE CASCADE, and it is listed in lib/lifecycle/content-scrub.ts
-- DOCUMENT_CONTENT_TABLES), because it holds what was read from the document.
--
-- Additive only: one new table. Requires sql/schema.sql (policies, accounts). Code deployed before this file is applied
-- works exactly as before (the lookup fails quietly and the check is worked out as it always was).
-- Rollback: DROP TABLE IF EXISTS benefit_checked_readings;
CREATE TABLE IF NOT EXISTS benefit_checked_readings (
  policy_id uuid PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- checkKey(): a hash of the stored reading, the pages' fingerprint, and the document's id, name and people.
  check_key text NOT NULL,
  -- The deploy whose code worked the check out (VERCEL_DEPLOYMENT_ID); a row from another deploy is never used.
  build text NOT NULL,
  checked jsonb NOT NULL,
  stored_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_benefit_checked_readings_account ON benefit_checked_readings(account_id);

-- Service-only, like every other infrastructure table (sql/infrastructure-rls.sql).
ALTER TABLE benefit_checked_readings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS benefit_checked_readings_no_client_access ON benefit_checked_readings;
CREATE POLICY benefit_checked_readings_no_client_access ON benefit_checked_readings FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
REVOKE ALL ON benefit_checked_readings FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE 'REVOKE ALL ON benefit_checked_readings FROM anon'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE 'REVOKE ALL ON benefit_checked_readings FROM authenticated'; END IF;
END $$;
