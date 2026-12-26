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
const NOT_ONE_COMPANY = /\b(?:see|issued|refer|schedule|persons?|insurance|assurance|insurers?|assurers?|takaful|reinsurance|life|mutual|banks?|employees?|staff|members?|director|company|not|our|your)\b/i;
/** Somebody beside the company ("Sam Reed c/o ...", "Sam Reed / ...", "Mr Sam Reed, ..."), or a number before its name. */
const NOT_ALONE = /\/|\b(?:of|t\/a|trading\s+as|care|for|by|attn)\b|^(?:mr|mrs|ms|mdm|miss|dr)\b|^[A-Z]?\d{4,}/i;
const LEGAL_FORM = /\b(?:ltd|limited|bhd|berhad|llp|llc|plc|inc|incorporated|corp|corporation|gmbh)\b/gi;
/** One company and nothing else: every word of a name starts with a capital ("Our cover is limited" does not), a comma only
 * stands before the legal form or between partners ("Finch, Reed LLP"), and brackets hold only a short word ("(S)"). */
function oneCompany(name: string): boolean {
  if (!COMPANY.test(name) || NOT_ONE_COMPANY.test(name) || NOT_ALONE.test(name) || (name.match(LEGAL_FORM) ?? []).length !== 1) return false;
  if (/\([^)]*\s[^)]*\)/.test(name)) return false;
  const body = name.replace(/,?\s*(?:co\.?,?\s*)?(?:pte\.?\s*|pty\.?\s*|sdn\.?\s*|private\s+)?\(?(?:ltd|limited|bhd|berhad|llp|llc|plc|inc|incorporated|corp|corporation|gmbh)\.?\)?$/i, "");
  if (body.includes(",") && !/\bLLP\.?$/i.test(name)) return false;
  return name.split(/\s+/).every((w) => /^[(]?[\p{Lu}\d&]/u.test(w) || /^(?:and|the)$/.test(w));
}
/** The document's own insurer on the label ("Policy owner: AIA Singapore Private Limited"): the first word of both names. */
const sameFirstWord = (a: string, b: string | null | undefined) => { const w = (x: string) => /[\p{L}\d]{2,}/u.exec(x.replace(/^\s*the\s+/i, ""))?.[0].toLowerCase(); return !!b && w(a) === w(b); };

/** The one company a document prints as its owner or payer, as printed, or null: any other name on such a label, a person's
 * too, leaves it unsaid. Pure. */
