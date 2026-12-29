/**
 * Round 9: every fact a document READ reports is re-found, in plain code, in
 * the document's own text before it can be stored as something the chat may
 * state. What cannot be re-found is dropped (or kept unverified, so it is
 * never answered from), with a note -- never guessed, never repaired into a
 * different fact.
 *
 * The reader (a hosted model) is treated as a fallible witness: its names,
 * figures, units, dates, people, roles and numbers are each checked against
 * the verbatim page they cite. Pure functions; no I/O.
 */
import { printedForAnother } from "@/lib/documents/whose-amount";
import { moneyShapedFigure } from "@/lib/documents/image-currency";
import { anyMoneyFigures, letteredSignCurrency } from "@/lib/format/currency";
import { HOUSEHOLD_CURRENCY_NOTE, type HouseholdPageCurrency } from "@/lib/documents/household-currency";
import { OWN_FIGURE_CHECKS, amountOnlyInContext, figureContextWords, namePrinted as nameWordsOnLine, personOnlyInExample, specimenHeading, specimenPage } from "@/lib/documents/own-figure";
import type { PolicyExtraction } from "@/lib/ai/extract-policy";
import { nonPersonInsured } from "@/lib/documents/non-person-insured";
import { FALLING_SUM_NOTE, fallingSum } from "@/lib/documents/falling-sum";
import { NOTIONAL_SUM_NOTE, RIDER_NAME, printsNotionalSum } from "@/lib/documents/notional-sum";
import { WAIVER_RIDER_NOTE, namesWaiverRider } from "@/lib/documents/waiver-rider";
import { PERSONAL_AUTHORITY_ROLES, formNamePrinted, formNames, stackedNamePrinted } from "@/lib/documents/intelligence";
import { NOT_CHECKED } from "@/lib/documents/layout-check";
import { thousandsStyle } from "@/lib/documents/currency-misread";
import { PESO_P } from "@/lib/documents/peso-mark";
import { headingLines, withoutSchedulePointers } from "@/lib/documents/wording-heading";
import { withPlainDates, writesMonthFirst } from "@/lib/documents/plain-dates";
import { amountAppears, currenciesIn, documentDateFrom, locatePassage, looksLikeInjectedInstruction, nameAppears, parsePrintedDate, printedDateMatches, printedDates } from "@/lib/documents/evidence";

