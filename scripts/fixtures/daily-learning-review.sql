-- Synthetic fixture ONLY. Service-only internal aggregate issue queue, not a production migration.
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
  -- Task copy is rendered from the fixed rule map, not stored as free text.
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_learning_tasks_day ON daily_learning_tasks(created_day);
CREATE INDEX IF NOT EXISTS daily_learning_tasks_allocation ON daily_learning_tasks(allocated_day);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['daily_learning_observations','daily_learning_tasks'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I',t||'_no_client_access',t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO PUBLIC USING (false) WITH CHECK (false)',t||'_no_client_access',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE format('REVOKE ALL ON public.%I FROM anon',t); END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE format('REVOKE ALL ON public.%I FROM authenticated',t); END IF;
  END LOOP;
END $$;
