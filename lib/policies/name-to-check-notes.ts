/** What Coverage and Schedule say beside a policy that prints somebody not in Family and was kept with the person it was uploaded
 * for: a friend's policy showed its S$50,000 as that person's with no doubt said, and only Documents asked (TE2 round 187
 * #1). The same rule as Home's line (lib/policies/unsure-name.ts); an answer on Documents takes it away. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { stillUnsure } from "@/lib/policies/unsure-name";

type Row = { id: string; review_reason: string | null; detected: { name: string; matchedFamilyMemberId: string | null }[]; linked: { id: string }[] };
const list = (names: string[]) => names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The line for each document that counts for each person: person id, then document id. */
export async function nameToCheckNotes(accountId: string): Promise<Map<string, Map<string, string>>> {
  const out = new Map<string, Map<string, string>>();
  const docs = (await query<Row>(`SELECT p.id::text, p.review_reason,
      coalesce((SELECT json_agg(json_build_object('name',pd.detected_name,'matchedFamilyMemberId',pd.matched_family_member_id)) FROM policy_detected_people pd WHERE pd.policy_id=p.id AND pd.account_id=p.account_id),'[]'::json) AS detected,
      coalesce((SELECT json_agg(json_build_object('id',pm.family_member_id)) FROM policy_members pm WHERE pm.policy_id=p.id AND pm.account_id=p.account_id),'[]'::json) AS linked
    FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.needs_review AND p.personal_coverage_confirmed AND p.processing_status='ready'
      AND p.review_reason LIKE '%does not match a family profile%'`, [accountId])).rows;
  if (!docs.length) return out;
  const family = (await query<{ id: string; display_name: string }>(`SELECT id::text, display_name FROM family_members WHERE account_id=$1 AND ${activePredicate()}`, [accountId])).rows;
  for (const d of docs) {
    const open = stillUnsure({ review_reason: d.review_reason, detected_people: d.detected, linked_people: d.linked }, family);
    for (const id of new Set(open.map((u) => u.memberId))) {
      const own = open.filter((u) => u.memberId === id), kept = own[0].kept, strangers = own.every((u) => !u.inFamily);
      const said = `This document is in the name of ${list(own.map((u) => u.name))}.${strangers ? ` Nobody in your family has ${own.length > 1 ? "those names" : "that name"}.` : ""} It counts as ${kept}\u2019s because it was uploaded for ${kept}. If that isn\u2019t right, the household owner can change it on the Documents page.`;
      out.set(id, (out.get(id) ?? new Map<string, string>()).set(d.id, said));
    }
  }
  return out;
}
