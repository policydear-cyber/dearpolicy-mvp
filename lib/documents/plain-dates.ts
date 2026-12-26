/** A document's text with its dates written out in full, for CHECKING a date only. The text shown, quoted or stored is always
 * the document's own.
 * - "02/05/2026" is read day first, as Singapore prints it. A paper that also prints "02/19/2026", which can only be month
 *   first, and no date that can only be day first, prints all its dates that way: its start, 5 February, was thrown away as
 *   not printed. Such a paper's number dates are turned round.
 * - "5-19 February 2026", "28 Dec - 4 Jan 2026" and "February 5-19, 2026" print two dates with one year between them.
 * - "05.02.26 to 19.02.26": on its own such a number may be a clause or a version, so only a pair joined as a period counts.
 */
const NUMBER_DATE = /(?<!\d[./]|\d)(\d{1,2})( ?)([/.-])( ?)(\d{1,2})( ?)\3( ?)((?:19|20)\d{2}|\d{2})(?!\d|[/.]\d)/g;
/** An insurer's form number or print date ("Form HX-1 (Rev. 10/25/2024)") or a number written like a date says nothing of how the policy writes its dates. */
const FORMS_OWN = /\b(?:forms?|rev(?:ised|ision)?|ed(?:ition|n)?|ver(?:sion)?|v|print(?:ed)?|updated|copyright)\b[^\n]{0,24}$|©[^\n]{0,24}$|(?:\b(?:no|numbers?|ref(?:erence)?|id|code)\b\.?|#)\s*:?\s*$/i;

/** Whether the document itself shows that it writes the month first. */
export function writesMonthFirst(text: string): boolean {
  let monthFirst = false;
  for (const m of text.matchAll(NUMBER_DATE)) {
    if (m[8].length !== 4) continue;
    const [a, b] = [+m[1], +m[5]];
    if (a > 12 && b >= 1 && b <= 12) return false;
    if (a >= 1 && a <= 12 && b > 12 && b <= 31 && !FORMS_OWN.test(text.slice(Math.max(0, (m.index ?? 0) - 40), m.index).split("\n").at(-1)!)) monthFirst = true;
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

const writtenOut = (line: string) => line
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
  return written.map((p) => ({ ...p, text: turnedRound(p.text) }));
}
/** The same for a whole document's text. */
export const plainDates = (text: string) => withPlainDates([{ text }])[0].text;
