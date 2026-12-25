/**
 * Cover that pays someone outside the family, as the policy or the insurer's letter says: "The death benefit is payable to
 * the policy owner" on a key-person plan a company owns, "Any claim will be paid to Merle Bank first, up to the loan still
 * owed." after an assignment. Coverage showed the sum as the person's death cover with no word of it (TE2 round 166 #3 and
 * #4). The sentence is quoted on the covers it is about. No figure changes, and what is left for the family is not worked out.
 *
 * Whole sentences of a closed shape only, never with a condition, and only a payee named as a lender or, for "the policy
 * owner", an owner the page prints who is no one in the household.
 */
import { query } from "@/lib/db/client";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterIsFor, printsAnotherInsured } from "@/lib/policies/letter-person";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayText } from "@/lib/policies/policy-dates";

const DAY = PRINTED_DATE.replace(/^\(/, "(?:");
const WHAT = String.raw`(?:(?:the|any|all|your)\s+)?(?:(?<death>death\s+(?:benefit|claim|cover))|(?:basic\s+)?sum\s+(?:assured|insured)|claims?|benefits?|(?:policy|claim|insurance)\s+(?:proceeds|money|moneys|monies|payouts?|payments?)|proceeds|payouts?)(?:\s+(?:under|of|from|on)\s+(?:this|the|your)\s+(?:policy|plan))?`;
const PAID = String.raw`(?:is|are|will\s+be|shall\s+be|must\s+be)\s+(?:first\s+)?(?:payable|paid)\s+(?:first\s+)?to`;
const UP_TO = String.raw`(?:,?\s+(?:first|in\s+priority))?(?:,?\s+up\s+to\s+(?:the\s+)?(?:amount|balance|loan|sum|debt)(?:\s+(?:of|on|under)\s+(?:the|your)\s+(?:\w+\s+)?(?:loan|mortgage))?(?:\s+(?:still\s+|then\s+)?(?:owed|owing|outstanding|due))?(?:\s+(?:to\s+(?:it|them|the\s+bank)))?)?`;
const PAYS = new RegExp(String.raw`^${WHAT}\s+${PAID}\s+(?<payee>[^.;,]{2,60}?)${UP_TO}[.]?$`, "iu");
const ASSIGNED = new RegExp(String.raw`^(?:your|this|the)\s+(?:policy|plan)\s+(?:has\s+been|is|was)\s+(?:absolutely\s+)?assigned\s+to\s+(?<payee>[^.;,]{2,60}?)(?:\s+(?:from|on|since|with\s+effect\s+from)\s+${DAY})?(?:\s+as\s+(?:security|collateral)\s+for\s+(?:your|the|a)\s+(?:\w+\s+){0,2}(?:loan|mortgage))?[.]?$`, "iu");
/** Who lends: a bank or finance company by name, or the word itself. */
const LENDER = /\b(?:bank|banking|finance|financial|financing|credit\s+(?:union|company|corporation)|lender|mortgagee|financier|building\s+society|leasing|hdb|housing\s+(?:&|and)?\s*development\s+board)\b/iu;
const OWNER = /^(?:the\s+)?(?:policy\s*(?:owner|holder)|owner\s+of\s+(?:the|this)\s+policy|employer|company|proposer)$/iu;
/** The household's own people and accounts, the person's estate, and a hospital's bill are no one else's money. */
const FAMILY = /\b(?:you|your|insured|life\s+assured|estate|beneficiar\w*|nominees?|family|spouse|wife|husband|child\w*|trustees?|accounts?|cards?|giro|cheques?|on\s+file|hospital|clinic)\b/iu;
/** The page or letter is wrong or no more than an example. */
const WRONG = /\b(?:in\s+error|by\s+mistake|disregard|ignore|draft|proposed|for\s+example|no\s+longer|not\s+(?:been\s+)?assigned)\b/iu;
const CONDITION = /\b(?:if|unless|should|when|where|until|once|provided|subject\s+to|may|option\w*|request\w*)\b/iu;
/** A company, though it carries the family's name ("Aziz Bakery Pte Ltd"). */
const COMPANY = /\b(?:pte|ltd|limited|sdn|bhd|inc|incorporated|llp|llc|plc|corp(?:oration)?|company)\b/iu;
const OWNER_ROW = /^(?:policy\s*(?:owner|holder)|owner|proposer)(?:\s+name)?\s*:\s*(.+)$/iu;

export type PaidToOther = { sentence: string; /** The sentence is about the death benefit alone. */ death: boolean; /** The policy owner the page prints, when the sentence only says "the policy owner". */ owner: string | null };
const sentencesOf = (text: string) => text.replace(/(?<!\n)\n(?=[ \t]*\p{Ll})/gu, " ").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
const words = (n: string) => n.toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1 && !/^(?:mr|mrs|ms|miss|mdm|madam|dr)$/.test(w));