export function printedCompanyOwner(pages: readonly string[], insurer: string | null = null): { name: string; payer: boolean } | null {
  const names = new Map<string, string>();
  let payer = false;
  for (const text of pages) for (const m of String(text ?? "").matchAll(OWNER_LABEL)) {
    const name = m[1].split(/\s{2,}|\t|[|;]/)[0].trim();
    if (!oneCompany(name) || sameFirstWord(name, insurer)) return null;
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

/** Words an owner line prints in place of a person's name ("Same as life assured", "See schedule"), or that name no person. */
const NOT_A_PERSON = /\b(?:same|see|as|above|below|insured|assured|life|schedule|not|applicable|none|nil|name|names?|the|your|you|policy|plan|owners?|holders?|person|advised|confirmed|employers?|employees?|company|trust|trustees?|estate|executors?|banks?|insurance|assurance|insurers?|limited|ltd|department|ministry|school|college|university|hospital|clinic|centre|center|association|society|union|group|date|number|no|occupation|address|relationship|monthly|yearly|annual|cash|giro|cheque|card|cpf|medisave|details|particulars|personal|contact|main|members?|self|employed|residential|status|citizen|email|mobile|marital|single|married|male|female|joint|lives|both|parents?|child(?:ren)?|spouse|father|mother|guardian|direct|debit|credit|transfer|third|party|household|family|premiums?|payable|payment|mode|sole|proprietor|electronic|copy|signature|applicant|nric|passport|currency|total|and|mr|mrs|ms|mdm|overseas|bakery|trading|ventures?|enterprises?|holdings?|services?|solutions|motors|studio|partners(?:hip)?)\b/i;
const TITLE = /^(?:mr|mrs|ms|mdm|madam|miss|dr)\.?\s+/i;
const wordsOf = (name: string) => name.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
/** Whether a printed name may be this family member written another way: two words in common, every word of the shorter one in
 * the other, or an initial for a word ("D. Frost" for Daniel Frost); or one word in common and the rest beginning alike
 * ("Tan Weiling" and "TAN WL" for Tan Wei Ling, "Cathy Frost" for Catherine Frost). Such a name is left unsaid, never called
 * someone else. */
function maybeSamePerson(printed: string, member: string): boolean {
  const a = wordsOf(printed), b = wordsOf(member), like = (x: string, y: string) => x === y || (x.length === 1 && y.startsWith(x)) || (y.length === 1 && x.startsWith(y));
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const shared = short.filter((x) => long.some((y) => like(x, y))).length;
  if (shared >= 2 || shared === short.length || a.join("") === b.join("")) return true;
  const restOf = (own: string[], other: string[]) => own.filter((x) => !other.includes(x)), restB = restOf(b, a);
  return shared === 1 && restOf(a, b).some((x) => restB.some((y) => x[0] === y[0]));
}
/** The one person a document prints as its owner or payer who is nobody in the family, as printed: a child's plan held by a
 * parent who isn't in the household was in the child's total with no word of whose policy it is (TE2 round 167 #3). Pure. */
export function printedOutsideOwner(pages: readonly string[], family: readonly { display_name: string; preferred_name?: string | null }[]): { name: string; payer: boolean } | null {
  const one = printedOwnerOrPayer(pages);
  if (!one) return null;
  for (const text of pages) for (const m of String(text ?? "").matchAll(OWNER_LABEL)) {
    const printed = m[1].split(/\s{2,}|\t|[|(,;]/)[0].trim(), name = printed.replace(TITLE, "");
    if (name.split(" ").length < 2 || !name.split(" ").every((w) => /^\p{Lu}/u.test(w) || /^(?:bin|binte|bte|bt|s\/o|d\/o|de|da|van|von|der|al|el)$/.test(w)) || NOT_A_PERSON.test(name)) return null;
    if (family.some((f) => maybeSamePerson(name, f.display_name) || (!!f.preferred_name?.trim() && maybeSamePerson(name, f.preferred_name)))) return null;
    return { name, payer: one.payer };
  }
  return null;
}

/** "Paid by X" or "Policy owner: X" for each of `documentIds` whose pages print an owner or payer who is another family member: one query for the
 * pages that print an owner label, one for the household's people. */
export async function premiumPaidBy(accountId: string, documentIds: readonly string[], memberId: string, /** Filled with the owner or payer who is nobody in the family, by document: "held by X", or "paid by X" where the label says payer. */ outsiders?: Map<string, string>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!documentIds.length) return out;
  const pages = (await query<{ policy_id: string; text: string; insurer: string | null }>(
    `SELECT policy_id::text AS policy_id,text,(SELECT p.insurer FROM policies p WHERE p.id=policy_pages.policy_id AND p.account_id=policy_pages.account_id) AS insurer FROM policy_pages WHERE account_id=$1 AND policy_id = ANY($2::uuid[])
        AND text ~* '(policy[[:space:]]*owner|policy[[:space:]]*holder|proposer|payor|payer)[^\\n]{0,12}[:：]'`, [accountId, [...documentIds]])).rows;
  if (!pages.length) return out;
  const family = (await query<{ id: string; display_name: string; preferred_name: string | null }>(
    `SELECT id::text AS id,display_name,preferred_name FROM family_members WHERE account_id=$1 AND ${activePredicate()}`, [accountId])).rows;
  for (const id of new Set(pages.map((p) => p.policy_id))) {
    const own = pages.filter((p) => p.policy_id === id).map((p) => p.text);
    const printed = printedOwnerOrPayer(own), company = printedCompanyOwner(own, pages.find((p) => p.policy_id === id)?.insurer ?? null);
    const name = paidByName(printed?.name ?? null, family, memberId);
    if (name) out.set(id, ownerLine(name, printed!.payer));
    else if (company) out.set(id, ownerLine(company.name, company.payer));
    else { const outside = printedOutsideOwner(own, family); if (outside) { out.set(id, ownerLine(outside.name, outside.payer)); outsiders?.set(id, `${outside.payer ? "paid" : "held"} by ${outside.name}`); } }
  }
  return out;
}
