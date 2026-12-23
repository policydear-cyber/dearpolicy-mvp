import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { NOT_A_POLICY_ROLES } from "@/lib/family/opening-person";

/** How many of a person's current documents were read and can hold cover (not a claim letter, receipt or other paper;
 * the same rule as Home's cover_count): a page with nothing to show for them says these were read, instead of asking
 * for an upload already made (TE2 round 78 #3: Life stages said "No policies on file… Upload a policy schedule" beside
 * two read policies whose kind the reading could not confirm). */
export const PERSON_DOCUMENTS_READ_SQL = () => `SELECT count(DISTINCT p.id)::int AS count FROM policy_members pm
  JOIN policies p ON p.id=pm.policy_id AND p.account_id=pm.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")}
  WHERE pm.account_id=$1 AND pm.family_member_id=$2 AND p.processing_status='ready'
    AND (p.document_role IS NULL OR p.document_role NOT IN (${NOT_A_POLICY_ROLES.map((r) => `'${r}'`).join(",")}))`;

export async function personDocumentsRead(accountId: string, memberId: string): Promise<number> {
  return Number((await query<{ count: number }>(PERSON_DOCUMENTS_READ_SQL(), [accountId, memberId])).rows[0]?.count ?? 0);
}
