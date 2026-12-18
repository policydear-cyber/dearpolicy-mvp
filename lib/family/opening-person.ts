import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";

/** Whose page opens when no person is asked for (Home, Life stages): the owner, unless the owner has no document on file
 * and someone else does; then the first person, in Family's order (owner first, then as added), with one. A household
 * whose papers cover only a spouse or parent does not open on "No policy document … on file yet" (new-household score
 * rounds 13 and 16). Every person stays one tap away. `rows` are in Family's order. */
export function openingPerson<T extends { policy_count: number }>(rows: T[]): T | null {
  const first = rows[0];
  if (!first) return null;
  return first.policy_count === 0 ? rows.find((m) => m.policy_count > 0) ?? first : first;
}

/** Papers that never hold anyone's cover: payment papers, letters, claim decisions, bills, claim forms and receipts. */
export const NOT_A_POLICY_ROLES: readonly string[] = [...NO_COVER_READING_ROLES, "claim_form", "claim_receipt"];
/** The household's people in Family's order, each with how many current documents are on file for them, and how many of
 * those can hold cover (`cover_count`: not a claim letter, receipt or other paper; TE2 round 57 #4: Home said "Their
 * document is on file: ask DearPolicy what it covers" for a child whose only paper was a claim decision letter). */
export const FAMILY_WITH_COUNTS_SQL = () => `SELECT f.id,f.display_name,f.relationship,count(DISTINCT p.id)::int AS policy_count,
  count(DISTINCT p.id) FILTER (WHERE p.document_role IS NULL OR p.document_role NOT IN (${NOT_A_POLICY_ROLES.map((r) => `'${r}'`).join(",")}))::int AS cover_count FROM family_members f LEFT JOIN policy_members pm ON pm.family_member_id=f.id AND pm.account_id=f.account_id LEFT JOIN policies p ON p.id=pm.policy_id AND p.account_id=f.account_id AND p.superseded_at IS NULL AND ${activePredicate("p")} WHERE f.account_id=$1 AND ${activePredicate("f")} GROUP BY f.id ORDER BY CASE WHEN f.relationship='self' THEN 0 ELSE 1 END,f.created_at`;

/** openingPerson for a household, read from the database: its id, or null for a household with nobody in it. */
export async function openingPersonId(accountId: string): Promise<string | null> {
  const rows = (await query<{ id: string; policy_count: number }>(FAMILY_WITH_COUNTS_SQL(), [accountId])).rows;
  return openingPerson(rows)?.id ?? null;
}
