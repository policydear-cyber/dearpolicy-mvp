/** Main kinds of cover printed on a schedule nobody is linked to yet, which Home asks about ("Whose document is this?").
 * A newly married person's plans still print the old name: Home listed Hospitalisation and Death as gaps, "No cover of these
 * kinds was found", while it asked whose those two plans are further down (TE2 round 215 #1). The kind is not called a gap
 * until the question is answered; it is never called cover either, and no amount is said. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { NO_COVER_READING_ROLES } from "@/lib/documents/messy";
import { GAP_CATEGORIES } from "@/lib/coverage/gap-categories";
import { plainKind } from "@/lib/coverage/paper-only";
import { REFERENCE_DOCUMENT_ROLES } from "@/lib/coverage/table-figures";
import { nameWords } from "@/lib/family/name-words";
import { normalizeCoverageCategory, planTileOf } from "@/lib/insurance";
import { documentCardTitle } from "@/lib/policies/document-name";
import { dayOf } from "@/lib/policies/policy-dates";
import { isSalesPaper } from "@/lib/home/unclaimed-here";

type Person = { id: string; display_name: string; preferred_name?: string | null };
export type WaitingDoc = { id: string; document_role?: string | null; names?: string[]; upload_choice?: string | null; not_insurance?: boolean };

/** A line that pays for something else ("Waiver of premium on total permanent disability"), or says what is not paid. */
const NOT_A_KIND = /\bwaiver\b|\bpremiums?\b|\bexclu\w*|\bnot\s+(?:covered|payable|included)\b/i;
/** The main kinds a document prints: its own type, and its benefits' names. A travel, motor or home policy is only that kind:
 * its medical or death benefits pay only for what the policy is about. Pure. */
export function printedKinds(policyType: string | null | undefined, benefits: readonly string[]): string[] {
  const plan = planTileOf(policyType), main: readonly string[] = GAP_CATEGORIES;
  if (plan) return main.includes(plan) ? [plan] : [];
  const kinds = [plainKind(policyType), ...benefits.filter((b) => !NOT_A_KIND.test(b)).map(normalizeCoverageCategory)];
  return main.filter((c) => kinds.includes(c));
}

/** Whether an unlinked document may be this person's: chosen for them at upload, or a name on it shares a word with theirs
 * ("Rosalind Pym" for Rosalind Achterberg). A name that shares a word only with someone else is that person's question; one
 * that fits nobody, or no name at all, is asked on the Home the household opens on (`askedHere`). Pure. */
export function mayBeTheirs(doc: WaitingDoc, person: Person, family: readonly Person[], askedHere: boolean): boolean {
  if (doc.upload_choice && family.some((m) => m.id === doc.upload_choice)) return doc.upload_choice === person.id;
  const words = (m: Person) => new Set([...nameWords(m.display_name), ...nameWords(m.preferred_name)].filter((w) => w.length > 1));
  const like = family.filter((m) => { const own = words(m); return (doc.names ?? []).some((n) => nameWords(n).some((w) => own.has(w))); });
  return like.length ? like.some((m) => m.id === person.id) : askedHere;
}

/** For each of `missing` (nothing found for the person): the titles of the unlinked documents that print it. */
export async function waitingKinds(accountId: string, docs: readonly WaitingDoc[], missing: readonly string[], today: number): Promise<Map<string, string[]>> {
  const asked = docs.filter((d) => !d.not_insurance && !isSalesPaper(d) && !NO_COVER_READING_ROLES.includes(d.document_role ?? "") && !REFERENCE_DOCUMENT_ROLES.has(d.document_role ?? ""));
  const out = new Map<string, string[]>();
  if (!asked.length || !missing.length) return out;
  const rows = (await query<{ product_name: string | null; original_filename: string | null; insurer: string | null; document_role: string | null; policy_number: string | null; policy_type: string | null; ends: string | null; benefits: string[] | null }>(
    `SELECT p.product_name,p.original_filename,p.insurer,p.document_role,p.policy_number,p.policy_type,p.renewal_or_expiry_date::text AS ends,
            (SELECT array_agg(DISTINCT b.name #>> '{}') FROM benefit_readings r
               CROSS JOIN LATERAL (SELECT jsonb_path_query(r.reading,'lax $.document.benefits[*].benefit') UNION ALL SELECT jsonb_path_query(r.reading,'lax $.pages[*].json.benefits[*].benefit')) AS b(name)
              WHERE r.policy_id=p.id AND r.account_id=p.account_id) AS benefits
       FROM policies p WHERE p.account_id=$1 AND p.id=ANY($2::uuid[]) AND ${activePredicate("p")} AND p.superseded_at IS NULL ORDER BY p.created_at`, [accountId, asked.map((d) => d.id)])).rows;
  for (const r of rows) {
    const end = dayOf(r.ends);
    if (end != null && end < today) continue;
    const title = documentCardTitle(r);
    for (const kind of printedKinds(r.policy_type, r.benefits ?? [])) if (missing.includes(kind) && !out.get(kind)?.includes(title)) out.set(kind, [...(out.get(kind) ?? []), title]);
  }
  return out;
}
