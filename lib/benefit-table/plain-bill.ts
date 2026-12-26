/** Whether a bill the household gave may be set against a benefit row's limit ("The $800 bill you gave is above the S$100 limit").
 * Only when the question and the row are both plain, by closed lists: each list of cases to refuse missed some (a colleague's bill
 * on the asker's card, one bill against a limit "per item" or "a year", a bill from a holiday abroad, one already partly paid; Test
 * engineer, PR 1634). In every other case the card shows the limit alone. Whose bill it is, that the figure is one bill and the
 * comparison itself stay with the chat's own checks (lib/simple-chat/verify.ts billAgainst). Pure.
 *   Test: scripts/simple-answer/plain-bill-test.ts */
import type { TableRow } from "./assemble";

const CARE = String.raw`a\s?&\s?e|accident\s+(?:and|&)\s+emergency|emergency(?:\s+room|\s+department)?|gp|clinic|doctor|specialist|dental|dentist|outpatient|physio(?:therapy)?|tcm`;
/** Kinds of care that are one and the same in a bill's name and a benefit's. */
const KINDS: RegExp[] = [/\b(?:a\s?&\s?e|emergency)\b/i, /\b(?:gp|general\s+practitioner)\b/i, /\bspecialist\b/i, /\b(?:dental|dentist)\b/i, /\bphysio(?:therapy)?\b/i, /\btcm\b/i, /\boutpatient\b/i, /\bclinic\b/i, /\bdoctor\b/i];
const RELATION = String.raw`(?:son|daughter|wife|husband|mother|father|mum|mom|dad)['\u2019]s`;
const SUM = String.raw`(S\$|SGD\s?|US\$|USD\s?|RM\s?|\$)\s?(\d[\d,]*(?:\.\d\d)?)`;
/** "My A&E bill was $800", "Leo's dental bill came to S$90". */
const GIVES = new RegExp(String.raw`^(?:hi|hello)?[,!]?\s*my\s+(?:${RELATION}\s+)?(${CARE})\s+(?:visit\s+)?(?:bill|invoice)\s+(?:was|is|came\s+to|comes\s+to)\s+${SUM}$`, "i");
const NAMED = new RegExp(String.raw`^(\p{Lu}\p{L}+)['\u2019]s\s+(${CARE})\s+(?:visit\s+)?(?:bill|invoice)\s+(?:was|is|came\s+to|comes\s+to)\s+${SUM}$`, "iu");
const WHO = String.raw`(?:i|he|she|they)`, IT = String.raw`(?:\s+(?:for|from|on)\s+(?:it|this|that|my\s+(?:plan|policy|insurance)))?`;
/** What is asked about it, with nothing told. */
const ASKS = new RegExp(String.raw`^(?:so\s+)?(?:how\s+much\s+(?:will|can|do|would|could)\s+${WHO}\s+(?:get|claim|be\s+reimbursed|get\s+back|claim\s+back)${IT}|how\s+much\s+(?:will|can|would|could)\s+be\s+(?:reimbursed|claimed|covered)|how\s+much\s+(?:of\s+it\s+)?is\s+covered|what\s+(?:will|can|do|would|could)\s+${WHO}\s+(?:get|claim)(?:\s+back)?${IT}|(?:can|could)\s+${WHO}\s+claim(?:\s+(?:it|this))?|is\s+(?:it|this)\s+covered|what\s+does\s+my\s+(?:plan|policy|insurance)\s+(?:pay|cover)|thanks?(?:\s+you)?)$`, "i");
const partsOf = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").split(/[.!?;](?:\s+|$)|,\s+(?=(?:how|what|can|could|is)\b)|\s+and\s+(?=how\s+much\b)/i).map((p) => p.trim().replace(/[,\s]+$/, "")).filter(Boolean);

type PlainBill = { care: string; currency: string };
/** The care and the currency sign of the one bill a plain question gives; null when anything else is said, now or earlier. */
export function plainBill(question: string, earlier: readonly string[], members: readonly string[]): PlainBill | null {
  // An earlier message that tells anything (a trip abroad, a payment, another bill) may be about this one.
  if (earlier.some((t) => partsOf(t).some((p) => !ASKS.test(p)))) return null;
  const told = partsOf(question).filter((p) => !ASKS.test(p));
  if (told.length !== 1) return null;
  const own = GIVES.exec(told[0]), named = NAMED.exec(told[0]);
  if (own) return { care: own[1], currency: own[2].trim().toUpperCase() };
  const onFile = named && members.filter((n) => n.split(/\s+/)[0].toLowerCase() === named[1].toLowerCase()).length === 1;
  return onFile ? { care: named[2], currency: named[3].trim().toUpperCase() } : null;
}

const CODE: Record<string, string> = { S$: "SGD", SGD: "SGD", US$: "USD", USD: "USD", RM: "MYR" };
/** What a limit for one bill prints after its name, whole: "Up to S$100 per visit". Any other word (a period, a unit, a share, a
 * condition) may make it a limit for something else. */
const ONE_BILL = /^\s*(?:up\s+to|max(?:imum)?(?:\s+of)?|limit(?:ed\s+to)?)?\s*(?:S\$|SGD|US\$|USD|RM|\$)\s?\d[\d,]*(?:\.\d\d)?\s+(?:per|each|every|for\s+(?:each|every))\s+(?:visit|claim|bill|consultation|treatment)\s*\.?\s*$/i;
const PLAIN_NAME = new RegExp(String.raw`^(?:${CARE})(?:\s+(?:visits?|treatment|care|consultations?|benefit|cover))?$`, "i");
type LimitRow = Pick<TableRow, "benefit" | "section" | "qualifier" | "conditions" | "figure" | "source" | "combinedLimit"> & Partial<Pick<TableRow, "youPay" | "besideAmount" | "column" | "personId">>;

/** Whether the row prints one limit for one such bill and nothing more. */
export function limitsOneBill(row: LimitRow, bill: PlainBill, householdCurrency: string | null | undefined): boolean {
  const f = row.figure, name = row.benefit.trim(), line = row.source.excerpt.trim();
  if (f.kind !== "printed" || row.youPay || row.besideAmount || row.combinedLimit || row.qualifier || row.conditions.length || row.section || row.column) return false;
  if (!PLAIN_NAME.test(name) || !KINDS.some((k) => k.test(name) && k.test(bill.care))) return false;
  if (!line.toLowerCase().startsWith(name.toLowerCase()) || !ONE_BILL.test(line.slice(name.length).replace(/^\s*[:|\t]?/, ""))) return false;
  return (CODE[bill.currency] ?? householdCurrency ?? null) === f.currency;
}
/** Whether this row's limit may be compared with the bill: it alone, of that person's rows. Two policies with a limit each do not both
 * pay one bill. */
export function billFits<R extends LimitRow>(row: R, rows: readonly R[], bill: PlainBill | null, householdCurrency: string | null | undefined): boolean {
  const kind = bill ? KINDS.filter((k) => k.test(bill.care)) : [];
  return !!bill && limitsOneBill(row, bill, householdCurrency) && rows.filter((r) => r.personId === row.personId && kind.some((k) => k.test(r.benefit))).length === 1;
}
