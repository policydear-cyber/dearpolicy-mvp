/**
 * Feedback and suggestions people send from any page. A note is a person's own words, so it is never logged, is read only
 * in the admin console (/admin/feedback), and goes after 90 days or with its household. Which member wrote it is not kept.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { feedbackOpen } from "@/lib/reading-quality/tables";
import { KEEP_FEEDBACK_DAYS, type FeedbackKind } from "./kinds";

/** Per household: enough for anyone with a lot to say, too few to fill the table. */
export const MAX_FEEDBACK_PER_DAY = 20;

export async function saveFeedback(accountId: string, kind: FeedbackKind, message: string): Promise<"saved" | "too_many" | "not_found"> {
  const { rows } = await query<{ n: number }>(`SELECT count(*)::int AS n FROM feedback_notes WHERE account_id=$1 AND created_at > now() - interval '1 day'`, [accountId]);
  if (Number(rows[0]?.n ?? 0) >= MAX_FEEDBACK_PER_DAY) return "too_many";
  const saved = await query(
    `INSERT INTO feedback_notes(account_id, kind, message) SELECT a.id, $2, $3 FROM accounts a WHERE a.id=$1 AND ${activePredicate("a")} FOR SHARE OF a`, [accountId, kind, message]);
  return saved.rowCount ? "saved" : "not_found";
}

/** Daily (app/api/internal/jobs/run). Never throws. */
export async function forgetOldFeedback(): Promise<void> {
  try {
    if (await feedbackOpen()) await query(`DELETE FROM feedback_notes WHERE created_at < now() - make_interval(days => ${KEEP_FEEDBACK_DAYS})`);
  } catch (error) {
    console.warn(JSON.stringify({ event: "feedback.clear_out_failed", error: error instanceof Error ? error.name : "unknown" }));
  }
}
