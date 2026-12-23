import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";

/**
 * Premiums: who pays a premium listed under the person it insures, when the document prints a policy owner (or payer) who
 * is someone else in the family: "Paid by" a parent under a child's education plan (TE2 round 98 #3; coordinator, 23 Dec:
 * keep each premium under the insured person, add who pays). Only a labelled line ("Policy Owner: Sam Reed"), only a
 * name that is exactly a family member's name (spacing and case aside), and only one such name on the document: never a
 * guess, never a company, never the insured person themselves. Pure apart from premiumPaidBy's one query.
 */
const OWNER_LABEL = /^[ \t]*(?:name[ \t]+of[ \t]+)?(?:policy[ \t]*owner|policy[ \t]*holder|policyholder|proposer|payor|payer)(?:['’]s)?(?:[ \t]+name)?[ \t]*[:：][ \t]*([^\n]+)$/gim;
const NAME = /^[A-Za-z][A-Za-z.'’-]*(?: [A-Za-z][A-Za-z.'’-]*){1,5}$/;
const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The one policy owner a document's pages print by label, or null (none, several different, or not a name). */
export function printedPolicyOwner(pages: readonly string[]): string | null {
  const names = new Set<string>();
  for (const text of pages) for (const m of String(text ?? "").matchAll(OWNER_LABEL)) {
    // A table row runs on after two or more spaces or a tab ("Policy Owner: Sam Reed   Policy No: …").
    const name = m[1].split(/\s{2,}|\t|[|(,;]/)[0].trim();
    if (!NAME.test(name)) return null;
    names.add(key(name));
  }
  return names.size === 1 ? [...names][0] : null;
}

/** The family member a printed owner is, when it is someone other than `memberId`: their preferred name, else full name. */
export function paidByName(owner: string | null, family: readonly { id: string; display_name: string; preferred_name?: string | null }[], memberId: string): string | null {
  if (!owner) return null;
  const who = family.filter((f) => key(f.display_name) === key(owner));
  if (who.length !== 1 || who[0].id === memberId) return null;
  return who[0].preferred_name?.trim() || who[0].display_name;
}

/** "Paid by X" for each of `documentIds` whose pages print a policy owner who is another family member: one query for the
 * pages that print an owner label, one for the household's people. */
export async function premiumPaidBy(accountId: string, documentIds: readonly string[], memberId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!documentIds.length) return out;
  const pages = (await query<{ policy_id: string; text: string }>(
    `SELECT policy_id::text AS policy_id,text FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[])
        AND text ~* '(policy[[:space:]]*owner|policy[[:space:]]*holder|proposer|payor|payer)[^\\n]{0,12}[:：]'`, [accountId, [...documentIds]])).rows;
  if (!pages.length) return out;
  const family = (await query<{ id: string; display_name: string; preferred_name: string | null }>(
    `SELECT id::text AS id,display_name,preferred_name FROM family_members WHERE account_id=$1 AND ${activePredicate()}`, [accountId])).rows;
  for (const id of new Set(pages.map((p) => p.policy_id))) {
    const name = paidByName(printedPolicyOwner(pages.filter((p) => p.policy_id === id).map((p) => p.text)), family, memberId);
    if (name) out.set(id, name);
  }
  return out;
}
