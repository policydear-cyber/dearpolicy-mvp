/**
 * A page's shape without what it says: kept only for a household that agreed (lib/reading-quality/sharing.ts), so a layout
 * DearPolicy misread can be rebuilt as a made-up document and fixed for everyone.
 *
 * An allow-list, not a search for names: every word is masked unless it is in KEPT_WORDS, a fixed list of ordinary
 * insurance words. A name, address, illness, insurer or product nobody thought of is masked because it is not on the list.
 * - a masked word is "xxx" (its capitals kept as Xxx or XXXX; three capitals would read as a to-do marker), whatever its length, so a name's length is not kept either;
 *   one letter is "x";
 * - every digit, in any script, is 9;
 * - spaces, tabs, line breaks and punctuation stay: they are the layout;
 * - `hide`: words of the names on this document and in this household are masked even when they are on the list ("Grace",
 *   "Page"), so a person named like an ordinary word is not left readable.
 * Pure.
 */
const KEPT_WORDS = new Set((
  // What a page or a table is.
  "policy policies schedule certificate endorsement renewal notice statement receipt summary table section page part item details description type "
  // Who and what kind of number, never the value.
  + "insured insurer assured policyholder holder owner proposer life lives person persons member members spouse child children dependant dependants dependent dependents family name number reference age sex "
  // Dates, by label.
  + "date dates start commencement effective inception issue issued expiry expires end maturity renewal period term year years yearly month months monthly day days daily week weeks weekly annual annually quarterly "
  // Cover and money, by label.
  + "sum cover covers coverage covered benefit benefits plan plans basic rider riders option optional limit limits maximum minimum amount amounts total subtotal premium premiums payable paid payment payments due "
  + "deductible excess copayment coinsurance reimbursement charges fee fees tax gst currency percentage rate rates value cash surrender bonus "
  + "death accidental accident disability permanent partial temporary critical illness hospital hospitalisation hospitalization surgical surgery medical outpatient inpatient ward room board travel motor home fire "
  + "personal group waiting survival exclusion exclusions condition conditions "
  // Joining words a table cell is built from. "to", "an", "no", "in" and "on" are left out: each is also a surname.
  + "of per up the and or for not by is with from each any only all other following above below as at"
).split(/\s+/).filter(Boolean));
/** Currency codes and the signs written with letters: which currency a page prints decides how its figures are read. */
const CURRENCY_CODES = new Set("SGD USD MYR RM GBP EUR AUD NZD HKD CAD PHP INR IDR THB JPY CNY TWD KRW VND ZAR AED".split(" "));
const MEDICAL_CODES = new Set(["CAD", "INR", "AED"]);
const LETTERED_DOLLAR = /^(?:S|US|A|HK|NZ|C|NT)$/;

export const LAYOUT_LIMITS = { pages: 10, charsPerPage: 6_000 } as const;

const masked = (word: string): string => {
  if ([...word].length === 1) return "x";
  if (word === word.toUpperCase() && word !== word.toLowerCase()) return "XXXX";
  const first = [...word][0];
  return first === first.toUpperCase() && first !== first.toLowerCase() ? "Xxx" : "xxx";
};
const wordsOf = (text: string): string[] => text.normalize("NFC").match(/[\p{L}\p{M}]+/gu) ?? [];

export function maskText(text: string, hide: readonly string[] = []): string {
  const hidden = new Set(hide.flatMap(wordsOf).map((w) => w.toLowerCase()));
  return text.normalize("NFC").replace(/[\p{L}\p{M}]+|\p{N}|[^\p{L}\p{M}\p{N}\p{P}\p{S}\p{Z}\t\n\r]|\p{Alphabetic}/gu, (token, at: number, whole: string) => {
    if (/^\p{N}$/u.test(token)) return "9";
    // Letters drawn as symbols (circled, squared) still spell a name.
    if (/^(?=\p{S})\p{Alphabetic}$/u.test(token)) return "x";
    if (!/^[\p{L}\p{M}]/u.test(token)) return " ";
    const before = whole[at - 1] ?? "", after = whole[at + token.length] ?? "";
    // A word joined to a digit is part of a code (a policy or identity number), never a label; "S$" and "SGD1,000" are money.
    const inCode = /\p{N}/u.test(before) || /\p{N}/u.test(after);
    if (after === "$" && LETTERED_DOLLAR.test(token) && !/\p{N}/u.test(before)) return token;
    // Three of them only before an amount: "CAD", "INR" and "AED" are also an illness, a blood test
    // and a device in a medical letter ("Diagnosis: CAD").
    if (CURRENCY_CODES.has(token) && !/\p{N}/u.test(before) && !hidden.has(token.toLowerCase()) && (!MEDICAL_CODES.has(token)
      || /^[ \u00a0]?\d{1,3}(?:,\d{2,3})+(?!\d)|^[ \u00a0]?\d+\.\d{2}(?!\d)/.test(whole.slice(at + token.length, at + token.length + 20)))) return token;
    const lower = token.toLowerCase();
    return !inCode && KEPT_WORDS.has(lower) && !hidden.has(lower) ? token : masked(token);
  });
}

/** The first pages of a document, masked. Blank pages are left out. */
export function maskedLayout(pages: readonly { pageNumber: number; text: string }[], hide: readonly string[]): { page: number; layout: string }[] {
  return pages.filter((p) => p.text.trim()).slice(0, LAYOUT_LIMITS.pages)
    .map((p) => ({ page: p.pageNumber, layout: maskText(p.text, hide).slice(0, LAYOUT_LIMITS.charsPerPage) }));
}
