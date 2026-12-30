-- Optional review-only migration. Do not apply to production until disclosure, consent and release gates.

CREATE TABLE IF NOT EXISTS daily_learning_observations (
  review_day date NOT NULL,
  problem_key text NOT NULL CHECK (problem_key IN ('question.ask.failed','answer.amount_removed','answer.wording_removed','answer.earlier_answer_replaced','guided_lookup.guided.conflict','guided_lookup.guided.citation_held','guided_lookup.guided.failed','document.upload.failed','document.upload.refused','document.reread.failed','document.reread.refused','claim_paper.evidence.failed','claim_paper.evidence.refused','detail.family.failed','detail.household.failed','detail.renewal.failed','detail.family.refused','detail.household.refused','detail.renewal.refused','correction.family.saved','correction.household.saved','correction.benefit.saved','correction.figure.saved','correction.cover.saved','correction.person.saved','correction.document.saved','correction.renewal.saved','correction.family.failed','correction.household.failed','correction.benefit.failed','correction.figure.failed','correction.cover.failed','correction.person.failed','correction.document.failed','correction.renewal.failed','reading.not_read','reading.service_down','reading.read_in_part','reading.list_shortened','reading.pages_not_checked','reading.type_unknown','reading.insurer','reading.product','reading.policyholder','reading.policy_number','reading.start_date','reading.end_date','reading.person','reading.person_not_matched','reading.sample_page','reading.premium','reading.amount_not_confirmed','reading.benefits_not_read','reading.benefit_row_not_found','reading.benefit_amount','reading.benefit_column','reading.benefit_currency','reading.benefit_in_thousands','reading.benefit_share','reading.other_benefit','reading.other_detail')),
  source text NOT NULL CHECK (source IN ('input_events','latest_document_snapshot')),
  households integer NOT NULL CHECK (households>=3),
  times integer NOT NULL CHECK (times>=households),
  denominator integer NOT NULL CHECK (denominator>=times),
  evidence_version text NOT NULL CHECK (evidence_version='daily-v1'),
  CHECK ((source='latest_document_snapshot') = (problem_key LIKE 'reading.%')),
  PRIMARY KEY(review_day,problem_key)
);
CREATE TABLE IF NOT EXISTS daily_learning_tasks (
  problem_key text PRIMARY KEY CHECK (problem_key IN ('question.ask.failed','answer.amount_removed','answer.wording_removed','answer.earlier_answer_replaced','guided_lookup.guided.conflict','guided_lookup.guided.citation_held','guided_lookup.guided.failed','document.upload.failed','document.upload.refused','document.reread.failed','document.reread.refused','claim_paper.evidence.failed','claim_paper.evidence.refused','detail.family.failed','detail.household.failed','detail.renewal.failed','detail.family.refused','detail.household.refused','detail.renewal.refused','correction.family.saved','correction.household.saved','correction.benefit.saved','correction.figure.saved','correction.cover.saved','correction.person.saved','correction.document.saved','correction.renewal.saved','correction.family.failed','correction.household.failed','correction.benefit.failed','correction.figure.failed','correction.cover.failed','correction.person.failed','correction.document.failed','correction.renewal.failed','reading.not_read','reading.service_down','reading.read_in_part','reading.list_shortened','reading.pages_not_checked','reading.type_unknown','reading.insurer','reading.product','reading.policyholder','reading.policy_number','reading.start_date','reading.end_date','reading.person','reading.person_not_matched','reading.sample_page','reading.premium','reading.amount_not_confirmed','reading.benefits_not_read','reading.benefit_row_not_found','reading.benefit_amount','reading.benefit_column','reading.benefit_currency','reading.benefit_in_thousands','reading.benefit_share','reading.other_benefit','reading.other_detail')),
  created_day date NOT NULL,
  allocated_day date NOT NULL,
  reviewed_through_day date,
  area text NOT NULL CHECK (area IN ('QA','Accuracy','Engineering')),
  severity text NOT NULL CHECK (severity IN ('P1','P2')),
  state text NOT NULL DEFAULT 'found' CHECK (state IN ('found','fixing','ready_for_qa','live','settled')),

  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_learning_tasks_day ON daily_learning_tasks(created_day);
CREATE INDEX IF NOT EXISTS daily_learning_tasks_allocation ON daily_learning_tasks(allocated_day);
-- Service-owned membership revision: no consent table access or optional advisory lock in auth/transfer trigger.
ALTER TABLE public.household_members ADD COLUMN IF NOT EXISTS daily_learning_role_epoch uuid NOT NULL DEFAULT gen_random_uuid();
CREATE OR REPLACE FUNCTION public.daily_learning_membership_epoch() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $daily_epoch$
BEGIN
 IF TG_OP='INSERT' THEN NEW.daily_learning_role_epoch=gen_random_uuid();
 ELSIF NEW.role IS DISTINCT FROM OLD.role OR NEW.household_id IS DISTINCT FROM OLD.household_id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN NEW.daily_learning_role_epoch=gen_random_uuid();
 ELSE NEW.daily_learning_role_epoch=OLD.daily_learning_role_epoch; END IF;
 RETURN NEW;
END $daily_epoch$;
DROP TRIGGER IF EXISTS daily_learning_membership_epoch ON public.household_members;
CREATE TRIGGER daily_learning_membership_epoch BEFORE INSERT OR UPDATE ON public.household_members FOR EACH ROW EXECUTE FUNCTION public.daily_learning_membership_epoch();
REVOKE ALL ON FUNCTION public.daily_learning_membership_epoch() FROM PUBLIC;
CREATE TABLE IF NOT EXISTS daily_learning_choices(
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 wording_version text NOT NULL CHECK(wording_version='daily-v1'),
 chosen_by uuid NOT NULL,
 owner_epoch uuid NOT NULL,
 consent_epoch uuid NOT NULL DEFAULT gen_random_uuid(),
 chosen_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- A never-activated older draft choice cannot be grandfathered without provenance; null rows are invalid, removable.
ALTER TABLE daily_learning_choices ADD COLUMN IF NOT EXISTS chosen_by uuid;
ALTER TABLE daily_learning_choices ADD COLUMN IF NOT EXISTS owner_epoch uuid;
ALTER TABLE daily_learning_choices ADD COLUMN IF NOT EXISTS consent_epoch uuid;
ALTER TABLE daily_learning_choices ALTER COLUMN chosen_at SET DEFAULT clock_timestamp();
CREATE TABLE IF NOT EXISTS daily_learning_guided_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 outcome text NOT NULL CHECK(outcome IN('answered','unknown','unavailable','failed')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_learning_guided_by_day ON daily_learning_guided_events(created_at);
CREATE INDEX IF NOT EXISTS daily_learning_guided_by_account ON daily_learning_guided_events(account_id);
DO $daily_learning$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON FUNCTION public.daily_learning_membership_epoch() FROM anon; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON FUNCTION public.daily_learning_membership_epoch() FROM authenticated; END IF;
  FOREACH t IN ARRAY ARRAY['daily_learning_observations','daily_learning_tasks','daily_learning_choices','daily_learning_guided_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_no_client_access',t);
    EXECUTE format('CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false)',t||'_no_client_access',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon',t); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated',t); END IF;
  END LOOP;
END $daily_learning$;
