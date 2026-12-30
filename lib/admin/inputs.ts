/**
 * What /admin/inputs shows: every kind of thing people put in and how it went, the problems that affect the most
 * households, and what is being done about each. Counts and fixed codes only. Called after the admin allow-list check.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { ANSWER_PROBLEMS, INPUTS, OUTCOMES, PLACES, WENT_WELL, type AnswerProblem, type InputKind, type InputOutcome, type InputPlace } from "@/lib/inputs/kinds";
import { PROBLEM_FIXES, type ProblemFix } from "@/lib/inputs/fixes";
import { READING_PROBLEMS } from "@/lib/reading-quality/problems";
import { feedbackOpen, inputsRecorded, recordingStarted } from "@/lib/reading-quality/tables";

export const SHOWN_DAYS = 30;
/** Fewer than this since a fix went live says nothing yet. */
export const ENOUGH_TO_JUDGE = 10;
const ENOUGH_FOR_A_TREND = 5;

export type InputRow = { input: string; total: number; eligible: number; well: number; outcomes: { label: string; count: number }[] };
export type Verdict = "rarer" | "not_rarer" | "too_early";
export type ProblemLine = { key: string; label: string; households: number; times: number; trend: "up" | "down" | "same" | "few"; fix: (ProblemFix & { verdict?: Verdict; before?: number; after?: number }) | null };
export type InputsView = { started: false } | { started: true; inputs: InputRow[]; problems: ProblemLine[]; settled: ProblemLine[]; notes: { reports: number; feedback: number } };

/** One row per input, with the keys of the problems it had. A document's reading comes from its report card, so an upload
 * is counted once: in input_outcomes only when it was refused or didn't work. */
const EVENTS = `
  SELECT o.account_id, o.input, o.created_at AS at, o.outcome,
         CASE WHEN o.outcome IN ('not_found','refused','failed') OR (o.input='correction' AND o.outcome='saved') THEN ARRAY[o.input||'.'||o.place||'.'||o.outcome] ELSE '{}'::text[] END
         || ARRAY(SELECT 'answer.'||p FROM unnest(o.problems) p) AS keys
    FROM input_outcomes o
  UNION ALL
  SELECT c.account_id, 'document', c.read_at, CASE c.outcome WHEN 'not_read' THEN 'failed' ELSE 'saved' END, ARRAY(SELECT 'reading.'||p FROM unnest(c.problems) p)
    FROM reading_report_cards c JOIN policies p ON p.id=c.policy_id AND ${activePredicate("p")}`;

/** The plain words for a key; null for one this version of the code doesn't know. */
export function problemLabel(key: string): string | null {
  const [head, a, b] = key.split(".");
  if (head === "reading") return READING_PROBLEMS[a as keyof typeof READING_PROBLEMS] ? `Reading: ${READING_PROBLEMS[a as keyof typeof READING_PROBLEMS]}` : null;
  if (head === "answer") return ANSWER_PROBLEMS[a as AnswerProblem] ?? null;
  if (!(head in INPUTS) || !(a in PLACES) || !(b in OUTCOMES)) return null;
  if (head === "correction" && b === "saved") return `People corrected ${PLACES[a as InputPlace].toLowerCase()}`;
  if (head === "question") return b === "not_found" ? "Question: the answer wasn’t in their documents" : b === "failed" ? "Question: no answer came" : "Question: not accepted";
  const how = OUTCOMES[b as InputOutcome].toLowerCase();
  return head === "correction" ? `Correction, ${PLACES[a as InputPlace].toLowerCase()}: ${how}` : `${PLACES[a as InputPlace]}: ${how}`;
}

/** Which kind of input a problem's share is worked out of. */
const inputOf = (key: string): string => key.startsWith("reading.") ? "document" : key.startsWith("answer.") ? "question" : key.split(".")[0];

/** Whether a live fix made its problem rarer, as a share of the same kind of input: up to 60 days before it and since. */
async function judge(fix: ProblemFix): Promise<ProblemLine["fix"]> {
  if (fix.state !== "live") return fix;
  const { rows } = await query<{ since: boolean; total: number; hits: number }>(
    `SELECT (at >= $3::date::timestamp AT TIME ZONE 'Asia/Singapore') AS since, count(*)::int AS total, count(*) FILTER (WHERE $1 = ANY(keys))::int AS hits
       FROM (${EVENTS}) e WHERE input=$2 AND outcome<>'cancelled' AND at > ($3::date::timestamp AT TIME ZONE 'Asia/Singapore') - interval '60 days' GROUP BY 1`, [fix.problem, inputOf(fix.problem), fix.since]);
  const before = rows.find((r) => !r.since), after = rows.find((r) => r.since);
  if (!before?.hits || !after || after.total < ENOUGH_TO_JUDGE) return { ...fix, verdict: "too_early" };
  const b = before.hits / before.total, a = after.hits / after.total;
  return { ...fix, before: b, after: a, verdict: a < b ? "rarer" : "not_rarer" };
}

