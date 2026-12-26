import { activePredicate } from "@/lib/lifecycle/scopes";
import { query } from "@/lib/db/client";
import { COVER_START_SQL, coverStartsLater } from "@/lib/coverage/cover-starts-later";
import { DATING_ROLES } from "@/lib/coverage/new-policy-wait";
import { datedStarts, type StartDocument } from "@/lib/coverage/not-started";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

/** The day a certificate's own words start this person's cover, where that is after today: "Your cover starts after 3 months of work, on
 * 1 March 2027." under a plan dated from December. Home and Policy dates say so; Coverage printed the plan's own dates and amounts with no
 * word of it (TE2 round 198 #2). By document, on the same terms as Home: another paper of the same policy that has started says nothing. */
export async function coverStartDays(accountId: string, documentIds: readonly string[], today: number): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!documentIds.length) return out;
  const { rows } = await query<StartDocument & { asked: boolean }>(
    `SELECT p.id::text,p.document_role,p.effective_date::text,p.policy_number,p.id=ANY($2::uuid[]) asked,
            CASE WHEN p.document_role=ANY($3::text[]) THEN (SELECT string_agg(w.text,E'\\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $4) END start_text
       FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")}`, [accountId, [...new Set(documentIds)], DATING_ROLES, COVER_START_SQL]);
  const late = rows.filter((r) => r.asked && DATING_ROLES.includes(r.document_role ?? "") && coverStartsLater(r.start_text, r.effective_date) != null);
  for (const [id, from] of datedStarts(late, rows, today)) { const day = dayOf(from); if (day != null && day > today) out.set(id, dayText(day)); }
  return out;
}
