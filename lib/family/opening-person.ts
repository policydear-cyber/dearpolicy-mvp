import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import { APPLICATION_PAPER_SQL } from "@/lib/documents/application-paper";

export { openingPerson } from "@/lib/family/opening-rule";
import { openingPerson } from "@/lib/family/opening-rule";

/** Papers that never hold anyone's cover: payment papers, letters, claim decisions, bills, claim forms and receipts. */
export const NOT_A_POLICY_ROLES: readonly string[] = [...NO_COVER_READING_ROLES, "claim_form", "claim_receipt"];
/** The household's people in Family's order, each with how many current documents are on file for them, and how many of
 * those can hold cover (`cover_count`: not a claim letter, receipt or other paper; TE2 round 57 #4: Home said "Their
 * document is on file: ask DearPolicy what it covers" for a child whose only paper was a claim decision letter; nor an
 * application whose cover has not started, TE2 round 91 #3), and how many are such applications (`application_count`). */
export const FAMILY_WITH_COUNTS_SQL = () => `SELECT f.id,f.display_name,f.preferred_name,f.relationship,(f.date_of_birth IS NOT NULL AND f.date_of_birth > current_date - interval '18 years') AS under_18,(f.date_of_birth IS NOT NULL AND f.date_of_birth <= current_date - interval '70 years') AS over_70,count(DISTINCT p.id)::int AS policy_count,
  count(DISTINCT p.id) FILTER (WHERE (p.document_role IS NULL OR p.document_role NOT IN (${NOT_A_POLICY_ROLES.map((r) => `'${r}'`).join(",")})) AND NOT ${APPLICATION_PAPER_SQL("p")})::int AS cover_count,
  count(DISTINCT p.id) FILTER (WHERE ${APPLICATION_PAPER_SQL("p")})::int AS application_count FROM family_members f LEFT JOIN policy_members pm ON pm.family_member_id=f.id AND pm.account_id=f.account_id LEFT JOIN policies p ON p.id=pm.policy_id AND p.account_id=f.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")} WHERE f.account_id=$1 AND ${activePredicate("f")} GROUP BY f.id ORDER BY CASE WHEN f.relationship='self' THEN 0 ELSE 1 END,f.created_at`;

/** openingPerson for a household, read from the database: its id, or null for a household with nobody in it. */
export async function openingPersonId(accountId: string): Promise<string | null> {
  const rows = (await query<{ id: string; policy_count: number }>(FAMILY_WITH_COUNTS_SQL(), [accountId])).rows;
  return openingPerson(rows)?.id ?? null;
}
