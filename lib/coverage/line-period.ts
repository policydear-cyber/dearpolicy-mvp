/**
 * The period a schedule line prints for its figure ("Monthly benefit £2,400", "Santunan harian Rp 500.000", "S$1,000,000
 * per policy year"), in any of the languages a schedule is printed in. A figure paid per day, week or month is an income,
 * not a sum: it is always shown with its period, on every page, and never added into a total (cross-page check, 31 Oct:
 * Home showed Disability Income "2,400" as if it were a lump sum).
 *
 * Pure and browser-safe: no imports.
 */
export type LinePeriod = "day" | "week" | "month" | "year";

/** Categories whose figure is paid per period by their nature: a figure on such a line with no printed period has no
 * stated basis, so it is not shown at all (no amount is better than one that reads as a lump sum). */
export const PERIODIC_CATEGORIES = new Set(["Disability Income", "Hospital Cash"]);

// Closed lists of printed period words, whole words only. English, Malay/Indonesian, Spanish, Portuguese, German, French,
// Italian, Vietnamese and Chinese/Japanese. "p.m." and "p.a." only with their dots.
const B = String.raw`(?<![\p{L}\p{N}])`, E = String.raw`(?![\p{L}\p{N}])`;
const WORDS: [LinePeriod, string[]][] = [
  ["day", ["per day", "a day", "each day", "every day", "per night", "a night", "daily", "per diem", "p\\.d\\.", "/ ?day", "/ ?night",
    "harian", "per hari", "sehari", "setiap hari", "/ ?hari", "por día", "por dia", "diari[oa]s?", "diári[oa]s?", "pro tag", "täglich(?:e[nrs]?)?", "tägl\\.",
    "par jour", "journali(?:er|ère)s?", "al giorno", "giornaliero", "giornaliera", "mỗi ngày", "hằng ngày", "hàng ngày", "/ ?ngày"]],
  ["week", ["per week", "a week", "each week", "every week", "weekly", "/ ?week", "/ ?wk", "mingguan", "per minggu", "seminggu", "/ ?minggu", "semanal(?:es)?", "semanais", "por semana",
    "pro woche", "wöchentlich(?:e[nrs]?)?", "par semaine", "hebdomadaire", "alla settimana", "settimanale", "mỗi tuần", "hằng tuần", "hàng tuần"]],
  ["month", ["per month", "a month", "each month", "every month", "monthly", "/ ?month", "/ ?mth", "/ ?mo", "per mth", "p\\.m\\.", "bulanan", "per bulan", "sebulan",
    "setiap bulan", "/ ?bulan", "mensual(?:es)?", "por mes", "mensa(?:l|is)", "por mês", "pro monat", "monatlich(?:e[nrs]?)?", "monatl\\.", "par mois", "mensuel(?:le)?s?",
    "al mese", "mensile", "mỗi tháng", "hằng tháng", "hàng tháng", "/ ?tháng"]],
  ["year", ["per year", "a year", "each year", "every year", "per annum", "p\\.a\\.", "annual", "annually", "yearly", "/ ?year", "/ ?yr",
    "per (?:policy|calendar|insurance|benefit) year", "in any (?:policy )?year", "tahunan", "per tahun", "setahun", "setiap tahun", "/ ?tahun",
    "anua(?:l|les|is)", "por año", "por ano", "pro jahr", "jährlich(?:e[nrs]?)?", "par an", "annuel(?:le)?s?", "all'anno", "annuale", "mỗi năm", "hằng năm", "hàng năm"]],
];
// Chinese and Japanese words are not set off by spaces, so they are matched anywhere ("住院日額").
const CJK: Record<LinePeriod, string[]> = { day: ["每日", "每天", "日額", "日额"], week: ["每周", "每週"], month: ["每月", "月額", "月额"], year: ["每年", "年額", "年额"] };
// " " in a listed word is any run of spaces, " ?" any or none ("/ ?day" reads "/day" and "/ day").
const spaced = (w: string) => w.replace(/ \?/g, "\\s*").replace(/ /g, "\\s+");
const PATTERNS = WORDS.map(([p, ws]) => [p, new RegExp(B + "(?:" + ws.map(spaced).join("|") + ")" + E + "|" + CJK[p].join("|"), "iu")] as const);
// A premium or contribution printed on the line: its period is the payment's, never the cover's.
const PAYMENT = new RegExp(B + "(?:premiums?|contributions?|caruman|sumbangan|premi|prämie|beitrag|prime|cotisation|premio|prêmio|prémio|primas?|phí bảo hiểm)" + E + "|保费|保費|保険料", "iu");
// Period words that say when or how long, never how often the figure is paid: "24 hours a day", "Yearly Renewable Term",
// "within a month of approval", "waiting period of a year". They are taken out before the figure's period is read.
const NOT_A_PAY_PERIOD = new RegExp([
  String.raw`24\s*(?:hours?|hrs?|jam|giờ|horas|heures|stunden)\b[^,;:\n\d]{0,12}`, "每日\\s*24\\s*小[时時]", "24\\s*小[时時]",
  B + String.raw`(?:yearly|annual(?:ly)?|monthly|annually)\s+renew\w*`, B + String.raw`renew\w*\s+(?:each|every)\s+(?:year|month)`,
  B + String.raw`(?:within|in|dalam(?:\s+tempoh)?|dentro\s+de|innerhalb)\s+(?:(?:a|one|1|the)\s+)?(?:\w+\s+)?(?:day|month|year|sebulan|setahun|sehari)s?` + E,
  B + String.raw`waiting\s+period[^,;:\n\d]{0,20}`,
].join("|"), "giu");

