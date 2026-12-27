-- Learning from reading mistakes (never from what a document says), so a weakness one household's upload shows becomes one
-- general fix for every household. Six tables, all written and read only by the server.
--
--   reading_report_cards    one row per document: what kind of file it was and which kinds of problem its reading had, as
--                           fixed codes (lib/reading-quality/problems.ts). No name, amount, policy number or wording.
--   reading_problem_reports what a person told us looks wrong ("Something wrong?"). The note is their own words, so it is
--                           personal data: shown only in the admin console and deleted 90 days after it was sent.
--   household_reading_choices whether the household agreed to share masked page layouts. No row means no.
--   reading_layouts         a document's masked pages: every word but a fixed list of ordinary insurance words is written
--                           as x, every digit as 9 (lib/reading-quality/masked-layout.ts). Only for a household that
--                           agreed, only for a document whose reading had a problem; deleted after 180 days, at once when
--                           the household changes its mind, and with the document.
--
-- Every row goes with its document (lib/lifecycle/content-scrub.ts) and with its household (ON DELETE CASCADE).
-- Additive only: six new tables. Requires sql/schema.sql (accounts, policies, family_members). Code deployed before this
-- file is applied works as before: nothing is recorded, and a report goes to the server log as it did.
-- Rollback: DROP TABLE IF EXISTS input_outcomes, feedback_notes, reading_layouts, household_reading_choices, reading_problem_reports, reading_report_cards;
CREATE TABLE IF NOT EXISTS reading_report_cards (
  policy_id uuid PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('read', 'read_in_part', 'not_read')),
  file_kind text NOT NULL CHECK (file_kind IN ('pdf', 'scan', 'photo', 'word', 'unknown')),
  page_count integer NOT NULL DEFAULT 0 CHECK (page_count >= 0),
  scanned_pages integer NOT NULL DEFAULT 0 CHECK (scanned_pages >= 0),
  problems text[] NOT NULL DEFAULT '{}',
  read_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reading_report_cards_account ON reading_report_cards(account_id);

CREATE TABLE IF NOT EXISTS reading_problem_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- The document it is about (from Documents) or the person whose cover it is about (from Coverage).
  policy_id uuid REFERENCES policies(id) ON DELETE CASCADE,
  family_member_id uuid REFERENCES family_members(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('wrong_amount', 'wrong_person', 'missing_benefit', 'wrong_date', 'something_else')),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed', 'closed')),
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (policy_id IS NOT NULL OR family_member_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_reading_problem_reports_account ON reading_problem_reports(account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reading_problem_reports_policy ON reading_problem_reports(policy_id);
CREATE INDEX IF NOT EXISTS idx_reading_problem_reports_member ON reading_problem_reports(family_member_id);

CREATE TABLE IF NOT EXISTS household_reading_choices (
  account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  share_layouts boolean NOT NULL DEFAULT false,
  -- Which wording the owner agreed to (lib/reading-quality/sharing.ts): a changed wording asks again.
  wording_version text NOT NULL,
  chosen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reading_layouts (
  policy_id uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  page_number integer NOT NULL,
  layout text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (policy_id, page_number)
);
CREATE INDEX IF NOT EXISTS idx_reading_layouts_account ON reading_layouts(account_id);

-- What a person wrote in "Share feedback" (every page). Their own words, so personal data: shown only in the admin console
-- and deleted 90 days after it was sent. Who in the household sent it is not kept.
CREATE TABLE IF NOT EXISTS feedback_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('idea', 'problem', 'like')),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  handled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedback_notes_account ON feedback_notes(account_id, created_at DESC);

-- How each question, upload, correction or typed detail went, in fixed codes (lib/inputs/kinds.ts): never what was typed,
-- asked or answered. Deleted after 180 days.
CREATE TABLE IF NOT EXISTS input_outcomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  input text NOT NULL,
  place text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('answered', 'not_found', 'asked_back', 'saved', 'refused', 'failed', 'cancelled')),
  problems text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Also upgrade an existing optional recorder on the administrator's explicit start/upgrade.
ALTER TABLE input_outcomes DROP CONSTRAINT IF EXISTS input_outcomes_outcome_check;
ALTER TABLE input_outcomes ADD CONSTRAINT input_outcomes_outcome_check
  CHECK (outcome IN ('answered', 'not_found', 'asked_back', 'saved', 'refused', 'failed', 'cancelled'));
CREATE INDEX IF NOT EXISTS idx_input_outcomes_created ON input_outcomes(created_at);
CREATE INDEX IF NOT EXISTS idx_input_outcomes_account ON input_outcomes(account_id);

-- Service-only, like every other infrastructure table (sql/infrastructure-rls.sql).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reading_report_cards', 'reading_problem_reports', 'household_reading_choices', 'reading_layouts', 'feedback_notes', 'input_outcomes'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_no_client_access', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO PUBLIC USING (false) WITH CHECK (false)', t || '_no_client_access', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon', t); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t); END IF;
  END LOOP;
END $$;
