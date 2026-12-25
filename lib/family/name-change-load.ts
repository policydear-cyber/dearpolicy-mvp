import { query } from "@/lib/db/client";
import { nameChangeIn, type NameChange } from "@/lib/family/name-change";
import { maskIdentityText } from "@/lib/chat/identity-numbers";
import { letterDateText } from "@/lib/documents/letter-date";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer } from "@/lib/policies/lapse-warning";

export type NameChangeNote = NameChange & { line: string };
type Paper = { id: string; policy_number: string | null; insurer: string | null; document_role: string | null; pages: { page: number; text: string }[] };

/** For documents whose printed names wait for the owner, what an insurer's paper of the same policy number says about a
 * changed name, by document id. Runs one query, and only when a name waits. */
export async function nameChangeNotes(accountId: string, docs: readonly { id: string; policy_number: string | null; insurer: string | null; names: string[] }[]): Promise<Map<string, NameChangeNote[]>> {
  const out = new Map<string, NameChangeNote[]>();
  const asked = docs.filter((d) => d.names.length && normalizedIdentifier(d.policy_number).length >= 5);
  if (!asked.length) return out;
  const [family, papers] = await Promise.all([
    query<{ id: string; display_name: string }>(`SELECT f.id,f.display_name FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId]).then((r) => r.rows),
    query<Paper>(`SELECT p.id,p.policy_number,p.insurer,p.document_role,(SELECT json_agg(json_build_object('page',pg.page_number,'text',pg.text) ORDER BY pg.page_number) FROM policy_pages pg WHERE pg.policy_id=p.id AND pg.account_id=p.account_id) AS pages
      FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")} AND p.superseded_at IS NULL AND p.processing_status='ready' AND p.document_role IN ('insurer_letter','endorsement')
        AND regexp_replace(upper(coalesce(p.policy_number,'')),'[^A-Z0-9]','','g')=ANY($2::text[])
        AND EXISTS(SELECT 1 FROM policy_pages w WHERE w.policy_id=p.id AND w.account_id=p.account_id AND ((w.text ~* '\\mname' AND w.text ~* '\\m(from|to)\\M') OR w.text ~* 'known[[:space:]]+as'))
      ORDER BY p.created_at DESC LIMIT 20`, [accountId, [...new Set(asked.map((d) => normalizedIdentifier(d.policy_number)))]]).then((r) => r.rows),
  ]);
  for (const d of asked) for (const name of d.names) for (const paper of papers) {
    if (paper.id === d.id || normalizedIdentifier(paper.policy_number) !== normalizedIdentifier(d.policy_number) || !maybeSameInsurer(paper.insurer, d.insurer)) continue;
    const found = nameChangeIn(paper.pages ?? [], name, family); if (!found) continue;
    const day = letterDateText(paper.pages[0]?.text), what = paper.document_role === "endorsement" ? "The insurer’s endorsement" : "The insurer’s letter";
    out.set(d.id, [...(out.get(d.id) ?? []), { ...found, line: maskIdentityText(`${what}${day ? ` of ${day}` : ""} says: “${found.sentence}”`) }]);
    break;
  }
  return out;
}
