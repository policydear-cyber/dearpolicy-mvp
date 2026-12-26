/**
 * Leaves one short record of how each thing a household put in went (lib/inputs/kinds.ts), so the most common problems can
 * be found and fixed for everyone (/admin/inputs). Codes only. Nothing here can fail or change what the person sees, and
 * until an admin has started recording nothing is kept.
 */
import { FIGURE_LEFT_OUT_NOTE } from "@/lib/chat/left-out-note";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { recordedRequest } from "./context";
import { KEEP_INPUT_RECORDS_DAYS, type AnswerProblem, type InputKind, type InputOutcome, type InputPlace } from "./kinds";

const missingTable = (error: unknown) => (error as { code?: string } | null)?.code === "42P01";

/** The longest anyone waits for a record: a busy database may hold a query for ten seconds (POOL_WAIT_MS), an answer never. */
export const RECORD_WAIT_MS = 1_000;

export async function recordInput(accountId: string, input: InputKind, place: InputPlace, outcome: InputOutcome, problems: readonly AnswerProblem[] = []): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([insertRecord(accountId, input, place, outcome, problems), new Promise<void>((done) => { timer = setTimeout(done, RECORD_WAIT_MS); })]);
  clearTimeout(timer);
}

async function insertRecord(accountId: string, input: InputKind, place: InputPlace, outcome: InputOutcome, problems: readonly AnswerProblem[]): Promise<void> {
  try {
    await query(`INSERT INTO input_outcomes(account_id, input, place, outcome, problems) SELECT a.id, $2, $3, $4, $5::text[] FROM accounts a WHERE a.id=$1 AND ${activePredicate("a")}`,
      [accountId, input, place, outcome, problems]);
  } catch (error) {
    if (!missingTable(error)) console.warn(JSON.stringify({ event: "inputs.record_failed", error: error instanceof Error ? error.name : "unknown" }));
  }
}

/** What a response says about how it went. Null: nothing about the input itself (not signed in, not allowed, not there). */
export function outcomeOf(status: number): InputOutcome | null {
  if (status >= 200 && status < 300) return "saved";
  if (status === 401 || status === 403 || status === 404) return null;
  if (status >= 400 && status < 500) return "refused";
  return status >= 500 ? "failed" : null;
}

/** Wraps a route handler so that how it went is recorded. `savedElsewhere`: a success leaves its own record (an answer, a
 * document's report card), so only a refusal or a failure is kept here. */
export function recorded<A extends unknown[]>(input: InputKind, place: InputPlace, handler: (...args: A) => Promise<Response>, { savedElsewhere = false } = {}): (...args: A) => Promise<Response> {
  return (...args) => {
    const request: { householdId?: string; notAnInput?: boolean } = {};
    return recordedRequest.run(request, async () => {
      const response = await handler(...args);
      const outcome = outcomeOf(response.status);
      if (request.householdId && !request.notAnInput && outcome && !(savedElsewhere && outcome === "saved")) await recordInput(request.householdId, input, place, outcome);
      return response;
    });
  };
}

type Given = { mode?: string; confidence?: string | null; questions?: unknown[]; statements?: { kind?: string }[] };
type Kept = { simpleChat?: { turns?: { report?: { dropped?: { notFit?: boolean }[]; sentencesLeftOut?: unknown[] } }[]; superseded?: unknown[] } };

/** How a question went, from the answer about to be shown and what its checks left out. Reads only kinds and counts. */
export function questionOutcome(answer: Given, stateBefore: object, stateAfter: object): { outcome: InputOutcome; problems: AnswerProblem[] } {
  const before = stateBefore as Kept, after = stateAfter as Kept;
  const kinds = (answer.statements ?? []).map((s) => s.kind);
  const found = kinds.some((k) => k === "amount" || k === "fact");
  const outcome: InputOutcome = found ? "answered"
    : kinds.includes("not_found") || answer.confidence === "insufficient_evidence" ? "not_found"
      : answer.questions?.length || answer.mode === "fact_finding" ? "asked_back" : "answered";
  const report = after.simpleChat && after.simpleChat !== before.simpleChat ? after.simpleChat.turns?.at(-1)?.report : undefined;
  const problems: AnswerProblem[] = [];
  // The older checker leaves no report, only its own note in the answer.
  if (report?.dropped?.some((d) => !d.notFit) || JSON.stringify(answer).includes(FIGURE_LEFT_OUT_NOTE)) problems.push("amount_removed");
  if (report?.sentencesLeftOut?.length) problems.push("wording_removed");
  if ((after.simpleChat?.superseded?.length ?? 0) > (before.simpleChat?.superseded?.length ?? 0)) problems.push("earlier_answer_replaced");
  return { outcome, problems };
}

/** Records how a saved question went. The turn is already saved, so an answer or state of an unexpected shape is passed over. */
export async function recordQuestion(accountId: string, answer: Given, stateBefore: object, stateAfter: object): Promise<void> {
  let how: ReturnType<typeof questionOutcome>;
  try { how = questionOutcome(answer, stateBefore, stateAfter); } catch { return console.warn(JSON.stringify({ event: "inputs.record_failed", error: "unexpected_shape" })); }
  await recordInput(accountId, "question", "ask", how.outcome, how.problems);
}

/** Daily (app/api/internal/jobs/run). Never throws. */
export async function forgetOldInputRecords(): Promise<void> {
  try { await query(`DELETE FROM input_outcomes WHERE created_at < now() - make_interval(days => ${KEEP_INPUT_RECORDS_DAYS})`); } catch (error) {
    if (!missingTable(error)) console.warn(JSON.stringify({ event: "inputs.clear_out_failed", error: error instanceof Error ? error.name : "unknown" }));
  }
}
