/** A document's text with its dates written out in full, for CHECKING a date only. The text shown, quoted or stored is always
 * the document's own.
 * - "02/05/2026" is read day first, as Singapore prints it. A paper that also prints "02/19/2026", which can only be month
 *   first, and no date that can only be day first, prints all its dates that way: its start, 5 February, was thrown away as
 *   not printed. Such a paper's number dates are turned round.
 * - "5-19 February 2026", "28 Dec - 4 Jan 2026" and "February 5-19, 2026" print two dates with one year between them.
 * - "1 5 0 3 2 0 2 6" in the boxes of a form and "20260315", right after a word for a date.
 * - "05.02.26 to 19.02.26": on its own such a number may be a clause or a version, so only a pair joined as a period counts.
 */
const NUMBER_DATE = /(?<!\d[./]|\d)(\d{1,2})( ?)([/.-])( ?)(\d{1,2})( ?)\3( ?)((?:19|20)\d{2}|\d{2})(?!\d|[/.]\d)/g;
/** An insurer's form number or print date ("Form HX-1 (Rev. 10/25/2024)") or a number written like a date says nothing of how the policy writes its dates. */
const FORMS_OWN = /\b(?:forms?|rev(?:ised|ision)?|ed(?:ition|n)?|ver(?:sion)?|v|print(?:ed)?|updated|copyright)\b[^\n]{0,24}$|©[^\n]{0,24}$|(?:\b(?:no|numbers?|ref(?:erence)?|id|code)\b\.?|#)\s*:?\s*$/i;

/** What a paper calls its own dates. Only these prove how it writes them: a browser prints "2/19/2026, 10:22 AM" over a Singapore
 * certificate, and a hospital's or a licence's date is somebody else's (Critic). Turned round by one such stamp, "05/02/2026" was
 * read as 2 May. */
const OWN_DATE = /\b(?:effective|expir\w*|inception|commenc\w*|matur\w*|renewal\s+date|period|(?:trip|travel|policy|cover(?:age)?|insurance|start|end|departure|return|issue|due|notice|letter|statement)\s+dates?|dates?\s+(?:of\s+)?(?:issued?|commencement|departure|return|notice|letter|statement|travel)|valid|issued\s+on)\b/i;
const NOT_ITS_OWN = /\b(?:birth|dob|licen[cs]e|passport|visa|generated|downloaded|exported|accessed|received|retrieved|screen|fax)\b/i;
const CLOCK = /^[,\s]*(?:at\s+)?\d{1,2}[:.]\d{2}|^[,\s]*[ap]\.?m\b/i;
/** Whether the date at `at` is one of the paper's own: labelled on its line, or under a heading over a row of dates alone. */
function itsOwnDate(text: string, at: number, end: number): boolean {
  const from = text.lastIndexOf("\n", at - 1) + 1, to = text.indexOf("\n", at), line = text.slice(from, to < 0 ? undefined : to), before = line.slice(0, at - from).slice(-80);
  if (CLOCK.test(line.slice(end - from)) || NOT_ITS_OWN.test(before) || FORMS_OWN.test(before.slice(-40))) return false;
  if (OWN_DATE.test(before)) return true;
  const above = text.slice(0, Math.max(0, from - 1)).split("\n").at(-1)!;
  return /^[\d\s/.\-|]+$/.test(line) && !/\d/.test(above) && OWN_DATE.test(above) && !NOT_ITS_OWN.test(above);
}

/** "Waiting period: 7/14/28 days", "Premium payment period: 10/15/20 years" and "Period 5/25/30" are choices, not dates: a number with
 * a short year is a date only with no unit beside it and a year near the paper's other years. One such list turned every date of a
 * day-first paper round (Critic, PR 1622). */
const UNIT = String.raw`(?:years?|yrs?|months?|mths?|weeks?|wks?|days?|nights?|visits?|times|hours?)`;
const COUNTED_AFTER = new RegExp(String.raw`^[ \t|)\-–]{0,4}(?:(?:or|and|/)[ \t]*\d{1,3}[ \t]*)?(?:${UNIT}\b|%)`, "i"), COUNTED_BEFORE = new RegExp(String.raw`\b(?:in[ \t]+)?${UNIT}[ \t]*\)?[ \t]*[:|\-–]?[ \t|]*$|\b(?:waiting|elimination|deferment|deferred|benefit|payment|paying|payout|grace|survival|reinstatement|free[- ]look)\s+periods?\b[^\n]{0,20}$|\b(?:options?|choices?|ratio|limits?)\b[^\n]{0,20}$`, "i");
function shortYearIsADate(text: string, at: number, end: number, year: number): boolean {
  if (COUNTED_AFTER.test(text.slice(end, end + 40)) || COUNTED_BEFORE.test(text.slice(Math.max(text.lastIndexOf("\n", at - 1) + 1, at - 60), at))) return false;
  const rest = `${text.slice(0, at)} ${text.slice(end)}`;
  const years = [...[...rest.matchAll(NUMBER_DATE)].map((m) => (m[8].length === 2 ? 2000 + +m[8] : +m[8])), ...[...rest.matchAll(/(?<![\d.,/-])20\d{2}(?![\d,]|\.\d)/g)].map((m) => +m[0])];
  return !years.length || years.some((y) => Math.abs(y - 2000 - year) <= 2);
}

/** Whether the document itself shows that it writes the month first. */
export function writesMonthFirst(text: string): boolean {
  let monthFirst = false;
  for (const m of text.matchAll(NUMBER_DATE)) {
    const [a, b] = [+m[1], +m[5]], at = m.index ?? 0;
    // Also with a short year: "19/02/26" is no month.
    if (a > 12 && a <= 31 && b >= 1 && b <= 12) return false;
    // "Effective date: 03/15/26" shows it as well as "03/15/2026" does: under the paper's own date label it is no list of limits
    // ("Liability limits 10/20/10").
    if (!monthFirst && a >= 1 && a <= 12 && b > 12 && b <= 31) monthFirst = itsOwnDate(text, at, at + m[0].length) && (m[8].length === 4 || shortYearIsADate(text, at, at + m[0].length, +m[8]));
  }
  return monthFirst;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`;
const JOIN = String.raw`(\s*(?:-|–|—)\s*|\s+(?:to|until|till|through)\s+)`;
/** Not the end of a longer number, and never a page, a clause or an age counted beside a date ("Page 1 - 5 February 2026"). */
const STARTS = String.raw`(?<![\w./,$£€-])(?<!\b(?:pages?|pg|p|no|nos|items?|sections?|clauses?|parts?|ages?|aged)\.?\s*)`;
const DAY_FIRST_PAIR = new RegExp(`${STARTS}(${DAY})(?:\\s+(${MONTH})\\.?)?${JOIN}(${DAY})\\s+(${MONTH})\\.?,?\\s+(\\d{4})(?!\\d)`, "gi");
const MONTH_FIRST_PAIR = new RegExp(`${STARTS}(${MONTH})\\.?\\s+(${DAY})${JOIN}(?:(${MONTH})\\.?\\s+)?(${DAY}),?\\s+(\\d{4})(?!\\d)`, "gi");
const SHORT_PAIR = new RegExp(`${STARTS}(\\d{1,2})([.-])(\\d{1,2})\\2(\\d{2})${JOIN}(\\d{1,2})\\2(\\d{1,2})\\2(\\d{2})(?![\\d%]|[./-]\\d)`, "gi");
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
/** The first date's year: the year before when its month comes after the second's ("28 Dec - 4 Jan 2026"). */
const firstYear = (first: string, second: string, year: string) => (monthOf(first) > monthOf(second) ? +year - 1 : +year);

/** A label's date in the boxes of a form ("Start date: 1 5 0 3 2 0 2 6"), or run together year first ("Start date 20260315"). Only
 * right after a word for a date, so a policy number or an amount in boxes is none. */
const DATE_LABEL = String.raw`((?<!\bup )\b(?:dates?|start(?:s|ing)?|end(?:s|ing)?|from|to|until|effective|expir(?:y|es|ation)|commence(?:ment|s)?|inception|maturity|period)\b[ \t]{0,3}(?:\([^()\d\n]{1,20}\)[ \t]{0,3})?[:\-–|]?[ \t|]{0,6})`;
const BOXED = new RegExp(DATE_LABEL + String.raw`([0-3])[ |]{1,3}(\d)[ |/.-]{1,5}([01])[ |]{1,3}(\d)[ |/.-]{1,5}([12])[ |]{1,3}([09])[ |]{1,3}(\d)[ |]{1,3}(\d)(?![ |]{0,3}\d)`, "gi");
const RUN_TOGETHER = new RegExp(DATE_LABEL + String.raw`((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?![\d,.]*\d|[/-]|[A-Z])`, "gi");

const writtenOut = (line: string) => line
  .replace(BOXED, (_all, label: string, ...d: string[]) => `${label}${d[0]}${d[1]}/${d[2]}${d[3]}/${d.slice(4, 8).join("")}`)
  .replace(RUN_TOGETHER, (_all, label: string, y: string, m: string, d: string) => `${label}${y}-${m}-${d}`)
  .replace(DAY_FIRST_PAIR, (all, d1: string, m1: string | undefined, join: string, d2: string, m2: string, year: string) =>
    !m1 && parseInt(d1, 10) >= parseInt(d2, 10) ? all : `${d1} ${m1 ?? m2} ${firstYear(m1 ?? m2, m2, year)}${join}${d2} ${m2} ${year}`)
  .replace(MONTH_FIRST_PAIR, (all, m1: string, d1: string, join: string, m2: string | undefined, d2: string, year: string) =>
    !m2 && parseInt(d1, 10) >= parseInt(d2, 10) ? all : `${m1} ${d1}, ${firstYear(m1, m2 ?? m1, year)}${join}${m2 ?? m1} ${d2}, ${year}`)
  .replace(SHORT_PAIR, (_all, a: string, _s, b: string, y: string, join: string, c: string, d: string, z: string) => `${a}/${b}/20${y}${join}${c}/${d}/20${z}`);

/** A month-first paper's number dates turned day first. Nothing else moves: every other character keeps its place. */
export const turnedRound = (text: string) => text.replace(NUMBER_DATE, (all, a: string, s1: string, sep: string, s2: string, b: string, s3: string, s4: string, year: string) =>
  (+a <= 12 && +b >= 1 && +b <= 31 ? `${b}${s1}${sep}${s2}${a}${s3}${sep}${s4}${year}` : all));

/** The pages with their dates written out, for a check that a date is printed and what it is for. */
export function withPlainDates<T extends { text: string }>(pages: T[]): T[] {
  const written = pages.map((p) => ({ ...p, text: String(p.text ?? "").split("\n").map(writtenOut).join("\n") }));
  if (!writesMonthFirst(written.map((p) => p.text).join("\n"))) return written;
  // "03-15-26" is written with its whole year: with dashes a short one is not taken for a date further on.
  return written.map((p) => ({ ...p, text: turnedRound(p.text).replace(NUMBER_DATE, (all, a: string, _1, sep: string, _2, b: string, _3, _4, year: string) =>
    (year.length === 2 && +year < 40 && +a >= 1 && +a <= 31 && +b >= 1 && +b <= 12 ? `${a}${sep}${b}${sep}20${year}` : all)) }));
}
/** The same for a whole document's text. */
export const plainDates = (text: string) => withPlainDates([{ text }])[0].text;