type Page = { pageNumber: number; text: string; imageCurrency?: string; imageCurrencies?: string[] };
const norm = (value: string) => String(value ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const nameKey = (value: string) => norm(value).replace(/[^a-z0-9]+/g, " ").trim();
/** A person's name with its accents and apostrophes left out: "José García" is "Jose Garcia", "Nur'aini" is "Nuraini". */
const plainName = (value: string) => String(value ?? "").normalize("NFD").replace(/\p{M}+/gu, "").replace(/[øØđĐłŁ]/g, (c) => ({ ø: "o", Ø: "O", đ: "d", Đ: "D", ł: "l", Ł: "L" })[c]!).replace(/(?<=\p{L})['\u2018\u2019\u02bc`](?=\p{L})/gu, "");

// ---------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------
/** Further ISO codes a policy prints right beside a figure ("Monthly premium: CAD 42.15", "500,000 NZD"; TE2 round 67 #1: a
 * Canadian term plan's "CAD 42.15" was never confirmed). Unlike the marks above they are matched in capitals only and only
 * touching the figure, never as a code elsewhere on the line: "CAD" is also coronary artery disease, "SAR" Hong Kong's
 * Special Administrative Region or search and rescue, "AED" a defibrillator, "INR" a blood test (Critic #1137). "Baht" is
 * the word Thai policies print after the figure ("62,400.00 Baht"; TE2 round 70 #1), and "円" the sign Japanese policies print
 * ("3280円"; TE2 round 74 #1). The word "yen" and the Korean sign 원 have their own rules below (yenWordPrinted,
 * wonPrinted). */
const MORE_CODES = "CAD|NZD|CHF|ZAR|JPY|CNY|RMB|INR|IDR|THB|VND|KRW|TWD|SEK|NOK|DKK|AED|SAR|QAR|BND|MXN|BRL|KES|NGN|GHS|UGX|TZS|TTD|JMD|BBD|FJD|XCD|BZD|GYD|KYD|NAD|BWP|ZMW|MUR|PGK|[KTU][Ss][Hh][Ss]?\\.?|D[Hh][Ss]\\.?|GH[₵¢]|₵|₦|TRY|PLN|RUB|TL|₺|₽|zł|руб|VNĐ|Baht|BAHT|baht|円";
/** Codes that are also medical or legal acronyms: they vouch only for a money-shaped figure (grouped thousands or two
 * decimals), never one in brackets. */
// "TL" (the Turkish lira as Turkish policies print it: "18.450,00 TL") is also an abbreviation ("TL 5" a team or a level);
// "TRY", "PLN" and "RUB" are also capitalised words ("PRESS TRY 5"; Critic on #1192).
// "TTD" is temporary total disability in every accident plan, "TSH" a thyroid test, "USH" a syndrome, "NAD" nothing abnormal
// detected, "BWP" and "MUR" clinical shorthand, "DHS" a department: "TTD 104 weeks" is no 104 dollars (Critic 2 on #1597).
const ACRONYM_CODES = /^(?:CAD|SAR|AED|INR|TL|TRY|PLN|RUB|TTD|NAD|BWP|MUR|TSHS?\.?|USHS?\.?|DHS\.?|zł|руб)$/;
const CURRENCY_MARK = String.raw`(?:S\$|SG\$|US\$|HK\$|A\$|(?<![A-Za-z])(?:SGD|USD|HKD|AUD|RM|MYR|PHP|EUR|GBP)(?![A-Za-z])|₱|€|£|¥|₹|₩|฿|\$)`;
/** A capital code run on from a lower-case word, with its figure right after: the space a PDF's text layer lost between
 * two table cells ("Sum InsuredSGD 100,000"). Matched case-sensitively, so a word that merely ends in a code's letters
 * ("Term 20", "TERM 20", "fraud 10") is never one (Critic #421 (1)). */
const GLUED_CODE = (codes: string) => String.raw`(?<=[a-z])(?:${codes})(?=\s?\d)`;
const GLUED_MARK = GLUED_CODE("SGD|USD|HKD|AUD|RM|MYR|PHP|EUR|GBP");
function digitsPattern(value: number) {
  const whole = Math.trunc(Math.abs(value)), cents = Math.round((Math.abs(value) - whole) * 100);
  const digits = String(whole), groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(digits.slice(Math.max(0, end - 3), end));
  return groups.join("[,\\s]?") + (cents ? "\\." + String(cents).padStart(2, "0").replace(/0$/, "0?") : "(?:\\.0{1,2})?");
}
/** The amount printed as MONEY in the text: with a currency mark before it, or
 * bare in a line that prints a currency elsewhere -- never as a percentage, a
 * count of days or years, or part of a longer number or a date. */
/** Round 7 (port): the two ways a scan misreads a Singapore-dollar figure --
 * the "S" read as "5" or "$" ("5$168,00", "$$50,000") and the decimal point
 * read as a comma before exactly two digits ("168,00": never a thousands
 * separator, which is followed by three). Repaired only next to a dollar sign. */
export function repairScannedMoney(text: string): string {
  return String(text ?? "").replace(/(^|[^\w$])(?:\$\$|5\$|S5\$?|SS)(?=\d)/g, "$1S$").replace(/(S\$\d{1,3}(?:,\d{3})*),(\d{2})(?![\d,])/g, "$1.$2");
}
export function moneyPrinted(text: string, value: number): boolean {
  if (!Number.isFinite(value) || value < 0) return false;
  const repaired = repairScannedMoney(text);
  if (repaired !== text && moneyPrintedExact(repaired, value)) return true;
  return moneyPrintedExact(text, value) || commaDecimalPrinted(text, value) || scaledPrinted(text, value);
}
/** A figure with a currency mark before it and an English scale word after it is that many thousands, lakhs, millions,
 * crores or billions: "Sum insured: S$1 million" is 1,000,000, "up to S$5m" 5,000,000, "S$2.5 million annual limit"
 * 2,500,000, "S$50 thousand" 50,000 (TE2 on #1199: a Shield plan's annual limit and a motor cover were dropped, hiding a
 * documented benefit). Only the full value: the bare figure stays refused (MULTIPLIER). "M.N." is a currency, never millions,
 * a compound figure ("₹2 Cr 50 Lakh") is never its first part alone, and "mil" is never a scale: it is a thousand in
 * Portuguese and Spanish ("R$ 500 mil" is R$500,000; Critic on #1201). */
const SCALES: [RegExp, number][] = [
  [/^(?:thousands?|k)$/i, 1e3], [/^(?:lakhs?|lacs?)$/i, 1e5], [/^(?:millions?|mill\.?|mn|m)$/i, 1e6],
  [/^(?:crores?|cr)$/i, 1e7], [/^(?:billions?|bn)$/i, 1e9],
];
function scaledPrinted(text: string, value: number): boolean {
  if (!(value >= 1000)) return false;
  const figure = new RegExp(CURRENCY_MARK + String.raw`[ \u00a0]?(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)[ \u00a0]?(thousands?|lakhs?|lacs?|millions?|mill\.|mn|crores?|cr|billions?|bn|k|m)(?![A-Za-z])(?!\.?\s?[nN]\.)(?!\.?\s*(?:and\s+)?\d)`, "gi");
  for (const m of String(text ?? "").matchAll(figure)) {
    const scale = SCALES.find(([re]) => re.test(m[m.length - 1]))?.[1];
    if (scale && Math.abs(Number(m[m.length - 2].replace(/,/g, "")) * scale - value) < 0.5) return true;
  }
  return false;
}
/** The amount printed the European way, thousands by dots or spaces and decimals by a comma ("Monthly premium: 84,50
 * EUR", "1.500,00 EUR", "1 234,56 €"; TE2 round 55 #1: a EUR certificate's premium and cover were never confirmed).
 * Only on a line that prints a currency, and only in text that does not group its own figures with commas ("1,234.56"),
 * where "84,50" would be a slip. Never part of a longer figure: "1.500,00" is never 1.5, "84,50" never 8450. */
function commaDecimalPrinted(text: string, value: number): boolean {
  const source = String(text ?? "");
  if (!/\d,\d{2}(?!\d)|\d\.\d{3}(?![\d])/.test(source) || thousandsStyle(source) === "comma") return false;
  const whole = Math.trunc(Math.abs(value)), cents = Math.round((Math.abs(value) - whole) * 100);
  const digits = String(whole), groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(digits.slice(Math.max(0, end - 3), end));
  const decimals = cents ? "," + String(cents).padStart(2, "0").replace(/0$/, "0?") : "(?:,0{1,2}|,-{1,2})?";
  const dotted = groups.join("\\.?") + decimals;
  // A space between groups is only read as a thousands separator right after the currency, a colon, "=" or "(", or at the
  // start of a line: after a word or a number ("Plan 3 500,00 EUR") the first digits may be a label, so 3,500 stays
  // unconfirmed (TE2 on PR 1071). Never a figure whose digits run on from a space-grouped one ("1 234,56" is not 234.56).
  const spaced = groups.length > 1 ? groups.join("[ \u00a0]") + decimals : null;
  const pre = String.raw`(?<![\d.,])(?<!\d[ \u00a0])`;
  // The currency is right beside the figure, before or after it: a comma-decimal currency elsewhere on the line ("S$1.500
  // (EUR equivalent on request)") never vouches for another currency's figure (Critic on PR 1071).
  const after = String.raw`(?![\d]|[.,]\d|\s*(?:%|per\s*cent|days?|nights?|years?|months?|hours?|weeks?|x\b|times)|[/-]\d|[,.]?[OoIl|]|${MULTIPLIER})`;
  const mark = COMMA_DECIMAL_CURRENCY.source;
  const markFirst = String.raw`(?:${mark})[ \t\u00a0]?` + pre + "(?:" + dotted + (spaced ? "|" + spaced : "") + ")" + after;
  // Never a figure whose nearest currency before it is S$, US$, SGD or RM, spaces allowed ("S$ 1.500 EUR"; Critic on PR 1071).
  const markAfter = String.raw`(?<!(?:[A-Z]{1,3}\$|\$|(?<![A-Za-z])(?:SGD|RM|MYR|USD))[ \t\u00a0]*)` + "(?:" + pre + dotted + (spaced ? "|" + String.raw`(?:(?<=^|[:=(])|(?<=[:=(][ \t\u00a0]))` + spaced : "") + ")"
    + after + String.raw`[ \t\u00a0]?(?:${mark})`;
  const figure = new RegExp(markFirst + "|" + markAfter, "m");
  return figure.test(source);
}
/** Currencies whose markets print decimals with a comma. Never beside S$, SGD, RM or US$: there "S$1.500" is a scan's
 * slip, left unconfirmed (lib/documents/currency-misread.ts), and three-decimal currencies ("KWD 1.500") are excluded. */
const COMMA_DECIMAL_CURRENCY = /€|(?<![A-Za-z])(?:EUR|IDR|Rp\.?|BRL|VND|DKK|SEK|NOK|PLN|CZK|HUF|TRY|TL|RUB|ARS|CLP|COP|RON|VN[ĐD])(?![A-Za-z])|R\$|₫|₺|₽|(?<![A-Za-zÀ-ỹ])(?:đồng(?!\s+ý)|đ)(?![A-Za-zÀ-ỹ])|(?<![A-Za-z])z[łl](?![A-Za-z])|(?<![А-Яа-яЁё])руб(?:\.|л(?:ей|я|ь))?(?![А-Яа-яЁё])/;
/** A count or a year right after a code ("30 days", "1 life", "2569"): not an amount, so the code is not its. */
const COUNT_AFTER_CODE = new RegExp(String.raw`^[ \u00a0]?(?:\d[\d,.]*\s*(?:days?|nights?|visits?|times|months?|years?|weeks?|lives|life|persons?|people)\b|(?:19|20|25)\d\d(?![\d,.]))`);
/** A figure with one of MORE_CODES touching it, before or after, in capitals and outside brackets. A code between two
 * figures ("Age 65 Baht 500": a flattened table row) vouches for the one before only when that one is money-shaped
 * itself or the one after is a count or a year ("4,000 Baht 30 days", "62,400 THB 2569"; Critic and TE2 on #1154). */
function moreCodePrinted(text: string, body: string, after: string): boolean {
  const before = new RegExp(String.raw`(?<![A-Za-z(])(${MORE_CODES})(?![A-Za-z)])[ \u00a0]?(` + body + ")" + after, "g");
  const behind = new RegExp(String.raw`(?<![\d.,])(` + body + String.raw`)(?![\d]|[.,]\d)[ \u00a0]?(${MORE_CODES})(?![A-Za-z)])`, "g");
  const moneyShaped = (figure: string) => /\d[,\s]\d{3}|\.\d{2}$/.test(figure);
  for (const m of String(text ?? "").matchAll(before)) if (!ACRONYM_CODES.test(m[1]) || moneyShaped(m[2])) return true;
  for (const m of String(text ?? "").matchAll(behind)) {
    const rest = text.slice((m.index ?? 0) + m[0].length);
    if (rest.startsWith(")")) continue;
    if (/^[ \u00a0]?\d/.test(rest) && !moneyShaped(m[1]) && !COUNT_AFTER_CODE.test(rest)) continue;
    if (!ACRONYM_CODES.test(m[2]) || moneyShaped(m[1])) return true;
  }
  return false;
}
/** A figure with the word "yen" right after it ("Monthly premium: 3,280 yen"; TE2 round 74 #1). Only after the figure, and
 * never when a hyphen, a capitalised word or a number follows: "Yen" is also a name and a street ("12 Yen Street",
 * "2 Yen Chi Wong", "Lim Yen 1982", "5 yen-denominated"; TE2 on #1172). */
function yenWordPrinted(text: string, body: string): boolean {
  return new RegExp(String.raw`(?<![\d.,(])(?:` + body + String.raw`)(?![\d]|[.,]\d)[ \u00a0]?(?:yen|Yen|YEN)(?![A-Za-z)\-])(?![ \u00a0]*(?:[A-Z\d(]))`).test(String(text ?? ""));
}
/** A figure with the Korean sign 원 right after it ("월 보험료: 52,300원"; TE2 round 75 #2). Only after the figure: many Korean
 * words end in 원 ("입원 3일", "병원 2곳"), so 원 before a figure vouches for nothing (TE2 on #1173). A Hangul syllable run on
 * after 원 makes another word ("제1원칙"), so only a particle or ending may follow it ("52,300원입니다", "10,000원씩"); any
 * other run-on syllable is left unconfirmed. */
export const WON_TAIL = String.raw`(?:입니다|이며|이고|이다|으로|부터|까지|이상|이하|미만|초과|이|은|을|의|에|씩|정|과|와)`;
function wonPrinted(text: string, body: string): boolean {
  return new RegExp(String.raw`(?<![\d.,(])(?:` + body + String.raw`)(?![\d]|[.,]\d)[ \u00a0]?원(?!` + String.raw`[가-힣])|(?<![\d.,(])(?:` + body + String.raw`)(?![\d]|[.,]\d)[ \u00a0]?원` + WON_TAIL + String.raw`(?![가-힣])`).test(String(text ?? ""));
}
/** A rupee mark right before the figure: ₹, "Rs" or "Rs.", never inside a word ("hrs"). */
const RUPEE_MARK = String.raw`(?:₹|(?<![A-Za-z])Rs(?![A-Za-z])\.?)[ \u00a0]?`;
/** INR keeps the rule for codes that are also acronyms (INR is a blood test): capitals, and only a money-shaped figure,
 * here the Indian grouping or a count of lakhs or crores; other INR figures are left to moreCodePrinted. */
const INR_MARK = String.raw`(?<![A-Za-z(])INR(?![A-Za-z)])[ \u00a0]?`;
/** Another amount right after a count of lakhs or crores ("2 lakh 50 thousand"): the count alone is not the amount. */
const MORE_AMOUNT = String.raw`(?!\s*(?:and\s+)?(?:\d|(?:thousand|hundred|lakhs?|lacs?|crores?|k|million|mn)\b))`;
/** A rupee figure (TE2 round 69 #1 and #2): with a rupee mark right before it, grouped the international way
 * ("Rs. 18,250", "INR24500") or the Indian way in lakhs and crores ("₹10,00,000", "Rs. 1,00,00,000"), "/-" after it
 * allowed, or in words ("₹10 lakh", "Rs 1.5 crore"). Only beside the rupee mark: an Indian-grouped figure elsewhere is
 * never vouched for. */
function rupeePrinted(text: string, value: number, after: string): boolean {
  const whole = Math.trunc(Math.abs(value)), cents = Math.round((Math.abs(value) - whole) * 100);
  const digits = String(whole);
  const decimals = cents ? "\\." + String(cents).padStart(2, "0") : "(?:\\.0{1,2})?";
  const forms = [digitsPattern(value)];
  if (digits.length > 5) {
    // Indian grouping: the last three digits, then pairs ("10,00,000").
    const head = digits.slice(0, -3), pairs: string[] = [];
    for (let end = head.length; end > 0; end -= 2) pairs.unshift(head.slice(Math.max(0, end - 2), end));
    forms.push([...pairs, digits.slice(-3)].join(",") + decimals);
  }
  const figure = new RegExp(RUPEE_MARK + "(?:" + forms.join("|") + ")" + after + String.raw`(?:\/-)?`);
  if (figure.test(text)) return true;
  if (forms.length > 1 && new RegExp(INR_MARK + forms[1] + after).test(text)) return true;
  // In words: lakh (100,000) and crore (10,000,000), a whole or decimal count of them.
  for (const m of String(text ?? "").matchAll(new RegExp("(?:" + RUPEE_MARK + "|" + INR_MARK + ")" + String.raw`(\d+(?:\.\d{1,2})?)\s*([Ll]akhs?|[Ll]acs?|[Cc]rores?|LAKHS?|LACS?|CRORES?|C[Rr]\b\.?)(?:\b|(?<=\.))` + MORE_AMOUNT, "g"))) {
    const unit = /^c/i.test(m[2]) ? 1e7 : 1e5; // crore and "Cr" 10,000,000; lakh and "Lac" 100,000
    if (Math.round(Number(m[1]) * unit * 100) === Math.round(Math.abs(value) * 100)) return true;
  }
  return false;
}
/** A won or yen amount written with Korean or Japanese counting units before its sign (TE2 round 75 #3): "1억원"
 * (100,000,000), "5천만원" (50,000,000), "3,000만원" (30,000,000), "1억 5,000만원", "500万円", "1億2,000万円". Each part is
 * a count and a unit, units in falling order (억/億, 천만/千万, 백만/百万, 만/万, 천/千), and the sign 원 or 円 right after
 * the last (or 元, the yuan's, with 亿 for 億: "50万元", "1亿元"); the parts' sum must equal the figure. A bare count before a unit is never its own amount (see MORE_CODES). */
const EAST_ASIAN_UNITS: [RegExp, number][] = [[/^(?:억|億|亿)$/, 1e8], [/^(?:천만|千万)$/, 1e7], [/^(?:백만|百万)$/, 1e6], [/^(?:만|万)$/, 1e4], [/^(?:천|千)$/, 1e3]];
function eastAsianUnitsPrinted(text: string, value: number): boolean {
  const part = String.raw`\d[\d,]*(?:\.\d+)?[ \u00a0]?(?:억|億|亿|천만|千万|백만|百万|만|万|천|千)[ \u00a0]?`;
  for (const m of String(text ?? "").matchAll(new RegExp(String.raw`(?<![\d.,])((?:` + part + String.raw`)+)(?:원|円|元)`, "g"))) {
    let total = 0, last = Infinity, ok = true;
    for (const p of m[1].matchAll(/(\d[\d,]*(?:\.\d+)?)[ \u00a0]?(억|億|亿|천만|千万|백만|百万|만|万|천|千)/g)) {
      const unit = EAST_ASIAN_UNITS.find(([re]) => re.test(p[2]))![1];
      if (unit >= last) { ok = false; break; }
      last = unit; total += Number(p[1].replace(/,/g, "")) * unit;
    }
    if (ok && Math.round(total * 100) === Math.round(Math.abs(value) * 100)) return true;
  }
  return false;
}
/** A rand figure (TE2 round 71 #1): a capital "R" right before it, not inside a word or a code ("ZAR", "R2D2"), and only a
 * money-shaped figure, because a bare "R" is also a label ("Room R 12", "Plan R1"): thousands grouped by spaces or commas
 * ("R30 000", "R2 500 000", "R 12,500") or two decimals, by a point or the South African comma ("R412.50", "R1 245,80").
 * Never a figure with more digits after it ("R1 245,80" is not 1,245) or a multiplier word ("R2 million" is not 2). */
function randPrinted(text: string, value: number, after: string): boolean {
  const whole = Math.trunc(Math.abs(value)), cents = Math.round((Math.abs(value) - whole) * 100);
  const digits = String(whole), groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 3) groups.unshift(digits.slice(Math.max(0, end - 3), end));
  const cc = String(cents).padStart(2, "0");
  const forms: string[] = [];
  if (groups.length > 1) {
    forms.push(groups.join("[ \u00a0]") + (cents ? `[.,]${cc}` : "(?:[.,]00)?"));
    forms.push(groups.join(",") + (cents ? String.raw`\.${cc}` : String.raw`(?:\.00)?`));
  }
  forms.push(digits + `[.,]${cc}`);
  const mark = String.raw`(?<![A-Za-z0-9])R(?![A-Za-z])[ \u00a0]?`;
  return new RegExp(mark + "(?:" + forms.join("|") + ")" + String.raw`(?![ \u00a0]\d{3}(?!\d))(?!-(?!00)\d{2}(?!\d))` + after).test(String(text ?? ""));
}
/** A multiplier word after a figure ("S$1.5 million", "₹10 lakh", "S$500k"): the figure alone is never the amount. */
// In any case, also where a pattern is matched case-sensitively ("₹2 Cr", "₹2 Lacs"; TE2 on PR 1147), and with the
// short forms ("mil") and Malay "juta" (million).
const anyCase = (word: string) => word.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
// "M.N." after a Mexican figure is moneda nacional, the currency, never "million" ("$5,000,000.00 M.N."; TE2 round 77 #2).
// Every scale word after a figure, abbreviated too: "trillion"/"tn", "mill.", "millions", and the German, Dutch, Polish and
// Russian forms ("100 Mio. EUR", "2 Mrd.", "1,5 mln", "1,5 mld", "10 Tsd.", "5 млн"; TE2 round 80 #2: a liability cover of
// EUR 100 million was confirmed as EUR 100). The figure alone is then never the amount.
const MULTIPLIER = String.raw`\s*(?:(?:` + ["lakhs?", "lacs?", "lakh", "crores?", "cr", "thousands?", "k", "hundreds?", "millions?", "mill", "mil", "mn", "billions?", "bn", "trillions?", "tn", "juta", "mio", "mrd", "mln", "mld", "bio", "tsd"].map(anyCase).join("|") + String.raw`|[mM](?!\.\s?[nN]\.?(?![A-Za-z])))\b|(?:млн|млрд|тыс)(?![А-Яа-яЁё]))`;
function moneyPrintedExact(text: string, value: number): boolean {
  const body = digitsPattern(value);
  // Round 10: never part of a figure a scan printed unclearly ("S$5O,000" is not S$5).
  // A digit right after the figure means it is part of a longer one ("S$935.542" is not S$935.54; Baidu run, 14 Nov).
  const after = String.raw`(?!\d|[\d.,]\d|\s*%|\s*per\s*cent|[,.]?[OoIl|]|${MULTIPLIER})`;
  const marked = new RegExp(CURRENCY_MARK + String.raw`\s?` + body + after, "i");
  if (marked.test(text) || new RegExp(GLUED_MARK + String.raw`\s?` + body + after).test(text)) return true;
  if (new RegExp(PESO_P + body + after).test(text)) return true;
  if (moreCodePrinted(text, body, after)) return true;
  if (yenWordPrinted(text, body)) return true;
  if (wonPrinted(text, body)) return true;
  if (rupeePrinted(text, value, after)) return true;
  if (randPrinted(text, value, after)) return true;
  if (eastAsianUnitsPrinted(text, value)) return true;
  const bare = new RegExp(String.raw`(?<![\d.,/-])(?<![\d][,.]?[OoIl|]+[,.]?)` + body + String.raw`(?![\d]|[.,]\d|\s*(?:%|per\s*cent|days?|nights?|years?|months?|hours?|weeks?|x\b|times)|[/-]\d|[,.]?[OoIl|]|${MULTIPLIER})`, "i");
  return String(text ?? "").split("\n").some((line) => (new RegExp(CURRENCY_MARK, "i").test(line) || new RegExp(GLUED_MARK).test(line)) && bare.test(line));
}
/** A per-day (or per-night) rate: the figure is followed by "per day", "a day", "daily", "per night" in its line. */
export function dailyRatePrinted(text: string, value: number) {
  const body = digitsPattern(value);
  return new RegExp(CURRENCY_MARK + String.raw`?\s?` + body + String.raw`(?:\.\d+)?\s*(?:\(?[^)\n]{0,12}\)?\s*)?(?:per\s+(?:day|night)|a\s+(?:day|night)|each\s+(?:day|night)|daily|/\s*day)`, "i").test(text)
    || new RegExp(String.raw`\bdaily\b[^\n]{0,40}` + body, "i").test(text);
}

// ---------------------------------------------------------------------------
// Names, people, numbers, dates
// ---------------------------------------------------------------------------
/** A brand printed as one word and read as two, or the other way round: "HarbourShield" or "www.harbourlife.com" for "Harbour
 * Shield" and "Harbour Life". The same letters in the same order, in whole words on one line; eight letters or more, so short
 * words that happen to run together ("in come") never count. Words run together only across one space or a hyphen: "at home.
 * Care plan" and two cells of a row print no "HomeCare". An email address vouches for no one, nor does a website on an
 * agent's or broker's line: it is as often theirs as the insurer's (Critic). */
const AGENT_LINE = /\b(?:agent|agency|advis[eo]r|broker|intermediary|introducer|arranged\s+by|distribut(?:or|ed\s+by))s?\b/i;
function printedAsOneWord(fullText: string, value: string): boolean {
  const words = (text: string) => plainName(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const wanted = words(value).join("");
  if (wanted.length < 8 || /\d/.test(wanted)) return false;
  return fullText.split("\n").flatMap((line) => {
    const text = line.replace(/\S*@\S*/g, " | ");
    return (AGENT_LINE.test(text) ? text.replace(/\b(?:https?:|www\.)\S*/gi, " | ") : text).split(/[^\p{L}\p{M}\p{N}'\u2018\u2019\u02bc` -]+| {2,}| - /u);
  }).some((part) => {
    const row = words(part);
    return row.some((_, from) => { let run = ""; for (let i = from; i < row.length && run.length < wanted.length; i++) run += row[i]; return run === wanted; });
  });
}
/** A name (insurer, product, benefit) the document itself prints. */
export function namePrinted(fullText: string, name: string | null | undefined) {
  const value = String(name ?? "").trim();
  if (!value) return false;
  if (looksLikeInjectedInstruction(value)) return false;
  const escaped = norm(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp("(?<![a-z0-9])" + escaped + "(?![a-z0-9])").test(norm(fullText)) || nameAppears(fullText, value)) return true;
  if (printedAsOneWord(fullText, value)) return true;
  // An abbreviation the document spells out ("PA" for "Personal Accident", "CI", "FDW").
  const words = value.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!words.some((w) => /^[A-Z]{2,4}$/.test(w))) return false;
  const spelled = words.map((w) => /^[A-Z]{2,4}$/.test(w) ? w.split("").map((c) => c + "[a-z]*").join("[\\s-]+") : w.replace(/[^A-Za-z0-9]/g, "")).join("[\\s-]+");
  return new RegExp("\\b" + spelled + "\\b", "i").test(fullText.replace(/\s+/g, " "));
}
/** A benefit name a reader gave: most of its words are the page's own (a
 * reader may add a qualifier the heading implies, "Major Critical Illness"),
 * none is a printed word cut short ("ASSURETE" for "ASSURETERM"), and it is
 * not an instruction. */
export function benefitNamePrinted(pageText: string, name: string | null | undefined) {
  const value = String(name ?? "").trim();
  if (!value || looksLikeInjectedInstruction(value)) return false;
  if (namePrinted(pageText, value)) return true;
  const pageWords = new Set(nameKey(pageText).split(" ").filter(Boolean));
  // "Benefit", "cover", "plan" describe any benefit: they neither prove nor disprove a name.
  const words = [...new Set(nameKey(value).split(" ").filter((w) => w.length > 1 && !/^\d+$/.test(w)
    && !["of", "the", "and", "or", "for", "to", "in", "on", "a", "benefit", "benefits", "cover", "coverage", "plan", "rider", "insurance"].includes(w)))];
  if (!words.length) return false;
  if (words.some((w) => !pageWords.has(w) && [...pageWords].some((p) => p.length > w.length && p.startsWith(w)))) return false;
  return words.filter((w) => pageWords.has(w)).length / words.length >= 0.6;
}

/** A benefit, plan or product NAME -- not a sentence of the wording lifted as one
 * ("Salary multiples use the basic monthly salary on the date of the event."). */
export function looksLikeName(value: string | null | undefined) {
  const v = String(value ?? "").replace(/\s+/g, " ").trim();
  if (v.length < 2 || v.length > 90) return false;
  if (/[.;!?]\s+\S/.test(v) || /[.;!?]$/.test(v) && v.split(" ").length > 6) return false;
  if (v.split(" ").length > 12) return false;
  if (/^(?:the|a|an|if|we|you|your|this|these|any|all|for|when|where|in|on|subject|salary|note|please)\b/i.test(v) && v.split(" ").length > 4) return false;
  return !looksLikeInjectedInstruction(v);
}

/** A person's name printed in the document: the full name, or every part of it on one line; accents and apostrophes, which a
 * reader or a printer often leaves out, make no difference. */
export function personPrinted(fullText: string, name: string) {
  return personPrintedAs(fullText, name) || (!!plainName(name).trim() && personPrintedAs(plainName(fullText), plainName(name)));
}
function personPrintedAs(fullText: string, name: string) {
  const wanted = nameKey(name).split(" ").filter((w) => w.length > 1 && !["bin", "binte", "binti", "bte", "s", "o", "d"].includes(w));
  if (!wanted.length || looksLikeInjectedInstruction(name)) return false;
  // On a line of form name fields (lib/documents/intelligence formNames), the words must all come from ONE printed name,
  // never gathered from other fields or people (a surname field and another person's field on one line never print a
  // name made of words from each; TE #561). The whole name printed anywhere, and lines with no form name field, read as before.
  if (nameKey(fullText).includes(nameKey(name))) return true;
  return String(fullText ?? "").split("\n").some((line) => {
    if (formNames(line).length) return formNamePrinted(line, name);
    const words = new Set(nameKey(line).split(" ")); return wanted.every((w) => words.has(w));
  });
}
/** Does the document name this person: personPrinted, or a surname field over a given name field. For who a paper is about,
 * never for proving a figure. */
export const personNamed = (fullText: string, name: string) => personPrinted(fullText, name) || (!looksLikeInjectedInstruction(name) && stackedNamePrinted(fullText, name));
/** A master policy is the employer's or association's ("The master policy GHS-1 prevails", "Master Policy No. GHS-1"). */
const GROUP_LABEL = /(?:group\s+(?:policy|scheme|contract|master(?:\s+(?:policy|contract))?)|\bmaster\s+(?:group\s+)?(?:policy|contract))\s*(?:no\.?|number|#)?\s*[:#-]?\s*$/i;
/** Is this number only ever printed as a GROUP policy number? */
export function onlyPrintedAsGroupNumber(pages: Page[], number: string) {
  const wanted = number.toUpperCase().replace(/[^A-Z0-9]/g, "");
  let seen = 0, group = 0;
  for (const page of pages) for (const line of page.text.split("\n")) {
    const upper = line.toUpperCase();
    let at = upper.indexOf(number.toUpperCase());
    if (at < 0 && upper.replace(/[^A-Z0-9]/g, "").includes(wanted)) at = 0;
    if (at < 0) continue;
    seen++;
    if (GROUP_LABEL.test(line.slice(Math.max(0, at - 40), at))) group++;
  }
  return seen > 0 && group === seen;
}
/**
 * Round 13: what a printed date IS, read from the words printed before it on its own line (the
 * closest label wins) -- or from its place in a printed period ("1 March 2026 to 28 February
 * 2027": the first date starts it, the second ends it). A date the reader reports as the start or
 * the expiry must be printed at least once in a place that fits: an expiry printed only as a
 * "Policy start date", a start printed only as the end of the period, a birth or valuation date
 * as either, is not that date.
 */
export type PrintedDateKind = "start" | "issue" | "expiry" | "end" | "due" | "maturity" | "renewal" | "other" | "period" | "unlabelled";
const DATE_LABELS: [Exclude<PrintedDateKind, "unlabelled">, RegExp][] = [
  // Birth dates, a paid-to date and a customer-since date in other languages too (TE2 on #1188): "Data de nascimento",
  // "Fecha de nacimiento", "Geburtsdatum", "Date de naissance", "Doğum tarihi", "Data urodzenia", "Ngày sinh", "Дата
  // рождения", "Pago hasta", "Pago até", "Bezahlt bis", "Cliente desde", "Kunde seit".
  ["other", /(?<![\p{L}])(?:data\s+(?:de\s+)?nascimento|(?:nascimento|nacimiento)(?=\s*:?\s*$)|nascid[oa]\s+em|fecha\s+de\s+nacimiento|nacid[oa]\s+el|geburtsdatum|geboren|date\s+de\s+naissance|n[ée]e?\s+le|do[ğg]um\s+tarihi|data\s+urodzenia|ng[àa]y\s+sinh|ημερομην[ίι]α\s+γ[έε]ννησης|дата\s+рождения|pag[oa](?:d[oa])?\s+(?:at[ée]|hasta)|bezahlt\s+bis|pay[ée]\s+jusqu|clientes?\s+desde|kunde\s+seit|client\s+depuis|car[êe]ncia|carencia|wartezeit|d[ée]lai\s+de\s+carence)(?![\p{L}])/giu],
  ["other", /\b(?:date\s+of\s+birth|birth\s*date|born|d\.?o\.?b\.?|tarikh\s+lahir|age|valuation|bid\s+price|nav|as\s+at|receipt|date\s+of\s+payment|payment\s+(?:received|date)|paid(?:\s+on)?|statement\s+date|tarikh\s+penyata|claim|date\s+of\s+(?:accident|loss|admission|discharge|event)|admitted|discharged|letter|printed|^\s*date)/gi],
  // The day a member joined the scheme stands for the start only where no start is printed, as an issue date does; the day they
  // joined the company never does.
  ["issue", /\b(?:date\s+of\s+issue|issue\s+date|issued(?:\s+on)?|date\s+issued|date\s+joined(?:\s+(?:the\s+)?(?:scheme|plan|policy))?(?!\s+(?:the\s+)?(?:company|firm|employer|employment|service)))\b|(?<![\p{L}])(?:data\s+de\s+emiss[ãa]o|emitid[oa](?:\s+em)?|fecha\s+de\s+emisi[óo]n|ausstellungsdatum|date\s+d['’][ée]mission|tanzim\s+tarihi|data\s+wystawienia)(?![\p{L}])/giu],
  ["maturity", /\b(?:matur\w*)\b|만기|満期|满期|滿期/gi],
  ["start", /\b(?:start\w*|commenc\w*|effective|inception|from|begin\w*|valid\s+from|cover\s+start|mula|policy\s+date|in\s+force\s+since|contract\s+date|date\s+of\s+contract|in[íi]cio(?:\s+d[aeo]\s+(?:vig[êe]ncia|cobertura|seguro))?|data\s+de\s+in[íi]cio|vig[êe]ncia\s+desde|desde|fecha\s+de\s+(?:inicio|efecto)|versicherungsbeginn|date\s+d['’]effet)(?![a-z])|계약일|契約日|合同生效日/gi],
  // A renewal date both ends one period and starts the next.
  ["renewal", /\b(?:renew\w*)\b/gi],
  // A payment due date, a grace period's end or a lapse: an end of sorts, never the expiry a reader can be corrected to.
  // "Vencimento"/"vencimiento" is also a bill's due date, so it is never read as the cover's expiry.
  ["due", /\b(?:lapse\w*|grace|due|vencimento|vencimiento)\b/gi],
  // Portuguese, Spanish, German and French end labels ("Fim de vigência", "Término", "Fin de vigencia", "Versicherungsende",
  // "Date d'échéance"; TE2 round 76).
  ["expiry", /\b(?:expir\w*|end\s+date|ends?|ended|fim\s+d[aeo]\s+(?:vig[êe]ncia|cobertura|seguro)|t[ée]rmino(?:\s+d[aeo]\s+(?:vig[êe]ncia|vigencia|cobertura|seguro|contrato)|(?=\s*:))|fin\s+de\s+(?:vigencia|cobertura|contrat)|fecha\s+de\s+(?:t[ée]rmino|fin)|versicherungsende|ablaufdatum|date\s+d['’][ée]ch[ée]ance)(?![a-z])/gi],
  ["end", /\b(?:until|till|through|valid\s+(?:till|until|to)|to|at[ée]|hasta|bis)(?![a-zé])/gi],
  ["period", /\b(?:period\s+of\s+(?:insurance|cover)|cover\s+period|policy\s+period|insured\s+period|period)\b|보험기간|保险期间|保險期間|保険期間/gi],
];
/** "Cover ends at age 65 (14 June 2052)", "Expiry: at age 70, …", "Cover to age 65 - …", "Benefit payable to age 65 (…)": the
 * age a cover or its benefit ends at is part of its end label, never a date-of-birth label. Only after an end word (or "to"
 * right after a cover, policy, term or benefit word), and never on a premium's own term ("Premium payable to age 65",
 * "Pay term: until age 65"): TE2 round 64, accuracy loop #1123 cases. "Child covered to age 25 (date)" is not an end. */
const AGE_AT_END = /(\b(?:ends?|ending|expir\w*|until|till|(?:cover|policy|term|(?:benefits?|income)(?:\s+payable)?)\s*:?\s*to)\b(?:\s*:)?[^.;:\n]{0,24}?)\bage\s+\d{1,3}\b/gi;
const PREMIUM_TERM = /\b(?:premiums?|contributions?|payments?|pay(?:ing)?\s+term|pays?)\b/i;
/** A child's, dependant's or spouse's own cover age ("Child cover to age 25 (date)") is not the policy's end (Critic, PR 1126). */
const OTHER_LIFE_TERM = /\b(?:child(?:ren)?|kids?|dependants?|dependents?|spouses?|partners?)\b/i;
const OWN_PAYABLE = /\b(?:benefits?|cover|income)\s+payable\b/i;
const premiumTerm = (label: string) => PREMIUM_TERM.test(label) || OTHER_LIFE_TERM.test(label) || (/\bpayable\b/i.test(label) && !OWN_PAYABLE.test(label));
/** The words right before a date that make it another date than the policy's own end: a waiting or free-look period, an
 * offer, a bill, a review, the end before this one, the last premium. "Waiting period ends: 30 May 2026" was taken as the day
 * the cover ends, so a policy in force could be shown as ended. */
const NOT_THE_POLICYS_END = new RegExp(String.raw`(?:\b(?:previous|prior|old|former)\s+(?:policy\s+|cover\s+)?(?:end|expiry|expiration|renewal)\s+date`
  + String.raw`|(?<!\bafter\s+(?:the\s+|a\s+|your\s+|this\s+)?)\b(?:waiting|free[-\s]?look|cooling[-\s]?off|survival|elimination|deferment|probation(?:ary)?|exclusion|moratorium|contestab(?:le|ility)|promotion(?:al)?|guarantee)\s+period(?:\s+(?:end\s+date|end(?:s|ed|ing)?|expir\w+|until|till|to|up\s+to|is|on|date))*`
  + String.raw`|\b(?:offer|quote|quotation|promotion|voucher|proposal|application|discount|price)s?\s+(?:is\s+|are\s+|remains?\s+)?(?:valid|open|ends?|expir\w+|good)(?:\s+(?:until|till|to|through|thru|on|by|date))*`
  + String.raw`|\b(?:pay(?:ment)?|reply|respond|submit\w*|claims?|return\s+(?:the|this|your|it|them|enclosed))\s+(?:(?!(?:ends?|ended|expir\w*|ceases?|stops?|cover|policy)\b)\w+\s+){0,3}(?:by|before)`
  + String.raw`|\b(?:next\s+)?(?:policy\s+)?review\s+date|\bnext\s+(?:premium|payment|bill|deduction|giro)(?:\s+(?:payment|deduction|payable|due|date|is|will\s+be|on|by|for))*`
  + String.raw`|\bpremiums?\s+(?:are\s+|is\s+|to\s+be\s+)?(?:due|(?:payable|paid|pay(?:ment)?)(?=\s+(?:until|till|to|up\s+to|date|on|by|ends?)\b))(?:\s+(?:until|till|to|up\s+to|date|on|by|end\s+date|ends?))*)\s*[:=\-–|]?\s*(?:the\s+)?$`, "i");
function labelKind(rawLabel: string): PrintedDateKind {
  // One label for both ("Expiry date / premium due date: 28 Feb 2027") is still the end, unless what ends is one of those too
  // ("Waiting period end date / review date", Critic).
  if (NOT_THE_POLICYS_END.test(rawLabel) && !/(?<!\b(?:previous|prior|old|former|offer|quote|quotation|promotion|voucher|proposal|application|discount|price|premiums?|payments?|(?:waiting|look|off|survival|elimination|deferment|probation(?:ary)?|exclusion|moratorium|contestab(?:le|ility)|promotion(?:al)?|guarantee)\s+period)\s+(?:(?:policy|cover|term)\s+)?)\b(?:expiry|end)\s+date\s*(?:\/|&|and)\s*[^/&]{0,30}$/i.test(rawLabel) && !/(?<!\b(?:previous|prior|old|former)\s+(?:policy\s+|cover\s+)?)\brenew/i.test(rawLabel.slice(-40))) return "other";
  const label = premiumTerm(rawLabel) ? rawLabel : rawLabel.replace(AGE_AT_END, "$1");
  let best: { kind: PrintedDateKind; end: number } | null = null;
  for (const [kind, re] of DATE_LABELS) for (const m of label.matchAll(re)) {
    const end = (m.index ?? 0) + m[0].length;
    if (!best || end > best.end) best = { kind, end };
  }
  return best?.kind ?? "unlabelled";
}
/** The heading over a date printed in a table's row ("Start Date | End Date" over "1 Jan 2026 | 31 Dec 2026"): the cell in
 * the same place of the nearest row above with as many cells and no date in it. Without one, the only word before the
 * second date was the whole heading row, so a start read as the end. Where the columns were lost ("Start Date End Date"),
 * only a row of dates under exactly as many "... Date" headings. Null when the date's own cell or the one before it carries a
 * label ("Start date | 1 Jan 2026" under "Payment term | Until expiry date"), when a value stands under a start or end heading
 * (a cell was lost, so the columns don't line up), and when two rows above name different dates (Critic). */
const rowCells = (line: string) => line.split(/\t+| {2,}|\s*\|\s*/).map((c) => c.trim()).filter(Boolean);
const LOOK_UP = 30;
function headingOverDate(lines: string[], i: number, at: number): string | null {
  const line = lines[i], found = printedDateMatches(line), cells = rowCells(line);
  const nth = found.findIndex((m) => m.index === at);
  if (cells.length > 1) {
    // The cell the date stands in, counted by the cells printed before it on the line.
    const before = rowCells(line.slice(0, at) + "\u0001"), column = before.length - 1;
    if (/\p{L}{2}/u.test(before[column].replace("\u0001", ""))) return null;
    if (column > 0 && !printedDateMatches(before[column - 1]).length && labelKind(before[column - 1]) !== "unlabelled") return null;
    let heading: string | null = null;
    for (let k = i - 1; k >= 0 && k >= i - LOOK_UP; k--) {
      const above = rowCells(lines[k]);
      if (above.length !== cells.length) break;
      if (printedDateMatches(lines[k]).length) continue;
      const kind = labelKind(above[column]);
      if (heading) { if (!["unlabelled", "period", labelKind(heading)].includes(kind)) return null; continue; }
      if (kind === "unlabelled" || above.some((h, c) => ["start", "expiry", "issue"].includes(labelKind(h)) && /[\p{L}\d]/u.test(cells[c]) && !printedDateMatches(cells[c]).length)) return null;
      heading = above[column];
    }
    return heading;
  }
  if (found.length < 2 || /\p{L}{2}/u.test(found.reduceRight((text, m) => text.slice(0, m.index) + text.slice(m.index + m.length), line))) return null;
  if (/\bdate\s+of\b/i.test(lines[i - 1] ?? "")) return null;
  const headings = (lines[i - 1] ?? "").match(/\p{L}[^\n]*?\bdate\b/giu) ?? [];
  return headings.length === found.length && !printedDateMatches(lines[i - 1] ?? "").length ? headings[nth] : null;
}
/** Every printing of a date in the pages, with what its label says it is. */
export function printedDateKinds(pages: Page[], iso: string): PrintedDateKind[] {
  const out: PrintedDateKind[] = [];
  for (const page of pages) {
    const lines = page.text.split("\n");
    lines.forEach((line, i) => {
      const found = printedDateMatches(line);
      found.forEach((m, k) => {
        if (m.iso !== iso) return;
        const prev = found[k - 1], next = found[k + 1];
        // A period's join in other languages too: "01/03/2026 a 28/02/2027", "até", "hasta", "al", "bis", "au", "s.d.".
        const RANGE = /^\s*(?:to|until|till|through|-|–|—|~|～|〜|hingga|sehingga|a|at[ée]|hasta|al|bis|au|s\.?\s?d\.?|sampai(?:\s+dengan)?|đến|tới)\s*$/i;
        // A pair joined as a period is a start and an expiry, unless the first date's own label says it is something else
        // ("Data de emissão 10/02/2026 a 01/03/2026", "Nascimento 03/04/1980 al 01/03/2026"; Critic on #1188).
        const labelBefore = (k2: number) => { const at = found[k2], before = found[k2 - 1]; const text = line.slice(before ? before.index + before.length : 0, at.index).slice(-80); const kind = labelKind(text); return kind === "issue" && PERIOD_WORD.test(text) ? "period" : kind; };
        // A period word in the label keeps the pair a period ("Data de emissão e vigência: X a Y"; Critic on #1194).
        const notPeriod = (kind: PrintedDateKind) => kind === "other" || kind === "due" || kind === "issue";
        const PERIOD_WORD = /vig[êe]ncia|vigencia|per[íi]od|period|cobertura|coverage|cover\b/i;
        if (next && RANGE.test(line.slice(m.index + m.length, next.index)) && !notPeriod(labelBefore(k))) { out.push("start"); return; }
        if (prev && RANGE.test(line.slice(prev.index + prev.length, m.index)) && !notPeriod(labelBefore(k - 1))) { out.push("expiry"); return; }
        const heading = headingOverDate(lines, i, m.index), headed = heading ? labelKind(heading) : "unlabelled";
        if (headed !== "unlabelled") { out.push(headed); return; }
        let label = line.slice(prev ? prev.index + prev.length : 0, m.index);
        // A bare join ("đến") borrows the previous line's label, never one that ends in its own date ("Ngày sinh: 12/05/1980";
        // TE2 on #1194).
        if (!/[a-z]{2}/i.test(label) && !/\d\s*$/.test(lines[i - 1] ?? "")) label = (lines[i - 1] ?? "").slice(-80) + " " + label;
        out.push(labelKind(label.slice(-80)));
      });
    });
  }
  return out;
}
/** A start or expiry date is acceptable when it is printed at least once with a label that fits
 * that role (or a period or no label at all). An issue date stands for the start only when the
 * document prints no start date of its own; a maturity date is an expiry. */
export function dateFitsRole(pages: Page[], iso: string, role: "start" | "end") {
  const kinds = printedDateKinds(pages, iso);
  if (!kinds.length) return false;
  // On a renewal notice the day the premium is due is the day the policy renews.
  if (role === "end" && pages.some((p) => /\brenewal\s+(?:notice|invitation|reminder|advice)\b/i.test(p.text.slice(0, 400)) && p.text.split("\n").some((l) => printedDateMatches(l).some((m) => m.iso === iso && /(?<!\bnext\s)\bpremiums?\s+(?:is\s+)?due(?:\s+(?:date|on|by))?\s*:?\s*$/i.test(l.slice(0, m.index)))))) return true;
  if (role === "end") return kinds.some((k) => k === "expiry" || k === "end" || k === "due" || k === "maturity" || k === "renewal" || k === "period" || k === "unlabelled");
  if (kinds.some((k) => k === "start" || k === "renewal" || k === "period" || k === "unlabelled")) return true;
  if (!kinds.includes("issue")) return false;
  const text = pages.map((p) => p.text).join("\n");
  return !printedDateMatches(text).some((m) => m.iso !== iso && printedDateKinds(pages, m.iso).includes("start"));
}
/** Round 13: the one date a document prints under a label of that role (a start or commencement
 * date or the first date of its period; a maturity date, else the last date of its period or an
 * expiry date), or null when it prints none or more than one. */
export function labelledDate(pages: Page[], role: "start" | "end"): string | null {
  const text = pages.map((p) => p.text).join("\n");
  const dates = [...new Set(printedDateMatches(text).map((m) => m.iso))];
  const kinds = new Map(dates.map((d) => [d, printedDateKinds(pages, d)]));
  const having = (k: PrintedDateKind) => dates.filter((d) => kinds.get(d)!.includes(k));
  const pick = (list: string[]) => (list.length === 1 ? list[0] : null);
  if (role === "start") return pick(having("start"));
  const maturity = having("maturity");
  return maturity.length ? pick(maturity) : pick(having("expiry").filter((d) => !kinds.get(d)!.some((k) => k === "due" || k === "renewal" || k === "start")));
}
/** Round 13: the policy term a document prints, in years ("Policy term 18 years", "a 20-year plan"). */
export function printedTermYears(fullText: string): number | null {
  // A premium or payment term ("Premium Term: 12 years", "Premium Payment Term", "Payment term", "Premium paying term") is how
  // long premiums are paid, never how long the policy runs: a limited-pay endowment kept its maturity date only by luck
  // (TE2 round 82 #1).
  const m = [...fullText.matchAll(/\b(?:policy\s+|plan\s+|benefit\s+|coverage\s+|cover\s+)?term\s*(?:of\s*)?[:\-\t ]\s*(\d{1,2})\s*years?\b/gi)]
    .find((x) => {
      // Only a premium word on the term's own line, right before an unqualified "term", and never a label joining the policy
      // term to it ("Policy term and premium payment term: 20 years"; a policy term with its own value earlier on the line
      // does not, Critic #1210); "Premium Plan Term" is a plan's term (Critic #1205).
      const before = fullText.slice(0, x.index!).split("\n").pop()!;
      if (/^(?:policy|plan|benefit|coverage|cover)\b/i.test(x[0]) || /\b(?:policy|plan|benefit|coverage|cover)\s+term\s*(?:and|&|\/)\s*(?:premium|payment|paying|contribution)\w*(?:\s+(?:payment|paying))?\s+$/i.test(before)) return true;
      return !/\b(?:premiums?|payments?|paying|contributions?)\s+(?:(?:payment|paying)\s+)?$/i.test(before);
    })
    ?? fullText.match(/\b(\d{1,2})[-\s]year\s+(?:policy\s+)?(?:term|policy|plan|endowment|cover)\b/i);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n >= 1 && n <= 99 ? n : null;
}
function printedTermYearsAll(fullText: string): number[] {
  return [...fullText.matchAll(/\b(?:term|plan|endowment|policy)[^\n]{0,24}?(\d{1,2})\s*years?\b|\b(\d{1,2})[-\s]year\b/gi)].map((m) => Number(m[1] ?? m[2])).filter((n) => n >= 1 && n <= 99);
}
const DAY_MS = 86_400_000;
const isoMs = (d: string) => Date.parse(d + "T00:00:00Z");

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------
const PAYMENT_WORDS = /\b(?:premium|contribution|receipt|payment|payable|amount\s+due|paid|giro|medisave|renewal\s+notice|statement)\b/i;
// (Round 7 port: "Insured: NAME", "Insured child: NAME" -- a label ending in a colon has no word boundary after it.)
/** A cover's own number by another name, printed with its value (one holding a digit): "Membership no. AHP-4471902",
 * "Member number: 008812". Never a bare mention with no number after it (Critic, PR 1085). */
const MEMBER_NUMBER_PRINTED = /\b(?:membership|member)\s+(?:no\.?|number)[ \t]*[:#.]?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9]/i;
/** An employer scheme or plan number printed with its value: "Scheme no. GLS-2207", "Plan No: 77-1203". On a group
 * certificate it may be the only number printed beside the member's name (TE2 round 58 #1). It is shared by every member,
 * and an illustration or a guide may print a plan number, so it keeps a personal kind and never takes a reference kind away. */
// A group or HMO card numbers it as a contract or a card: "Group contract no. VHP-G-20931", "Card no. 8812-0041" (TE2 round 61 #1).
/** "Policy #: HB-20931", "Policy Ref: ...", "Member ID: ...": the same number under a shorter label, only with it printed after
 * the label (Test engineer: such a page lost its kind and its cover). Never a year or a date. A wording or a guide prints its own
 * edition so ("Policy Ref: HPW/2024/01"): it keeps a personal kind and never takes a reference kind away. */
const NUMBER_SHORT_LABEL = /\b(?:(?:pol|cert)\b\.?[ \t]*(?:no|number|nbr|num)\b\.?|(?:policy|certificate|member(?:ship)?|subscriber|enrollee)\s*(?:#|(?:ref(?:erence)?|id|nbr|num)\b\.?))(?:\s+(?:no\.?|number))?[ \t]*[:#.]?[ \t]*(?!(?:19|20)\d{2}(?![\w/-]))(?!\d{1,2}[/-]\d{1,2}[/-]\d)(?=[A-Z0-9/-]*\d)[A-Z0-9][A-Z0-9/-]{3,}/i;
/** "Policy: CM26-PC-0033", "Your policy: 8823-1190-7", "Policy schedule no. 0091-22", "Schedule number: ...", "Agreement number: ...":
 * the label and its number alone in the line or the column, at least three digits together, never a year or a date. It keeps a
 * personal kind only, like the labels above. Never a "Document no.": a wording and a hospital's bill print their own so. An
 * "Agreement number" is also a loan's, a hired car's or a phone's: it counts only on a paper that speaks of insurance (AGREEMENT_OF_COVER). */
const NUMBER_ALONE = /(?:^|\n|\t|[ ]{2})[ ]?(?:(?:your|our)[ ])?(?:policy(?:\/certificate)?[ ]?[:\t]|(?:policy[ ])?(?:schedule|agreement)[ ](?:no\b\.?|number\b|#)[ ]?:?)[ \t]?(?!(?:19|20)\d{2}(?![\w/-]))(?!\d{1,2}[/-]\d{1,2}[/-]\d)(?=[A-Z0-9/-]*\d{3})[A-Z0-9][A-Z0-9/-]{3,}[ ]?(?=\n|\t|[ ]{2}|$)/i;
const AGREEMENT_NUMBER = /(?:^|\n|\t|[ ]{2})[ ]?(?:(?:your|our)[ ])?agreement[ ](?:no\b|number\b|#)/i, AGREEMENT_OF_COVER = /\b(?:insurance|assurance|takaful|policy)\b/i, OTHER_AGREEMENT = /\b(?:loan|tenan\w*|leas(?:e|ing)|hire|hired|rental|rent|subscription|broadband|devices?)\b/i;
const numberedAlone = (text: string) => NUMBER_ALONE.test(text) && (!AGREEMENT_NUMBER.test(text) || (AGREEMENT_OF_COVER.test(text) && !OTHER_AGREEMENT.test(text)));
const SCHEME_NUMBER_PRINTED = /\b(?:scheme|plan|contract|card|confirmation|cover\s+note)\s*(?:\bno\b\.?|\bnumber\b|#)[ \t]*[:#.]?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9]/i;
/** The person labels of other languages' schedules and certificates, as a label: at the start of a line or a column, then a
 * colon or a capitalised name ("Titular Rafael Oliveira: R$ 500.000,00 hospital", "Segurado: Juliana Souza", "Asegurado:
 * Ana Ruiz", "Versicherte Person: Jonas Weber", "Assuré : Marie Dubois"; TE2 round 76 #1: a Brazilian health certificate
 * was nobody's cover). Never in running text ("o segurado deverá…"), where a wording explains them. */
const PERSONAL_LABEL_OTHER = /(?:^|\t| {2})[ \t]*(?:titular|segurad[oa]|benefici[aá]ri[oa]\s+titular|dependentes?|asegurad[oa]|tomador(?:a)?\s+(?:do|del)\s+seguro|assicurat[oa]|contraente|versicherte\s+person|versicherungsnehmer(?:in)?|assur[ée]e?|souscripteur|preneur\s+d['’]assurance|verzekerde|verzekeringnemer|tertanggung|pemegang\s+polis|s[iİ]gortal[ıiI]|s[iİ]gorta\s+ett[iİ]ren|pol[iİ][çc]e\s+sah[iİ]b[iİ]|ubezpieczon[yae]|ubezpieczaj[ąa]c[ya]|ng[ưu][ờo]i\s+[đd][ưu][ợo]c\s+b[ảa]o\s+hi[ểe]m|b[êe]n\s+mua\s+b[ảa]o\s+hi[ểe]m|ασφαλισμ[έε]ν(?:ος|η)|λ[ήη]πτης\s+(?:της\s+)?ασφ[άα]λισης|застрахованн(?:ое\s+лицо|ый|ая)|страхователь)((?:[ \t]+\p{Ll}[\p{Ll}\p{M}]{1,11}){0,2}\s*:|[ \t]+(?=\p{L}))/gimu;
/** A policy or certificate number labelled in another language, with its value: "Apólice nº FO-2026-4471", "Póliza núm. 77",
 * "Número da apólice: 4471", "Certificado n.º 0099", "Polizza n. 123", "Police n° 55", "Polisnummer 88". */
const NUMBER_LABEL_OTHER = /\b(?:ap[óo]lice|p[óo]liza|polizza|police|polis|certificado|certificat|contrato|contrat)\s*(?:n\.?\s?[º°o]\.?|n\.|nr\.?|n[úu]m(?:ero)?\.?)[ \t]*:?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9]|\bn[úu]mero\s+d[ae]\s+(?:ap[óo]lice|p[óo]liza|certificado)[ \t]*:?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9]|\b(?:polisnummer|policennummer|versicherungsnummer|nomor\s+polis)[ \t]*:?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9]|(?<![\p{L}])(?:pol[iİ][çc]e\s+(?:no|numaras[ıi])|sertif[iİ]ka\s+(?:no|numaras[ıi])|polisa\s+(?:nr|numer)|numer\s+polisy|s[ốo]\s+h[ợo]p\s+[đd][ồo]ng(?:\s+b[ảa]o\s+hi[ểe]m)?|s[ốo]\s+(?:gi[ấa]y\s+ch[ứu]ng\s+nh[ậa]n|ch[ứu]ng\s+nh[ậa]n)|αρ(?:ιθμ[όο]ς|\.)\s+(?:συμβολα[ίι]ου|πιστοποιητικο[ύυ]|ασφαλιστηρ[ίι]ου)|ασφαλιστ[ήη]ριο\s+(?:αρ\.|αριθμ[όο]ς|№)|номер\s+(?:страхового\s+)?полиса|полис\s*№)\.?[ \t]*[:№]?[ \t]*(?=[A-Z0-9/-]*\d)[A-Z0-9]/iu;
/** A label then a colon, or a name that starts with a capital letter, matched case-sensitively: a wrapped wording line that
 * starts with the word ("segurado deverá comunicar…") is never a label (Critic on #1181). */
// A qualifier before the colon ("Sigortalı öğrenci:", "Ubezpieczone dziecko:"; TE2 on #1191) counts only on a label that
// starts with a capital and is followed by a capitalised name or a figure: a wording line ("sigortalı olan kişi: …",
// "Segurado deverá comunicar: o sinistro") is never one (Critic on #1191).
const personalLabelOther = (text: string) => [...text.matchAll(PERSONAL_LABEL_OTHER)].some((m) => m[1].includes(":")
  ? (/^\s*:/.test(m[1]) || (/^\P{L}*\p{Lu}/u.test(m[0]) && /^[ \t]*[\p{Lu}\d]/u.test(text.slice((m.index ?? 0) + m[0].length))))
  : /^\p{Lu}/u.test(text.slice((m.index ?? 0) + m[0].length)));
const personalWords = (text: string) => PERSONAL_WORDS.test(text) || personalLabelOther(text);
const PERSONAL_WORDS = /\b(?:insured\s+person|life\s+assured|name\s+of\s+(?:the\s+)?insured|policyholder|policy\s+owner|insured(?:\s+(?:child|spouse|life|member|employee))?\s*:|particulars\s+of\s+insured|named\s+driver|insured\s+helper|employee\s+name|member\s+name)(?![a-z])/i;
/** An employer or scheme certificate names its person as "Employee: Mei Tan" / "MEMBER: TAN MEI LING" (TE2 round 40 #2: the
 * certificate lost its role, and Home its hospital cover). Such a label counts only when what follows it is one of the
 * document's own insured people (as read and checked as printed), never a class of staff or a cover ("Employee: Full Time
 * Staff", "Member: Ward Class B1", Critic and TE2 on PR 986), and only for a personal role: a guide keeps its reference role. */
// A medical scheme's member lines (South Africa: "Principal member: Mrs Thandi Nkosi - hospital cover: unlimited", "Dependant:
// Lwazi Nkosi - …") name the person, then the cover after a separator; the person's title is not part of the name (TE2 round
// 71 #2: the certificate lost its role, its cards, its contribution and its dates).
const LABELLED_PERSON = /\b(?:employee|member|staff|dependants?|dependents?)(?:\s+name)?\s*:[ \t]*([^\t\n]{2,80})/gi;
// A group certificate's lines may print the label with no colon: "Employee Michelle Ong - Room & Board: S$200 per day",
// "Dependant Daniel Tan Kok Wei (Spouse) - ..." (TE2 round 83 #1: the certificate lost its role, and both people their cover).
// With no colon the name must start with a capital, and, as with the colon, be one of the document's own insured people.
const LABELLED_PERSON_BARE = /(?<!\p{L})(?:[Ee]mployee|EMPLOYEE|[Mm]ember|MEMBER|[Ss]taff|STAFF|[Dd]ependants?|DEPENDANTS?|[Dd]ependents?|DEPENDENTS?|[Ii]nsured|INSURED)[ \t]+(?=\p{Lu})([^\t\n]{2,80})/gu;
/** The other words policies put before the person they are for ("Main driver", "Traveler", "Who's covered", "Policy holder",
 * "Assured", "Certificate holder"), at the start of a line or of a column, with the name beside the label or on the next
 * line. As above, only when the name is one of the document's own insured people. Never a beneficiary, a payer or an adviser. */
const LABELLED_HOLDER = new RegExp(String.raw`(?:^|\t|[ ]{2,})[ \t]*(?:(?:the|your)\s+)?(?:(?:main|named|principal|permitted|additional|other|insured|authori[sz]ed)\s+drivers?|drivers?|(?:(?:lead|named|insured|main|other)\s+)?travell?ers?`
  + String.raw`|who(?:['’]s|\s+is)\s+(?:covered|insured)|(?:persons?|people)\s+(?:covered|insured)|policy[ -]?(?:holder|owner)s?(?:['’]s)?|certificate\s+holder|card\s?holder|insured\s+(?:part(?:y|ies)|student)|insured\(s\)|insureds?|(?:li(?:fe|ves)\s+)?assured|li(?:fe|ves)\s+covered`
  + String.raw`|subscriber|enrollee|annuitant|student|proposer|issued\s+to)(?:\s+name)?(?:\s+\d)?[ \t]*(?:[:\t][ \t]*\n?|\n|[ ])[ \t]*(?:\d{1,2}[.)][ \t]*)?(?=\p{Lu})([^\t\n]{2,80})`, "gimu");
/** "Worker: Siti Aminah", "Your details: Oriel Tamsin": work permits, payslips, bonds, complaints and address changes print these
 * too, so they count only where the heading is about insurance and the page prints when the cover starts and ends. */
const LABELLED_ON_COVER = /(?:^|\t|[ ]{2,})[ \t]*(?:(?:(?:foreign[ ]+)?domestic[ ]+)?(?:worker|helper)|your[ ]+details)(?:[ ]+name)?[ \t]*(?:[:\t][ \t]*\n?|\n)[ \t]*(?=\p{Lu})([^\t\n]{2,80})/gimu;
/** "Name: Tobias Quill" alone names someone only with a colon, or as a form's own column. */
const LABELLED_NAME = /(?:^|\t|[ ]{2,})[ \t]*(?:full[ ]+)?name[ \t]*[:\t][ \t]*(?=\p{Lu})([^\t\n]{2,80})/gimu;
/** Whose "Name:" it is when a block's own heading says so ("Emergency contact" / "Name: Tobias Quill"): nobody the policy covers. */
const SOMEBODY_ELSES = /\b(?:emergency|contact|nominees?|beneficiar(?:y|ies)|next\s+of\s+kin|payers?|payors?|advis[eo]rs?|agents?|brokers?|intermediar(?:y|ies)|consultants?|representatives?|trustees?|guardians?|witness(?:es)?|assignees?|employers?|doctors?|physicians?)\b/i;
/** The heading over a "Name:" line: what stands before it on its own line, else the nearest line above with no value of its own. */
function nameIsSomebodyElses(text: string, at: number): boolean {
  const above = text.slice(0, at).split("\n"), own = above.pop() ?? "";
  if (own.trim()) return SOMEBODY_ELSES.test(own);
  for (const line of above.reverse().slice(0, 6)) {
    if (!line.trim()) continue;
    if (/[:\d]/.test(line) && !/:\s*$/.test(line)) continue;
    return SOMEBODY_ELSES.test(line);
  }
  return false;
}
/** "Name", "Student", "Traveller" and "Proposer" stand on bills, bookings, claim papers and forms too, beside a policy number.
 * These labels count only on a paper that speaks of insurance, whose heading names none of those, and that answers no claim
 * or application. The labels above are printed by insurers alone. */
const INSURANCE_SAID = /\b(?:insur\w+|assur(?:ance|ed)|cover(?:ed|age|s)?|polic(?:y|ies)|takaful|underwrit\w+)\b/i;
/** A health plan's card may never say insurance: "Dental Plan Identification Card". Only the issuer's or the title's line: a gym
 * prints "Health plan: Gold", a pharmacy "Health plan offers for members". */
const HEALTH_PLAN = /\b(?:health|medical|dental|vision)\s+(?:plan|scheme|fund|aid)\b/i;
const OTHER_PAPER = /\b(?:invoice|bill|receipt|booking|itinerary|e-?ticket|reservation|quot(?:e|es|ation)|indicative|illustration|guide|handbook|report|specimen|sample|statement(?!\s+of\s+(?:insurance|cover|benefits))|giro|nomination|enquiry|cancellation|proposal\s+(?:for|form)|application\s+(?:for|to)|(?:rental|hire|lease|loan|tenancy|service|membership)\s+(?:agreement|contract)|warranty\s+(?:certificate|card|agreement|contract|plan)|recommendations?|(?:claims?|application|enrol?ment|request|consent)\s+(?:form|settlement|advice|summary|notification|decision)|how\s+to)\b/i;
const ANSWERS_THEM = /\b(?:approved|declined|rejected|received|assessed|settled|paid|reviewed|accept)\s+(?:your|the|this)\s+(?:claim|application|proposal)\b|\bthank\s+you\s+for\s+your\s+(?:enquiry|application|claim)\b/i;
const anyPaperLabels = (text: string) => (INSURANCE_SAID.test(text) || headLines(text).slice(0, 3).some((l) => HEALTH_PLAN.test(l) && !/:|\boffers?\b/i.test(l)) || healthCard(text)) && !ANSWERS_THEM.test(text)
  && !text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6).some((l) => l.split(/\s+/).length <= 8 && !/[:]/.test(l) && OTHER_PAPER.test(l));
const headLines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6);
/** The insurer's own word in the heading: a gym, a motor club, a union and a library print "cover" and "insurance" further down. */
const INSURER_HEADING = /\b(?:insur(?:ance|er|ers)|assurance|takaful|health\s*care|(?:health|medical|dental|vision)\s+(?:plan|scheme|fund|aid|cover|insurance))\b/i;
/** A paper that asks for the money or offers the cover: its person is not covered by it yet. */
const NOT_YET_SAID = /\b(?:renewal\s+(?:invitation|offer|quote|notice)|renewal\s+is\s+(?:ready|due)|(?:special|your)\s+offer|offer\s+for\s+you|pay(?:ment)?\b[^.\n]{0,40}\bto\s+(?:stay|be|start|keep|renew|activate)|payment\s+(?:is\s+)?(?:pending|outstanding|overdue)|(?:policy|cover(?:age)?|card|membership)\s+(?:is\s+(?:not\s+(?:yet\s+)?(?:active|in\s+force|valid)|no\s+longer\s+(?:active|in\s+force|valid)|cancelled|terminated)|(?:has\s+(?:been\s+)?)?(?:expired|lapsed|ended|cancelled|terminated))|until\s+you\s+pay|once\s+you\s+pay)\b/i;
/** "We will not pay if the policy is not in force" is a condition, not this person's state. */
const notYet = (text: string) => text.split(/(?<=[.!?])\s+|\n/).some((l) => NOT_YET_SAID.test(l) && !/\b(?:if|when|where|unless|should|without|once\s+(?:your|the)\s+(?:policy|cover|card|membership))\b/i.test(l));
const DATE = String.raw`(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+\p{L}{3,9},?\s+\d{4}|\p{L}{3,9}\s+\d{1,2},?\s+\d{4})`;
const PERIOD_PRINTED = new RegExp(String.raw`(?<![\p{L}\d])${DATE}[ \t]*(?:to|until|till|through|[-\u2013])[ \t]*${DATE}|\bcover(?:age)?\s+(?:from|starts?|begins?)\b[^\n]{0,30}${DATE}[^]{0,60}\bcover(?:age)?\s+(?:to|until|ends?)\b[^\n]{0,30}${DATE}|\b(?:start|commencement|inception|effective)\s+date\b[^\n]{0,20}${DATE}[^]{0,60}\b(?:end|expiry|expiration)\s+date\b[^\n]{0,20}${DATE}`, "iu");
const coverPeriodPrinted = (text: string) => !notYet(text) && headLines(text).some((l) => /\b(?:insurance|assurance|policy|takaful|cover)\b/i.test(l) && !/[:\d]|\b(?:must|buy|bought|required|needs?|deduction)\b/i.test(l)) && PERIOD_PRINTED.test(text);
/** A name that signs the page ("Yours sincerely" / "Oriel Tamsin" / "Head of Claims") is the insurer's own staff. */
const SIGNS = /^(?:yours\b|(?:kind(?:est)?|best|warm)\s+regards|regards|sincerely|signed|signature|issued\s+by|prepared\s+by|authori[sz]ed\s+(?:by|signatory)|(?:for\s+and\s+)?on\s+behalf\s+of|contact\b)/i;
const JOB = /\b(?:manager|director|officer|executive|head\s+of|president|chief|signatory|underwriter|advis[eo]r|consultant|agent|broker)\b/i;
/** The person's name alone on a line, as cards and apps print it ("Membership card" / "Oriel Tamsin", "Hi Oriel Tamsin" under "Your
 * cover at a glance"). It names whose cover this is only on a paper that is a cover's card, or that prints when the cover starts
 * and when it ends, and is no letter: "Dear Oriel Tamsin" opens letters about anything. */
const COVER_DATES = /\b(?:cover(?:age)?|policy|insurance|valid(?:ity)?|effective)\b[^\n]{0,40}\b(?:starts?|from|begins?|period)\b[^\n]{0,40}\d{2}/i, COVER_DATES_END = /\b(?:cover(?:age)?|policy|insurance)\b[^\n]{0,40}\b(?:ends?|until|expires?|expiry)\b[^\n]{0,40}\d{2}|\b(?:from|valid|period)\b[^\n]{0,50}\d{2}[ \t]*(?:to|until|till|through|[-\u2013])[ \t]*[^\n]{0,20}\d{2}/i;
function namedAlone(fullText: string, insuredNames: string[], pages: Page[]): boolean {
  if (!anyPaperLabels(fullText) || /^\s*dear\b/im.test(fullText) || SAYS_QUOTE.test(fullText) || NOT_LIVE.test(fullText) || notYet(fullText)) return false;
  const card = linesWithoutContents(pages).slice(0, 6).some((l) => COVER_CARD_TITLE.test(l.trim()) || MEMBER_CARD_TITLE.test(l.trim())) && (healthCard(fullText) || headLines(fullText).slice(0, 3).some((l) => INSURER_HEADING.test(l) && !l.includes(":")));
  if (!card && !(COVER_DATES.test(fullText) && COVER_DATES_END.test(fullText))) return false;
  const plain = (t: string) => t.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}'\u2019]+/gu, " ").trim();
  const names = new Set(insuredNames.map(plain).filter((n) => n.includes(" ")));
  const lines = fullText.split("\n").map((l) => l.trim());
  return lines.some((l, i) => {
    if (!names.has(plain(l.replace(/^(?:hi|hello)[ ,]+/i, "")))) return false;
    const above = lines.slice(0, i).reverse().find(Boolean) ?? "", below = lines.slice(i + 1).find(Boolean) ?? "";
    return !SOMEBODY_ELSES.test(above) && !SIGNS.test(above) && !JOB.test(below);
  });
}
const MEMBER_CARD_TITLE = /^(?:[\p{Lu}\d][\p{L}\d&'\u2019.-]*\s+){0,5}?(?:member(?:ship)?|(?:medical|dental|health|vision|insurance)(?:\s+plan)?)\s+(?:id(?:entification)?\s+)?card$/iu;
/** What a health plan's card prints and no other card does ("RxBIN", "Copays: PCP $20", "Plan type: PPO"): two of them beside a
 * member's name and number are that member's card, whether or not it says so. */
const CARD_FIELDS = [/\brx\s?(?:bin|pcn|grp|group)\b/i, /\bco-?pays?(?:ments?)?\b/i, /\b(?:PCP|primary\s+care)\b/, /\b(?:PPO|HMO|EPO|POS)\b/, /\b(?:in|out)[- ](?:of[- ])?network\b/i, /\bdeductible\b/i, /\bgroup\s*(?:no\b\.?|number\b|#|:)/i, /\b(?:panel|network)\s+(?:clinics?|hospitals?|providers?)\b/i, /\b(?:urgent|emergency)\s+(?:care|room)\b/i];
/** Papers about the plan that print the same fields: a referral, an authorisation, a payment summary, a choice of plans. */
const ABOUT_THE_PLAN = /\b(?:referral|authori[sz]ation|pre-?certification|payment|remittance|choose|compare|open\s+enrol?ment|options?|summary|explanation|request|savings|discount|appeal|notice|letter)\b/i;
const healthCard = (text: string) => !headLines(text).slice(0, 3).some((l) => ABOUT_THE_PLAN.test(l)) && CARD_FIELDS.filter((f) => f.test(text)).length >= 2;
const AFTER_NAME = /\s[-–—|]\s|[,;(|\t]/;
const TITLE_WORD = /^(?:mr|mrs|ms|miss|mx|dr|prof|master|mstr|madam|mdm|sir|dame|rev|smt|shri|sri|encik|puan|tuan|cik)$/;
/** A benefit row that opens with the person and their relationship in brackets, then a dash or colon and the cover:
 * "Ethan Wong (Child) - Accidental Death & Disablement: S$50,000" (TE2 on PR 1215: a flex enrolment's only insured line).
 * Counts only when the name is exactly one of the document's insured people (labelledInsured). */
const RELATION_ROW = /^[ \t]*(\p{Lu}[^\t\n()]{1,60}?)[ \t]*\((?:[Cc]hild|CHILD|[Ss]on|SON|[Dd]aughter|DAUGHTER|[Ss]pouse|SPOUSE|[Hh]usband|HUSBAND|[Ww]ife|WIFE|[Ee]mployee|EMPLOYEE|[Ss]elf|SELF|[Dd]ependan?ts?|DEPENDAN?TS?|[Pp]arent|PARENT|[Mm]other|MOTHER|[Ff]ather|FATHER|[Pp]artner|PARTNER)\)[ \t]*[-\u2013\u2014:][ \t]*\p{L}/gmu;
function labelledInsured(fullText: string, insuredNames: string[]): boolean {
  const words = (s: string) => s.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}'’]+/u).filter(Boolean);
  const untitled = (w: string[]) => { const out = [...w]; while (out.length > 2 && TITLE_WORD.test(out[0])) out.shift(); return out; };
  const names = insuredNames.map((n) => untitled(words(n))).filter((w) => w.length >= 2);
  if (!names.length) return false;
  // Long runs of spaces are cut to a column gap first: the label patterns take seconds over them.
  const even = fullText.replace(/ {3,}/g, "  "), others = anyPaperLabels(even) ? [...even.matchAll(LABELLED_HOLDER), ...(coverPeriodPrinted(even) ? even.matchAll(LABELLED_ON_COVER) : []), ...[...even.matchAll(LABELLED_NAME)].filter((m) => !nameIsSomebodyElses(even, m.index ?? 0))] : [];
  for (const m of [...fullText.matchAll(LABELLED_PERSON), ...fullText.matchAll(LABELLED_PERSON_BARE), ...others].flatMap((found) => found[1].split(/\s+(?:&|and)\s+/i))) {
    const value = words(m.split(AFTER_NAME)[0]);
    while (value.length > 2 && TITLE_WORD.test(value[0])) value.shift();
    if (names.some((n) => n.length <= value.length && n.every((w, i) => value[i] === w) && (value.length === n.length || !/^[a-z]/.test(value[n.length]) || /^(?:nric|id|no|number|certificate|member|policy|date)$/.test(value[n.length])))) return true;
  }
  for (const m of fullText.matchAll(RELATION_ROW)) {
    const value = untitled(words(m[1]));
    if (names.some((n) => n.length === value.length && n.every((w, i) => value[i] === w))) return true;
  }
  return false;
}
/** Takaful certificates print the person as "Person Covered:" / "Covered Person:" and the holder as "Participant:" (TE2
 * round 53 #1: a takaful certificate was nobody's cover). These are also glossary entries and form blanks ("Participant:
 * means ...", "Name of Participant: ____", "Participant: any person aged 18 to 60"; Critic, PR 1057), so the label counts
 * only when a name follows it: capitalised words, not a defining or describing word. To take a reference role away
 * (a guide's sample certificate prints a made-up name) the name must also be one of the document's own insured people. */
const TAKAFUL_LABEL = /\b(?:name\s+of\s+(?:the\s+)?)?(?:person\s+covered|covered\s+person|participant)(?:\s*:|(?<=name\s+of\s+(?:the\s+)?(?:person\s+covered|covered\s+person|participant))[ \t]{2,})[ \t]*([^\t\n]{0,80})/gi;
const NOT_A_NAME = /^(?:means?|refers?|is|are|shall|will|may|must|any|a|an|the|who|whose|aged?|see|as|of|in|to|for|if|has|have|includes?|and|or|nil|none|n\/a)$/i;
function takafulNamed(fullText: string, insuredNames: string[], ownOnly: boolean): boolean {
  const words = (s: string) => s.normalize("NFKC").split(/[^\p{L}\p{N}'’]+/u).filter(Boolean);
  const names = insuredNames.map((n) => words(n.toLowerCase())).filter((w) => w.length >= 2);
  if (ownOnly && !names.length) return false;
  for (const m of fullText.matchAll(TAKAFUL_LABEL)) {
    const value = words(m[1]);
    if (value.length < 2 || !/^\p{Lu}/u.test(value[0]) || NOT_A_NAME.test(value[0]) || NOT_A_NAME.test(value[1])) continue;
    if (!ownOnly) return true;
    const lower = value.map((w) => w.toLowerCase());
    if (names.some((n) => n.length <= lower.length && n.every((w, i) => lower[i] === w))) return true;
  }
  return false;
}
const PAYMENT_ROLES = new Set(["premium_receipt", "renewal_statement", "annual_statement"]);
const PERSONAL_ROLES = new Set(["personal_schedule", "certificate", "endorsement"]);
const REFERENCE_ROLE_SET = new Set(["policy_wording", "product_summary", "benefit_guide", "brochure", "policy_illustration", "claim_form", "welcome_letter"]);
/** Round 13: the wording that names each kind of document. A role other than the generic ones
 * ("personal_schedule", "other") is kept only when the document prints its name. */
const ROLE_WORDS: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, RegExp>> = {
  certificate: /\bcertificate\s+(?:of\s+(?:insurance|renewal|cover|entitlement)|and\s+schedule)|\b(?:insurance|renewal)\s+certificate\b|\bcertificate\s+(?:no\.?|number)\b/i,
  endorsement: /\bendorsement\b|\b(?:policy\s+)?amendment\b/i,
  // A GIRO or bank "Premium Payment Advice" / "Debit Advice" / "Deduction Advice" (never a claim's payment advice), or a line
  // saying the premium was deducted or debited with its amount or date printed after it, records a premium taken, as a
  // receipt does (TE2 round 96 #1: its S$745.20 premium was never stored). A line that only describes how premiums are paid
  // ("deducted via GIRO each year", "if a premium has been deducted in error", "amount deducted depends on") is none (Critic).
  premium_receipt: /\breceipt\b|\bpayment\s+(?:received|acknowledg\w*)|(?<!\bclaims?\s)\b(?:premium\s+)?payment\s+advice\b|\b(?:giro|debit|deduction|direct\s+debit)\s+advice\b|(?:^|\n)(?![^\n]*\b(?:if|when|in\s+error|twice|will|shall|each|every|depends|monthly|yearly)\b)[^\n]*?(?:\b(?:premium|amount)s?\s+(?:deducted|debited)\b|\bpremiums?\b[^\n]{0,40}?\b(?:was|were|has\s+been|have\s+been)\s+(?:deducted|debited|charged\s+to\s+your\s+(?:(?:credit|debit)\s+)?(?:card|account)\b))[^\n]{0,40}?(?:S\$|SGD|\$|\b\d{1,2}[\s/.-](?:\d{1,2}|[A-Za-z]{3,9})[\s/.-]\d{2,4}\b)|\bpremium\s+(?:due\s+|payment\s+)?notice\b|\bnotice\s+of\s+premium(?:\s+due)?\b|\bamount\s+received\b|\btax\s+invoice\b/i,
  // A national scheme's or a Shield plan's "Premium Notice" / "Premium Due Notice" is the bill for the coming year's premium,
  // as a renewal notice is (TE2 round 90 #1: its S$238.50 MediSave premium was left off Premiums when the role was dropped).
  renewal_statement: /\brenewal\s+(?:notice|statement|invitation|premium|advice)\b|\bnotice\s+of\s+renewal\b|\bdue\s+for\s+renewal\b|\bpremium\s+(?:due\s+|payment\s+)?notice\b|\bnotice\s+of\s+premium(?:\s+due)?\b/i,
  // "Annual Premium Statement", "Premium Statement" name it too (TE2 #977 MED: the role, and with it the premium, was lost).
  // A super or pension fund's yearly "Annual Member Statement" / "Annual Benefit Statement" (TE2 round 59 #2).
  annual_statement: /\b(?:annual|yearly)\s+(?:policy\s+|premium\s+|member(?:ship)?\s+|benefits?\s+)?statement\b|\b(?:policy|premium)\s+statement\b|\bstatement\s+of\s+(?:account|premiums?)\b/i,
  // A wording titled "Policy Provisions" or, in Chinese, "保單條款" (policy terms) names itself too (TE2 round 62 #1).
  policy_wording: /\bpolicy\s+(?:wording|conditions|provisions|contract\s+terms)\b|\bterms\s+and\s+conditions\b|\bgeneral\s+(?:provisions|conditions|exclusions)\b|\bdefinitions\b|保單條款|保单条款/i,
  product_summary: /\bproduct\s+summar(?:y|ies)\b/i,
  benefit_guide: /\bbenefits?\s+(?:guide|booklet|summary|schedule|table|highlights)\b|\b(?:summary|schedule|table)\s+of\s+benefits\b|\bhighlights\s+of\s+cover\b|(?<!\bcertificate\s+of\s+)\bemployee\s+benefits\b(?!\s+(?:insurance\s+)?certificate\b)/i,
  brochure: /\bbrochure\b|\bleaflet\b|\bwhy\s+choose\b|\bapply\s+(?:now|today)\b/i,
  policy_illustration: /\b(?:policy|benefit)\s+illustration\b|\billustration\b/i,
  claim_form: /\bclaim\s+form\b/i,
  welcome_letter: /\bwelcome\b/i,
};
/** The kinds of document a document's TITLE names (its heading lines, product names taken out:
 * "TravelSafe Annual Family" is a product, not an annual statement). "CERTIFICATE OF RENEWAL" names a
 * certificate, not a renewal notice. */
export function titleRoles(pages: Page[], productNames: (string | null | undefined)[] = []): Set<string> {
  let title = linesWithoutContents(pages).slice(0, 6).join("\n");
  for (const name of [...productNames, titleProductName(pages)]) if (name && name.trim().length >= 4) title = title.split(new RegExp(name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")).join(" ");
  const out = new Set<string>();
  // A sentence that points to the schedule ("the person named in the Policy Schedule", "as shown in your Schedule") names
  // another document, not this one: a short wording's first lines often hold such a clause (TE2 round 62 #1).
  const t = withoutSchedulePointers(title.replace(/\s+/g, " "));
  // "Policy Provisions" / "保單條款" name a wording only as a heading, never in a sentence that points to them (TE2 on PR 1107:
  // a policy data page that "forms part of the Policy Provisions" lost its kind, cover and premium).
  const heads = headingLines(title.split("\n")).join("\n");
  if (/\bcertificate\s+of\s+renewal\b|\brenewal\s+certificate\b/i.test(t)) out.add("certificate");
  else if (ROLE_WORDS.renewal_statement!.test(t)) out.add("renewal_statement");
  for (const role of ["certificate", "endorsement", "premium_receipt", "annual_statement", "product_summary", "benefit_guide", "brochure", "policy_illustration", "claim_form", "policy_wording"] as const)
    if (ROLE_WORDS[role]!.test(t) && !(role === "policy_wording" && !(/\bpolicy\s+wording\b|\bterms\s+and\s+conditions\b/i.test(t) || /\bpolicy\s+provisions\b|保單條款|保单条款/i.test(heads)))) out.add(role);
  // "CERTIFICATE AND SCHEDULE" names both personal kinds when it is the whole title: a reader that calls it a schedule keeps
  // it, as one that calls it a certificate does (TE2 round 124 #1: a private-car "Certificate and Schedule" read as a
  // schedule lost its kind, its Motor cover and its premium). With a receipt, renewal or other kind also in the title it
  // stays a certificate only, so that kind still decides.
  const combined = /\bcertificate\s+and\s+schedule\b(?!\s+of\s+benefits)/i.test(t) && [...out].every((r) => r === "certificate");
  if (combined || /\b(?:policy\s+)?schedule\b(?!\s+of\s+benefits)|\bpolicy\s+(?:information\s+page|contract)\b/i.test(t.replace(/\bcertificate\s+and\s+schedule\b/gi, "certificate"))) out.add("personal_schedule");
  return out;
}
const COVER_CARD_TITLE = /^(?:[\p{Lu}\d][\p{L}\d&'’.-]*\s+){0,4}?(?:medical|dental|health|healthcare|insurance|takaful|outpatient|out-patient|inpatient|in-patient|hospital(?:isation|ization)?|panel|clinic|gp|specialist|optical|vision|maternity|benefits?|membership)\s+(?:panel\s+)?card(?:\s*[-–—:]\s*[^.!?]{0,40})?$/iu;
const SUMMARY_SHEET = /\b(?:insurance\s+)?product\s+information\s+document\b|\bkey\s+(?:facts|information\s+document)\b|\bproduct\s+disclosure\s+(?:sheet|statement)\b/i;
const CERTIFICATE_HEADING = /(?<!\b(?:medical|birth|death|marriage|doctor['’]?s?|discharge|vaccination|completion|tax|share|stock|training|attendance|warranty|ownership|registration)[\s-]+)\bcertificate\b(?!\s+(?:of\s+(?:incapacity|attendance|completion|origin|title|registration)))|\bcertificad[oa]\s+(?:de|do)\s+(?:seguro|cobertura)\b|\bcertificat\s+d['’]assurance\b|\bcertificato\s+(?:di\s+)?assicura\w*|\bversicherungs(?:schein|zertifikat)\b|\bsertifikat\s+(?:asuransi|takaful)\b|(?<![\p{L}])(?:s[iİ]gorta\s+sert[iİ]f[iİ]kas[ıi]|s[iİ]gortas[ıi]\s*[-–—:]\s*sert[iİ]f[iİ]ka|sert[iİ]f[iİ]ka\s+s[iİ]gorta|certyfikat\s+ubezpieczenia|gi[ấa]y\s+ch[ứu]ng\s+nh[ậa]n\s+b[ảa]o\s+hi[ểe]m|πιστοποιητικ[όο]\s+ασφ[άα]λισης|страховой\s+сертификат|сертификат\s+страхования)(?![\p{L}])|(?<![\p{L}])gi[ấa]y\s+ch[ứu]ng\s+nh[ậa]n(?![\p{L}])(?!\s+(?:quy[ềe]n|đăng\s+k[ýy]|t[ốo]t\s+nghi[ệe]p|k[ếe]t\s+h[ôo]n|khai\s+sinh|khai\s+t[ửu]|t[ửu]\s+vong|y\s+t[ếe]|th[ươu]ơng\s+t[íi]ch|s[ứu]c\s+kh[ỏo]e\s+(?:đ[ủu]|kh[áa]m)))/iu;
// Other languages' insurance certificates ("Certificado de Seguro", "Certificat d'assurance", "Versicherungsschein"; TE2
// round 76 #1), never their medical or other certificates.
/** A role the reader chose that the document's own wording cannot carry is not kept. */
/** A form's blank field ("Name of insured person: ________", "Policy number: ..........", "Date of birth: [   ]") prints a
 * label and no value: no one's particulars (TE2 round 55 #2: every blank claim form lost its role). The label and its
 * blank are taken out; a field with a value stays. */
/** A field printed with no value yet ("Policy Number: None", "Policyholder: N/A", "Policy no.: To be assigned") on an illustration,
 * brochure or proposal is as blank as "________": no one's number or particulars (TE2 round 140: a brochure and a benefit
 * illustration printing such fields lost their kind). Only the whole value, ending its line. */
const UNASSIGNED = String.raw`(?:[Nn]one|NONE|N\/?A|n\/a|[Nn]il|NIL|TBA|TBC|[Tt]o\s+be\s+(?:assigned|advised|confirmed|issued)|[Nn]ot\s+(?:yet\s+)?(?:assigned|applicable|issued))`;
export function withoutBlankFields(text: string): string {
  // Only a blank that ends its line or is followed by the next label: "Life Assured ........ Mei Tan" is a dot leader
  // before a value, never a blank. A label starts its line or a column (after a tab or two spaces) and never spans a
  // gap, so "Person Covered: Ines Varga   Nominee: ____" keeps its value (TE2 on PR 1072).
  const label = String.raw`[A-Za-z](?:[A-Za-z'’()/.-]| (?=[^ \t])){0,48}?`;
  const blank = new RegExp(String.raw`(?<=^|\t| {2}|[_.…\]] )` + label + String.raw`:?[ \t]*(?:_{3,}|\.{5,}|…{2,}|\[[ \t]*\]|` + UNASSIGNED + String.raw`(?=[ \t]*$))[_. \t…]*(?=$|` + label + ":)", "gm");
  return String(text ?? "").replace(blank, " ");
}

/** A quotation or a proposal is the paper given before a policy exists, as an illustration is (TE2 round 160: "Quotation" lost
 * its kind and showed as "Document · Linked to your cover"). Its title line, made only of these words ("Your personalised
 * travel insurance quote", "Quote and Summary of Cover"), or its own sentence that it is one and no policy. Never a field
 * ("Quotation no.: Q-12" on a schedule) or a sentence about a quote ("Thank you for your quote"). */
const QUOTE_TITLE = /^(?:(?:your|a|an|the|personal(?:i[sz]ed)?|formal|indicative|new|renewal|business|premium|insurance|assurance|takaful|policy|cover|life|term|whole|health|medical|hospital|dental|accident|travel|motor|car|home|contents|pet|group|critical|illness)\s+){0,6}(?:quotation|quote|(?<=\b(?:insurance|assurance|takaful|policy|premium|cover)\s)proposal)(?:\s+(?:summary|details|schedule|at\s+a\s+glance|(?:and|&)\s+summary(?:\s+of\s+(?:cover|benefits))?))?$/i;
/** The same with whom or what it is for: "Personalised Quote for Mei Tan", "Quotation for Hospital Cash". Every word after
 * "for" starts with a capital, so a sentence ("Quote for your policy is ready") is never one. */
const QUOTE_FOR = /^(.{0,60}?\b(?:quotation|quote|proposal))\s+for:?\s+(?:(?!(?:your|you|the|this|our)\b)[\p{Lu}\p{N}][\p{L}\p{M}\p{N}'\u2019&/-]*\.?\s*){1,6}$/iu;
const isQuoteTitle = (line: string) => {
  const named = QUOTE_FOR.exec(line);
  return QUOTE_TITLE.test(line) || !!named && QUOTE_TITLE.test(named[1]) && line.slice(named[1].length).replace(/^\s+for:?\s+/i, "").split(/\s+/).every((w) => /^[\p{Lu}\p{N}&]/u.test(w));
};
const SAYS_QUOTE = /\bthis\s+(?:document\s+)?is\s+(?:only\s+)?an?\s+(?:insurance\s+|premium\s+)?(?:quotation|quote|proposal)\s*(?:,|and|only[,.]?(?:\s+it\s+is)?|[-\u2013\u2014])\s*(?:is\s+)?not\s+an?\s+(?:insurance\s+)?(?:policy|contract)\b|\bthis\s+(?:quotation|quote|proposal)\s+is\s+not\s+an?\s+(?:insurance\s+)?(?:policy|contract)\b/i;
const NOT_A_QUOTE = ["personal_schedule", "certificate", "endorsement", "premium_receipt", "renewal_statement", "annual_statement", "policy_wording", "claim_form"] as const;

/** A title, or a stamp beside it, saying the paper no longer counts. */
const NOT_IN_FORCE = /\b(?:void(?:ed)?|expired|lapsed|supersed\w*|replaced|withdrawn|terminated|invalid|not\s+valid|no\s+longer)\b/i;
/** Column headings that measure one plan's benefit; any other heading beside another ("Silver   Gold", "Plan A   Plan B",
 * "Employee   Spouse") sets plans or people side by side. */
const MEASURE_COLUMN = /^(?:(?:maximum|annual|overall|total|your|the|max\.?|policy|benefit|basic)\s+)*(?:sums?\s+(?:insured|assured)|limits?|amounts?|benefits?|cover(?:age)?|premiums?|deductibles?|excess|co-?(?:insurance|payment|pay)|payable|currency|maximum|conditions?|remarks?|notes?|basis|frequency|terms?|expiry(?:\s+(?:date|age))?|start\s+date|end\s+date|waiting\s+period|section|code)(?:\s*\([^)]*\)|\s+(?:per|payable|limit|amount|insured|of|each|a|in)\b.*)?$/i;
/** Whether a benefit row carries two figures with no heading that says they are one plan's own measures. */
function plansSideBySide(fullText: string): boolean {
  const rows = fullText.split("\n").map((l) => l.split(/\t+|\s{2,}|\s*\|\s*/).map((c) => c.trim()).filter(Boolean));
  const figure = (c: string) => /\d/.test(c) && /^(?:up\s+to\s+)?(?:[A-Z]{0,3}\s?[$\u20ac\u00a3]|[A-Z]{2,3}\s?)?\d[\d,.]*(?:\s*(?:k|m|million|per\s.*|a\s.*|\/.*))?$/i.test(c) && !/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(c);
  let measures = false;
  for (const cells of rows) {
    if (/^(?:benefits?|cover(?:age)?|section|item|description)\b/i.test(cells[0] ?? "") && !cells.some(figure) && cells.slice(1).filter((c) => !MEASURE_COLUMN.test(c)).length > 1) return true;
    if (cells.length > 2 && !cells.some(figure)) measures = cells.slice(1).every((c) => MEASURE_COLUMN.test(c));
    else if (cells.length > 2 && cells.slice(1).filter(figure).length > 1 && !measures) return true;
  }
  return false;
}
/** The same table under other names, in columns or one under the other: "Basic | Classic | Premier", "Plan 100 ... Plan 200",
 * "Plan | A | B | C", "Class 1" over "Class 2" (Critic, PR 1511). */
const TIER = /\b(?:basic|classic|standard|premier|bronze|silver|gold|platinum|diamond|deluxe|superior|executive|elite|essential|enhanced|prestige|advance[d]?|comprehensive|economy|supreme)\b/gi;
function severalPlans(text: string): boolean {
  if (/^\W*(?:plans?|options?|class(?:es)?|tiers?|categor(?:y|ies)|levels?)\b\W*(?:[ \t|]+(?:[A-Z]|\d{1,4}|I{1,3})\b){2,}\W*$/im.test(text)) return true;
  if (text.split("\n").some((line) => new Set((line.match(TIER) ?? []).map((w) => w.toLowerCase())).size > 1)) return true;
  const named = new Map<string, Set<string>>();
  for (const m of text.matchAll(/\b(plan|option|class|tier|category|level)[ \t]+([A-Z]|\d{1,4}|I{1,3})\b/gi)) named.set(m[1].toLowerCase(), (named.get(m[1].toLowerCase()) ?? new Set()).add(m[2].toLowerCase()));
  return [...named.values()].some((ids) => ids.size > 1);
}
/** A policy an employer or another body holds, by its name or its policyholder. */
const HELD_BY_A_GROUP = /\b(?:group|master)\s+(?:policy|insurance|scheme|plan|cover|term|life|hospital\w*|personal|medical|health|travel|critical|dental|outpatient|benefits?)\b|\b(?:employers?|employees?|sponsor)\b|\bpolicy\s*(?:holder|owner)\b[^\n]*\b(?:ltd|limited|llp|llc|inc|bhd|berhad|plc|corporation|company|association|union|society|school|university)\b/i;
function ownSchedule(pages: Page[], fullText: string, insuredNames: string[]): boolean {
  // The table's own heading ("Benefit | Annual limit | Premium") may stand among the first lines; it is no title.
  const title = titleLinesOf(pages).filter((l) => !/^(?:benefits?|cover(?:age)?|section|item|description)\b.*\b(?:limits?|sums?\s+(?:insured|assured)|amounts?|premiums?)\b/i.test(l));
  if (!title.some((l) => /\b(?:schedule|table)\s+of\s+benefits\b|\bbenefits?\s+(?:schedule|table)\b/i.test(l))) return false;
  if (title.some((l) => SWAP_NEVER.test(l) || SWAP_NEVER_HEADING.test(l) || NOT_IN_FORCE.test(l) || /\b(?:guide|booklet|highlights|brochure|handbook|annual|yearly|employees?|staff|group|master|members?)\b/i.test(l))) return false;
  if (HELD_BY_A_GROUP.test(fullText) || /\b(?:specimen|sample)\b/i.test(fullText) || plansSideBySide(fullText) || severalPlans(fullText) || SAYS_QUOTE.test(fullText) || toldNoCover(fullText)) return false;
  return fullText.split("\n").some((line) => { const label = /\b(?:insured\s+person|life\s+(?:assured|insured)|name\s+of\s+(?:the\s+)?insured|insured(?:\s+(?:child|spouse|life|member|name))?)\b/i.exec(line);
    return !!label && insuredNames.some((name) => looksLikeName(name) && namePrinted(line.slice(label.index), name)); });
}

/** Other titles the same kinds of paper carry. The reader named the kind right and lost it because the title was not one of
 * the few words above: a "Policy Booklet", a "Member Handbook", a "Fact Sheet" were kept as no kind at all, and a "Cover
 * Note" or "Evidence of Cover" lost its cover with the kind. Read on a short title line only, never in a sentence, and only
 * to keep the kind the reader chose. */
const TITLE_NOUN = String.raw`(?:insurance|assurance|takaful|cover(?:age)?|membership|scheme|plan|policy)`;
const OTHER_TITLES: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, RegExp>> = {
  policy_wording: new RegExp(String.raw`\bpolicy\s+(?:document|booklet|book|terms|jacket|contract|rules)\b|\b(?:cover|membership)\s+booklet\b|\b(?:terms|conditions|contract)\s+of\s+${TITLE_NOUN}\b|\bterms\s*(?:&|and)\s*conditions\b|\b(?:general|standard|membership|scheme)\s+(?:terms|rules)\b|\bproduct\s+disclosure\s+statement\b|\bmaster\s+policy\b|^(?:[\p{L}&'\u2019-]+\s+){0,5}(?:insurance|assurance|takaful)\s+policy$`, "iu"),
  benefit_guide: new RegExp(String.raw`\b(?:member|membership|employee|staff|benefits?|insurance|plan|scheme|cover)(?:s|['\u2019]s?|s['\u2019])?\s+(?:handbook|guide|guidebook|booklet)\b|\bguide\s+to\s+(?:your\s+)?(?:[\p{L}-]+\s+){0,3}${TITLE_NOUN}\b|\b(?:enrol?l?ment|open\s+enrol?l?ment)\s+guide\b|\b(?:insurance|cover|benefits)\s+explained\b|\b(?:table|schedule)\s+of\s+cover(?:age)?\b|\b(?:coverage|cover|plan|benefits?)\s+(?:table|comparison)\b`, "iu"),
  product_summary: new RegExp(String.raw`\b(?:product|policy|plan|cover(?:age)?|insurance)\s+(?:summary|overview|highlights?(?:\s+sheet)?)\b|\b(?:summary|outline|overview)\s+of\s+(?:your\s+)?${TITLE_NOUN}\b|\bfact\s*sheet\b|\bkey\s+features\b`, "iu"),
  brochure: /\bflyer\b|\bproduct\s+guide\b/i,
  claim_form: /\bclaims?\s+(?:notification\s+)?form\b|\bnotification\s+of\s+(?:a\s+)?claim\b/i,
  // ("Confirmation of Cover" is the schedule: swapHeadingSays below.)
  certificate: new RegExp(String.raw`\bcover\s+note\b|\b(?:evidence|proof|statement|confirmation(?!\s+of\s+cover)|letter)\s+of\s+(?:[\p{L}-]+\s+){0,2}?(?:insurance|cover(?:age)?|takaful|membership)\b|\b(?:insurance|cover(?:age)?|membership)\s+confirmation\b|\b(?:member|membership)\s+(?:id\s+)?card\b`, "iu"),
  renewal_statement: /\brenewal\s+(?:reminder|offer|letter|terms|details|information|summary)\b|\b(?:policy|insurance|cover|membership|your)\s+renewal$|\brenewal\s+of\s+(?:your\s+)?(?:[\p{L}-]+\s+){0,2}(?:policy|insurance|cover|membership|plan)\b|\btime\s+to\s+renew\b/iu,
  premium_receipt: /\bpayment\s+(?:confirmation|received|acknowledge?ment)\b|\b(?:confirmation|acknowledge?ment|proof)\s+of\s+(?:(?:your|premium|contribution)\s+)?payment\b/i,
  annual_statement: /\b(?:policy\s+)?anniversary\s+statement\b|\bpolicy\s+value\s+statement\b|\b(?:(?:annual|yearly|reversionary)\s+)?bonus\s+(?:statement|notice)\b|\b(?:annual|yearly)\s+policy\s+(?:review|summary|update)\b/i,
  endorsement: /\bpolicy\s+(?:alteration|variation|change|update)s?\b|\b(?:notice|confirmation|notification)\s+of\s+(?:(?:your|policy)\s+)?(?:change|alteration|variation)s?\b|\bchanges?\s+to\s+your\s+(?:[\p{L}-]+\s+){0,2}(?:policy|insurance|cover|plan)\b|\bpolicy\s+addendum\b|^addendum$/iu,
};
/** The same two papers headed by a sentence, as emails and letters are: "Thank you for your payment", "Your car insurance is due
 * for renewal". The whole line, so "Thank you for your payment request" or "Your renewal is ready to view if ..." is not one. */
const SAID_TITLES: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, RegExp>> = {
  premium_receipt: /^\W*(?:thank\s+you\s+for\s+(?:your|the)\s+(?:recent\s+)?(?:(?:premium|insurance|policy)\s+)?payment|(?:your\s+)?(?:premium\s+)?payment\s+(?:is\s+|was\s+)?(?:successful|complete[d]?))[\s.!]*$/i,
  renewal_statement: /^\W*your\s+(?:[\p{L}-]+\s+){0,3}(?:renewal\s+is\s+(?:ready|due|coming\s+up|approaching)|(?:policy|insurance|cover|plan|membership)\s+(?:is\s+)?(?:ready|due)\s+(?:for\s+renewal|to\s+(?:be\s+)?renew(?:ed)?)|(?:policy|insurance|cover|plan|membership)\s+(?:renews|will\s+renew)\s+(?:soon|automatically))[\s.!]*$/iu,
};
/** Titles of a payment or change paper that is none in force: not taken yet, turned down, given back, or a claim's money. */
const NOT_THAT_PAPER = /\b(?:claims?|payouts?|refund\w*|revers(?:al|ed)|fail\w*|unsuccessful|reject\w*|declin\w*|cancel\w*|non[-\s]?renewal|not|loans?|withdrawals?|hospital\s+bill|medical\s+bill|quotations?|quote|requests?|forms?|applications?|proposed|proposals?|pending|samples?|specimens?|guide|how\s+to)\b/i;
/** What the paper itself says undoes the kind its title gives: money going to the person, a payment that failed or has not come,
 * a renewal refused, a change of the insurer's own address or notices, or one not made yet. A sentence with a condition or a
 * "no" ("Premiums are not refunded if you cancel") undoes nothing. */
const UNDOES: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, RegExp>> = {
  premium_receipt: /\bwe(?:\s+have|['\u2019]ve)?\s+(?:now\s+)?(?:paid|transferred|credited|refunded|returned|sent\s+you)\b(?!\s+(?:a|the|your)\s+receipt)|\b(?:paid|credited|transferred|refunded)\s+(?:in)?to\s+(?:you\b|your\s+(?:[\p{L}-]+\s+){0,2}account)|\b(?:refund|payout|maturity|surrender|survival|claim|(?:cash|death)\s+benefit)\b[^.]*\b(?:paid|credited|amount)\b|\bclaim\s+(?:no\.?|number|ref(?:erence)?)(?![a-z])|\b(?:payment|premium|cheque|giro\s+deduction|transaction)\s+(?:(?:was|is|has|has\s+been)\s+)?(?:not\s+(?:been\s+)?(?:successful|received|made|completed|gone\s+through)|unsuccessful|failed|declined|rejected|returned|reversed|dishonou?red)\b|\b(?:payment|premium|cheque|transaction)\b.*\b(?:was|is|has\s+been|were)\s+(?:unsuccessful|declined|rejected|returned|reversed|dishonou?red|bounced)\b|\bclaims?\s+(?:payment|settlement|amount)\b.*\d|\b(?:(?:did|have|has)\s+not|(?:did|have|has)n['\u2019]t)\s+(?:yet\s+)?receive[d]?\s+(?:this|your|the|any)\s+(?:[\p{L}-]+\s+){0,2}?(?:payment|premium)\b|\b(?:still\s+)?(?:waiting|awaiting)\s+(?:for\s+)?your\s+(?:payment|premium)\b|\b(?:loan(?:\s+repayment)?|deposit)\s+(?:was\s+)?(?:received|paid|repaid)\b/iu,
  renewal_statement: /\b(?:unable|cannot|can\s?not|can['\u2019]t|will\s+not|won['\u2019]t|not\s+able|decided\s+not)\b[^.]*\brenew(?:ed|al)?\b/i,
  endorsement: /\bour\s+(?:[\p{L}-]+\s+){0,3}(?:address|office|telephone|phone|hotline|website|privacy|bank|name|opening\s+hours)\b|\b(?:could\s+not|cannot|can\s?not|unable\s+to|did\s+not|have\s+not|has\s+not|not\s+able\s+to)\s+(?:yet\s+)?(?:been\s+)?(?:ma[dk]e|appl(?:y|ied)|process(?:ed)?|change[d]?|accept(?:ed)?|agree[d]?|update[d]?)\b|\b(?:request|change|alteration)\s+is\s+(?:being\s+processed|under\s+review|pending)\b/iu,
};
const undoneByText = (role: NonNullable<PolicyExtraction["documentRole"]>, text: string) => text.replace(/(?<![ \t])[ \t]*\n(?=[ \t]*[a-z])/g, " ").split(/(?<=[.!?])\s+|\n/)
  .some((line) => UNDOES[role]?.test(line) && !/\b(?:if|when|whenever|where|unless|until|once|should|before|after|any|please|call)\b/i.test(line) && !(role === "premium_receipt" && /\b(?:not|no)\s+(?:be\s+)?refund/i.test(line)));
/** A receipt prints the premium itself: a row with its figure ("Premium: S$210.00", "Premium paid    S$210.00") or a sentence
 * saying it was paid or received. Never one still to come, asked for again or left out (Test engineer: "Your premium of
 * S$210.00 will be taken on 01/02/2027", "Premiums are not included"). */
const PREMIUM_WORD = String.raw`(?:premiums?|contributions?|subscriptions?)`;
const PREMIUM_ROW = new RegExp(String.raw`^\W*(?:[\p{L}-]+\s+){0,3}?${PREMIUM_WORD}\b[^.\d]{0,40}\d`, "iu");
const PREMIUM_PAID = new RegExp(String.raw`\b${PREMIUM_WORD}\b.*\b(?:paid|received|deducted|debited|charged|collected)\b|\b(?:paid|received|receipt\s+of|deducted|debited|charged|collected|thank\s+you\s+for)\b.*\b${PREMIUM_WORD}\b`, "iu");
const saysPremiumPaid = (text: string) => text.replace(/(?<![ \t])[ \t]*\n(?=[ \t]*[a-z])/g, " ").split(/(?<=[.!?])\s+|\n/)
  .some((line) => /\d/.test(line) && (PREMIUM_ROW.test(line) || PREMIUM_PAID.test(line)) && !/\b(?:will|due|overdue|outstanding|unpaid|please|not|no|next|new|if|when|refund\w*|return\w*)\b/i.test(line));
const TITLE_KEEPS = new Set(["premium_receipt", "renewal_statement", "annual_statement", "endorsement"]);
/** A title that says the cover has ended, was refused or is only listed or enclosed: on any title line with no figure. */
const COVER_NOT_GIVEN = /\b(?:expired|void(?:ed)?|lapsed?|den(?:ial|ied)|refus(?:al|ed)|reject(?:ion|ed)|terminat(?:ion|ed)|withdraw(?:n|al)|revoked|suspen(?:sion|ded)|end\s+of\s+cover|no\s+cover|enclos(?:ed|ures?)|attach(?:ed|ments?)|reports?|agreement)\b|^see\s/i;
/** A letter under a plain title ("Letter of Cover") that tells the person they have no cover, or none any more: "We are unable
 * to offer you cover.", "Your cover ended on 30/11/2026.", "Your cover will start once we receive your premium." (Test
 * engineer, PR 1511). A whole sentence about this person; one with a condition is a general term ("Your cover ends if you
 * stop paying", "We will tell you when your cover has ended"). */
const TOLD_NO_COVER = [
  // Cover, and all of it: never "We cannot give you advice" or "We cannot cover you for dental care".
  /\b(?:unable|cannot|can\s?not|can['\u2019]t|not\s+able|regret|sorry)\b.*\b(?:(?:offer|provide|give)\s+(?:to\s+)?you\s+(?:with\s+)?(?:any\s+|this\s+|the\s+)?(?:[\p{L}-]+\s+)?(?:cover(?:age)?|insurance|(?:a\s+)?policy)|(?:insure|cover)\s+you|offer\s+(?:any\s+)?(?:cover(?:age)?|insurance)\s+to\s+you)\b(?!\s+(?:for|against|outside|in|while|during|on|abroad|over)\b)/iu,
  /\b(?:declined|rejected|refused|turned\s+down)\s+your\s+(?:application|proposal|request)\b|\byour\s+(?:application|proposal)\b.*\b(?:declined|rejected|refused|unsuccessful|not\s+(?:been\s+)?accepted)\b/i,
  // Never the one before it ("Your previous policy expired on 30/11/2026", "Replaces the policy expired on ...").
  /(?<!\b(?:replac\w*|supersed\w*|renew\w*|than|of|from)\s)\b(?:your|this|the)\s+(?!(?:[\p{L}-]+\s+)?(?:previous|prior|old|earlier|last|former|expiring|other|existing)\s)(?:(?!replac|supersed|renew)[\p{L}-]+\s+){0,2}?(?:cover(?:age)?|policy|insurance|membership)\s+(?:(?:(?:number|no\.?)\s*)?(?=[\w/-]*\d)[\w/-]+\s+)?(?:has\s+(?:now\s+)?|had\s+)?(?:(?:was|been|is\s+now)\s+)?(?:ended|lapsed|expired|ceased|cancelled|canceled|terminated)\b/iu,
  /\byour\s+(?:cover(?:age)?|policy|insurance)\s+(?:(?=[\w/-]*\d)[\w/-]+\s+)?is\s+(?:cancell?ed|terminated)(?=\s*(?:[.!]|$)|\s+(?:from|on|with\s+effect)\b)/i,
  /\b(?:is|are|was|were)\s+(?:no\s+longer|not\s+(?:currently|yet))\s+(?:covered|insured)\b(?!\s+(?:for|against|under\s+(?:your|the)\s+(?:previous|old|former))\b)/i,
  // The whole sentence, so "You are not covered while racing" and "for the first 30 days" stay terms.
  /^\W*you\s+(?:are|were)\s+not\s+(?:covered|insured)(?:\s+(?:under|by)\s+(?:this|the|your|our)\s+(?:[\p{L}-]+\s+){0,2}?(?:policy|plan|cover|insurance|scheme))?\W*$/iu,
  /^\W*(?:your\s+)?(?:cover(?:age)?|insurance)\s+(?:was|has\s+been|is)\s+(?:refused|declined|rejected)\W*$/i,
  /^\W*(?:your\s+)?(?:cover(?:age)?|insurance|policy)\s+has\s+not\s+(?:yet\s+)?(?:started|begun|commenced)(?:\s+yet)?\W*$/i,
];
/** Waiting for the household's money or the insurer's yes: never for a trip ("when you leave Singapore") or a waiting period. */
const WAITS_FOR = /(?:\byour\s+|^\W*)(?:[\p{L}-]+\s+){0,2}?(?:cover(?:age)?|policy|insurance)\s+will\s+(?:only\s+)?(?:start|begin|commence)\s+(?:only\s+)?(?:once|when|after|on\s+receipt|upon)\b[^.]*\b(?:premiums?|pay(?:ment|s)?|paid|receiv\w*|receipt|approv\w*|accept\w*|underwrit\w*|sign(?:ed)?|application|proposal)\b/iu;
const CONDITIONAL = /\b(?:if|when|whenever|where|unless|until|once|should|(?<!\d[ \t]*)may(?![ \t]*\d)|might|would|will|shall|can\s+be|before|after|any|claims?)\b/i;
const toldNoCover = (text: string) => text.replace(/(?<![ \t])[ \t]*\n(?=[ \t]*[a-z])/g, " ").split(/(?<=[.!?])\s+|\n/)
  .some((line) => WAITS_FOR.test(line) || (!CONDITIONAL.test(line) && TOLD_NO_COVER.some((said) => said.test(line))));
/** The title line itself is about something beside the cover ("Proof of Insurance Required", "Statement of Insurance Premiums"). */
const ABOUT_COVER = /\b(?:required|proposed|pending|offers?|options?|exclusions?|premiums?|account|needs?|previous|former|conditional|reminder)\b/i;
/** The short lines among the first six that can be the paper's title: a name, not a sentence and not a field with a value. */
const titleLinesOf = (pages: Page[]) => linesWithoutContents(pages).slice(0, 6).map((l) => l.trim())
  .filter((l) => l && l.split(/\s+/).length <= 9 && !SENTENCE_WORDS.test(l) && !/[.;!?]$|:\s*\S/.test(l));

/** "Documents enclosed" among the first lines: the titles under it are other papers'. */
const listsEnclosures = (pages: Page[]) => linesWithoutContents(pages).slice(0, 6).some((l) => /^\W*(?:documents?|papers|items)\s+(?:enclosed|attached)\W*$/i.test(l));
/** A paper about cover that is not in force, by its title: "Sample Cover Note", "Draft Policy Schedule", "Cover Note Quotation",
 * "Application for Cover Note", or a stamp alone on its line ("SPECIMEN"). Read as a schedule, such a paper confirmed cover
 * nobody has (TE2 on PR 1511). A schedule or certificate named by another title line is still that ("Policy Schedule" over
 * "Application for Insurance", a policy pack). */
const PAPER_NOUN = String.raw`(?:policy\s+schedule|schedule|certificate|cover\s+note|(?:insurance\s+)?policy|confirmation\s+of\s+cover(?:age)?|evidence\s+of\s+cover(?:age)?)`;
/** "Cancelled" in small letters alone on a line is a table's heading or value ("Trip delay | Cancelled"), not a stamp. */
const STAMP = { test: (line: string) => /^\W*(?:specimen|sample|draft)(?:\s+(?:only|copy))?\W*$/i.test(line) || /^\W*(?:VOID|CANCELL?ED)(?:\s+COPY)?\W*$/.test(line) };
const NO_COVER_TITLE = new RegExp(String.raw`^\W*(?:sample|specimen|draft|cancelled|canceled|void|proposed)\s+(?:[\p{L}-]+\s+){0,2}?${PAPER_NOUN}\b|\b${PAPER_NOUN}\s*[-\u2013\u2014/(]?\s*(?:quotation|quote|application|request|proposal|specimen|sample|draft|cancelled|canceled)(?:\s+form)?\W*$|^\W*(?:application|request|proposal|quotation|quote)\s+for\s+(?:an?\s+|your\s+)?(?:[\p{L}-]+\s+){0,2}?${PAPER_NOUN}\b`, "iu");
const ISSUED_TITLE = /^(?!.*\b(?:quot\w*|proposed|proposal|sample|specimen|draft)\b).*\b(?:policy\s+schedule|schedule\s+of\s+insurance|certificate\s+of\s+(?:[a-z-]+\s+){0,2}?(?:insurance|cover(?:age)?|assurance)|insurance\s+certificate|cover\s+note|confirmation\s+of\s+cover(?:age)?)\b/i;
/** An issued paper under a shorter title ("Schedule", "Certificate", "Your Insurance Policy", "Policy Document"), on a page that
 * prints a policy number: a quotation in front of it doesn't undo it (Critic). Never "About your policy" or a wording. */
const SHORT_ISSUED_TITLE = /^\W*(?:(?:your|the|insurance|assurance|takaful|policy|cover|life|term|whole|health|medical|hospital|dental|accident|travel|motor|car|home|personal|group|critical|illness)\s+){0,5}(?:schedule|certificate|policy|policy\s+document)\W*$/i;
const POLICY_NUMBERED = /\b(?:policy|certificate)\s*(?:no\b\.?|number|#)\s*:?\s*\S*\d/i;
const issuedPage = (p: Page) => titleLinesOf([p]).some((l) => (ISSUED_TITLE.test(l) || (SHORT_ISSUED_TITLE.test(l) && POLICY_NUMBERED.test(p.text))) && !NO_COVER_TITLE.test(l));
function notInForceTitle(pages: Page[]): boolean {
  const title = titleLinesOf(pages);
  if (title.some((l) => STAMP.test(l))) return true;
  // The application a policy was issued on is often its first page: the schedule after it still counts. Never behind a sample,
  // a draft, a quotation or a cancelled paper.
  if (title.some((l) => NO_COVER_TITLE.test(l) && /\b(?:application|request|proposal)\b/i.test(l) && !/\b(?:sample|specimen|draft|cancell?ed|void|proposed|quot\w*)\b/i.test(l))
    && pages.slice(1).some((p) => { const own = titleLinesOf([p]); return own.some((l) => ISSUED_TITLE.test(l) && !NO_COVER_TITLE.test(l)) && !own.some((l) => STAMP.test(l)); })) return false;
  // "Insurance Quotation", "Insurance Proposal": the paper given before a policy exists, unless an issued one is in the pack.
  if (title.some(isQuoteTitle) && !pages.some((p) => issuedPage(p) && !titleLinesOf([p]).some((l) => isQuoteTitle(l) || STAMP.test(l)))) return true;
  return title.some((l) => NO_COVER_TITLE.test(l)) && !title.some((l) => !NO_COVER_TITLE.test(l) && new RegExp(String.raw`\b${PAPER_NOUN}\b`, "i").test(l));
}

export function plausibleRole(role: PolicyExtraction["documentRole"], rawText: string, pages?: Page[], productNames: (string | null | undefined)[] = [], insuredNames: string[] = []): PolicyExtraction["documentRole"] {
  if (!role) return role;
  // Particulars and numbers are judged without a form's blank fields; the kind of document by its own words, as printed.
  const fullText = withoutBlankFields(rawText);
  if (PAYMENT_ROLES.has(role) && !PAYMENT_WORDS.test(fullText) && !(role === "renewal_statement" && /\b(?:new|renewal)\s+price\b/i.test(fullText))) return null;
  // UK health plans and group schemes number a person's cover by membership: "Membership no.", "Member number" (TE2 round
  // 58 #1: a membership certificate lost its kind, its cover and its premium). Only with its number printed after it: a
  // guide or wording asks you to "quote your membership number" (Critic, PR 1085).
  const numbered = /\b(?:policy|certificate|rider)\s+(?:no\.?|number)(?![a-z])/i.test(fullText) || MEMBER_NUMBER_PRINTED.test(fullText) || NUMBER_LABEL_OTHER.test(fullText);
  const particulars = personalWords(fullText) && numbered;
  // A group certificate may print only its scheme or plan number beside the member (TE2 round 58 #1, "Scheme no."): enough
  // to keep a personal kind, with the same particulars still needed.
  const coverNumbered = numbered || NUMBER_SHORT_LABEL.test(fullText) || numberedAlone(fullText) || SCHEME_NUMBER_PRINTED.test(fullText);
  const coverParticulars = personalWords(fullText) && coverNumbered;
  const docPages = pages ?? [{ pageNumber: 1, text: fullText }];
  if (PERSONAL_ROLES.has(role) && !coverParticulars && !(coverNumbered && (labelledInsured(fullText, insuredNames) || takafulNamed(fullText, insuredNames, false)
    || (role !== "endorsement" && namedAlone(fullText, insuredNames, docPages))))) return null;
  // Generic wording never prints one person's particulars and policy number.
  if (REFERENCE_ROLE_SET.has(role) && (particulars || (numbered && takafulNamed(fullText, insuredNames, true)))) return null;
  // Round 13: a specific kind of document is one whose wording names it -- in its title when its
  // title names a kind at all; and the generic personal schedule is not a document whose title
  // names it as a payment notice, a guide or wording.
  if (PERSONAL_ROLES.has(role) && notInForceTitle(docPages)) return null;
  const titled = titleRoles(docPages, productNames);
  // A benefits summary that prints one person's particulars and a policy number ("Flexible Benefits Summary 2026" over
  // "Employee: <name>", "Policy No. FB-2026-0042", "Personal Accident: S$100,000") is that person's own statement of
  // cover, not a guide: such a guide is never kept with those particulars (above), so the title's guide reading gives way
  // and a personal reading stands (TE2 round 121 #1, as r85 #1: the person's accident cover was lost with the role).
  // Only the benefits-summary kind; a receipt, renewal, endorsement, product summary, brochure or wording title still decides.
  // Only a summary ("Flexible Benefits Summary", "Summary of Benefits"): a guide, booklet, highlights or table titled so with
  // a person's particulars stays refused (TE2 round 85 #1 pins "Employee Benefits Guide"), and so do a yearly summary (a
  // statement) and a group or master policy's summary, whose plan amounts are no one member's (Critic on PR 1302).
  const summaryTitle = (() => { const head = linesWithoutContents(docPages).slice(0, 6).join("\n");
    return /\bbenefits?\s+summar(?:y|ies)\b|\bsummary\s+of\s+benefits\b/i.test(head) && !/\b(?:guide|booklet|highlights|brochure|handbook|table|schedule\s+of\s+benefits|annual|yearly|group\s+policy|master\s+policy)\b/i.test(head); })();
  const personSummary = PERSONAL_ROLES.has(role) && titled.has("benefit_guide") && summaryTitle
    && (particulars || (coverNumbered && (labelledInsured(fullText, insuredNames) || takafulNamed(fullText, insuredNames, false))));
  if (personSummary) titled.delete("benefit_guide");
  // An individual policy's "Schedule of Benefits" is its schedule when it names its insured person beside the label ("Insured
  // person: Ada Lim"), who the reader also found. Not a group or master policy's, nor one that sets several plans side by
  // side: those amounts are no one person's.
  if (role === "personal_schedule" && titled.has("benefit_guide") && particulars && ownSchedule(docPages, fullText, insuredNames)) titled.delete("benefit_guide");
  if (role === "personal_schedule") {
    if ([...titled].some((r) => r === "premium_receipt" || r === "renewal_statement" || r === "certificate" || r === "endorsement" || REFERENCE_ROLE_SET.has(r)) && !titled.has("personal_schedule")) return null;
    return role;
  }
  // A personal document whose heading calls it a certificate ("Skyward Annual Multi-Trip Certificate", "Travel Certificate",
  // "Policy Certificate") and prints a person's particulars and a policy number is a certificate, even when the word is
  // part of its product name (TE2 round 39 #2: its premium and its kind were lost with the role). Never a medical, birth,
  // death or other certificate that is not insurance.
  // Never when the heading also names a receipt, a renewal notice or a statement, or the title another kind: those are
  // payment evidence, and kept as a certificate their premium would be counted a second time (Critic, PR 981).
  if (role === "certificate") {
    const heading = linesWithoutContents(docPages).slice(0, 6).join("\n");
    const otherKind = [...titled].some((r) => r !== "certificate" && r !== "personal_schedule")
      || (["premium_receipt", "renewal_statement", "annual_statement"] as const).some((r) => ROLE_WORDS[r]!.test(heading));
    if (!otherKind && CERTIFICATE_HEADING.test(heading)) return role;
    // That person's benefits summary is their certificate of cover when no other kind is named (TE2 round 121 #1).
    if (!otherKind && personSummary) return role;
    // An employer's or insurer's benefit card ("Group Dental Card", "Medical Card", "Outpatient Panel Card") is the member's
    // certificate of cover (TE2 round 116 #1: a dental card lost its kind and its Dental tile). Only a short title line that
    // is the card's name, never a sentence about a card ("Your medical card is enclosed"), and only to keep a certificate
    // reading: a schedule never loses its kind to it (Critic, PR 1294).
    if (!otherKind && heading.split("\n").some((l) => COVER_CARD_TITLE.test(l.trim()) || MEMBER_CARD_TITLE.test(l.trim()))) return role;
    if (!titled.size && healthCard(fullText) && !notYet(fullText) && !SAYS_QUOTE.test(fullText) && !toldNoCover(fullText) && !/\b(?:specimen|sample)\b/i.test(fullText) && !heading.split("\n").some((l) => OTHER_PAPER.test(l) || SWAP_NEVER.test(l))) return role;
  }
  const words = ROLE_WORDS[role];
  if (!words) return role;
  // The standard summary sheets of other markets keep a summary the reader chose: the EU "Insurance Product Information
  // Document", UK "Key Facts", Malaysia's "Product Disclosure Sheet", a "Key Information Document" (TE2 round 55 #2). Only
  // here, never as a title kind: a personal schedule that opens with a "Key Facts" box stays a schedule (Critic, PR 1072).
  // Australia's "Product Disclosure Statement" too (TE2 round 65).
  if (role === "product_summary" && SUMMARY_SHEET.test(fullText) && !particulars && !titled.has("personal_schedule") && !titled.has("certificate")) return role;
  // Only to keep a reading of one, and only when the title names no other kind: a schedule is never made a quotation by it.
  if (role === "policy_illustration" && !NOT_A_QUOTE.some((kind) => titled.has(kind))
    && (linesWithoutContents(docPages).slice(0, 6).some((line) => isQuoteTitle(line.trim())) || SAYS_QUOTE.test(fullText))) return role;
  // "Policy Contract" may head a schedule or a wording; without one person's particulars (above) it is the wording.
  const otherKinds = [...titled].filter((r) => r !== role && !(r === "personal_schedule" && role === "policy_wording" && !/\bschedule\b/i.test(titleLinesOf(docPages).join("\n"))));
  // A personal kind never from a quotation, a request, a sample or a cancelled paper (the title's words; a cover note may well
  // say how to claim or cancel further down).
  if (!otherKinds.length && TITLE_KEEPS.has(role)) {
    // A payment, renewal, statement or change paper: its own title, about a premium or a policy's number, and nothing in the
    // title that says it is not that ("Claim Payment Confirmation", "Payment Received: Refund", "Policy Change Request").
    const title = titleLinesOf(docPages);
    // A gym, a motor club and a library head theirs the same way, and number their members too.
    const said = INSURANCE_SAID.test(fullText) && linesWithoutContents(docPages).slice(0, 4).some((l) => SAID_TITLES[role]?.test(l));
    if ((said || title.some((l) => OTHER_TITLES[role]!.test(l))) && !title.some((l) => NOT_THAT_PAPER.test(l) || (!/\d{2}/.test(l) && COVER_NOT_GIVEN.test(l))) && coverNumbered && !listsEnclosures(docPages) && !SAYS_QUOTE.test(fullText) && !/\b(?:specimen|sample)\b/i.test(fullText)
      && !undoneByText(role, fullText) && (role !== "endorsement" || !toldNoCover(fullText))
      && (role !== "premium_receipt" || saysPremiumPaid(fullText))) return role;
  } else if (!otherKinds.length && titleLinesOf(docPages).some((l) => OTHER_TITLES[role]?.test(l) && !(PERSONAL_ROLES.has(role) && ABOUT_COVER.test(l)))
    && !(PERSONAL_ROLES.has(role) && (titleLinesOf(docPages).some((l) => SWAP_NEVER.test(l) || SWAP_NEVER_HEADING.test(l) || NOT_IN_FORCE.test(l) || (!/\d{2}/.test(l) && COVER_NOT_GIVEN.test(l))) || listsEnclosures(docPages) || SAYS_QUOTE.test(fullText) || toldNoCover(fullText) || /\b(?:specimen|sample)\b/i.test(fullText)))) return role;
  if (titled.size) return titled.has(role) ? role : null;
  let text = fullText;
  for (const name of productNames) if (name && name.trim().length >= 4) text = text.split(new RegExp(name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")).join(" ");
  return words.test(text) ? role : null;
}

/** A number of the paper's own under any other label ("Policy: HB-20931", "Cert No: 88123", "Policy" over "HB-20931"): the card
 * must not say none was found. */
const NUMBERED_SOMEHOW = /\b(?:policy|cert(?:ificate)?|cover\s+note|member(?:ship)?|contract|plan|scheme|ref(?:erence)?)\b\.? ?(?:(?:id|no|number|ref(?:erence)?|code)\b\.? ?)?[:#]?\s?(?=[A-Z\d/-]{0,30}\d{4})[A-Z\d][A-Z\d/-]{4,40}(?![\w/])/i;
/** Papers that give no cover yet or any more, or are no insurer's certificate, whatever the reader called them. */
const NO_COVER_PAPER = /\b(?:offers?|estimate[ds]?|indicative|illustrat\w*|pro[- ]?forma|recommend\w*|analysis|warranty|vaccinat\w*|birth|marriage|employment|tax|bills?|welcome|conditional|declined?)\b/i;
const NOT_LIVE = /\b(?:policy\s+)?status\s*:?\s*(?:cancell?ed|lapsed|terminated|expired|surrendered|matured|pending|proposed|not\s+(?:active|in\s+force))\b|\bfor\s+illustration\b|\brecommended\s+(?:for|to)\s+you\b|\b(?:pleased|happy)\s+to\s+offer\b|\bcover\s+(?:will\s+)?(?:starts?|begins?)\s+(?:only\s+)?(?:when|once|after)\s+(?:you|we)\b|\bwe\s+(?:decline|have\s+declined)\b/i;

/** The reader took the paper for one person's schedule or certificate, and only its missing policy number kept it from being
 * that: with a number printed, the same page would be kept. A certificate photographed with its top cut off is one, and was
 * shown as "Ready" with no word about it (Test engineer). Never a quotation, a sample or a paper that says there is no cover. */
export function onlyNumberMissing(role: PolicyExtraction["documentRole"], text: string, pages: Page[], insuredNames: string[]): boolean {
  if (!role || !PERSONAL_ROLES.has(role) || role === "endorsement" || !insuredNames.length) return false;
  const close = text.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n");
  if (SAYS_QUOTE.test(text) || toldNoCover(text) || /\b(?:specimen|sample)\b/i.test(text) || NOT_LIVE.test(close) || NUMBERED_SOMEHOW.test(close)) return false;
  if (titleLinesOf(pages).some((l) => NO_COVER_PAPER.test(l))) return false;
  if (titleLinesOf(pages).some((l) => /\b(?:applications?|proposals?|requests?|enrol\w*|quot\w*|claims?|forms?|receipts?|invoices?|welcome|examples?)\b/i.test(l)) || /^\s*dear\b/im.test(text)) return false;
  const kept = (extra: string) => (["certificate", "personal_schedule"] as const).some((r) => plausibleRole(r, text + extra, pages, [], insuredNames) === r);
  return !kept("") && kept("\nPolicy number: A1234567");
}

// ---------------------------------------------------------------------------
// The extraction as a whole
// ---------------------------------------------------------------------------
const STATUS_CLAIM = /\b(?:in\s+force|lapsed|terminated|approved|guaranteed|pre-?approved|covered\s+for\s+everything|renewed\s+to)\b/i;
/** A free-text line the reader wrote (a note, an exclusion summary): kept only
 * when it is not an instruction and every figure, date and status in it is
 * printed in the document. */
export function readerTextSupported(fullText: string, text: string) {
  const value = String(text ?? "").trim();
  if (!value || looksLikeInjectedInstruction(value)) return false;
  for (const m of value.matchAll(/(?:S\$|SGD\s?|US\$|\$)\s?(\d[\d,]*(?:\.\d+)?)/g)) if (!moneyPrinted(fullText, Number(m[1].replace(/,/g, "")))) return false;
  for (const iso of printedDates(value)) if (!printedDates(fullText).includes(iso)) return false;
  for (const m of value.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)) if (!new RegExp("(?<![\\d.])" + m[1].replace(".", "\\.") + "\\s*%").test(fullText)) return false;
  const status = value.match(STATUS_CLAIM)?.[0];
  if (status && !norm(fullText).includes(norm(status))) return false;
  return true;
}

export type FactCheckResult = { extraction: PolicyExtraction; dropped: string[] };

/** Re-finds every fact of a policy extraction in the document's pages.
 * `roleFromReader`: the role was the reader's choice (no wording rule decided it), so it must be plausible. */
/** `householdCurrency`: the pages whose bare figures may be read in the household's own currency
 * (lib/documents/household-currency householdCurrencyPages, decided on the whole document). */
/** Whether the document's own heading (its first six lines) names the other personal kind outright, for the swap above
 * (TE2 round 85 #1): "Benefit Statement" (not annual, sample or specimen), "Confirmation of Cover" or "Enrolment
 * Confirmation" for a schedule; "Certificate of Insurance" or "Certificate of Cover" for a certificate. Never a quotation,
 * proposal, application, declined, cancelled, claim, decision, sample, specimen, draft, illustration or statement of
 * account anywhere in the text: a paper that is not cover in force keeps no personal kind (Critic, PR 1215). Pure. */
const SWAP_NEVER = /\b(?:quotations?|quote|proposals?|applications?|declin\w*|cancel\w*|claims?|decisions?|samples?|specimens?|drafts?|illustrations?|statements?\s+of\s+account)\b/i;
/** A heading naming a retirement, pension or provident-fund statement: not an insurance schedule (Critic LOW, PR 1215).
 * Nor a request, form, checklist, template, terms, endorsement, replacement, reissue or fee paper, or a "how to" guide,
 * that names a certificate (Critic LOW, PR 1291).
 * Read on the title line only, so a group life page that mentions a retirement age still swaps (Critic LOW, PR 1227). */
const SWAP_NEVER_HEADING = /\b(?:retirement|pensions?|provident|requests?|forms?|checklists?|templates?|terms|endorsements?|replacements?|reissue[ds]?|fees?|how\s+to)\b/i;
const SWAP_SENTENCE = String.raw`\b(?:is|are|was|were|has|have|will|enclosed|attached|please|we|you|here)\b`;
const SENTENCE_WORDS = new RegExp(SWAP_SENTENCE, "i");
const SWAP_HEADING: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, RegExp>> = {
  personal_schedule: /\b(?:benefits?\s+statement|confirmation\s+of\s+cover(?:age)?|enrol?ment\s+confirmation)\b/i,
  // "Certificate of Insurance", "Certificate of Travel Insurance", "Travel Insurance Certificate" (TE2 round 112 #1).
  certificate: /\bcertificate\s+of\s+(?:[a-z-]+\s+){0,2}?(?:insurance|cover(?:age)?|assurance)\b|\b(?:insurance|assurance)\s+certificate\b/i,
};
/** "Annual" vetoes a heading only where it names a yearly statement: an annual benefit statement is no schedule of cover
 * in force, but "Certificate of Insurance - Annual Travel" is an annual multi-trip policy's certificate (TE2 round 112 #1). */
const SWAP_ANNUAL: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, RegExp>> = {
  personal_schedule: /\bannual\b/i,
  certificate: /\bannual\s+(?:benefits?\s+)?(?:statements?|summary|summaries|reports?|reviews?)\b/i,
};
export function swapHeadingSays(pages: { text: string }[], to: NonNullable<PolicyExtraction["documentRole"]>): boolean {
  const want = SWAP_HEADING[to];
  if (!want || pages.some((p) => SWAP_NEVER.test(p.text))) return false;
  const heading = (pages[0]?.text ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 6);
  // A title line, not a sentence about the document: "Your Confirmation of Cover is enclosed" under "Welcome Letter" is a
  // letter (Critic LOW, PR 1215).
  return heading.some((l) => want.test(l) && !(SWAP_ANNUAL[to]?.test(l) ?? false) && !SWAP_NEVER_HEADING.test(l) && l.split(/\s+/).length <= 12 && !SENTENCE_WORDS.test(l));
}

export function factCheckExtraction(raw: PolicyExtraction, pages: Page[], opts: { roleFromReader?: boolean; documentTitle?: string | null; householdCurrency?: Map<number, HouseholdPageCurrency> } = {}): FactCheckResult {
  const fullText = pages.map((p) => p.text).join("\n");
  const pageText = new Map(pages.map((p) => [p.pageNumber, p.text]));
  const pageCurrency = new Map(pages.flatMap((p) => p.imageCurrency ? [[p.pageNumber, p.imageCurrency] as const] : []));
  const dropped: string[] = [];
  const drop = (what: string) => { dropped.push(what); return null; };
  const printedOr = (value: string | null, what: string) => (value && !namePrinted(fullText, value) ? drop(what + " that is not printed in this document") : value);

  // A name the reader got wrong (or could not give) is replaced only by the one the document prints as its own title or letterhead.
  const insurer = printedOr(raw.insurer, "an insurer name") ?? letterheadInsurer(pages);
  // Round 7 (port): the PDF's own Title property is the document speaking too
  // ("TermGuard 65 - Policy Schedule"), for the product's name only.
  const titled = opts.documentTitle && !looksLikeInjectedInstruction(opts.documentTitle) ? opts.documentTitle : "";
  const productName = (raw.productName && titled && !namePrinted(fullText, raw.productName) && namePrinted(titled, raw.productName) ? raw.productName : null)
    ?? printedOr(raw.productName, "a product name") ?? titleProductName(pages) ?? productFromDocumentTitle(titled);
  const policyholder = printedOr(raw.policyholder, "a policyholder name");
  const productsMentioned = [...new Set(raw.productsMentioned.filter((p) => namePrinted(fullText, p)))];
  if (productsMentioned.length < raw.productsMentioned.length) dropped.push("product names that are not printed in this document");
  const referenceCoverages = raw.referenceCoverages
    .filter((r) => !r.productName || namePrinted(fullText, r.productName))
    .map((r) => ({ ...r, notes: r.notes && readerTextSupported(fullText, r.notes) && namePrinted(fullText, r.notes) ? r.notes : null }));

  // Numbers: the personal number is printed and is not only ever printed as the group number.
  let policyNumber = raw.policyNumber, groupPolicyNumber = raw.groupPolicyNumber;
  const printedNumber = (n: string | null) => !!n && fullText.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(n.toUpperCase().replace(/[^A-Z0-9]/g, "")) && n.replace(/[^A-Za-z0-9]/g, "").length >= 3;
  if (groupPolicyNumber && !printedNumber(groupPolicyNumber)) groupPolicyNumber = drop("a group policy number that is not printed in this document");
  if (policyNumber && printedNumber(policyNumber) && onlyPrintedAsGroupNumber(pages, policyNumber)) {
    dropped.push("a policy number that this document prints only as its group policy number");
    groupPolicyNumber = groupPolicyNumber ?? policyNumber; policyNumber = null;
  }
  if (policyNumber && groupPolicyNumber && nameKey(policyNumber) === nameKey(groupPolicyNumber) && onlyPrintedAsGroupNumber(pages, policyNumber)) policyNumber = null;

  // Dates: printed in a line that reads like that role, and in order.
  // Checked on the pages with their dates written out (month first where the paper prints them so; lib/documents/plain-dates).
  const datePages = withPlainDates(pages), dateText = datePages.map((p) => p.text).join("\n"), monthFirst = writesMonthFirst(fullText);
  let startDate = raw.startDate, renewalOrExpiryDate = raw.renewalOrExpiryDate;
  const iso = (d: string | null) => (d ? parsePrintedDate(monthFirst ? d.trim().replace(/^(\d{1,2})([/.-])(\d{1,2})(?=\2\d{2,4}$)/, "$3$2$1") : d) ?? (/^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null) : null);
  let startDropped = false, endDropped = false;
  if (startDate && iso(startDate) && printedDates(dateText).includes(iso(startDate)!) && !dateFitsRole(datePages, iso(startDate)!, "start")) { startDate = drop("a start date this document prints for something else"); startDropped = true; }
  if (renewalOrExpiryDate && iso(renewalOrExpiryDate) && printedDates(dateText).includes(iso(renewalOrExpiryDate)!) && !dateFitsRole(datePages, iso(renewalOrExpiryDate)!, "end")) { renewalOrExpiryDate = drop("an expiry date this document prints for something else"); endDropped = true; }
  if (startDate && renewalOrExpiryDate && iso(startDate) && iso(renewalOrExpiryDate) && iso(startDate)! > iso(renewalOrExpiryDate)!) {
    dropped.push("a start date later than the expiry date (the two were not used)");
    startDate = null; renewalOrExpiryDate = null; startDropped = endDropped = true;
  }
  // Round 13: a date the reader got wrong is replaced only by the one date this document prints
  // under that very label ("Commencement date", "Maturity date", the two ends of its printed period)
  // -- never guessed, and never when it prints more than one.
  if (startDropped && !startDate) startDate = labelledDate(datePages, "start");
  if (endDropped && !renewalOrExpiryDate) renewalOrExpiryDate = labelledDate(datePages, "end");
  if (startDate && renewalOrExpiryDate && iso(startDate)! > iso(renewalOrExpiryDate)!) { startDate = null; renewalOrExpiryDate = null; }
  // A date is kept in its common-era form: a reading that copied a Buddhist-era year ("2570-03-31") is stored as 2027-03-31,
  // never shown as 2570 (TE2 round 70 #2; lib/documents/evidence commonEraYear).
  if (startDate && iso(startDate)) startDate = iso(startDate);
  if (renewalOrExpiryDate && iso(renewalOrExpiryDate)) renewalOrExpiryDate = iso(renewalOrExpiryDate);
  // Round 13: sanity bounds. Cover does not start more than a year after the document itself was
  // written (a renewal notice or a schedule is issued shortly before its period, never years ahead).
  const written = documentDateFrom(datePages);
  if (startDate && iso(startDate) && written && isoMs(iso(startDate)!) - isoMs(written) > 400 * DAY_MS) startDate = drop("a start date implausibly far after the date of this document");
  // An endowment's or ILP's maturity is its term after its start: a date that is not is some other date.
  const term = printedTermYears(fullText);
  if (term && startDate && renewalOrExpiryDate && iso(startDate) && iso(renewalOrExpiryDate)) {
    const years = (isoMs(iso(renewalOrExpiryDate)!) - isoMs(iso(startDate)!)) / (365.25 * DAY_MS);
    if (years > 2 && Math.abs(years - term) > 1.05 && Math.abs(years - term + 1) > 1.05 && !printedTermYearsAll(fullText).some((t) => Math.abs(years - t) <= 1.05)) renewalOrExpiryDate = drop("an expiry or maturity date that does not match the policy term this document prints");
  }

  // People: printed in the document, one entry per person, a relationship only as printed near them.
  const people: PolicyExtraction["insuredPeople"] = [];
  for (const person of raw.insuredPeople) {
    if (!personNamed(fullText, person.name)) { dropped.push("a person who is not named in this document"); continue; }
    // A pet a pet policy covers is not one of its insured people: its cover is never a family member's own (TE2 round 136 #1).
    if (nonPersonInsured(person.name, fullText)) continue;
    const same = people.find((p) => nameKey(p.name) === nameKey(person.name));
    const hint = person.relationshipHint && hintNearName(pages, person.name, person.relationshipHint) ? person.relationshipHint : null;
    const coverages = person.coverages.map((c) => checkCoverage({ ...c,
      productName: c.productName && namePrinted(fullText, c.productName) ? c.productName : null,
      policyNumber: c.policyNumber && printedNumber(c.policyNumber) ? c.policyNumber : null }, person.name, pageText, pageCurrency, opts.householdCurrency));
    // An amount the page prints in another insured person's row, column or block is not this person's (whose-amount.ts).
    const everyone = raw.insuredPeople.map((p) => p.name);
    for (const c of coverages) if (c.evidenceVerified && c.amount != null && c.sourcePage != null && printedForAnother(pageText.get(c.sourcePage) ?? "", String(c.evidenceText ?? ""), Number(c.amount), person.name, everyone)) c.evidenceVerified = false;
    if (same) { same.coverages.push(...coverages); same.relationshipHint ??= hint; }
    else people.push({ ...person, relationshipHint: hint, coverages });
  }
  // Round 7 (port): someone the document names only as its policyholder or payer ("Policyholder: GOH BOON HOCK" on his
  // wife's schedule) is not one of its insured people when the document names someone else as insured.
  {
    const flat = fullText.replace(/\s+/g, " ");
    const LABEL = /(policyholder|policy owner|proposer|payer|paid by|premium payer|owner|life assured|insured(?: person| child| spouse| member)?|name of (?:the )?insured|member|employee|dependants?|spouse|child(?:ren)?|insured lives?)\s*[:\-]?\s*$/i;
    const payerOnly = (name: string) => {
      const re = new RegExp(name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "gi");
      // A second name joined to the first under one label ("Policyholder: <first name> and <second name>") has
      // that label too (TE2 rounds 128 #3 and 131 #1: the joint holder after "and" read as unlabelled, so the first was
      // dropped as a payer and a joint contents policy moved to one spouse).
      const labelOf = (before: string) => before.match(LABEL)?.[1] ?? before.replace(/\s*(?:,|&|\band\b)\s*$/i, "").replace(/[A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){0,5}\s*$/, "").match(LABEL)?.[1] ?? null;
      const labels = [...flat.matchAll(re)].map((m) => {
        const before = flat.slice(Math.max(0, (m.index ?? 0) - 90), m.index ?? 0);
        return (/(?:,|&|\band)\s*$/i.test(before) ? labelOf(before) : before.slice(-40).match(LABEL)?.[1])?.toLowerCase() ?? null;
      });
      return labels.length > 0 && labels.every((l) => !!l && /^(?:policyholder|policy owner|proposer|payer|paid by|premium payer|owner)$/.test(l));
    };
    // Someone else is printed as the insured ("Life assured: TEO HUI MIN GRACE"): the payer is not.
    // An amount's label ("Sum insured: RM68,000", "Amount insured: SGD 50,000") names no one, nor does a currency code after any label: its currency code is not a
    // person (TE2 round 145 #2: a policyholder-only motor schedule lost its cover and premium to "RM").
    // The lower-case labels as before (a dash also separates)...
    const LOWER_LABEL = /\b(?<!\b(?:sum|amount)\s)(?:life assured|insured(?: person| child| spouse)?|name of (?:the )?insured)\s*[:\-]\s*([A-Z][A-Za-z'’.-]+(?:\s+[A-Z][A-Za-z'’.-]+){0,4})(?![\w$\u00a3\u20ac\u00a5\u20b9]|\s*[\d$\u00a3\u20ac\u00a5\u20b9])/g;
    // ...and labels in any case as schedules print them ("Life Assured:", "INSURED PERSON:"; TE2 on PR 1354), colon only,
    // naming someone only when the value looks like a person: two or more name words, or a title and a word, ending its line
    // or followed only by a date, an NRIC, a bracket or the next column, with no word that is a thing, a role or a placeholder ("Insured: Motor Vehicle", "Life Assured: Joint Life", "Insured: Policy
    // Owner"; Critic on PR 1357). Doubt names no one, and the holder keeps the cover.
    const ci = (re: string) => re.replace(/[a-z]/g, (c) => `[${c}${c.toUpperCase()}]`);
    const ANY_CASE_LABEL = new RegExp(String.raw`\b(?<!\b${ci("(?:sum|amount)")}\s)${ci("(?:life assured|insured(?: person| child| spouse)?|name of (?:the )?insured)")}[ \t]*:[ \t]*([A-Z][A-Za-z'’.-]+(?:[ \t]+[A-Z][A-Za-z'’.-]+){0,4})(?=[ \t]*(?:$|[(,;|]|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|[STFGM]\d{7}[A-Z]\b|\t|[ ]{2}))`, "gm");
    const TITLE = /^(?:mr|mrs|ms|mdm|madam|miss|dr|encik|en|puan|pn|cik|tuan|sir|master)\.?$/i;
    const NOT_A_NAME = /^(?:same|as|self|yes|no|nil|none|n\/?a|n\.a\.?|not|applicable|vehicle|motor|property|building|home|house|contents|flat|hdb|condo|car|private|commercial|plan|standard|rate|details|please|see|refer|persons?|listed|below|above|joint|life|lives|first|second|policy|holder|policyholder|owner|proposer|applicant|primary|spouse|child|children|family|both|all|members?|employees?|main|principal|nominee|beneficiary|trustee|himself|herself|myself|me|own|individual|company|pte|ltd|bhd|sdn|inc|the|of|at|road|street|avenue|unit|block|blk|singapore|malaysia|residents?|gold|silver|platinum|and|or|any|named|authori[sz]ed|insured|assured|drivers?|passengers?|riders?|occupants?|tenants?|landlords?|staff|students?|travell?ers?|participants?|dependa?nts?|person)$/i;
    const personLike = (v: string) => {
      const words = v.trim().split(/\s+/).map((w) => w.replace(/[.,]+$/, ""));
      if (words.some((w) => NOT_A_NAME.test(w))) return false;
      const names = words.filter((w) => !TITLE.test(w));
      return names.length >= 2 || (names.length === 1 && words.length >= 2 && TITLE.test(words[0]));
    };
    const firstName = (n: string) => n.trim().split(/\s+/).find((w) => !TITLE.test(w))?.toLowerCase() ?? "";
    const insuredElsewhere = (name: string) => [...[...flat.matchAll(LOWER_LABEL)].map((m) => m[1]), ...[...fullText.matchAll(ANY_CASE_LABEL)].map((m) => m[1]).filter(personLike)]
      .some((v) => { const printed = firstName(v); return !!printed && !printed.startsWith(firstName(name)) && !firstName(name).startsWith(printed); });
    // Only when someone else on it is not a payer: joint policyholders of a home, contents or motor policy are its insured.
    const keep = people.filter((p) => !(payerOnly(p.name) && (people.some((o) => o !== p && !payerOnly(o.name)) || insuredElsewhere(p.name))));
    if (keep.length < people.length) { dropped.push("a policyholder named as insured"); people.splice(0, people.length, ...keep); }
  }
  // A document whose own wording names no type (the reader named it): a person it prints only inside a sentence (a
  // brochure's example person, a letter's greeting) or on a sample page holds no cover from it; the person is kept, so the
  // paper is filed with them, with no cover (lib/documents/own-figure).
  let particularsShown = true;
  if (OWN_FIGURE_CHECKS.on && opts.roleFromReader) {
    // Judged page by page (Critic r377d): a pack's specimen wording appendix or sample letter page clears only cover read
    // from that page, not the schedule's.
    // A banner in the first page's heading block sets the whole document aside.
    const samplePages = new Set(pages.filter((p, i) => specimenPage(p.text) || (i > 0 && specimenHeading(pages[0].text))).map((p) => p.pageNumber));
    const realPage = (p: { pageNumber: number }) => !samplePages.has(p.pageNumber);
    for (const person of people) {
      if (personOnlyInExample(person.name, pages.filter(realPage).map((p) => p.text)) || (samplePages.size > 0 && pages.every((p) => !realPage(p) || !nameWordsOnLine(person.name, p.text)) && pages.some((p) => nameWordsOnLine(person.name, p.text)))) {
        if (person.coverages.length) dropped.push(samplePages.size ? "cover for a person printed only on a sample page or in a sentence" : "cover for a person the document names only in a sentence, not as its insured");
        person.coverages = [];
        continue;
      }
      const kept = person.coverages.filter((c) => (c.sourcePage == null ? !samplePages.size : !samplePages.has(c.sourcePage)));
      if (kept.length < person.coverages.length) { dropped.push("cover read from a sample page"); person.coverages = kept; }
    }
    particularsShown = people.some((p) => !personOnlyInExample(p.name, pages.filter(realPage).map((page) => page.text)));
  }
  for (const person of people) {
    const seen = new Set<string>();
    person.coverages = person.coverages.filter((c) => { const k = [norm(c.category), c.amount, c.currency, c.sourcePage].join("|"); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // Premiums: printed as money on a line about paying, with printed dates.
  // A premium printed before tax ("Phí bảo hiểm (chưa VAT)", "Premium before GST") is not what is paid when the document
  // also prints a total: only the total vouches then (TE2 round 79 #3: a pre-VAT figure was confirmed as the premium).
  const totalPrinted = pages.some((p) => p.text.split("\n").some((line) => TOTAL_LINE.test(line) && /\d/.test(line) && !EXCL_TAX.test(line)));
  // A receipt says what it took as "Amount received", "Received with thanks", "Amount collected" or "Amount charged to your
  // card" (TE2 round 82: a receipt lost its premium and its payment). Only on a receipt, and never a claim or refund line,
  // so "claim amount received" on a claim letter is still not a premium.
  const receiptDoc = contentLines(pages).some((l) => RECEIPT_HEADING.test(l)) || (raw.documentRole === "premium_receipt" && /\breceipt\b/i.test(fullText));
  const deductionDoc = contentLines(pages).slice(0, 6).some((l) => DEDUCTION_HEADING.test(l)) && !/\b(?:claim|loan|refund)\w*\s+(?:no|number|amount|repayment|account)\b/i.test(fullText) && !deductedForOther(fullText);
  const receiptLine = (line: string) => ((receiptDoc && RECEIPT_PAYING.test(line)) || (deductionDoc && DEDUCTED.test(line) && !DEDUCTION_NOT_DONE.test(line))) && !NOT_A_PREMIUM_RECEIPT.test(line);
  // A payment is never vouched by a line saying it was not paid: a cheque returned, dishonoured or bounced, a payment
  // reversed, a premium unpaid (TE2 on #1272: "Received S$468.00 cheque returned unpaid" would be stored as paid).
  const premiumLine = (text: string, amount: number, payment = false) => { const lines = text.split("\n"); return lines.some((line, i) => moneyPrinted(line, amount) && !(totalPrinted && EXCL_TAX.test(line)) && !(payment && (NOT_PAID.test(paidDespite(line)) || notMade(lines, i, amount) || takenBack(lines, i, amount))) && (PAYING_LINE.test(line) || receiptLine(line) || feePremiumLine(line, amount) || YOU_PAY.test(line) || premiumAsCost(lines, i) || underPremiumHeading(lines, i)) || (!(payment && (NOT_PAID.test(paidDespite(line)) || notMade(lines, i, amount) || takenBack(lines, i, amount))) && underPremiumColumn(lines, i, amount, payment))); };
  let premium = raw.premium;
  if (premium.amount != null && !pages.some((p) => premiumLine(p.text, premium.amount!))) { premium = { amount: null, currency: null, frequency: null }; dropped.push("a premium that is not printed in this document"); }
  if (premium.frequency && frequencyContradicted(fullText, premium.frequency)) premium = { ...premium, frequency: null };
  const seenPayments = new Set<string>();
  const paymentRecords = raw.paymentRecords.flatMap((p) => {
    const where = p.sourcePage != null ? pageText.get(p.sourcePage) ?? "" : fullText;
    let sourcePage = p.sourcePage;
    if (p.amount != null && !premiumLine(where, p.amount, true)) {
      // The page cited does not print it: the page that does, if any, is the source; otherwise it is not kept.
      const printedOn = pages.find((page) => premiumLine(page.text, p.amount!, true));
      if (!printedOn) { dropped.push("a payment that is not printed in this document"); return []; }
      sourcePage = printedOn.pageNumber;
    }
    const date = (d: string | null) => (d && iso(d) && printedDates(dateText).includes(iso(d)!) ? iso(d) : null);
    const rec = { ...p, sourcePage, frequency: p.frequency && frequencyContradicted(fullText, p.frequency) ? null : p.frequency, paymentDate: date(p.paymentDate), periodStart: date(p.periodStart), periodEnd: date(p.periodEnd),
      insuredPersonName: p.insuredPersonName && personNamed(fullText, p.insuredPersonName) ? p.insuredPersonName : null,
      policyNumber: p.policyNumber && printedNumber(p.policyNumber) ? p.policyNumber : null,
      insurer: p.insurer && namePrinted(fullText, p.insurer) ? p.insurer : null,
      productName: p.productName && namePrinted(fullText, p.productName) ? p.productName : null,
      notes: p.notes && readerTextSupported(fullText, p.notes) ? p.notes : null };
    const k = JSON.stringify([rec.insuredPersonName && nameKey(rec.insuredPersonName), rec.amount, rec.currency, rec.frequency, rec.paymentDate, rec.periodStart, rec.periodEnd, rec.sourcePage]);
    if (seenPayments.has(k)) return [];
    seenPayments.add(k);
    return [rec];
  });

  let documentRole = opts.roleFromReader ? plausibleRole(raw.documentRole, fullText, pages, [insurer, productName, ...productsMentioned], people.map((p) => p.name)) : raw.documentRole;
  // The two personal kinds are close: a group "Benefit Statement", "Confirmation of Cover" or "Enrolment Confirmation" read
  // as a certificate, or a "Certificate of Insurance" read as a schedule, failed its kind and lost every cover (TE2 round 85
  // #1). The other personal kind is taken when its own wording supports it; never a reference or payment kind here.
  const OTHER_PERSONAL: Partial<Record<NonNullable<PolicyExtraction["documentRole"]>, NonNullable<PolicyExtraction["documentRole"]>>> = { certificate: "personal_schedule", personal_schedule: "certificate" };
  const otherPersonal = raw.documentRole ? OTHER_PERSONAL[raw.documentRole] : undefined;
  if (opts.roleFromReader && documentRole == null && otherPersonal && swapHeadingSays(pages, otherPersonal)
    && plausibleRole(otherPersonal, fullText, pages, [insurer, productName, ...productsMentioned], people.map((p) => p.name)) === otherPersonal) documentRole = otherPersonal;
  if (documentRole !== raw.documentRole && !(otherPersonal && documentRole === otherPersonal)) {
    dropped.push("a document type its own wording does not support");
    // Round 13: replaced only by the one kind of REFERENCE document its title names ("Employee Benefits
    // Booklet"): a role that never confers personal cover. A personal role is never assigned here.
    const titled = [...titleRoles(pages, [productName, ...productsMentioned])];
    if (titled.length === 1 && REFERENCE_ROLE_SET.has(titled[0]) && plausibleRole(titled[0] as PolicyExtraction["documentRole"], fullText, pages, [insurer, productName, ...productsMentioned]) === titled[0]) documentRole = titled[0] as PolicyExtraction["documentRole"];
  }
  const personalCoverageConfirmed = raw.personalCoverageConfirmed && people.length > 0 && particularsShown && !!documentRole && PERSONAL_AUTHORITY_ROLES.has(documentRole);
  // Summaries the reader wrote (shown on the document's page): no instruction, and every figure, date and status in them printed.
  const keep = (items: string[]) => [...new Set(items.filter((x) => readerTextSupported(fullText, x)))];
  const documentNotes = raw.documentNotes.filter((note) => readerTextSupported(fullText, note));
  return {
    dropped,
    extraction: {
      ...raw, insurer, productName, policyholder, productsMentioned, referenceCoverages, policyNumber, groupPolicyNumber, startDate, renewalOrExpiryDate,
      documentRole, personalCoverageConfirmed,
      insuredPeople: people, premium, paymentRecords, documentNotes: [...documentNotes, ...(dropped.length ? ["Not kept because the document does not print it: " + [...new Set(dropped)].join("; ") + "."] : [])],
      keyExclusions: keep(raw.keyExclusions), waitingPeriods: keep(raw.waitingPeriods), deductiblesAndCoinsurance: keep(raw.deductiblesAndCoinsurance), riders: keep(raw.riders).filter((x) => namePrinted(fullText, x)),
    },
  };
}

const FREQUENCIES: [string, RegExp][] = [
  ["annual", /(?<!\b(?:half|semi|bi)[-\s]?|\btwice\s)\b(?:annual(?:ly)?|yearly|per\s+annum|a\s+year|p\.a\.|every\s+year|12\s+months)\b/i],
  ["monthly", /\b(?:monthly|per\s+month|a\s+month|every\s+month)\b/i],
  ["quarterly", /\b(?:quarterly|per\s+quarter|every\s+(?:3|three)\s+months)\b/i],
  ["half", /\b(?:half[-\s]?yearly|(?:semi|bi)[-\s]?annual(?:ly)?|twice\s+(?:a|per|each|every)\s+year|every\s+(?:6|six)\s+months)\b/i],
  ["single", /\b(?:single\s+premium|one[-\s]?time|lump\s+sum\s+premium)\b/i],
];
// A takaful plan's premium is its "contribution" (TE2 on PR 1057: "Monthly contribution: RM210.00" was dropped).
// An HMO or health plan prints its premium as a membership or subscription fee, or dues (TE2 round 56 #1: "Annual
// membership fee: ₱18,500.00" was dropped). Never a bare "fee": a doctor's, surgeon's or admin fee is not the premium. The
// figure follows the label directly, and a line about what the plan pays back or limits never counts ("Gym membership fees:
// reimbursed up to ₱5,000", "Membership fee waived …; plan limit ₱200,000"; TE2 on PR 1074).
// A health plan's "Subscription: £45.00 per month" and "Monthly subscription £45.00" are its premium too.
const FEE_PREMIUM = /\b(?:membership|subscription|annual\s+(?:membership|plan|subscription))\s+(?:fees?|dues)\b|\b(?:annual|yearly|monthly|quarterly|your|total)\s+subscription\b|^\W*subscription(?=\s*[:=\t]|\s{2})|\b(?:annual|membership|monthly)\s+dues\b/i;
const FEE_FIGURE = new RegExp("(?:" + FEE_PREMIUM.source + String.raw`)\s*(?:\([^)\d]{0,20}\)\s*)?[:=–-]?\s*(?:[A-Z]{1,3}\s?)?[^\w\s]{0,2}\s?\d`, "i");
const FEE_BENEFIT = /\bup\s+to\b|reimburs|\blimits?\b|\bwaived?\b|\bcovered\b|\bbenefits?\b|\bper\s+visit\b|\bmaximum\b|\brefund/i;
// The label and the first figure after it, with its currency: only that figure is the fee ("Annual membership fee: ₱18,500.00;
// gym fee ₱5,000" never confirms 5,000; Critic on PR 1074).
const FEE_WITH_FIGURE = new RegExp(FEE_FIGURE.source.replace(/\\d$/, String.raw`\d[\d,.\u00a0 ]*(?:[A-Z]{3}\b|[^\w\s]{1,2})?`), "i");
const feePremiumLine = (line: string, amount?: number) => {
  if (FEE_BENEFIT.test(line)) return false;
  const fee = FEE_WITH_FIGURE.exec(line);
  return !!fee && (amount == null || moneyPrinted(fee[0], amount));
};
/** Also the premium words Korean, Japanese and Chinese policies print (보험료, 납입 "payment", 保険料, 保费/保費; TE2 on #1173:
 * "월 보험료: 52,300원" was left out), and Portuguese, Spanish, Italian, French and German ones (prêmio, prémio, premio, prima,
 * mensalidade "monthly fee", cotisation, Prämie, Beitrag; TE2 round 76 #2: "Prêmio mensal: R$ 89,50" was left out). Not the
 * benefits and refunds that share those words: Spanish "prima" counts only as "Prima:" or "Prima mensual/anual/neta/total…",
 * never Italian "prima" ("first", "before": "Prima diagnosi", "prima del ricovero"), "Prêmio por sobrevivência" (a
 * survival payout), "Leistungsprämie", "Eigenbeitrag" (own share), "Beitragsbefreiung" (waiver of premium) and
 * "Beitragsrückerstattung" (premium refund), and their Swiss and Austrian forms "Prämienbefreiung", "Prämienrückerstattung"
 * (Critic and TE2 on #1178). */
/** A figure printed before tax, in several languages. */
const EXCL_TAX = /ch[ưu]a\s+(?:bao\s+g[ồo]m\s+)?(?:VAT|thu[ếe])|excl(?:uding|usive\s+of|\.)?\s*(?:of\s+)?(?:VAT|GST|tax)|before\s+(?:VAT|GST|tax)|pre-?(?:VAT|GST|tax)|net\s+of\s+(?:VAT|GST|tax)|sin\s+IVA|sem\s+(?:IVA|impostos)|hors\s+taxes?|ohne\s+(?:MwSt|Steuer)|zzgl\.?|KDV\s+hari[çc]/i;
/** A line that prints a total. */
// Only a paying total: a total word with a premium or payable word on the same line ("Total premium payable", "Tổng phí
// thanh toán", "Gesamtbeitrag"). Never a total sum insured, number of members, benefits limit or premiums paid to date
// (TE2 and Critic on #1195: a page's only premium was hidden by "Total sum insured").
const TOTAL_LINE = /^(?=.*(?:total|t[ổo]ng|toplam|gesamt|итог|razem|σ[ύυ]νολο))(?=.*(?:premium|contribution|payable|amount\s+due|ph[íi]|\bprim|beitrag|pr[äa]mie|sk[łl]adk|страхов|к\s+оплате|ασφ[άα]λιστρ|pr[êe]mio|prima))(?!.*(?:sum\s+(?:insured|assured)|versicherungssumme|paid\s+to\s+date|to\s+date|premiums?\s+paid|paid\s+(?:so\s+far|since)|number\s+of|benefits?\s+limit|s[ốo]\s+ti[ềe]n\s+b[ảa]o\s+hi[ểe]m|total\s+(?:gst|vat|tax)\b|(?:gst|vat|tax)\s+(?:payable|total|amount)|all\s+premiums|for\s+\d+\s+years|over\s+\d+\s+years)).*$/im;
/** A receipt's own heading: a short line ("OFFICIAL RECEIPT", "Premium Receipt", "Receipt No: 88213"), never a sentence
 * that starts with the word ("Receipt of this certificate…", Critic on #1209). */
const RECEIPT_HEADING_WORDS = /^(?:official\s+|premium\s+|payment\s+|tax\s+|e-?)?receipt\b(?!\s+(?:of|for)\b)/i;
const RECEIPT_HEADING = { test: (l: string) => RECEIPT_HEADING_WORDS.test(l) && l.trim().split(/\s+/).length <= 6 };
// The line must say what was taken (an amount, a payment, a premium, a total) or thank for it, and never be a fee, a tax, an
// excess, a bill or a cover (Critic on #1209: "GST charged: S$8.00" and "Excess charged" were vouched as the premium).
// A receipt also says it by starting with the taking ("Received S$468.00 on 02/03/2026", "We have received S$468.00",
// "Received from Marcus Ong the sum of S$468.00", "Sum received: S$468.00") or by the money taken ("S$468.00 received on
// 02/03/2026"): TE2 round 103, three receipts lost their payment and paid date.
const RECEIPT_PAYING = /^\W*(?:(?:the\s+)?(?:amount|payment|premium|total)\b[^\n]*\b(?:received|collected|charged)\b|(?:received|collected)\s+with\s+thanks\b|(?:we\s+(?:have\s+)?)?(?:received|collected)\b|we\s+(?:have\s+)?charged\b[^\n]*\bto\s+your\s+(?:[\p{L}]+\s+){0,2}?(?:card|account)\b|sum\s+(?:received|collected)\b|(?:[A-Z]{1,3}\$|\$|[A-Z]{3}\s?)\s*\d[\d,]*(?:\.\d+)?\s+(?:(?:has\s+been|was)\s+)?(?:received|collected)\b)|\b(?:received|collected)\s+with\s+thanks\b/iu;
// "Sum" is a sum insured or assured; "the sum of S$468.00" and "Sum received" are what was taken. A maturity, deposit,
// top-up or surrender taken is not a premium either (Critic on #1272), nor a cheque returned unpaid, a withdrawal, a loan
// repayment or interest (TE2 on #1272).
const NOT_A_PREMIUM_RECEIPT = /\b(?:claims?|refund(?:ed)?|payouts?|reimburs\w*|benefits?|settlement|fees?|gst|vat|tax(?:es)?|excess|deductibles?|co-?pay\w*|co-?insurance|bills?|charges|sum(?!\s+(?:of|received|collected)\b)|cover(?:age)?|limit|maturity|matured|deposits?|top-?ups?|assured|insured|surrender\w*|cash\s+value|returned|unpaid|dishono(?:u)?red|bounced|withdrawals?|loans?|interest)\b/i;
/** A bank deduction advice says it in a sentence without the word premium: "We have deducted S$35.04 from your account on
 * 01/03/2026". Only on a page headed as that advice, and only what was taken, never what will be. */
const DEDUCTION_HEADING = /^\W*(?:(?:premium|direct|giro|bank|debit)\s+){0,3}(?:giro|debit|deduction|deducted)\s+(?:advice|confirmation|notice|notification)\W*$/i;
const DEDUCTED = /^\W*(?:we(?:\s+have|['\u2019]ve)?\s+(?:deducted|debited)\b[^.\n]*?\d[^.\n]*(?:\.\d\d)?[^.\n]*\bfrom\s+your\b|(?:[A-Z]{1,3}\$|\$|[A-Z]{3}\s?|[^\w\s]\s?)\s*\d[\d,]*(?:\.\d+)?\s+(?:has\s+been|was)\s+(?:deducted|debited)\s+from\s+your\b|(?:amount|total)\s+(?:deducted|debited)\b)/i;
const DEDUCTION_NOT_DONE = /\b(?:will|shall|would|if|when|unless|may|could|not|un\w*successful\w*|fail\w*|twice|error|reversed|loans?)\b/i;
/** The lines right under a payment that say it did not go through after all: "We received your premium of S$88.20 on 1 March 2026." then
 * "Your bank returned this payment." A household told it has paid may lose its cover (Test engineer). Never a sentence with a
 * condition, an earlier payment, or one that gives another amount. */
const PAID_THING = String.raw`(?:this|the|your|that)\s+(?:(?:premium|giro|card|bank|monthly|annual|cheque|direct\s+debit)\s+)?(?:payment|premium|deduction|debit|cheque|check|transaction|contribution)`;
const UNDONE = String.raw`(?:returned|reversed|rejected|declined|refused|dishonou?red|bounced|cancell?ed|recalled|unsuccessful|refunded|fail(?:ed)?|not\s+(?:successful|honou?red|go(?:ne)?\s+through|clear(?:ed)?|complete[d]?|accepted))`;
/** The insurer or the bank tried and failed: "we could not collect", "we were unable to deduct". */
const COLLECT = String.raw`(?:collect|deduct|debit|charge|process|take|receive|complete|clear)`;
const COULD_NOT = String.raw`\b(?:(?:could|did|can)(?:\s+not|n['\u2019]t)|cannot|(?:(?:was|were|are|been)\s+(?:unable|not\s+able)|(?:was|were|are)n['\u2019]t\s+able)\s+to)\s+${COLLECT}`;
const TAKEN_BACK = new RegExp(String.raw`^\W*we(?:\s+have|['\u2019]ve)?\s+(?:since\s+|then\s+|later\s+)?(?:refunded|returned|reversed|paid\s+back)\s+(?:the|this|your)\s+(?:full|whole|entire)\s+(?:amount|sum|payment|premium)(?=\s*(?:[.!]|$|on\s+\d|to\s+(?:you|your)\b))|\bwe(?:\s+have|['\u2019]ve)?\s+(?:refunded|cancell?ed|reversed|voided)\s+${PAID_THING}(?=\s*(?:[.!]|$|in\s+full\b|on\s+\d|to\s+your\b))|${COULD_NOT}\s+${PAID_THING}\b|\b${PAID_THING}\s+(?:(?:was|were|is|has|has\s+been|did|could|later|then|subsequently)\s+){0,3}(?:be\s+)?${UNDONE}\b|\b(?:bank|card\s+(?:issuer|company))\s+(?:(?:has|have|later|then|subsequently)\s+){0,2}(?:returned|reversed|rejected|declined|refused|dishonou?red|recalled|not\s+honou?red)\s+${PAID_THING}\b`, "i");
/** "It was later returned.", only straight after the payment: later on "it" may be anything ("You asked for an add-on. It was declined."). */
const IT_TAKEN_BACK = new RegExp(String.raw`^\W*(?:it|this)\s+(?:was|has\s+been)\s+(?:later\s+|then\s+|subsequently\s+)?${UNDONE}\b`, "i");
/** Tried again and paid after all, in the rest of the sentence or in a sentence of its own ("We collected it again on 5 March"), never
 * a label ("Total premium paid"). */
const SAID_PAID_AFTER = /\bwe(?:\s+have)?(?:\s+(?:then|later|now|since|successfully))*\s+(?:collected|received\s+(?:it|(?:the|your|this)\s+(?:premium|payment)))\b|\b(?:it|payment|premium)\s+(?:(?:has|have|was|then|later|now|since|been|successfully)\s+)+(?:collected|paid|received|successful|cleared)\b|\b(?:it|payment)\s+(?:then\s+|later\s+|now\s+)?went\s+through\b/i;
const PAID_AFTER_ALL = /\b(?:collected|paid|went\s+through|succeeded|cleared|(?:was|is|now)\s+successful|received\s+(?:it|(?:the|your|this)\s+(?:premium|payment)))\b/i;
const NOT_PAID_YET = /\b(?:not|n['\u2019]t|never|please|must|should|need\w*|will|if|when|unless|until|be\s+paid|unpaid|make\s+sure|to\s+be|before|by)\b/i;
const takenBack = (lines: readonly string[], i: number, amount: number) => {
  const under = lines.slice(i, i + 5);
  // The next payment in a list ends what is said about this one.
  const next = under.findIndex((l, n) => n > 0 && /\d[.,]\d{2}\b|[$\u00a3\u20ac]\s?\d/.test(l.replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b/g, " ")) && !moneyPrinted(l, amount));
  const said = (next < 0 ? under : under.slice(0, next)).join("\n").replace(/(?<![ \t])[ \t]*\n(?=[ \t]*[a-z])/g, " ").split(/(?<=[.!?])\s+|\n/);
  return said.some((s, n) => {
    const m = TAKEN_BACK.exec(s) ?? (n > 0 && moneyPrinted(said[n - 1]!, amount) ? IT_TAKEN_BACK.exec(s) : null);
    if (!m) return false;
    // A condition counts before the words or straight after them; "..., so your cover will end" is what follows from it.
    const rest = s.slice(m.index + m[0].length);
    if (/\b(?:if|when|whenever|unless|until|should|may|might|will|would|any|previous|earlier|last)\b/i.test(s.slice(0, m.index + m[0].length)) || /\bcould\s+be\b/i.test(m[0]) || /^[^,;.]*\b(?:if|when|whenever|unless|until)\b/i.test(rest)) return false;
    return !rest.split(/[,;]|\b(?:and|but)\b/i).some((l) => PAID_AFTER_ALL.test(l) && !NOT_PAID_YET.test(l)) && !said.slice(n + 1).some((l) => SAID_PAID_AFTER.test(l) && !NOT_PAID_YET.test(l));
  });
};
/** Said of the payment in its own sentence: it failed, or it is not made yet. */
const COLLECTED = String.raw`(?:received|collected|deducted|debited|charged|processed|taken|cleared|completed)`;
const FAILED = new RegExp(String.raw`${COULD_NOT}\b|\b(?:could|can)(?:\s+not|n['\u2019]t)\s+be\s+${COLLECTED}\b|\b(?:have|has|had|was|were|is)(?:\s+not|n['\u2019]t)\s+(?:yet\s+)?(?:been\s+)?(?:${COLLECTED}|successful|gone\s+through)\b|\bdid(?:\s+not|n['\u2019]t)\s+go\s+through\b|\b(?:tried|attempted|trying|attempting)\s+to\s+${COLLECT}\b|\b(?:failed|unsuccessful|insufficient\s+funds|on\s+hold|being\s+processed|awaiting\s+clearance|scheduled\s+(?:for|on))\b|(?:\b(?:will|shall)|['\u2019]ll)\s+(?:be\s+)?(?:collect|deduct|debit|charge|take)(?:ed|d|n)?\b`, "i");
/** Still owed, or let off: never of a fee or a rider beside it, nor "nothing is outstanding", "outstanding balance: nil" or another sum owed. */
const OWED = /(?<!\b(?:fees?|charges?|penalty|interest|riders?(?:\s+premiums?)?|gst|tax)\s+(?:(?:is|was|were|has\s+been)\s+)?)\b(?:waived|written\s+off)\b|(?<!\b(?:no|nothing|none|not|nil|without)\b[^.;]{0,30})\b(?:pending|outstanding|overdue)\b/i;
const OWED_ELSE = /\b(?:pending|outstanding|overdue)\b(?:\s+(?:balance|premiums?|amount|sum|payments?))?\W{0,3}(?:nil|none|zero|(?:[A-Z]{0,3}[$\u00a3\u20ac]\s?|[A-Z]{3}\s)?\d[\d,]*(?:\.\d{2})?)(?![\d.,]*\d)/gi;
/** Paid all the same: "the overdue premium of S$88 was debited on 3 March". */
const NOW_PAID = /\b(?:paid|received|collected|cleared|deducted|debited|charged\s+to|success(?:ful(?:ly)?)?|succeeded|went\s+through|settled)\b/i;
const NOT_YET = /\b(?:not|unable|tried|attempted|to\s+be|be\s+(?:paid|deducted|debited|charged|collected)|will|shall|until|please|must)\b|n['\u2019]t\b/i;
/** Money sent for what was owed: "Thank you for your payment of S$88 for your overdue premium", "Payment of overdue premium S$88 by card". */
const PAID_OFF = /\bthank\s+you\s+for\s+(?:paying|(?:your|the)\s+(?:[\p{L}-]+\s+){0,2}?payment)\b|^\W*(?:[\p{L}-]+\s+){0,1}?payment\s+(?:of|for)\s+(?:(?:your|the)\s+)?(?:outstanding|overdue)\s+(?:premium|contribution)s?\b(?!.*\b(?:due|required|needed|requested|pending)\b)/iu;
const CHARGED_BACK = /\bcharge(?:d\s+|-|\s)?back\b/i;
/** This payment itself was cancelled or given back: "Your payment of S$88 was cancelled", "We have refunded your premium of S$88". Never a
 * part of it ("S$88 paid, of which S$20 was refunded"), a policy or a rider that was cancelled, or money that can be given back. */
const GIVEN = String.raw`(?:cancell?ed|refunded|voided|reversed|recalled|returned|credited\s+back)`;
const GIVEN_BACK = new RegExp(String.raw`\b(?:payments?|premiums?|contributions?|deductions?|transactions?)\b(?:(?!\b(?:polic(?:y|ies)|plans?|cover(?:age)?|riders?|arrangement|mandate|instructions?|authori[sz]ation|standing\s+order|and|but|which|that|who)\b)[^.,;\n]|[.,](?=\d)){0,70}?(?:(?:\s|\()${GIVEN}\b)(?!\s+(?:polic|plan|cover|rider))|\bwe(?:\s+(?:have|are)|['\u2019](?:ve|re))?\s+(?:${GIVEN}|refunding|returning|credited(?=(?:[^.;\n]|\.(?=\d)){0,90}\sback\b)|crediting(?=(?:[^.;\n]|\.(?=\d)){0,90}\sback\b))\s+(?:(?:your|the|this)\s+)?(?:[\p{L}-]+\s+){0,2}?(?:payment|premium|contribution|deduction)\b|^\W*(?:[\p{L}-]+\s+)?(?:premium|payment)\s+refund\b[^\p{L}\n]{0,6}(?:of\s+)?[^\d\n]{0,5}\d[\d,]*(?:\.\d+)?`, "iu");
/** "We received your premium of S$88 and refunded it on 5 March." */
const THEN_GIVEN = /^[^\p{L}]*(?:(?:on|by)\s+[^,;]{3,30}?)?,?\s*\b(?:and|but|then)\s+(?:(?:we|have|has|later|then|since)\s+){0,3}(?:refunded|returned|reversed|cancell?ed)\s+(?:it|this|(?:it\s+)?in\s+full)\b/iu;
const CAN_BE = /\b(?:can|cannot|will|shall|to|may|might|could|would)\s+(?:not\s+)?be\b|\bnot\s+(?:been\s+)?(?:cancell?ed|refunded|voided|reversed|recalled|returned)\b/i;
const givenBack = (s: string, amount: number) => { if (/\b(?:it|this|full)\b/i.test(s) && anyMoneyFigures(s).some((f) => f.value === amount && THEN_GIVEN.test(s.slice(f.index + f.length)))) return true; const m = GIVEN_BACK.exec(s); return !!m && moneyPrinted(m[0] + (/^we\b/i.test(m[0]) ? s.slice(m.index + m[0].length) : ""), amount) && (m[0].match(/\d[\d,]*\.\d{2}\b/g) ?? []).length < 2 && !CAN_BE.test(s); };
/** The payment's own status, printed under it. A bare "Status" may be the policy's or the application's, so only a failure counts there. */
const STATUS_NOT_PAID = /^\W*(?:(?:payment|transaction|deduction|giro|collection)\s+(?:status|result|outcome)\W*(?:failed|unsuccessful|not\s+(?:successful|paid|received|completed?)|declined|rejected|cancell?ed|pending|processing|in\s+progress|on\s+hold|unpaid|outstanding|overdue)|(?:status|result)\W*(?:failed|unsuccessful|not\s+successful)|(?:payment|transaction|deduction|collection)\s+(?:failed|unsuccessful|declined|rejected|not\s+(?:successful|received))(?=\W*$)|(?:reason\W*)?insufficient\s+funds)\b/i;
/** "S$88 received on 1 March for the cancelled February deduction", "... after a returned GIRO", "... to replace the returned cheque": what
 * was cancelled or returned is an earlier payment. The words from there on say nothing of this one. */
const EARLIER_ONE = /\b(?:received|collected|paid|deducted|debited)\b[^;\n]{0,80}?\b(?:after|following|for|to\s+replace|replacing|instead\s+of|in\s+place\s+of)\s+(?:the|your|an?|our)\s+(?:earlier\s+|previous\s+|last\s+)?(?:cancell?ed|returned|rejected|declined|refused|reversed|refunded|failed|dishonou?red|bounced)\s+(?=[\p{L}\d])/iu;
const EARLIER_WORDS = /\b(?:after|following|for|to\s+replace|replacing|instead\s+of|in\s+place\s+of)\s+(?:the|your|an?|our)\s+(?:earlier\s+|previous\s+|last\s+)?(?:cancell?ed|returned|rejected|declined|refused|reversed|refunded|failed|dishonou?red|bounced)\s+(?:(?!(?:and|but|then|was|were|is|has|which|that)\b)[\p{L}\d'\u2019-]+\s*){1,6}/iu;
/** Why it was paid another way: "paid by card because your GIRO was cancelled", "in place of the payment that was returned". Only an
 * arrangement, or a payment said to be another one, and only after the words that say how this one was paid. */
const EARLIER_REASON = new RegExp(String.raw`(\b(?:received|collected|paid|made|settled)\b[^.;\n]{0,40}?\b(?:by|with|via|through|in)\s+(?:(?:your|a|an)\s+)?(?:(?:credit|debit|bank)\s+)?(?:card|cash|cheque|check|transfer|paynow|e-?wallet)\b[^.;\n]{0,30}?),?\s+(?:because|since|as|after|when)\s+(?:your|the|our)\s+(?:[\p{L}]+\s+)?(?:giro|direct\s+debit|standing\s+(?:order|instruction)|autopay|mandate)(?:\s+(?:arrangement|deduction|payment|instruction|mandate))?\s+(?:was|were|is|has\s+been|had\s+been)\s+${UNDONE}\b`, "iu");
const EARLIER_REPLACED = new RegExp(String.raw`(\b(?:received|collected|paid)\b[^;\n]{0,80}?)\s+(?:to\s+replace|replacing|instead\s+of|in\s+place\s+of)\s+(?:the|your|an?|our)\s+(?:[\p{L}-]+\s+){0,2}(?:payment|premium|deduction|cheque|check|transaction)\s+(?:that|which)\s+(?:was|had\s+been|has\s+been)\s+${UNDONE}\b`, "iu");
const paidDespite = (said: string) => {
  const s = [EARLIER_REASON, EARLIER_REPLACED].reduce((t, reason) => { const m = reason.exec(t); return m && !NOT_YET.test(t.slice(0, m.index + m[1].length)) ? t.slice(0, m.index) + m[1] + t.slice(m.index + m[0].length) : t; }, said);
  const m = EARLIER_ONE.exec(s);
  // Still to be paid, or not paid: "must be received for the cancelled February deduction".
  if (!m || NOT_YET.test(s.slice(0, m.index + 8)) || /\bun(?:able|paid|successful)\b/i.test(s.slice(0, m.index + 8))) return s;
  // What follows is said of this payment again: "..., and later returned by the bank", "... but it was also returned".
  const rest = s.slice(m.index).replace(EARLIER_WORDS, " ");
  return new RegExp(String.raw`\b(?:and|but|then|it|also|later|again)\b[^.;]*\b${UNDONE}\b`, "i").test(rest) ? s : s.slice(0, m.index) + rest;
};
/** Money sent to the household: "Refund of S$88 paid on 1 March", "S$88 paid to you". */
const SENT_TO_THEM = new RegExp(String.raw`^\W*(?:your\s+|a\s+)?(?:premium\s+)?refund\s+(?:of\s+)?[A-Z]{0,3}\s?[$\u00a3\u20ac]?\s?\d[\d,.]*|[A-Z]{0,3}\s?[$\u00a3\u20ac]?\s?\d[\d,.]*\s+(?:(?:was|has\s+been)\s+)?(?:re)?paid\s+(?:back\s+)?to\s+you\b`, "i");
const sentToThem = (s: string, amount: number) => { const m = SENT_TO_THEM.exec(s); return !!m && moneyPrinted(m[0], amount); };
/** Whether the paper says beside the amount that this payment failed or is still to come. A sentence that also says it was paid in the
 * end ("the overdue premium of S$88 was paid on 3 March") is a payment, and a sentence with a condition is about another one. */
function notMade(lines: string[], i: number, amount: number): boolean {
  const said = lines[i]!.split(/(?<=[a-z\d)][.!?])\s+(?=\p{Lu})/u).filter((s) => moneyPrinted(s, amount)).map(paidDespite);
  const nowPaid = (s: string) => s.split(/[,;]|\b(?:and|but|after)\b/i).some((l) => NOW_PAID.test(l) && !NOT_YET.test(l));
  const owed = (s: string) => OWED.test(s.replace(OWED_ELSE, (m) => moneyPrinted(m, amount) ? m : " ")) && !PAID_OFF.test(s);
  if (said.length && said.every((s) => (CHARGED_BACK.test(s) || sentToThem(s, amount) || givenBack(s, amount) || ((FAILED.test(s) || owed(s)) && !nowPaid(s))) && !/\b(?:if|when|unless|should|(?<!\d[ \t]*)may(?![ \t]*\d)|might|would)\b/i.test(s))) return true;
  for (const line of lines.slice(i + 1, i + 4)) {
    if (/\d[.,]\d{2}\b|[$\u00a3\u20ac]\s?\d/.test(line.replace(/\b\d{1,4}[./-]\d{1,2}[./-]\d{2,4}\b/g, " "))) return false;
    if (STATUS_NOT_PAID.test(line)) return true;
  }
  return false;
}
const NOT_PAID = /\b(?:unpaid|not\s+(?:been\s+)?paid|returned|dishono(?:u)?red|bounced|reversed|rejected|declined)\b/i;
// "payment"/"paid" as words: "repayment" (a policy loan repaid) and "unpaid" never make a line about paying a premium.
const PAYING_LINE = /premium|contribution|payable|(?<![a-z])(?<!\blate\s)payments?|(?<![a-z])(?:pre)?paid(?![a-z])|total|amount\s+due|giro|instal|deducted\s+from\s+(?:your\s+|the\s+employee'?s?\s+)?(?:salary|pay(?!out)|payroll|wages)|(?:salary|payroll|wage)\s+deductions?|보험료|납입|保険料|保费|保費|pr[êé]mio(?!\s+(?:por|de)\s+sobreviv)|premio(?!\s+(?:por|de)\s+sobreviv)|\bprimas?(?:\s+(?:mensual|anual|neta|total|semestral|trimestral|[úu]nica|a\s+pagar)\b|\s*:)|mensalidade|cotisation|(?:y[ıi]ll[ıi]k|ayl[ıi]k|toplam|net|br[üu]t|[öo]denecek|pe[şs]in|taksit)\s+prim(?:i|ler[ıi]?)?\b(?!\s+(?:iade|muafiyet|indirim))|\bprim(?:i|ler[ıi]?)?\s*(?::|tutar[ıi]|bedel[ıi])|sk[łl]adk|ph[íi]\s+b[ảa]o\s+hi[ểe]m|t[ổo]ng\s+ph[íi]|ph[íi]\s+thanh\s+to[áa]n|s[ốo]\s+ti[ềe]n\s+thanh\s+to[áa]n|ασφ[άα]λιστρ|страхов(?:ая|ой|ую)\s+преми|страховой\s+взнос|(?<!leistungs)pr[äa]mie(?!n?(?:befreiung|r[üu]ckerstattung|frei))|(?<!eigen)beitrag(?!s?befreiung|s?r[üu]ckerstattung|sfrei)/i;
/** "You pay S$100 a month": what the household pays for the cover, by the month or year. The whole sentence, so a deductible, a
 * loan or a rent ("You pay S$3,500 a year before we pay anything") never counts (TE2). */
const YOU_PAY = /^\W*you(?:\s+will|['\u2019]ll)?\s+pay(?:\s+us)?\s+(?:[A-Z]{1,3}\s?)?[^\w\s]?\s?\d[\d,.]*\s+(?:(?:a|per|each|every)\s+(?:month|year|quarter|week)|monthly|yearly|annually)(?:\s+for\s+(?:this|your|the)\s+(?:(?:insurance\s+)?(?:cover|policy|plan)|insurance))?[\s.]*$/i;
/** A premium called a cost or a price: "Plan cost: US$143.00", "Annual cost: £320", "Your price for the year: £320", "Price:
 * S$20 a month", "Your cover costs S$20 a month". The line must be that label and its figure alone, and name the insurance or
 * say how often: "Purchase price", "Repair cost" and "Cost of treatment" are other sums. "Cost of insurance" is left out: in an
 * investment-linked plan it is a charge taken from the units, beside the premium. So is a bare "Rate": "Rate: S$500 per week"
 * is what an income plan pays (Critic). */
const COST_NAME = String.raw`(?:insurance|policy|plan|cover(?:age)?|protection)`, OFTEN = String.raw`(?:(?:a|per|each|every)\s+(?:month|year|quarter|week|annum)|p\.\s?a\.?|\/\s?(?:month|mth|mo|year|yr)|monthly|yearly|annually|quarterly)`;
const COST_FIGURE = String.raw`(?:[A-Z]{1,3}\s?)?[^\w\s]?\s?\d[\d,.]*(?:\s?[A-Z]{3})?`, COST_TAX = String.raw`(?:\s*,?\s*\(?(?:incl(?:uding|usive\s+of|\.)?)\s+(?:\d{1,2}(?:\.\d{1,2})?%\s*)?[^()\d\n]{2,30}\)?)?`;
const COST_LABEL = String.raw`(?:(?:your|the|total|full)\s+)*(?:(?:annual|yearly|monthly|quarterly)\s+(?:${COST_NAME}\s+)?(?:cost|price)|${COST_NAME}\s+(?:cost|price)|(?:cost|price)\s+(?:of|for)\s+(?:your|this)\s+${COST_NAME}|(?:cost|price)\s+for\s+(?:the|this)\s+(?:year|period)|(?:cost|price)\s+(?:per|a|each)\s+(?:month|year|quarter|annum)|(?:annual|yearly|monthly|quarterly)\s+(?:cost|price)\s+(?:of|for)\s+(?:(?:your|this|the)\s+)?(?:policy|plan|cover(?:age)?)|what\s+your\s+${COST_NAME}\s+costs?(?:\s+you)?)`;
const PREMIUM_AS_COST = new RegExp(String.raw`^\W*(?:${COST_LABEL}${COST_TAX}\s*(?::|=|-|–|\t|is|\s)\s*${COST_FIGURE}(?:\s*${OFTEN})?|(?:your\s+)?(?:cost|price|direct\s+debit)\s*[:=\t-]\s*${COST_FIGURE}\s*${OFTEN}|what\s+you(?:['’]ll|\s+will)?\s+pay\s*:?\s*${COST_FIGURE}\s*${OFTEN}|(?:your|this)\s+${COST_NAME}\s+costs?\s+(?:you\s+)?${COST_FIGURE}\s*${OFTEN}|(?:your\s+)?(?:new|renewal)\s+price(?:\s+is)?\s*:?\s*${COST_FIGURE}\s*(?:${OFTEN}|for\s+(?:the|this|your\s+next|the\s+next|the\s+coming)\s+year))${COST_TAX}[\s.]*$`, "i");
const COST_LABEL_ALONE = new RegExp(String.raw`^\W*${COST_LABEL}${COST_TAX}\s*:?\s*$`, "i"), COST_FIGURE_ALONE = new RegExp(String.raw`^\s*${COST_FIGURE}(?:\s*${OFTEN})?${COST_TAX}\s*$`, "i");
const premiumAsCost = (lines: readonly string[], i: number) => PREMIUM_AS_COST.test(lines[i].replace(/\s{2,}/g, "  ")) || (i > 0 && COST_FIGURE_ALONE.test(lines[i].trim()) && COST_LABEL_ALONE.test(lines[i - 1].trim()));
/** What the advice says the money was for, or came out of, when it is no premium: a hospital stay, an excess, a charge, the policy's
 * own value. Said anywhere on the page, but never in a sentence with a condition ("A charge may apply if ..."). */
const DEDUCTED_FOR_OTHER = /\b(?:for|as|purpose|reason|description|being|towards?|re)\b[^.\n]{0,40}\b(?:hospital(?:i[sz]ation)?(?!\s+(?:cash|income|plan|insurance|cover\w*|policy|benefits?|care))|treatments?|surgery|clinics?|consultations?|bills?|excess|co-?pay\w*|co-?insurance|deductibles?|charges?|duty|penalt(?:y|ies)|fines?|levy|top-?ups?|screenings?|arrears)\b|\bfrom\s+your\s+(?:[\p{L}'\u2019-]+\s+){0,2}?(?:payouts?|payment|proceeds|(?:policy|cash|account|fund|surrender)\s+value|units?|funds?|bonus(?:es)?|benefits?)\b/iu;
const deductedForOther = (text: string) => text.replace(/[ \t]{2,}/g, " ").split(/(?<=[.!?])\s+|\n/).some((l) => DEDUCTED_FOR_OTHER.test(l) && !/\b(?:if|when|unless|may|might|could|will|would|no|not)\b/i.test(l));
/** The figure stands under a column headed as the premium ("Premium | Frequency" over "S$100.00 | Monthly"): the heading in
 * the same place of the nearest row above with as many cells and no figure. */
const PREMIUM_COLUMN = /^(?:(?:your|total|annual|yearly|monthly|quarterly|half-?yearly|modal|gross|net|basic|regular|single|instal?lment|policy|current)\s+){0,3}(?:premiums?|contributions?)(?:\s+(?:payable|due|amount))?(?:\s*\([^)]*\))?$/i;
const tableCells = (line: string) => line.split(/\t+| {2,}|\s*\|\s*/).map((c) => c.trim()).filter(Boolean);
const figureOf = (cell: string) => (/\d/.test(cell) ? cell.replace(/[^\d.]/g, "").replace(/\.0+$/, "") : "");
/** The heading row of the premium column a line's table stands under, and which cell it is; null when there is none. */
function premiumColumn(lines: readonly string[], at: number): { head: number; column: number; heading: string } | null {
  const cells = tableCells(lines[at] ?? "");
  if (cells.length < 2) return null;
  for (let k = at - 1; k >= 0 && k >= at - 30; k--) {
    const above = tableCells(lines[k]);
    if (above.length !== cells.length) return null;
    if (above.some((c) => /\d/.test(c.replace(/\([^)]*\)/g, "")))) continue;
    const column = above.findIndex((c, i) => PREMIUM_COLUMN.test(c) && !/^total\s+(?:premiums|contributions)\b/i.test(c) && /\d/.test(cells[i]));
    return column < 0 ? null : { head: k, column, heading: above[column] };
  }
  return null;
}
/** Rates by age or a projection by year: what others pay, or this policy may cost later. */
const RATE_COLUMN = /^(?:(?:attained|entry|current)\s+)?age(?:\s+(?:band|group|range|(?:at\s+)?(?:next|last)\s+birthday).*)?$|^(?:(?:end\s+of\s+)?policy\s+)?year$/i;
function underPremiumColumn(lines: readonly string[], at: number, amount: number, payment: boolean): boolean {
  const found = premiumColumn(lines, at), cells = tableCells(lines[at] ?? "");
  if (!found || !(moneyPrinted(cells[found.column], amount) || moneyPrinted(`${found.heading} ${cells[found.column]}`, amount))) return false;
  // The row's own label says it is something else ("Cash value | S$4,000.00" in a table headed "Item | Premium").
  if (cells.some((c, i) => i !== found.column && !/\d/.test(c) && /\b(?:cash\s+value|surrender|sum\s+(?:insured|assured)|refund\w*|excess|deductible|discount|rebate|waive\w*|claims?|payout|riders?|add-?\s?ons?|optional)\b/i.test(c))) return false;
  if (/^(?:riders?|add-?\s?ons?|optional\b.*)$/i.test(tableCells(lines[found.head])[0])) return false;
  if (payment) return !/\b(?:overdue|outstanding|due|waived|pending|missed|failed|cancell?ed)\b/i.test(lines[at]);
  const figures = new Set<string>();
  for (let k = found.head + 1; k < lines.length; k++) { const row = tableCells(lines[k]); if (row.length !== cells.length) break; const f = figureOf(row[found.column]); if (f) figures.add(f); }
  // Several different premiums, one a benefit, a rider or an age: which is the policy's is not said, except by the row called
  // the total or the one that gives a frequency (Critic: "Hospital | S$80" beside "Death | S$120" is not the premium).
  if (figures.size > 1) return !RATE_COLUMN.test(tableCells(lines[found.head])[0]) && cells.some((c, i) => i !== found.column && (/^(?:grand\s+)?total\b/i.test(c) || FREQUENCIES.some(([, re]) => re.test(c))));
  return true;
}
/** A line of a premium table whose heading alone says "premium" ("Premium table (annual):" then "Basic plan BasicCare: SGD
 * 310"; TE2 #954). The heading is within the three lines above, prints no figure, ends with a colon or is short (eight words
 * at most), and is not about a waiver, a rate or a benefit ("Premium Waiver Benefit", "Premium rates"); every line between
 * it and this one prints money (rows of the same table). Pure. */
export function underPremiumHeading(lines: readonly string[], at: number): boolean {
  const money = /\d[\d,]*(?:\.\d+)?/;
  // The row itself, and every row between it and the heading, reads as a plan with its cost: a row naming a sum, a benefit
  // or a cover is what the policy pays, never the premium (Critic #964: "Sum Assured SGD 100,000" under "Premium Summary").
  // A rider's row in a premium table is named after what it covers ("Critical Illness Rider", "Ward Rider", "Co-pay Rider"):
  // a cover word in that name is allowed, but a sum, limit, value, benefit or death is never a premium.
  const AMOUNT_WORD = /\b(?:sums?|insured|assured|limits?|maximum|cash|surrender|value|payouts?|claims?|deductible|excess|benefits?|death)\b/i;
  // A row whose label names a bonus, dividend, interest, rebate, coupon or maturity amount is paid to the household, never a
  // premium (Critic on #1245): the word ends the label ("Reversionary bonus:", "Cash dividend", "Premium rebate") or says
  // what was done with it ("Interest credited", "Bonus paid on…", "Interest on premiums"). A plan named with it ("Bonus
  // Builder 10", "Dividend Life", "Maturity Plus Saver", "… (after loyalty rebate)") is a plan (TE2 on #1248). Such a row is
  // left out on its own; the rows after it under the same heading are still read (it does not end the table).
  const payoutRow = (line: string) => /\b(?:bonus(?:es)?|dividends?|interest|rebates?|coupons?|maturity)(?:\s+(?:paid|credited|declared|payable|amount|payout|on|of|for)\b.*)?$/i
    .test(line.replace(/\([^)]*\)/g, " ").split(/:|S\$|SGD|US\$|\$|\d/)[0].trim());
  const COVER_WORD = /\b(?:cover(?:age|ed)?|tpd|disabilit\w*|critical|illness|hospital\w*|co-?\s?(?:pay\w*|insurance)|room|board|ward|surg\w*|outpatient|inpatient|treatment|expenses?|accident\w*)\b/i;
  // The cover word is part of the rider's name only when it comes before "rider" ("Critical Illness Rider", Critic #964).
  const RIDER_NAMED = /\b(?:cover(?:age|ed)?|tpd|disabilit\w*|critical|illness|hospital\w*|co-?\s?(?:pay\w*|insurance)|room|board|ward|surg\w*|outpatient|inpatient|treatment|accident\w*)\b[^:\d]*?\b(?:riders?|supplement(?:ary)?|add-?on)\b/i;
  const pays = (line: string) => AMOUNT_WORD.test(line) || (COVER_WORD.test(line) && !(RIDER_NAMED.test(line) && !COVER_WORD.test(line.replace(RIDER_NAMED, ""))));
  if (pays(lines[at] ?? "") || payoutRow(lines[at] ?? "")) return false;
  for (let j = at - 1; j >= Math.max(0, at - 3); j--) {
    const line = lines[j].trim();
    if (!line) return false;
    // A year is no money ("Premiums paid in 2026:"; TE2 round 96 #2).
    if (money.test(line.replace(/\([^)]*\)/g, "").replace(/\b(?:19|20)\d{2}\b/g, ""))) { if (pays(line)) return false; continue; }
    // A heading of a premium table: "premium" and a table or period word ("Premium table (annual):", "Annual Premiums").
    // Or premiums paid in a year ("Premiums paid in 2026:", "Premiums paid this year").
    return /\b(?:premiums?|contributions?)\b/i.test(line) && /\b(?:table|annual(?:ly)?|monthly|yearly|quarterly|half[\s-]?yearly|schedule|payable)\b|\bpaid\s+(?:in\s+(?:19|20)\d{2}|this\s+year|for\s+(?:19|20)\d{2})\b|\(\s*(?:annual|monthly|yearly|p\.?\s?a\.?)\s*\)/i.test(line)
      && !/\b(?:waiv\w*|rates?|benefits?|refund\w*|return\w*|holiday|loan|summary)\b/i.test(line)
      && (/:\s*$/.test(line) || line.split(/\s+/).length <= 8);
  }
  return false;
}

/** A payment frequency the document contradicts: its premium lines print a frequency, and never this one. */
export function frequencyContradicted(fullText: string, frequency: string) {
  const f = frequency.toLowerCase();
  const mine = /half|semi/.test(f) ? FREQUENCIES.find(([k]) => k === "half") : FREQUENCIES.find(([k]) => f.includes(k) || (k === "annual" && /year/.test(f)));
  if (!mine) return false;
  const lines = fullText.split("\n");
  // "S$100.00 | Monthly" under "Premium | Frequency" prints the premium's frequency too (Critic).
  const premiumLines = lines.filter((line, i) => /premium|contribution|instal|payable|payment|giro/i.test(line) || feePremiumLine(line) || YOU_PAY.test(line) || premiumAsCost(lines, i) || !!premiumColumn(lines, i)).join("\n");
  const printed = FREQUENCIES.filter(([, re]) => re.test(premiumLines)).map(([k]) => k);
  return printed.length > 0 && !printed.includes(mine[0]);
}

/** Lines of the document's own pages (not a synthetic control block). */
function contentLines(pages: Page[]) {
  return pages.flatMap((p) => p.text.split("\n")).map((l) => l.replace(/\t/g, " ").replace(/\s+/g, " ").trim()).filter((l) => l && !/DPTEST-|^[A-Za-z0-9+/=]{40,}$/.test(l));
}
const TITLE_KINDS = /\s+[-–:]\s+(?:policy\s+schedule|schedule|certificate|policy|statement|benefit\s+illustration|policy\s+illustration|illustration|renewal|notice|endorsement|summary)\b/i;
/** The product a document names in its own title line ("MEDIGUARD INTEGRATED SHIELD - POLICY SCHEDULE"). */
const KIND_FIRST = /^(?:notice\s+of\s+lapse|lapse\s+notice|renewal\s+notice|premium\s+notice|premium\s+reminder|grace\s+period\s+reminder|reminder|annual\s+statement|statement)\s*[-–:]\s*(.+)$/i;
/** A line that is nothing but the kind of document ("POLICY SCHEDULE") under a title line. */
const KIND_ONLY = /^(?:policy\s+schedule|schedule(?:\s+of\s+insurance)?|certificate(?:\s+of\s+insurance)?|policy\s+certificate|policy\s+statement|annual\s+statement|benefit\s+illustration|policy\s+illustration|endorsement|renewal\s+(?:notice|certificate))$/i;
/** The document's own lines with its contents entries left out: a line with dot leaders ("Policy schedule ...... 3") or a
 * page number after a tab ("2. SafeTrip Plus - Policy Schedule<tab>5"), and, under a "Contents" heading, its entries: a
 * line ending in a page number ("Claims 9", "Claims p. 9"), a numbered line ("1<tab>Who is covered?"), a page number
 * alone ("pg 2", "5"), or a line followed by one. The block ends at a blank line or the first line that is no entry, so
 * a title printed below a contents box still names the document. A contents entry names a section further on, never
 * the document. */
function linesWithoutContents(pages: Page[]): string[] {
  const out: string[] = [];
  const pageNumberOnly = (l: string) => /^(?:p(?:age|g)?\.?\s*)?\d{1,3}$/i.test(l);
  for (const p of pages) {
    const raws = p.text.split("\n");
    let inContents = false;
    for (const [i, raw] of raws.entries()) {
      const line = raw.replace(/\t/g, " ").replace(/\s+/g, " ").trim();
      if (!line) { inContents = false; continue; }
      if (/DPTEST-|^[A-Za-z0-9+/=]{40,}$/.test(line)) continue;
      if (/^(?:table\s+of\s+)?contents:?$/i.test(line)) { inContents = true; continue; }
      if (/\.{3,}|…/.test(raw) || /\t\s*(?:p(?:age|g)\.?\s*)?\d{1,3}\s*$/i.test(raw)) continue;
      if (inContents) {
        const nextRaw = raws[i + 1] ?? "";
        const next = nextRaw.replace(/\s+/g, " ").trim();
        // A page number after a gap or a "p." ("Claims  9", "Claims p. 9") is an entry's; after a single space
        // ("Schedule 2") only when the next line is an entry too, so a title ending in a number ("SECURE LIFE 65")
        // above its kind line is the document's own.
        const strong = (r: string) => /(?:\s{2,}|\t|\s(?:p(?:age|g)?\.?\s*))\d{1,3}\s*$/i.test(r) || /^\d{1,2}(?:\.|\t|\s)/.test(r.trim()) || pageNumberOnly(r.replace(/\s+/g, " ").trim());
        const weak = (r: string) => /\s\d{1,3}\s*$/.test(r);
        const entry = strong(raw) || pageNumberOnly(next) || (weak(raw) && (strong(nextRaw) || weak(nextRaw)));
        if (entry) continue;
        inContents = false;
      }
      out.push(line);
    }
  }
  return out;
}
export function titleProductName(pages: Page[]): string | null {
  const lines = linesWithoutContents(pages).slice(0, 40);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Round 13: a title printed over two lines ("SHIELDCARE PREMIER - Integrated Shield Plan" / "POLICY SCHEDULE").
    const twoLine = lines[i + 1] && KIND_ONLY.test(lines[i + 1]) && /[A-Za-z]{3}/.test(line) && !/\t/.test(line) ? line.split(/\s+[-–:]\s+/)[0] : null;
    const m = twoLine ? null : line.match(TITLE_KINDS);
    const first = m || twoLine ? null : line.match(KIND_FIRST);
    if ((!m || m.index == null) && !first && !twoLine) continue;
    const name = (twoLine ?? (first ? first[1] : line.slice(0, m!.index))).trim();
    // A rider's own schedule ("SHIELDCARE PLUS RIDER - SCHEDULE OF BENEFITS") does not name the document's product.
    if (/\brider\s*$/i.test(name) || (m && /^\s*[-–:]\s*schedule\s+of\s+benefits\b/i.test(line.slice(m.index!)))) continue;
    if (name.length < 4 || name.length > 70 || /\b(?:insurance|assurance)\s*\(|^(?:dear|page|item)\b/i.test(name) || looksLikeInjectedInstruction(name)) continue;
    // Round 7 (port): a letterhead or address line above the title ("Policy
    // Services | 8 Kranji Link Singapore 739000") is not the product's name.
    if (/\||\b\d{6}\b|\b(?:pte|ltd|berhad|limited|services|tel|fax|www|email)\b|@/i.test(name)) continue;
    return name === name.toUpperCase() ? name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : name;
  }
  return null;
}
/** Round 7 (port): the product a PDF's Title property names ("LifeShield Protect -
 * Endorsement No. 2", "Notice of Lapse - Lotus Whole Life Plan"). */
export function productFromDocumentTitle(title: string | null | undefined): string | null {
  const parts = String(title ?? "").replace(/\\?\(scanned\\?\)/gi, "").split(/\s+[-–:|]\s+/).map((x) => x.trim()).filter(Boolean);
  const kind = /^(?:notice of lapse|lapse notice|confirmation of reinstatement|reinstatement|official receipt|receipt|premium (?:notice|reminder)|renewal notice|annual statement|statement|policy (?:schedule|summary|data page|illustration summary|contract summary|statement)|schedule(?: \d{4})?|certificate|rider schedule|endorsement(?: no\.? ?\d+)?|benefit summary|policy schedule \(\d{4}\)|employee benefits booklet.*)$/i;
  const name = parts.find((p) => !kind.test(p)) ?? null;
  if (!name || name.length < 4 || name.length > 70 || looksLikeInjectedInstruction(name)) return null;
  return name.replace(/\s+(?:certificate|schedule|policy)$/i, "").trim();
}
/** The insurer a document's letterhead prints (its first line naming an insurer). A line carrying a money figure, a
 * thousands figure or a percentage ("General dental  $900", "Life Cover  AUD 850,000") is a row of the document, never its
 * letterhead; a registration number ("Reg. No. 199002477Z") is not a figure (new-user
 * walkthrough, 31 Oct: a health fund's membership certificate was filed under the insurer "General dental $900"). */
const PERSON_LABEL = /^\s*(?:(?:name\s+of\s+(?:the\s+)?)?(?:life|lives)\s+(?:assured|insured|covered)|insured(?:\s+(?:person|life|member|child|spouse))?|assured|policy\s*(?:holder|owner)|proposer|payer|owner|member|employee|dependants?|spouse|child(?:ren)?|beneficiar(?:y|ies)|nominee)\b\s*(?:\(\w+\))?(?:\s*:|\s+[\-\u2013]|\s*$)/i;
export function letterheadInsurer(pages: Page[]): string | null {
  for (const line of contentLines(pages).slice(0, 12)) {
    if (line.length > 70 || /\bpage\s+\d|synthetic|policy|dear\b/i.test(line)) continue;
    // A person's label ("Life Assured: Grace Lee", "Life Insured", "Insured Person") is never the letterhead: "Life" there
    // names the person's role, not an insurer (TE2 #954: a rider with no "Issued by" line was filed under "Life Assured: ...").
    if (PERSON_LABEL.test(line)) continue;
    if (/[$€£¥₹₱]\s?\d|\d\s?[$€£]|\b(?:[A-Z]{3}|RM)\s?\d[\d,.]*\b|\d{1,3}(?:[,.]\d{3})+|\b\d+(?:\.\d+)?\s?%/.test(line)) continue;
    if (/\b(?:insurance|assurance|life|general|mutual|takaful|insurer|insurers|health\s+fund|friendly\s+society|underwriters?)\b/i.test(line)) return line;
  }
  return null;
}

/** A relationship or plan hint ("spouse", "Plan A") printed within two lines of the person's name. */
function hintNearName(pages: Page[], name: string, hint: string) {
  const words = nameKey(hint).split(" ").filter((w) => w.length > 1 && !["the", "of", "and"].includes(w));
  if (!words.length) return false;
  for (const page of pages) {
    const lines = page.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (!personPrinted(lines[i], name)) continue;
      const near = nameKey(lines.slice(Math.max(0, i - 2), i + 3).join(" ")).split(" ");
      if (words.every((w) => near.includes(w) || near.some((n) => n.startsWith(w) || w.startsWith(n) && n.length >= 4))) return true;
    }
  }
  return false;
}

/** One coverage: its evidence is on its own page, the person is named on that
 * page, and the amount is printed as money in the evidence (or on the line
 * that carries it). Anything less is kept as unverified, which the chat never
 * states as a figure. */
function checkCoverage<C extends PolicyExtraction["insuredPeople"][number]["coverages"][number]>(coverage: C, person: string, pageText: Map<number, string>, imageCurrency: Map<number, string> = new Map(), householdCurrency: Map<number, HouseholdPageCurrency> = new Map()): C {
  const text = coverage.sourcePage != null ? pageText.get(coverage.sourcePage) ?? "" : "";
  const evidence = String(coverage.evidenceText ?? "");
  let ok = !!text && evidence.trim().length >= 3 && !looksLikeInjectedInstruction(evidence) && personPrinted(text, person);
  let fromHousehold: HouseholdPageCurrency | null = null;
  if (ok) {
    const span = locatePassage(text, evidence);
    const lines = text.split("\n");
    const near = span ? null : closestLines(lines, evidence);
    const evidenceLines = span ? lines.filter((line, i) => { const start = lines.slice(0, i).join("\n").length + (i ? 1 : 0); return start <= span.end && start + line.length >= span.start; })
      : near!.lines;
    // Lines with different labels tied as the closest to the citation: each must print the figure (closestLines).
    const onEvidence = (f: (line: string) => boolean) => near?.all ? evidenceLines.every(f) : evidenceLines.some(f);
    if (!evidenceLines.length) ok = false;
    else if (coverage.amount != null) {
      ok = onEvidence((line) => moneyPrinted(line, Number(coverage.amount)) && (!coverage.currency || currencyOk(line, coverage.currency, Number(coverage.amount))));
      // A page whose text layer prints no currency, confirmed against its image, which prints one (lib/documents/image-currency):
      // a money-shaped figure on the evidence line is confirmed only in exactly that currency (Critic #417 C1, C2).
      const code = coverage.sourcePage != null ? imageCurrency.get(coverage.sourcePage) : undefined;
      if (!ok && code && (coverage.currency ?? "").toUpperCase() === code) ok = onEvidence((line) => moneyShapedFigure(line, Number(coverage.amount)));
      // A document that names no other currency anywhere (text or image), on a page whose image gave none: the household's
      // own currency, on the same terms -- a money-shaped figure on the cover's own evidence line, and a reading that gave
      // no currency or that same one (lib/documents/household-currency).
      const own = coverage.sourcePage != null && !code ? householdCurrency.get(coverage.sourcePage) : undefined;
      if (!ok && own && (!coverage.currency || coverage.currency.toUpperCase() === own.code) && onEvidence((line) => moneyShapedFigure(line, Number(coverage.amount)))) {
        ok = true; fromHousehold = own;
      }
      // A figure confirmed as money with no currency of its own (a reading that gave none on a line that prints the
      // household's own mark) takes it on the same page terms; a page naming any other currency is never in the map. A bare "$"
      // is read in the household's own currency.
      else if (ok && !coverage.currency && own) fromHousehold = own;
    }
  }
  const notes = coverage.notes && !looksLikeInjectedInstruction(coverage.notes) && (!text || readerTextSupported(text, coverage.notes)) ? coverage.notes : null;
  // A premium-waiver rider pays the premiums, never a sum: its figure (the premium it waives) is never a cover amount, and
  // the line is kept with no amount (lib/documents/waiver-rider; Live tester, 12 Nov).
  if (coverage.amount != null && namesWaiverRider(coverage.productName, coverage.evidenceText))
    return { ...coverage, amount: null, notes: [notes, WAIVER_RIDER_NOTE].filter(Boolean).join(" · "), evidenceVerified: ok && coverage.evidenceVerified === true };
  // A figure its page prints only as what another scheme or plan pays, a total with another plan, an example, a projection
  // or a premium, or any figure on a sample page, is never this person's cover amount (lib/documents/own-figure).
  if (OWN_FIGURE_CHECKS.on && coverage.amount != null && text) {
    const why = specimenPage(text) ? "a sample page" : amountOnlyInContext(text, Number(coverage.amount), { premium: true });
    if (why) return { ...coverage, amount: null, notes: [notes, "Not shown as cover: the page prints this figure only as " + (why === "a sample page" ? why : figureContextWords(why)) + "."].filter(Boolean).join(" · "), evidenceVerified: false };
  }
  // A sum on a page that says its sum insured is not what is paid (a bonus base, lib/documents/notional-sum) is kept as a
  // line with no amount: the cover is held, its figure is never a cover amount (Home, Coverage, chat, claims).
  if (coverage.amount != null && printsNotionalSum(text) && !RIDER_NAME.test(`${coverage.productName ?? ""} ${coverage.evidenceText ?? ""}`))
    return { ...coverage, amount: null, notes: [notes, NOTIONAL_SUM_NOTE].filter(Boolean).join(" · "), evidenceVerified: ok && coverage.evidenceVerified === true };
  // A decreasing cover's printed sum is its starting figure (lib/documents/falling-sum): held, with no amount used.
  if (coverage.amount != null && fallingSum({ names: [coverage.productName, coverage.category], line: coverage.evidenceText, rider: RIDER_NAME.test(`${coverage.productName ?? ""} ${coverage.evidenceText ?? ""}`) }, text))
    return { ...coverage, amount: null, notes: [notes, FALLING_SUM_NOTE].filter(Boolean).join(" · "), evidenceVerified: ok && coverage.evidenceVerified === true };
  if (fromHousehold && ok && coverage.evidenceVerified === true)
    return { ...coverage, currency: fromHousehold.code, notes: (fromHousehold.stated ? [notes] : [notes, HOUSEHOLD_CURRENCY_NOTE]).filter(Boolean).join(" · ") || null, evidenceVerified: true };
  return { ...coverage, notes, evidenceVerified: ok && coverage.evidenceVerified === true };
}
/** A label's own words, in order: no figures, and no "[amount not checked]" the page check left where it could not confirm
 * a figure. */
const labelWords = (t: string) => nameKey(String(t ?? "").split(NOT_CHECKED).join(" ")
  // A dotted initialism is one word: "T.P.D." is "TPD" (TE #422 V24).
  .replace(/(?<![A-Za-z])((?:[A-Za-z]\.){2,}[A-Za-z]?)(?![A-Za-z])/g, (m) => m.replace(/\./g, ""))).split(" ").filter((w) => w.length > 1 && !/\d/.test(w));
const LINKING_WORDS = new Set(["and", "of", "the", "for", "on", "in", "or"]);
/** How a citation's label words sit in a page line's label. A cited word matches a word the line prints, or is the
 * initialism of a run of the line's words, case-insensitive and leaving out linking words ("TPD" for "Total and Permanent
 * Disability", "CI" for "Critical Illness", TE #422 V11). `covered` counts the line's words the matches account for. */
function labelMatch(want: string[], line: string) {
  const words = labelWords(line), have = new Set(words), content = words.filter((w) => !LINKING_WORDS.has(w));
  const runs = new Map<string, number>();
  for (let i = 0; i < content.length; i++) for (let n = 2; n <= 6 && i + n <= content.length; n++) {
    const key = content.slice(i, i + n).map((w) => w[0]).join("");
    if (!runs.has(key)) runs.set(key, n);
  }
  let matched = 0, covered = 0;
  for (const w of new Set(want)) {
    if (have.has(w)) { matched++; covered++; }
    else if (w.length >= 2 && w.length <= 6 && /^[a-z]+$/.test(w) && runs.has(w)) { matched++; covered += runs.get(w)!; }
  }
  return { matched, covered: Math.min(covered, have.size), size: have.size };
}
/** How much of a cited line a page line holds, when the citation is not found word for word (spacing, a tab read as a
 * space, an abbreviated label). The figures count toward the share, but never alone: the line must also hold at least half
 * of the citation's own words (its label). Else another line that prints the same figure stands in for the cited one
 * ("Death S$250,000" confirmed from "Total Permanent Disability S$250,000" once the page check marked the Death line's
 * figure as not checked, TE #417 N11m), and a wrong amount is confirmed. A citation with no words of its own is never
 * matched this way. */
function tokenShare(line: string, evidence: string) {
  const want = [...new Set(nameKey(evidence).split(" ").filter((t) => t.length > 1))];
  if (!want.length) return 0;
  const words = [...new Set(labelWords(evidence))];
  if (!words.length) return 0;
  const { matched } = labelMatch(words, line);
  if (matched * 2 < words.length) return 0;
  const have = new Set(nameKey(line).split(" "));
  const figures = want.filter((t) => /\d/.test(t));
  return (matched + figures.filter((t) => have.has(t)).length) / (words.length + figures.length);
}
/** The page lines a citation not found word for word stands for: of the lines that name at least half of its words, only
 * those whose label is closest to the citation's own words (word Jaccard, an initialism counting for the words it spells).
 * Another cover whose label holds the same words or more ("Sum Assured (TPD)" for "Sum Assured Death", "Accidental Death
 * Benefit" for "Death Benefit") never stands in for the cover's own line while that line is on the page (Critic #422 G1,
 * G2). `all` is set when lines with different labels tie: then every one of them must print the figure, as which cover
 * the citation meant is not known ("CI" for both "Critical Illness" and "Cancer Insurance"). */
function closestLines(lines: string[], evidence: string): { lines: string[]; all: boolean } {
  const want = [...new Set(labelWords(evidence))];
  if (!want.length) return { lines: [], all: false };
  // The closest label is chosen among the lines that hold the citation's figures and the lines whose figure the page check
  // could not confirm: the cover's own line with "[amount not checked]" still wins over another cover's line, and then
  // confirms nothing. A heading or plan line with no figure ("Plan: Heron Guard Death Cover") never competes, so it cannot
  // hide the row below it (Critic #422 R1).
  const scored = lines.flatMap((line) => {
    if (!line.includes(NOT_CHECKED) && tokenShare(line, evidence) < 0.7) return [];
    const m = labelMatch(want, line);
    return m.matched * 2 < want.length ? [] : [{ line, score: m.matched / (want.length + m.size - m.covered || 1) }];
  });
  const best = Math.max(0, ...scored.map((x) => x.score));
  const top = scored.filter((x) => x.score === best).map((x) => x.line);
  // Then the closest lines must also hold the citation's figures (tokenShare); one that does not confirms nothing.
  const all = new Set(top.map((l) => labelWords(l).join(" "))).size > 1;
  const held = top.filter((line) => tokenShare(line, evidence) >= 0.7);
  return { lines: all && held.length < top.length ? [] : held, all };
}
function currencyOk(line: string, currency: string, amount: number) {
  const code = currency.toUpperCase();
  // "TT$100,000" and "KSh 500,000" name their own currency: a reading in any other is not what the line prints. The sign on the
  // figure itself decides; a conversion beside it ("$500,000 (KSh 49,000,000)") says nothing of it (Critic 2 on #1597).
  const beside = [...line.matchAll(new RegExp(String.raw`(?<![\d.,])${digitsPattern(amount)}(?!\d|[.,]\d)`, "g"))].map((m) => /\S*[ \u00a0]?$/.exec(line.slice(0, m.index))![0]);
  const signs = beside.map((sign) => letteredSignCurrency(sign + "1"));
  if (!signs.includes(code) && !beside.some((sign, i) => !signs[i] && /\p{Sc}[ \u00a0]?$/u.test(sign))) {
    if (signs.some(Boolean)) return false;
    const lettered = letteredSignCurrency(line);
    if (lettered && lettered !== code && !new RegExp(String.raw`(?<![A-Za-z])${code}(?![A-Za-z])`).test(line) && !currenciesIn(line).has(code)) return false;
  }
  if (code === "SGD") return /S\$|(?<![A-Za-z])SGD(?![A-Za-z])|SG\$/i.test(line) || new RegExp(GLUED_CODE("SGD")).test(line)
    || !(/US\$|(?<![A-Za-z])(?:USD|RM|MYR)(?![A-Za-z])|€|£|(?<![A-Za-z])(?:HK|NZ|NT|MX|A|B|C|R|Z)\$/i.test(line) || new RegExp(GLUED_CODE("USD|RM|MYR")).test(line));
  if (code === "USD") return /US\$|(?<![A-Za-z])USD(?![A-Za-z])/i.test(line) || new RegExp(GLUED_CODE("USD")).test(line);
  return true;
}

// ---------------------------------------------------------------------------
// Benefit and ledger rows read by a model
// ---------------------------------------------------------------------------
const DAILY_WORDS = /\bper\s+(?:day|night)\b|\ba\s+(?:day|night)\b|\beach\s+(?:day|night)\b|\bdaily\b/i;
/** A model-read payout row: its figure is printed in its quote in the unit it claims. */
export function rowFigureSupported(passage: string, kind: "lump_sum" | "per_day" | "per_month" | "percent_of_sum" | "reimbursement_cap" | "stated" | "fixed" | "daily" | "expense_cap" | "sum_insured" | "none", amount: number | null | undefined) {
  if (amount == null || kind === "stated" || kind === "none") return true;
  if (kind === "percent_of_sum" || kind === "sum_insured") return amountAppears(passage, amount, "fraction");
  if (!moneyPrinted(passage, amount) && !percentOfPrinted(passage, amount)) return false;
  const daily = dailyRatePrinted(passage, amount);
  if (kind === "per_day" || kind === "daily") return daily;
  if (kind === "per_month") return /\bper\s+month\b|\bmonthly\b|\ba\s+month\b/i.test(passage);
  // A lump sum or a limit is never a figure the page prints as a daily rate.
  return !daily || !DAILY_WORDS.test(passage.replace(/up\s+to[^.]*$/i, ""));
}
/** A sum the passage states as a percentage of a printed amount ("25% of S$5,000" is S$1,250). */
function percentOfPrinted(passage: string, amount: number) {
  for (const m of String(passage ?? "").matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s*of\s*(?:the\s+)?(?:[A-Z]{0,3}\$|[A-Z]{3}\s?)\s?([\d,]+(?:\.\d{1,2})?)/gi))
    if (Math.abs(Math.round(Number(m[2].replace(/,/g, "")) * Number(m[1])) / 100 - amount) < 0.005) return true;
  return false;
}
const EVENT_WORDS: Record<string, RegExp> = {
  death: /\bdeath|\bdie|\bdied|\blife\b|fatal|\bdeceased/i,
  accidental_death: /accident|death|\bdie/i,
  tpd: /disab|tpd|permanent/i,
  terminal_illness: /terminal/i,
  critical_illness: /critical|\bci\b|cancer|illness|dread/i,
  early_critical_illness: /early|critical|\bci\b/i,
  hospital_daily_cash: /hospital|cash|daily|per\s+day|income/i,
  icu_daily_cash: /icu|intensive/i,
  surgery: /surg|operat/i,
  fracture: /fractur|bone/i,
  dismemberment: /loss\s+of|dismember|limb|sight|hearing|speech/i,
  accidental_disablement: /disabl|disab/i,
  travel_delay: /delay/i,
  trip_cancellation: /cancel|curtail|postpone/i,
  baggage: /baggage|luggage|belonging|personal\s+effects/i,
  travel_medical: /medical|overseas|hospital|treatment/i,
  motor_damage: /vehicle|car|motor|damage|repair|windscreen/i,
  home_damage: /home|contents|fire|property|damage|household/i,
  maturity: /maturity|matur|survival|endow/i,
  ambulance: /ambulance/i,
};
/** The event a ledger row claims is one its own words can name. */
export function eventSupported(eventType: string, words: string) {
  const re = EVENT_WORDS[eventType];
  return !re || re.test(words);
}
