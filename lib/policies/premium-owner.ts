import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";

/**
 * Premiums: who pays a premium listed under the person it insures, when the document prints a policy owner (or payer) who
 * is someone else in the family: "Paid by" a parent under a child's education plan (TE2 round 98 #3; coordinator, 23 Dec:
 * keep each premium under the insured person, add who pays). Only a labelled line ("Policy Owner: Sam Reed"), only a
 * name that is exactly a family member's name (spacing and case aside), and only one such name on the document: never a
 * guess, never the insured person themselves. A company printed as the one owner ("Policyholder: Ong Bakery Pte Ltd") is
 * said too: its own policies stood in a person's total with no word of whose they are (TE2 round 166 #2). Pure apart from premiumPaidBy's one query.
 */
const OWNER_LABEL = /^[ \t]*(?:name[ \t]+of[ \t]+)?(?:policy[ \t]*owner|policy[ \t]*holder|policyholder|proposer|payor|payer)(?:['’]s)?(?:[ \t]+(?:and|&)[ \t]+(?:payer|payor))?(?:[ \t]+name)?(?:[ \t]*\((?:payer|payor)\))?[ \t]*[:：][ \t]*([^\n]+)$/gim;
const NAME = /^[A-Za-z][A-Za-z.'’-]*(?: [A-Za-z][A-Za-z.'’-]*){1,5}$/;
const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The one policy owner a document's pages print by label, or null (none, several different, or not a name). */
export function printedPolicyOwner(pages: readonly string[]): string | null {
  return printedOwnerOrPayer(pages)?.name ?? null;
}

/** The one name a document prints as its owner or payer, and whether a label calls that person the payer ("Payer",
 * "Payor"): an owner, policyholder or proposer owns the policy, which is not the same as paying for it (Layman Critic on
 * PR 1240). */
export function printedOwnerOrPayer(pages: readonly string[]): { name: string; payer: boolean } | null {
  const names = new Set<string>();
  let payer = false;
  for (const text of pages) for (const m of String(text ?? "").matchAll(OWNER_LABEL)) {
    // A table row runs on after two or more spaces or a tab ("Policy Owner: Sam Reed   Policy No: …").
    const name = m[1].split(/\s{2,}|\t|[|(,;]/)[0].trim();
    if (!NAME.test(name)) return null;
    names.add(key(name));
    if (/pay(?:er|or)/i.test(m[0].split(/[:：]/)[0])) payer = true;
  }
  return names.size === 1 ? { name: [...names][0], payer } : null;
}

/** A registered company's name: letters, digits and the marks names use, ending in its legal form. Never an insurer's: a form
 * may print its own insurer beside such a label. */
const COMPANY = /^[\p{L}\d][\p{L}\d&.,'\u2019()\/ -]{0,70}?[ ,]\(?(?:pte\.?\s*ltd|private\s+limited|sdn\.?\s*bhd|berhad|co\.?,?\s*ltd|ltd|limited|llp|llc|l\.l\.c|plc|inc|incorporated|corp|corporation|gmbh|pty\.?\s*ltd)\.?\)?$/iu;
/** An insurer, or words that point to a company rather than name it. */
const NOT_ONE_COMPANY = /\b(?:see|issued|refer|schedule|persons?|insurance|assurance|insurers?|assurers?|takaful|reinsurance)\b/i;

/** The one company a document prints as its owner or payer, as printed, or null: any other name on such a label, a person's
 * too, leaves it unsaid. Pure. */
export function printedCompanyOwner(pages: readonly string[]): { name: string; payer: boolean } | null {
  const names = new Map<string, string>();
  let payer = false;
  for (const text of pages) for (const m of String(text ?? "").matchAll(OWNER_LABEL)) {
    const name = m[1].split(/\s{2,}|\t|[|;]/)[0].trim();
    if (!COMPANY.test(name) || !/^[\p{Lu}\d]/u.test(name) || NOT_ONE_COMPANY.test(name)) return null;
    const same = key(name).replace(/[.,]/g, "");
    if (!names.has(same)) names.set(same, name);
    if (/pay(?:er|or)/i.test(m[0].split(/[:：]/)[0])) payer = true;
  }
  return names.size === 1 ? { name: [...names.values()][0], payer } : null;
}

/** The line under a premium: "Paid by X" only where a label says payer, otherwise "Policy owner: X". */
export function ownerLine(name: string, payer: boolean): string {
  return payer ? `Paid by ${name}` : `Policy owner: ${name}`;
}

/** The family member a printed owner is, when it is someone other than `memberId`: their name as the rest of Premiums
 * writes it (display_name), so one page never calls a person "Siti" in one line and "Siti Aminah binte Osman" in the next
 * (TE2 round 127 #4). */
export function paidByName(owner: string | null, family: readonly { id: string; display_name: string; preferred_name?: string | null }[], memberId: string): string | null {
  if (!owner) return null;
  const who = family.filter((f) => key(f.display_name) === key(owner));
  if (who.length !== 1 || who[0].id === memberId) return null;
  return who[0].display_name;
}

/** "Paid by X" or "Policy owner: X" for each of `documentIds` whose pages print an owner or payer who is another family member: one query for the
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
    const own = pages.filter((p) => p.policy_id === id).map((p) => p.text);
    const printed = printedOwnerOrPayer(own), company = printedCompanyOwner(own);
    const name = paidByName(printed?.name ?? null, family, memberId);
    if (name) out.set(id, ownerLine(name, printed!.payer));
    else if (company) out.set(id, ownerLine(company.name, company.payer));
  }
  return out;
}