const periodsIn = (t: string) => PATTERNS.filter(([, re]) => re.test(t)).map(([p]) => p);
// The same words, read only where they start: right after a figure ("S$150/day", "S$2,000 per month"), after any currency
// printed behind it ("2,000 SGD a month", "500.000 ₫ mỗi ngày"; capitals or a currency sign only, never a word).
const AFTER = WORDS.map(([p, ws]) => [p, new RegExp("^\\s*(?:" + ws.map(spaced).join("|") + ")" + E + "|^\\s*(?:" + CJK[p].join("|") + ")", "iu")] as const);
/** Does the printed text immediately after an existing amount start
 * with a known period alias? A negative-only display concern: unlike
 * printedLinePeriod, this does not choose a figure, unit or role. */
export function hasPrintedPeriodSuffix(suffix:string):boolean {
  const attached=suffix.replace(/^\s*[,;:]?\s*\(?\s*(?:(?:paid|payable)\s+)?/i,"");
  return AFTER.some(([,pattern])=>pattern.test(attached));
}
const FIGURE = /\d(?:[\d.,'’ \u00a0]*\d)?/g;
/** Whether a printed figure is this amount, in any grouping ("3,000", "3.000", "3 000", "3000.00"). */
const isAmount = (figure: string, amount: number) => {
  // The figure read with "," or "." as the decimal mark, or as a whole number: "100.00", "3.000" and "3,000" are what they
  // print, and "10,000" is never 100 (TE #266 F2).
  const plain = figure.replace(/[\s\u00a0'’]/g, "");
  const readings = [Number(plain.replace(/,/g, "")), Number(plain.replace(/\./g, "").replace(",", ".")), Number(plain.replace(/[.,]/g, ""))];
  return readings.some((v) => Number.isFinite(v) && Math.abs(v - amount) < 0.005);
};
// "S$100,000 | Monthly | S$85.00": how often the amount after it is paid (a premium's column), never the sum's. Only before
// money (a currency mark or cents), never a term, a count or a date ("monthly 10 years", "monthly 01/01/2035").
const NEXT_MONEY = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)\d[\d,]*(?:\.\d{2})?|\d[\d,]*\.\d{2})(?![\d/.%-])(?!\s*(?:years?|yrs?|months?|mths?|payments?|instal?ments?|times|x)\b)`;
const NEXT_AMOUNTS_PERIOD = new RegExp(String.raw`(?<=\d[\s|]*)\b(?:weekly|monthly|yearly|annual(?:ly)?)\b(?=[\s|]*${NEXT_MONEY})`, "giu");
/** A line that names a figure paid over and over: its period is never taken for a premium's here. */
const NAMES_AN_INCOME = /\b(?:income|annuity|pension)\b/iu;
/** The period attached to the line's figure, or null. A period counts only where it is attached to the figure: right
 * after it ("S$150/day", "S$2,000 per month"), or in the figure's own label right before it, with no other figure or
 * clause break between ("Monthly benefit S$2,000", "Santunan harian Rp 500.000"). A period printed anywhere else on the
 * line ("S$100 (max 30 days per year)", a waiting period, a premium) is not the figure's (coordinator, 31 Oct: strict
 * first). With the line's amount, the figure is the one printing that amount; without, the line's only figure. */
export function printedLinePeriod(text: string | null | undefined, amount?: number | null, /** Cover paid as one sum (LUMP_SUM_LINE_CATEGORIES): the wider shapes count only on a line that names an income. */ lumpSum = false): LinePeriod | null {
  const raw = String(text ?? "");
  if (!raw || PAYMENT.test(raw)) return null;
  // Same length, so positions still line up: "24 hours a day" and the like are blanked, never read.
  const blank = (w: string) => w.replace(/[\s\S]/g, " ");
  const unread = raw.replace(NOT_A_PAY_PERIOD, blank);
  const t = lumpSum && !NAMES_AN_INCOME.test(raw) ? unread.replace(NEXT_AMOUNTS_PERIOD, blank) : unread;
  const figures = [...t.matchAll(FIGURE)];
  const own = amount == null ? figures : figures.filter((m) => isAmount(m[0], amount));
  if (own.length !== 1) return null;
  const at = own[0].index!, end = at + own[0][0].length;
  const prev = figures.filter((m) => m.index! < at).pop();
  const base = prev ? prev.index! + prev[0].length : 0;
  let from = base;
  for (const b of t.slice(base, at).matchAll(/[,;:\n(]|\s[-–—]\s/g)) from = base + b.index! + b[0].length;
  const label = t.slice(from, at);
  const after = t.slice(end).split(/[,;:\n(]|\s[-–—]\s|\d/)[0].replace(/^\s*(?:\p{Sc}|[A-Z]{2,3}\$?)(?=[\s/]|$)/u, "");
  const found = new Set<LinePeriod>([...periodsIn(label), ...AFTER.filter(([, re]) => re.test(after)).map(([p]) => p)]);
  if (found.size) return found.size === 1 ? [...found][0] : null;
  if (lumpSum && !/\bincome\b/iu.test(t.slice(base, at)) && !TEMPORARY.test(cellLabel(t.slice(base, at)))) return null;
  return periodBesideFigure(t.slice(base, at), t.slice(end).split(/[\n\t|]/)[0]);
}

// Printed with a label, a colon, a bracket or "payable" between the figure and its period, in closed shapes only
// ("Monthly benefit: S$3,500", "Monthly Benefit (S$) 3,500", "S$3,500 (per month)", "S$2,000, payable monthly", "S$200 for
// each day of hospitalisation"). Any other words there leave the figure with no period, as before.
const CODE = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}|RM|Rp\.?)`;
const NO_LABEL_LEFT = new RegExp(String.raw`[\s\u00a0]*${CODE}?[\s\u00a0]*$`, "u");
const EVERY: [LinePeriod, string][] = [
  ["day", "(?:per|each|every|a)\\s+(?:day|night)|daily|nightly"], ["week", "(?:per|each|every|a)\\s+week|weekly"],
  ["month", "(?:per|each|every|a)\\s+(?:month|mth)|monthly|p\\.m\\."], ["year", "(?:per|each|every|a)\\s+(?:policy\\s+)?year|per\\s+annum|yearly|annually|annual|p\\.a\\."],
];
// The whole label in closed words: the period, then only words of an income or daily cash ("Monthly disability income
// benefit"). A product's name, a second field run onto the line, a cap ("maximum", "lifetime limit"), a death benefit or the
// person's own "monthly income" is no such label (Critic on #1458). A year only for a limit.
const INCOME_WORD = "(?:hospital(?:i[sz]ation)?|cash|disability|care|income|retirement|family|room|(?:and|&)\\s+board|benefits?|allowance|payouts?|pension|annuity)";
const PAID_LABEL = EVERY.map(([p, w]) => [p, new RegExp(p === "year" ? String.raw`^(?:${w})\s+(?:benefit\s+)?limit$` : String.raw`^(?:family\s+)?(?:${w})(?:\s+${INCOME_WORD})+(?:\s+(?:amount|payable))?$`, "iu")] as const);
// "Monthly income: S$8,000" may be the person's salary: no period is read, so nothing is shown on an income cover.
const OWN_INCOME = /^\S+\s+income$/iu;
const BRACKET_LABEL = EVERY.map(([p, w]) => [p, new RegExp(String.raw`\b(?:benefits?|cash|allowance|payouts?|pension|annuity|limit)(?:\s+(?:amount|payable))?\s*\(\s*(?:${w})\s*\)$`, "iu")] as const);
// Never a year after the figure: a sum "payable yearly" may be a premium's or an instalment's word.
const PAID_AFTER = EVERY.filter(([p]) => p !== "year").map(([p, w]) => [p, new RegExp(String.raw`^\s*(?:\(\s*(?:payable\s+|paid\s+)?(?:${w})\s*\)|(?:,\s*)?(?:payable|paid)\s+(?:${w})(?=\s*(?:$|[.;]|(?:until|to|up\s+to)\s+age\s+\d)))`, "iu")] as const);
// "for each day of hospitalisation", never "for each day surgery" or "for every day case" (TE2 on #1458).
const FOR_EACH_DAY = /^\s*for\s+(?:each|every)\s+(?:day|night)(?=\s*(?:$|[.,;)])|\s+(?:of|in|spent|you|that|the\s+insured|up\s+to|after|from)\b)/iu;
// A sum paid out in monthly parts is still a sum.
const NAMES_THE_SUM = /\b(?:sum\s+(?:assured|insured)|lump\s+sum|instal?lments?)\b/iu;
// What the person earns, printed beside the benefit, is never the cover's.
const EARNINGS = /\b(?:salary|wages?|earnings?|earned|declared|drawn|(?:your|take[\s-]?home|gross|net|basic)\s+pay|gross|pre-?disability|before\s+disability|expenses)\b/iu;
const LUMP_WORD = /\b(?:death|life\s+cover|disablement|total\s+(?:and|&)\s+permanent|TPD|critical\s+illness)\b/iu;
// "Temporary disablement S$200, payable weekly": paid while the person cannot work, never one sum. The whole label in closed
// words, so "Permanent and temporary disablement S$100,000" stays a sum.
const TEMPORARY = /^(?:\(?\d{0,2}[.)]\s*)?(?:accidental\s+)?temporary\s+(?:(?:total|partial|(?:and\/or|and|or|&|\/)|accidental)\s+)*(?:disablement|disability)(?:\s+(?:due\s+to|from)\s+(?:an\s+)?accident)?(?:\s+(?:benefit|cover))?,?$/iu;
// The person's own pay, as the whole label ("Gross monthly income", "Occupation: Teacher, monthly salary"): with no word
// of a benefit it is never what an income cover pays. "Monthly income" alone is left, since a cover may be named so.
const OWN_PAY = /(?:^|[,;:.]\s*)(?:(?:your|the\s+insured['’]?s?|insured['’]?s?)\s+)?(?:salary|wages?)(?:\s+of)?$|(?:^|[,;:.]\s*)(?:(?:your|the\s+insured['’]?s?|insured['’]?s?|life\s+(?:assured|insured)['’]?s?|declared|current|average|last\s+drawn|annual|monthly)\s+)*(?:(?:gross|net|basic|declared|last\s+drawn|pre-?disability|take[\s-]?home)\s+(?:(?:annual|monthly|yearly)\s+)?(?:income|salary|earnings|pay|wages?)|(?:annual|monthly|yearly)\s+(?:salary|earnings|wages?))(?:\s+of)?$/iu;
/** The words of the figure's own cell (after a line, a tab, a bar or a wide gap), without its colon and a bracket holding
 * only the currency. */
function cellLabel(before: string): string {
  return before.replace(NO_LABEL_LEFT, "").replace(/\s*:$/u, "").replace(new RegExp(String.raw`\s*\(\s*${CODE}\s*\)$`, "u"), "").split(/[\n;|\t]|\s{2,}/u).pop()!.trim();
}
function periodBesideFigure(before: string, after: string): LinePeriod | null {
  // "Death Benefit S$100,000 payable monthly" names no income: most often a sum paid out in parts, so it stays a sum.
  if (NAMES_THE_SUM.test(before + " " + after) || EARNINGS.test(before) || (LUMP_WORD.test(before) && !/\bincome\b/iu.test(before) && !TEMPORARY.test(cellLabel(before)))) return null;
  const found = new Set<LinePeriod>();
  if (FOR_EACH_DAY.test(after)) found.add("day");
  for (const [p, re] of PAID_AFTER) if (re.test(after)) found.add(p);
  const label = cellLabel(before);
  for (const [p, re] of PAID_LABEL) if (label !== before.trim() && !OWN_INCOME.test(label) && re.test(label)) found.add(p);
  for (const [p, re] of BRACKET_LABEL) if (re.test(label)) found.add(p);
  return found.size === 1 ? [...found][0] : null;
}

/** What a schedule line's figure shows: its amount and printed period. A periodic category's figure with no printed
 * period is withheld (amount null). */
/** Every place the line prints this amount is the person's own pay. */
function namesOwnPay(evidenceText: string | null | undefined, amount: number): boolean {
  const t = String(evidenceText ?? "");
  const places = [...t.matchAll(FIGURE)].filter((m) => isAmount(m[0], amount));
  return places.length > 0 && places.every((m) => OWN_PAY.test(cellLabel(t.slice(0, m.index!))));
}
const PAID_ONCE = /\b(?:once|one[\s-]?(?:off|time)|single|drawings)\b/iu;
/** The line prints this amount and no other figure, and names no premium and neither the person's pay nor a sum paid once or in parts: a period its row
 * was read with is the figure's own. */
export function linePaysOver(line: string, amount: number): boolean {
  const figures = [...line.matchAll(FIGURE)], at = figures[0]?.index ?? 0;
  return figures.length === 1 && isAmount(figures[0][0], amount) && !PAYMENT.test(line) && !EARNINGS.test(line) && !NAMES_THE_SUM.test(line) && !PAID_ONCE.test(line) && !OWN_INCOME.test(cellLabel(line.slice(0, at)));
}
/** Covers whose figure is one sum paid once (Home adds these up): never shown with a period. One printed with a period
 * attached to it ("Death benefit S$2,000 per month", a family income benefit) is not a sum, so it shows no figure and is
 * never added up, on every page. */
export const LUMP_SUM_LINE_CATEGORIES = new Set(["Death", "Total Permanent Disability", "Critical Illness", "Early Critical Illness", "Personal Accident"]);
export function lineFigure(category: string, amount: number | null, evidenceText: string | null | undefined): { amount: number | null; period: LinePeriod | null } {
  if (amount == null) return { amount: null, period: null };
  const period = printedLinePeriod(evidenceText, amount, LUMP_SUM_LINE_CATEGORIES.has(category));
  if (LUMP_SUM_LINE_CATEGORIES.has(category)) return { amount: period ? null : amount, period: null };
  if (PERIODIC_CATEGORIES.has(category) && (!period || namesOwnPay(evidenceText, amount))) return { amount: null, period: null };
  return { amount, period };
}

/** "a month", "a day": the words shown after a figure paid per period. */
export function linePeriodWords(period: LinePeriod | null | undefined): string {
  return period ? `a ${period}` : "";
}
