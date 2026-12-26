import { unverifiedPrinted } from "@/lib/documents/worked-out-share";
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { notDismissedClause, recountedReview } from "@/lib/policies/name-dismissals";
import { withoutAnsweredName } from "@/lib/policies/unsure-name";

/** Review state is server-derived and server-written (browser sessions cannot
 * update policies' verification columns), so it runs on the service connection
 * after the household's own transaction has authorised and saved the change.
 * A name the household said is not theirs is not waiting to be linked. Only the
 * unlinked-name and unverified-item parts of the reason are recounted; a reason
 * the reading wrote ("check this is the right person") is kept, but for `answered`, the name the household has just said who
 * it is: that check is done (TE2 round 187 #1). */
export async function refreshReviewState(accountId: string, policyId: string, answered?: string) {
  const unmatchedClause = await notDismissedClause();
  const unmatched = await query<{ count: number }>(
    `SELECT count(*)::int AS count FROM policy_detected_people pd WHERE pd.account_id=$1 AND pd.policy_id=$2 AND pd.matched_family_member_id IS NULL${unmatchedClause}`,
    [accountId, policyId],
  );
  // A cover line whose amount was worked out from a printed share is not one that could not be checked: the same count
  // the reading itself uses (lib/documents/worked-out-share.ts), so linking or dismissing a name does not bring the flag back.
  const unverifiedRows = await query<{ amount: string | null; evidence_text: string | null; evidence_verified: boolean }>(
    `SELECT amount, evidence_text, evidence_verified FROM policy_coverages WHERE account_id=$1 AND policy_id=$2 AND evidence_verified=false`,
    [accountId, policyId],
  );
  const unverified = { rows: [{ count: unverifiedPrinted(unverifiedRows.rows) }] };
  const current = await query<{ review_reason: string | null }>(`SELECT review_reason FROM policies WHERE id=$1 AND account_id=$2 AND ${activePredicate()}`, [policyId, accountId]);
  const review = recountedReview(answered ? withoutAnsweredName(current.rows[0]?.review_reason ?? null, answered) : current.rows[0]?.review_reason ?? null, Number(unmatched.rows[0]?.count ?? 0), Number(unverified.rows[0]?.count ?? 0));
  await query(`UPDATE policies SET needs_review=$1,review_reason=$2 WHERE id=$3 AND account_id=$4`, [review.needsReview, review.reason, policyId, accountId]);
}