export async function readInputs(fixes: readonly ProblemFix[] = PROBLEM_FIXES): Promise<InputsView> {
  if (!(await recordingStarted()) || !(await inputsRecorded())) return { started: false };
  const window = `at > now() - interval '${SHOWN_DAYS} days'`, half = `at > now() - interval '${SHOWN_DAYS / 2} days'`;
  const [how, ranked, notes, judged] = await Promise.all([
    query<{ input: string; outcome: string; n: number; clean: number; late: number }>(`SELECT input, outcome, count(*)::int AS n, count(*) FILTER (WHERE ${half})::int AS late, count(*) FILTER (WHERE cardinality(keys)=0)::int AS clean FROM (${EVENTS}) e WHERE ${window} GROUP BY 1, 2`),
    query<{ key: string; households: number; times: number; late: number }>(
      `SELECT k AS key, count(DISTINCT account_id)::int AS households, count(*)::int AS times, count(*) FILTER (WHERE ${half})::int AS late
         FROM (${EVENTS}) e, unnest(e.keys) k WHERE ${window} GROUP BY 1`),
    query<{ reports: number; feedback: number }>(
      `SELECT (SELECT count(*)::int FROM reading_problem_reports WHERE created_at > now() - interval '${SHOWN_DAYS} days') AS reports,
              ${(await feedbackOpen()) ? `(SELECT count(*)::int FROM feedback_notes WHERE created_at > now() - interval '${SHOWN_DAYS} days')` : "0"} AS feedback`),
    Promise.all(fixes.map(judge)),
  ]);
  const inputs = (Object.keys(INPUTS) as InputKind[]).map((input) => {
    const rows = how.rows.filter((r) => r.input === input);
    return { input: INPUTS[input], total: rows.reduce((n, r) => n + r.n, 0), // A document went well when nothing on it was thrown out or missed; an answer when one was given.
      eligible: rows.filter((r) => r.outcome !== "cancelled").reduce((n, r) => n + r.n, 0),
      well: rows.filter((r) => WENT_WELL.includes(r.outcome as InputOutcome)).reduce((n, r) => n + (input === "document" ? r.clean : r.n), 0),
      outcomes: (Object.keys(OUTCOMES) as InputOutcome[]).flatMap((o) => { const n = rows.find((r) => r.outcome === o)?.n; return n ? [{ label: input === "document" && o === "saved" ? "Read" : OUTCOMES[o], count: n }] : []; }) };
  });
  // The latest entry for a problem is the one that counts: a fix that didn't help is followed by another.
  const fixFor = (key: string) => judged.filter((f) => f!.problem === key).sort((a, b) => b!.since.localeCompare(a!.since) || (b!.pr ?? 0) - (a!.pr ?? 0))[0] ?? null;
  const line = (key: string, r?: { households: number; times: number; late: number }): ProblemLine[] => {
    const label = problemLabel(key);
    // As shares of that kind of input, so a busier month is not "more often"; too few in either half can't be compared.
    const of = how.rows.filter((h) => h.input === inputOf(key) && h.outcome !== "cancelled"), late = of.reduce((n, h) => n + h.late, 0), early = of.reduce((n, h) => n + h.n, 0) - late;
    const was = r && early ? (r.times - r.late) / early : 0, is = r && late ? r.late / late : 0;
    return label ? [{ key, label, households: r?.households ?? 0, times: r?.times ?? 0, trend: !r || r.times < ENOUGH_FOR_A_TREND || early < ENOUGH_FOR_A_TREND || late < ENOUGH_FOR_A_TREND ? "few" : is > was * 1.1 ? "up" : is < was * 0.9 ? "down" : "same", fix: fixFor(key) }] : [];
  };
  const problems = ranked.rows.flatMap((r) => line(r.key, r)).sort((a, b) => b.households - a.households || b.times - a.times || a.label.localeCompare(b.label));
  const seen = new Set(problems.map((p) => p.key));
  const settled = [...new Set(fixes.map((f) => f.problem))].filter((k) => !seen.has(k)).flatMap((k) => line(k));
  return { started: true, inputs, problems, settled, notes: notes.rows[0] };
}
