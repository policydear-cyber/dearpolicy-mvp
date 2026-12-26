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
 *   "Page"), so a person named like an ordinary word is not left readable;
 * - people the household never named (an agent, a beneficiary, a witness) are known only by the label beside them, so
 *   everything such a label points at is masked, listed word or not (otherPeople). It takes some labels with it: a lost
 *   label costs one layout, a name left readable is somebody's.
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
/** Listed words that are also a surname or a first name. With a capital they are kept only inside one of the phrases below, so
 * "Daisy Ward", "Spouse: Page Day" and "Sum Cash" leave nothing whatever label is beside them, or none. */
const ALSO_A_NAME = new Set("page day ward holder child home cash sum fee rider board room fire rate per age bonus or the by is week weeks".split(" "));
const PHRASES = new RegExp("(?<![\\p{L}\\p{M}])(?:"
  + "page (?=\\p{N})|policy holder|sum (?:insured|assured|payable)|life (?:insured|assured|cover)|(?:insured|assured|per) person|person (?:insured|covered)|"
  + "(?:hospital|daily) cash|cash (?:value|surrender value|benefit)|room (?:and|&) board|day surgery|per (?:day|week|month|year|policy|person)|"
  + "basic (?:plan|policy|rider|premium|benefit|sum (?:insured|assured))|(?:optional|basic) rider|rider (?:premium|benefit)|(?:policy|annual) fee|home cover|age (?:limit|(?=\\p{N}))|(?<=\\p{N} )weeks?"
  + ")(?![\\p{L}\\p{M}])", "giu");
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

const PERSON_LABEL = new RegExp("(?<![\\p{L}\\p{M}])(?:"
  + "agents?|advis[eo]rs?|brokers?|intermediar(?:y|ies)|consultants?|representatives?|planners?|introducers?|underwriters?|managers?|officers?|directors?|"
  + "beneficiar(?:y|ies)|nominees?|trustees?|witness(?:es|ed)?|assignees?|assignors?|executors?|guardians?|payers?|payors?|payees?|claimants?|patients?|drivers?|tenants?|"
  + "doctors?|physicians?|surgeons?|specialists?|signatory|signatories|signature|signed|prepared|issued\\s+by|contacts?|attention|attn|dear|"
  + "mr|mrs|ms|miss|mdm|madam|master|dr|prof|professor|father|mother|son|daughter|husband|wife|brother|sister|parents?|c/o|s/o|d/o"
  + ")(?![\\p{L}\\p{M}])", "giu");
type Span = [from: number, to: number];

/** Where a page names people by a label beside them: the rest of the label's cell; with nothing there, the next cell and the
 * lines below; the column under it in a table; and the line above a label alone on its line, as under a signature. */
function otherPeople(text: string): Span[] {
  let at = 0;
  const lines = text.split("\n").map((line) => {
    let from = at;
    at += line.length + 1;
    return line.split(/\t| {3,}/).map((cell) => {
      const start = text.indexOf(cell, from);
      from = start + cell.length;
      return { cell, start, end: from };
    });
  });
  const spans: Span[] = [];
  const says = (cell: string | undefined) => !!cell && /\p{L}/u.test(cell);
  const blank = (row: { cell: string }[] | undefined) => !row || !row.some((c) => c.cell.trim());
  const hideRow = (row: { start: number; end: number }[]) => { for (const c of row) spans.push([c.start, c.end]); };
  lines.forEach((row, i) => row.forEach(({ cell, start, end }, k) => {
    const labels = [...cell.matchAll(PERSON_LABEL)];
    if (!labels.length) return;
    const first = labels[0], last = labels[labels.length - 1];
    spans.push([start + first.index + first[0].length, end]);
    // "Agent", "Agent:", "Name of agent": the label ends its cell, so what it names is elsewhere.
    const rest = cell.slice(last.index + last[0].length).replace(/^(?:['\u2019]s)?(?:\s+(?:name|by|code|no|number))*/i, "");
    if (says(rest)) return;
    const beside = row.slice(k + 1).find((c) => says(c.cell));
    if (beside) spans.push([beside.start, beside.end]);
    const alone = row.every((c, n) => n === k || !c.cell.trim());
    if (alone) {
      if (!blank(lines[i - 1]) && !cell.includes(":")) hideRow(lines[i - 1]);
      // A name may start after a blank line, and a list of them runs until the next one or the next label.
      let next = i + 1;
      while (next < lines.length && blank(lines[next])) next += 1;
      for (let n = next; n < lines.length && !blank(lines[n]) && (n === next || (lines[n].length === 1 && !lines[n][0].cell.includes(":"))); n += 1) hideRow(lines[n]);
      return;
    }
    // A table heading: no value beside it. "Agent | Xxx" over "Policy number | 999" is a list of details, not a column.
    const heading = !cell.includes(":") && !row.some((c) => /\p{N}/u.test(c.cell))
      && (row.length > 2 || row.every((c, n) => n === k || wordsOf(c.cell).every((w) => KEPT_WORDS.has(w.toLowerCase()))));
    if (heading) for (let n = i + 1; !blank(lines[n]) && lines[n].length > k; n += 1) spans.push([lines[n][k].start, lines[n][k].end]);
  }));
  return spans;
}

export function maskText(text: string, hide: readonly string[] = []): string {
  const hidden = new Set(hide.flatMap(wordsOf).map((w) => w.toLowerCase()));
  const page = text.normalize("NFC"), people = otherPeople(page);
  const phrases: Span[] = [...page.matchAll(PHRASES)].map((m) => [m.index, m.index + m[0].length]);
  const within = (spans: Span[], at: number) => spans.some(([from, to]) => at >= from && at < to);
  return page.replace(/[\p{L}\p{M}]+|\p{N}|[^\p{L}\p{M}\p{N}\p{P}\p{S}\p{Z}\t\n\r]|\p{Alphabetic}|[\u{2800}-\u{28ff}\u{1f1e6}-\u{1f1ff}]/gu, (token, at: number, whole: string) => {
    if (/^\p{N}$/u.test(token)) return "9";
    // Letters drawn as symbols (circled, squared, braille, flags) still spell a name.
    if (/^[\u{2800}-\u{28ff}\u{1f1e6}-\u{1f1ff}]$/u.test(token)) return "x";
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
    return !inCode && KEPT_WORDS.has(lower) && !hidden.has(lower) && !within(people, at)
      && (token === lower || !ALSO_A_NAME.has(lower) || within(phrases, at)) ? token : masked(token);
  });
}

/** The first pages of a document, masked. Blank pages are left out. */
export function maskedLayout(pages: readonly { pageNumber: number; text: string }[], hide: readonly string[]): { page: number; layout: string }[] {
  return pages.filter((p) => p.text.trim()).slice(0, LAYOUT_LIMITS.pages)
    .map((p) => ({ page: p.pageNumber, layout: maskText(p.text, hide).slice(0, LAYOUT_LIMITS.charsPerPage) }));
}
