import { activePredicate } from "@/lib/lifecycle/scopes";
import { query } from "@/lib/db/client";
import { COVER_START_SQL, coverStartsLater } from "@/lib/coverage/cover-starts-later";
import { DATING_ROLES } from "@/lib/coverage/new-policy-wait";
import { NOT_BEGUN_SQL, datedStarts, type StartDocument } from "@/lib/coverage/not-started";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { dayOf, dayText } from "@/lib/policies/policy-dates";

/** The day a certificate's own words start this person's cover, where that is after today: "Your cover starts after 3 months of work, on
 * 1 March 2027." under a plan dated from December. Home and Policy dates say so; Coverage printed the plan's own dates and amounts with no
 * word of it (TE2 round 198 #2). By document, on the same terms as Home: another paper of the same policy that has started says nothing.
 * A file that holds two people's certificates, or two policies', prints one of them starting later and says nothing here (Critic). */
export async function coverStartDays(accountId: string, covers: readonly { personId?: string; person?: string | null; policyNumber?: string | null; source: { documentId: string } }[], today: number): Promise<Map<string, string>> {
  const out = new Map<string, string>(), said = new Map<string, { people: Set<string>; numbers: Set<string> }>();
  for (const c of covers) {
    const d = said.get(c.source.documentId) ?? { people: new Set<string>(), numbers: new Set<string>() }, number = normalizedIdentifier(c.policyNumber);
    d.people.add(c.personId ?? (c.person ?? "").trim().toLowerCase()); if (number) d.numbers.add(number);
    said.set(c.source.documentId, d);
  }
  const documentIds = [...said].filter(([, d]) => d.people.size === 1 && d.numbers.size < 2).map(([id]) => id);
  if (!documentIds.length) return out;
  const { rows } = await query<StartDocument & { asked: boolean }>(
    `SELECT p.id::text,p.document_role,p.effective_date::text,p.policy_number,p.id=ANY($2::uuid[]) asked,
            CASE WHEN p.document_role=ANY($3::text[]) THEN (SELECT string_agg(w.text,E'\\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND w.text ~* $4) END start_text,
            CASE WHEN p.document_role='insurer_letter' THEN (SELECT string_agg(w.text,E'\\n' ORDER BY w.page_number) FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND EXISTS(SELECT 1 FROM policy_pages x WHERE x.policy_id=p.id AND x.account_id=p.account_id AND x.text ~* $5)) END letter_text
       FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")}`, [accountId, documentIds, DATING_ROLES, COVER_START_SQL, NOT_BEGUN_SQL]);
  const late = rows.filter((r) => r.asked && DATING_ROLES.includes(r.document_role ?? "") && coverStartsLater(r.start_text, r.effective_date) != null);
  for (const [id, from] of datedStarts(late, rows, today)) { const day = dayOf(from); if (day != null && day > today) out.set(id, dayText(day)); }
  return out;
}