/** The sentences of a policy's pages, or a letter's, that say it pays a lender or an owner outside the household. Pure. */
export function paidToOther(pages: { text: string }[], household: readonly string[]): PaidToOther[] {
  const said = pages.flatMap((p) => sentencesOf(p.text)), family = new Set(household.flatMap(words));
  const owners = new Set(said.flatMap((s) => { const v = OWNER_ROW.exec(s)?.[1]?.trim(); return v && /\p{L}{2}/u.test(v) ? [v] : []; }));
  const owner = owners.size === 1 ? [...owners][0] : null, outside = owner != null && (COMPANY.test(owner) || !words(owner).some((w) => family.has(w)));
  const out = new Map<string, PaidToOther>();
  for (const sentence of said) {
    const m = PAYS.exec(sentence) ?? ASSIGNED.exec(sentence), payee = m?.groups?.payee?.replace(/\s+first$/i, "").trim();
    if (!m || !payee || FAMILY.test(payee) || CONDITION.test(sentence)) continue;
    const byRole = OWNER.test(payee);
    if (byRole ? !outside : !LENDER.test(payee) || words(payee).every((w) => family.has(w))) continue;
    out.set(sentence.toLowerCase(), { sentence, death: !!m.groups?.death, owner: byRole ? owner : null });
  }
  return [...out.values()];
}

const TOPIC = /\bassign|\bmortgagee\b|(?<!\bpolicy\s)\bloans?\b|\binterest\s+in\s+(?:your|this|the)\s+policy\b|\byours\s+again\b|\brights?\s+over\b/iu;
const LENDER_NAME = /\b(?:\p{Lu}[\p{L}&'’-]*\s+)+(?:Bank|Finance|Leasing|Credit\s+Union|Building\s+Society)\b/u;
const speaks = (s: string, loan: boolean) => (loan ? TOPIC : /\bassign/iu).test(s) || LENDER_NAME.test(s) && !/\b(?:giro|account|premiums?|pay(?:able)?\s+by)\b/iu.test(s);
const speaksOfIt = (pages: { text: string }[]) => pages.some((p) => sentencesOf(p.text).some((s) => speaks(s, true) || PAYS.test(s) && !FAMILY.test(s)));
/** Whether every sentence on these pages about the assignment is one that was read. `loan`: a letter's word of a loan counts
 * too; a mortgage policy's own pages speak of the loan all through. */
const stillStands = (pages: { text: string }[], read: PaidToOther[], loan: boolean) => pages.every((p) => sentencesOf(p.text).every((s) => !(WRONG.test(s) && (loan || speaks(s, loan))) && (!speaks(s, loan) || read.some((r) => r.sentence === s) || A_ROW.test(s))));
/** A lender printed in a row of its own: "Assignee: Example Bank". */
const A_ROW = /^(?:assignee|mortgagee|lender|bank)(?:\s+name)?\s*:/iu;

type Cover = { coverKey: string; cover: string; policyNumber: string | null; sumInsured: number | null; notionalSum?: number | null; notInForce?: string | null; source: { documentId: string } };
const closed = (s: string) => `“${s.replace(/[.]$/, "")}.”`;

/** What each of one person's covers says of who is paid, by cover key: from the cover's own document, and from the latest
 * letter about that policy that speaks of an assignment. */
export async function paidToOtherNotes(accountId: string, person: { id: string; name: string; covers: Cover[] }, household: readonly string[], insurerOf: ReadonlyMap<string, string | null>, shared: ReadonlySet<string> = new Set()): Promise<Map<string, string>> {
  const out = new Map<string, string>(), covers = person.covers.filter((c) => !c.notInForce);
  if (!covers.length) return out;
  const pages = (await query<{ id: string; text: string }>("SELECT policy_id::text AS id,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=6 AND policy_id IN (SELECT policy_id FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND text ~* '(payable|paid|assigned)[[:space:]]+(first[[:space:]]+)?to[[:space:]]') ORDER BY policy_id,page_number",
    [accountId, [...new Set(covers.map((c) => c.source.documentId))]])).rows;
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other", "endorsement"], "assign|mortgagee|loan|payable to|paid to|interest in (your|this|the) policy|yours again|rights? over|bank|finance"))
    .filter((d) => !printsAnotherInsured(d.pages, person.name))
    // A letter with no printed day may be the latest, so it is read as such.
    .sort((a, b) => ((b.day ?? Infinity) === (a.day ?? Infinity) ? 0 : (b.day ?? Infinity) - (a.day ?? Infinity)));
  for (const c of covers) {
    const number = normalizedIdentifier(c.policyNumber), kind = normalizeCoverageCategory(c.cover), about = (s: PaidToOther) => !s.death || kind === "Death";
    const own = pages.filter((p) => p.id === c.source.documentId), inPolicy = paidToOther(own, household), printed = stillStands(own, inPolicy, false) ? inPolicy.filter(about) : [];
    const letter = !number || number.length < 5 ? undefined : letters.find((d) => normalizedIdentifier(d.policy_number) === number && maybeSameInsurer(insurerOf.get(c.source.documentId), d.insurer) && speaksOfIt(d.pages));
    // The latest letter that speaks of the assignment, the lender or the loan decides: one that is not itself read as an
    // assignment ("The assignment has been lifted.") stops every quote, also the policy's own (Critic on #1503).
    const inLetter = letter ? paidToOther(letter.pages, household) : [], over = !!letter && (!inLetter.length || !stillStands(letter.pages, inLetter, true));
    const told = over || !letterIsFor(letter?.pages ?? [], person.name, shared.has(number ?? "")) ? [] : inLetter.filter(about);
    const lines = [
      ...(over ? [] : printed.map((s) => `The policy says: ${closed(s.sentence)}${s.owner ? ` It names ${s.owner} as the policy owner.` : ""}`)),
      ...(told.length ? [`The insurer’s letter${letter!.day == null ? "" : ` of ${dayText(letter!.day)}`} says: ${told.map((s) => closed(s.sentence)).join(" ")}`] : []),
    ];
    if (lines.length) out.set(c.coverKey, lines.join(" "));
  }
  return out;
}
