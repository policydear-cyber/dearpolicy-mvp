/**
 * The tables of sql/reading-quality.sql (scripts/reading-quality/store-test.ts checks the two match). Recording starts
 * when an admin presses "Start recording" on /admin/reading (or "Open feedback" on /admin/feedback), which creates them, so it needs no database step from
 * anyone. Nothing else ever creates them. Additive and idempotent, under an advisory lock, like lib/admin/invites.ts.
 */
import { pool, query } from "@/lib/db/client";

export const READING_QUALITY_DDL = `CREATE TABLE IF NOT EXISTS reading_report_cards (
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
END $$;`;

export async function recordingStarted(): Promise<boolean> {
  const { rows } = await query<{ present: boolean }>(
    `SELECT bool_and(to_regclass('public.'||t) IS NOT NULL) AS present
       FROM unnest(ARRAY['reading_report_cards','reading_problem_reports','household_reading_choices','reading_layouts']) t`);
  return rows[0]?.present === true;
}

/** These two tables came later: where recording was started before them, the same button adds them. */
const present = async (table: "feedback_notes" | "input_outcomes"): Promise<boolean> =>
  (await query<{ present: boolean }>(`SELECT to_regclass($1) IS NOT NULL AS present`, [`public.${table}`])).rows[0]?.present === true;
export const feedbackOpen = () => present("feedback_notes");
export const inputsRecorded = () => present("input_outcomes");

export async function startRecording(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(73499411)");
    await client.query(READING_QUALITY_DDL);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
