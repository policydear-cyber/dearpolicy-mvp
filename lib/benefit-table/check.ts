/** The benefit table, step 1b: the server's checks on one document's reading. Pure.
 *
 * A row is kept only when its own words are printed in this document: the quote is found on a stored page (the page
 * shown is where it was found, never the model's page number), every figure the row carries is printed in that quote,
 * and a fixed base ("% of S$5,000") is printed on the same page. A cover row also needs the person's name printed on
 * its page. A currency is only one the quote (or the base, or a currency the page declares for its table) prints; a
 * bare "$" stays unresolved. A condition is kept only when its words are printed in this document. Everything dropped
 * is listed with the reason, so a reading can be audited. */
import { inThousands } from "@/lib/benefit-table/in-thousands";
import { setsDeathBenefit, wholeSumChange, type NewSum, type WholeSum } from "@/lib/benefit-table/sum-amendment";
import { normalizePersonName } from "@/lib/insurance";
import { DOT_MARKET, SCALE_WORD, printedNumber as scaledFigure, scaleOf } from "@/lib/format/printed-number";
import { categoryOfBenefit } from "@/lib/coverage/table-figures";
import { amountRange } from "./amount-range";
import { lineAmounts } from "@/lib/policies/line-person";
import { carriesOn, ownWords } from "./own-words";
import { figuresDifferByPlan, planCellRun } from "@/lib/insurance/scale-limit";
import { planTypeOfPages, type PlanType } from "@/lib/coverage/plan-type";
import { nameOnPage, otherLife } from "./lives";
import { OWN_FIGURE_CHECKS, amountOnlyInContext, figureContextWords, personOnlyInExample, specimenHeading, specimenPage } from "@/lib/documents/own-figure";
import { statedCurrencyCode } from "@/lib/policies/benefit-rows";
import { ANY_MONEY_FIGURE, ISO_CODES, MONEY_SIGN, anyMoneyFigures, markedFigures } from "@/lib/format/currency";
import { printedDay } from "./dates";
import { eachPersonLine, noOneLeftOut } from "./each-person-line";
import { oneThing, thingRow, type ThingInsured } from "./thing-insured";
import { payPartLines } from "./pay-part";
import { lineBelow } from "./line-below";
import { childColumn, childLimitIn, printedLife, withoutChildLimit, type ChildLimit, type PrintedLife, childLimitNotes, childShareAllowed } from "./child-limit";
import { ageStep, mayChangeStep, takesStepBack, type AgeStep } from "@/lib/documents/age-step";
import type { PaidPart } from "@/lib/documents/paid-part";
import { fallingSum, saysStartingSum } from "@/lib/documents/falling-sum";
import { RIDER_NAME, printsNotionalSum } from "@/lib/documents/notional-sum";
import { namesWaiverRider } from "@/lib/documents/waiver-rider";
import { NOT_CHECKED as NOT_CHECKED_MARK } from "@/lib/documents/layout-check";
import { printedRoles, type Role } from "./roles";
import { NO_SCALE_AFTER, printedNumber } from "@/lib/format/printed-number";
import { CAPPED, ORDINAL_DAY, locateQuote, pageCurrency, scheduleFigure, type Found } from "@/lib/simple-chat/verify";
import type { Household, HouseholdDocument } from "@/lib/simple-chat/library";
import { moneyCapPrinted, ownRowText, printedOnlyAsCount } from "./own-row";
import { BASES, DOCUMENT_KINDS, PAYS, PERCENT_OF, PERIODS, type ReadBenefit, type ReadCover, type Reading } from "./reading";
import { notInForceOnPage, notTakenOnPage, printsInForceRow } from "./row-status";
import { lapseIsFor, lapsedStatus, printedPolicyLapse } from "@/lib/policies/printed-lapse";
import { rowSectionCode, rowSectionNumber } from "./section-id";
import { takenOffFor, takenOffSentences } from "./taken-off";

/** A money figure with its sign; a sign is never the end of a word ("FORM 2", "ARM 2"). */
const MONEY = String.raw`(?:(?<![A-Za-z])(?:S\$|US\$|A\$|HK\$|RM)|£|€|(?<![A-Za-z$])\$|\b(?:SGD|USD|MYR|GBP|EUR|AUD|HKD))\s?\d[\d,]*(?:\.\d+)?`;
/** A money cell and the unit printed right after it ("S$200 per day", "S$50/night", "S$100 each", "daily"). */
const UNIT_AFTER = String.raw`(?:\s*(?:\/\s*(day|night|week|month|year|trip)s?\b|(?:per|every)\s+(?:\d+\s+)?([a-z]+)|(each(?:\s+(?:day|night|week|month|year|trip|visit))?)\b|(daily|weekly|monthly|yearly|annually)\b|a\s+(day|night|week|month|year)\b))?`;
const MONEY_WITH_UNIT = new RegExp("(" + MONEY + ")" + UNIT_AFTER, "gi");
const UNIT_NAME: Record<string, string> = { daily: "day", weekly: "week", monthly: "month", yearly: "year", annually: "year", annum: "year", annual: "year", each: "item", item: "item" };
const IN_MILLIONS = new RegExp(MONEY + String.raw`\s?(?:million|mil|mn|m|billion|bn|k)(?![A-Za-z0-9])`, "gi");
/** Whether the excerpt's line that prints this figure is a row of plan figures (Critic R364, TE pr364): the figure is
 * one of two or more different figures in one unit ("S$5,000 S$10,000", "S$100 per day | S$200 per day", "S$50/night or
 * S$80/night"), however the cells are separated. Figures in different units are a rate and its cap ("S$200 per day up
 * to S$8,000", "S$200 per day S$20,000 per year", "S$100 every 6 hours up to S$1,000"); a sum and its premium, or figures in different currencies, are set
 * aside by figuresDifferByPlan. */
function plansOnValueLine(excerpt: string, value: number): boolean {
  const lines = excerpt.split("\n").filter((l) => printsNumber(l, value));
  return (lines.length ? lines : [excerpt]).some((printed) => {
    // "S$1.5 million S$2 million": written out, so two plans' sums are seen as two (probe, 26 Dec: the first was shown as this person's).
    const line = printed.replace(IN_MILLIONS, (all) => { const [n, ...more] = numbersIn(all); return n == null || more.length ? all : all.replace(/\d.*$/s, String(n)); });
    const cells = [...line.matchAll(MONEY_WITH_UNIT)].map((m) => {
      // "each night" is a nightly rate; "each" alone is per item.
      const unit = (m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? "").toLowerCase().replace(/^each\s+/, "").replace(/s$/, "");
      // A figure after "up to" or "maximum" is a cap, whatever its unit.
      const cap = /\b(?:up to|maximum(?: of)?|max\.?|capped at|limit of)\s*$/i.test(line.slice(0, m.index));
      return { text: m[1], start: m.index!, end: m.index! + m[0].length, amount: Number(m[1].replace(/^[^\d]*/, "").replace(/,/g, "")), unit: cap ? "cap" : UNIT_NAME[unit] ?? unit };
    });
    // "S$5,000, S$1,000 any one item": a smaller figure after a comma, for one item, is a limit within the sum. With only a
    // space, "|" or "or" before it, or for a trip or an accident, it is another plan's (Critic, L15).
    cells.forEach((c, i) => { if (i && !c.unit && c.amount < cells[i - 1].amount && /\d\s*[,;(]\s*$/.test(line.slice(cells[i - 1].start, c.start)) && /^\s*(?:for\s+)?any\s+(?:one|single)\s+(?:item|article|piece)\b/i.test(line.slice(c.end))) c.unit = "item"; });
    const at = cells.findIndex((c) => Math.abs(c.amount - value) < 0.005);
    if (at < 0) return false;
    // The run of cells side by side with this one: only separators between them (spaces, tabs, "|", "/", ";", ",", a dash,
    // "or", "and").
    // A figure set off by words ("RM150 per day (RM300 per day if confined in ICU)") is a condition, not another plan.
    // Two caps in one unit side by side ("up to S$500 up to S$1,000") are two plans' caps too.
    // A cell followed by a condition ("S$200 per day in ICU", "... if hospitalised overseas") is that condition's figure,
    // never another plan's (TE pr367).
    const trail = (i: number) => line.slice(cells[i].end, cells[i + 1]?.start ?? line.length);
    const conditionWord = (i: number) => /^\s*,?\s*(in|if|for|when|while|during|after|where|under|upon|on)\b/i.exec(trail(i))?.[1].toLowerCase() ?? null;
    const apart = (i: number) => {
      const between = trail(i);
      const here = conditionWord(i), next = conditionWord(i + 1);
      // Parallel cells that each name what they are for ("S$5,000 for Plan A | S$10,000 for Plan B", "S$500 on Basic,
      // S$1,000 on Premier", "S$100,000 for adults / S$25,000 for children") are plans' or people's cells (Critic R367).
      if (here && here === next && /^(?:for|on|in|under)$/.test(here))
        return /^\s*,?\s*\w+\s+(?:[\w.'&-]+\s*){1,4}?[\s|/;,\-–—]*(?:or\b|and\b)?[\s|/;,\-–—]*$/i.test(between);
      // A condition between two cells sets them apart. Any other run of side-by-side figures is plans, whatever follows
      // it ("S$5,000 | S$10,000 for any one trip", "S$100 per day | S$200 per day for each insured person"), except one
      // closed shape: a rate and a raised rate in the same unit, then the setting the raised rate is for ("S$100 per day
      // and S$200 per day in ICU", "S$100 a day, S$200 a day if in ICU") (TE and Critic, pr367 r4). Fails closed.
      if (here) return false;
      const rates = cells[i].unit && cells[i].unit !== "cap" && cells[i].unit === cells[i + 1].unit;
      // The one closed shape kept: a rate, "and"/"or"/a comma, a raised rate, then the setting it is raised in.
      const setting = /^\s*,?\s*(?:if\s+|while\s+|when\s+)?(?:confined\s+|warded\s+|admitted\s+|staying\s+)?(?:in|to|at)\s+(?:an?\s+|the\s+)?(?:icu|intensive care(?: unit)?|hdu|high dependency(?: unit| ward)?|ccu|coronary care(?: unit)?|isolation(?: ward)?|(?:a\s+)?(?:private\s+)?(?:hospital\s+)?ward|hospital)\b/i;
      if (next && rates && setting.test(trail(i + 1)) && /^\s*(?:,\s*(?:or\b|and\b)?|or\b|and\b)\s*$/i.test(between)) return false;
      if (/^[\s|/;,\-–—]*(?:or\b|and\b)?[\s|/;,\-–—]*$/i.test(between)) return true;
      return cells[i].unit === "cap" && cells[i + 1].unit === "cap" && /^[\s|/;,]*(?:or\s+|and\s+)?(?:up to|maximum(?: of)?|max\.?)\s*$/i.test(between);
    };
    let from = at, to = at;
    while (from > 0 && apart(from - 1)) from--;
    while (to < cells.length - 1 && apart(to)) to++;
    const mine = cells[at];
    const sameUnit = cells.slice(from, to + 1).filter((c) => c.unit === mine.unit);
    if (new Set(sameUnit.map((c) => c.amount)).size < 2) return false;
    // The same cells side by side, for figuresDifferByPlan's sum-and-premium and currency rules.
    return figuresDifferByPlan(line.slice(0, cells[0].start) + "\t" + sameUnit.map((c) => c.text).join("\t"));
  });
}


/** people: the household's member names, so a page naming another member is known (only the premium check uses it). */
export type SourceDoc = { id: string; name: string; readable: boolean; pages: { page: number; text: string }[]; people?: string[] };
export type Source = { documentId: string; document: string; page: number; excerpt: string };
/** premiumSource: where the premium is printed, when not on the cover's own line (a schedule's "Instalment Premium : 470.85"),
 * and premiumLabel the words that line prints before it ("Instalment Premium"). */
export type CheckedCover = ReadCover & { source: Source; currency: string | null;
  /** The words this cover's own row prints to say it is not in force ("Manual Lapse", "Terminated"; row-status.ts), or
   * null. Such a cover stays in view with those words and is never counted as cover or as a premium paid. A printed end
   * date or period is not a status and sets nothing here (every policy on file is treated as in force: DC, 31 Oct). */
  notInForce?: string | null; /** The currency is the household's own setting, applied when shown (household-currency.ts), not one the document prints. */ fromSettings?: boolean; premiumSource?: Source | null; premiumLabel?: string | null;
  /** Said with the premium when its page also prints a first-year premium ('First Year Instalment Premium * : 376.68'). */
  premiumNote?: string | null;
  /** A premium taken from its page's premium line has the currency that line or its page settles, never the cover's
   * (Critic R126-4); unset, the premium has the cover's currency. */
  premiumCurrency?: string | null;
  /** The first policy year's premium, when the premium's page prints exactly one first-year premium line with a figure
   * ("First Year Instalment Premium * : 376.68"), and that line's words. */
  firstYearPremium?: number | null; firstYearSource?: Source | null; firstYearLabel?: string | null;
  /** The policy's start as the first-year premium's page labels it ("Policy Effective Date : 19/10/2026"), when that page
   * prints exactly one such date: the first policy year runs from it. */
  firstYearFrom?: string | null;
  /** The sum insured the cover's line prints when its page says that sum is not what is paid ("The sum insured ... does
   * not represent the amount to be paid out for claims", lib/documents/notional-sum): kept here for matching only, while
   * sumInsured is null, so no tile, total or share uses it. */
  notionalSum?: number | null;
  /** The words that say the cover's sum falls over time (lib/documents/falling-sum). notionalSum then holds the sum its
   * schedule prints at the start: never today's amount, so sumInsured is null. */
  fallingWords?: string | null;
  /** From an age its page prints, every benefit pays a share of the sum shown (lib/documents/age-step). Applied per person,
   * by their date of birth (assemble.ts coversOf). */
  ageStep?: AgeStep | null;
  /** A claim has paid part of its sum, and the insurer's letter prints what is left (lib/documents/paid-part). notionalSum
   * then holds the schedule's sum: never today's amount, so sumInsured is null. */
  paidPart?: PaidPart | null;
  /** Its sum is printed in thousands or millions, so no amount is shown (lib/benefit-table/in-thousands.ts). */
  inThousands?: true;
  /** The premium's parts as the cover's own schedule line prints them: the benefit's own premium on its line, then each
   * extra charged on it on the lines below ("- Health Extra --- 201.80"). Set only when the parts add up exactly to the
   * premium (premiumPartsOf). */
  premiumParts?: { label: string | null; amount: number; source: Source }[] | null;
  /** The date of birth and relationship the cover's own line prints under its table's "Date of birth" and "Relationship"
   * columns (lib/benefit-table/child-limit.ts printedLife), when it prints either: who a row's child share is for. */
  life?: PrintedLife };

/** A premium line the table may use on its own: a plain premium for the whole policy ("Premium", "Instalment Premium",
 * "Premium paid", "Total Premium"). A line that qualifies it ("First Year Instalment Premium *", "Rider Premium",
 * "Instalment Premium (Life Assured 2)") is about part of the premium or another life, so it is never used (Critic R108-2,
 * TE #97). A takaful certificate calls its premium a contribution ("Annual Contribution", "Contribution
 * payable"): the same plain line, but only on a document that says it is takaful (TAKAFUL_CUE), as a retirement, annuity,
 * investment-linked or CPF statement's "Contribution amount" is money put in, not a premium. Never "Total contribution" or
 * "Contribution paid" (money paid to date), and never one with any other word before it ("Employer contribution", "CPF
 * contribution", "Tabarru contribution") (fresh review, 13 Dec; Critic and TE on #738). */
/** A premium line's figure, in any currency, and everything after it. */
const PREMIUM_FIGURE_ON = new RegExp(String.raw`${MONEY_SIGN}?\s*\d[\d,]*(?:\.\d+)?.*$`);
const PLAIN_PREMIUM = /^(?:total\s+)?(?:(?:total|annual|yearly|monthly|quarterly|half[\s-]yearly|modal|instalment|installment)\s+)?(?:premium|instalment|installment)(?:\s+(?:paid|payable|amount))?$/i;
const TAKAFUL_CONTRIBUTION = /^(?:(?:annual|yearly|monthly|quarterly|half[\s-]yearly|modal)\s+)?contribution(?:\s+(?:payable|amount))?$/i;
/** A document that says it is takaful: its own word, or the tabarru' fund only takaful has. */
export const TAKAFUL_CUE = /\btakaful\b|\btabarru(?:['’`]|\b)/i;
const isPlainPremium = (label: string, takaful: boolean) => PLAIN_PREMIUM.test(label) || (takaful && TAKAFUL_CONTRIBUTION.test(label));
/** How often the premium is paid, from the page's "Premium mode/frequency" rows; on a takaful document also a row that
 * starts with "Contribution mode/frequency" (never "CPF contribution frequency" or "Tabarru contribution mode": TE F1 #738). */
const premiumFrequencies = (text: string, takaful: boolean) => [
  ...[...text.matchAll(/\b(?:payment|premium)\s+(?:frequency|mode)\s*[\t:]+\s*(monthly|quarterly|half[\s-]yearly|yearly|annual(?:ly)?|single)\b/gi)].map((m) => m[1]),
  ...(takaful ? [...text.matchAll(/(?:^|[\n\t])[ \t]*contribution\s+(?:frequency|mode)\s*[\t:]+\s*(monthly|quarterly|half[\s-]yearly|yearly|annual(?:ly)?|single)\b/gi)].map((m) => m[1]) : []),
];
/** How often the premium's own line says it is paid, beside the figure ("Premium: S$88.00 per month") or in its label
 * ("Monthly premium: S$88.00"); null when it says neither, or two different periods (TE2 round 183). */
const OFTEN: [RegExp, string][] = [[/^(?:month|monthly)$/i, "monthly"], [/^(?:quarter|quarterly)$/i, "quarterly"], [/^(?:half[\s-]?year|half[\s-]?yearly|semi-?annual(?:ly)?)$/i, "half-yearly"], [/^(?:year|annum|yearly|annual|annually)$/i, "yearly"]];
export function premiumLineFrequency(line: string | null | undefined, value: number): string | null {
  const text = (line ?? "").replace(/\s+/g, " ");
  const at = [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].filter((m) => Math.abs(Number(m[0].replace(/,/g, "")) - value) < 0.005);
  if (at.length !== 1) return null;
  const after = /^\s*[,(]?\s*(?:(?:(?:payable|paid)\s+)?(?:per|a|each|every)\s+|\/\s*)(month|quarter|half[\s-]?year|year|annum)\b|^\s*[,(]?\s*(monthly|quarterly|half[\s-]?yearly|yearly|annually)\b/i.exec(text.slice(at[0].index + at[0][0].length));
  const before = /\b(monthly|quarterly|half[\s-]?yearly|semi-?annual|yearly|annual)\s+(?:premium|contribution|instal?lment)s?(?:\s+(?:payable|amount))?\s*:?\s*(?:[A-Z]{0,3}\p{Sc}|[A-Z]{2,3})?\s*$/iu.exec(text.slice(0, at[0].index));
  const said = new Set([after?.[1] ?? after?.[2], before?.[1]].filter((w): w is string => !!w).map((w) => OFTEN.find(([re]) => re.test(w))![1]));
  return said.size === 1 ? [...said][0] : null;
}
/** "Monthly income benefit" says how often a benefit is paid, never the premium. */
const BENEFIT_PERIOD = /\b(?:monthly|weekly|yearly|annual|quarterly)\s+(?:(?:disability|cash|retirement)\s+)?(?:income|benefits?|payouts?|allowance|limit)\b/gi;
const premiumLineLabel = (line: string, value: number) => {
  const at = [...line.matchAll(/\d[\d,]*(?:\.\d+)?/g)].find((m) => Math.abs(Number(m[0].replace(/,/g, "")) - value) < 0.005);
  return at ? line.slice(0, at.index).replace(new RegExp(String.raw`${MONEY_SIGN}\s*$`, "i"), "").replace(/[\t:]+/g, " ").replace(/\s+/g, " ").trim() : null;
};
/** A policy's start date as a schedule labels it: "Policy Effective Date : 19/10/2026", "POLICY START DATE 27 JUN 2020",
 * "Commencement Date: 1 March 2026". */
export const POLICY_START = /\b(?:policy\s+(?:effective|start|commencement|inception)\s+date|(?:risk\s+)?commencement\s+date|date\s+of\s+commencement)[ \t]*[\t:][ \t:]*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{1,2}[ \t]+[A-Za-z]{3,9}\.?,?[ \t]+\d{4})/gi;
/** A schedule cell holding a premium: a figure with cents ("269.05"), never a date or a whole sum. */
const PREMIUM_CELL = /^(?:[A-Z]{0,3}\$|RM\s?|£|€)?\d[\d,]*\.\d{2}$/;
const EMPTY_CELL = /^(?:-+|–+|—+|nil|n\/?a)?$/i;
const DATE_CELL = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/;
/** The parts of a cover's premium as its schedule line prints them (overnight run 23 Oct, N088, N092):
 *   Comprehensive Critical\t300,000.00\t269.05\t19/10/2036\t...
 *   Illness Benefit
 *   - Health Extra\t---\t201.80\t19/10/2036\t---\t---
 * The cover's line is the one page line whose cells hold its sum insured; its own premium (label null) is that line's one
 * other cell with cents. The extras are the lines just below it (after any wrap of the cover's name) that open with a dash and print no
 * sum, and exactly one cell with cents. Given only when the parts add up to the premium to the cent: anything else (two
 * lines with the sum, a second premium-like cell, parts that do not add up) gives none. A part left out is a missing card,
 * never a wrong one. */
export function premiumPartsOf(text: string, sumInsured: number | null, premium: number): { label: string | null; amount: number; line: string }[] | null {
  if (sumInsured == null) return null;
  const lines = text.split("\n");
  const cells = (l: string) => l.split("\t").map((c) => c.trim()).filter(Boolean);
  const value = (c: string) => Number(c.replace(/[^\d.]/g, ""));
  const own = lines.flatMap((l, i) => cells(l).slice(1).some((c) => /^(?:[A-Z]{0,3}\$|RM\s?|£|€)?\d[\d,]*(?:\.\d{2})?$/.test(c) && Math.abs(value(c) - sumInsured) < 0.005) ? [i] : []);
  if (own.length !== 1) return null;
  const at = own[0], line = cells(lines[at]);
  const sumAt = line.findIndex((c, k) => k > 0 && Math.abs(value(c) - sumInsured) < 0.005);
  const basic = line.slice(sumAt + 1).filter((c) => PREMIUM_CELL.test(c));
  if (basic.length !== 1 || !line.slice(sumAt + 1).every((c) => PREMIUM_CELL.test(c) || DATE_CELL.test(c) || EMPTY_CELL.test(c))) return null;
  const parts: { label: string | null; amount: number; line: string }[] = [{ label: null, amount: value(basic[0]), line: lines[at] }];
  for (let i = at + 1; i < lines.length && i <= at + 4; i++) {
    const c = cells(lines[i]);
    // The cover's name wrapped onto its own line ("Illness Benefit"): no cells, no figure.
    if (c.length === 1 && !/\d/.test(c[0]) && !/^[-–—]/.test(c[0]) && i === at + 1) continue;
    const name = /^[-–—]\s*([A-Za-z][A-Za-z &()/'-]{1,40})$/.exec(c[0] ?? "");
    if (!name) break;
    const figures = c.slice(1).filter((x) => PREMIUM_CELL.test(x));
    if (figures.length !== 1 || !c.slice(1).every((x) => PREMIUM_CELL.test(x) || DATE_CELL.test(x) || EMPTY_CELL.test(x)) || !EMPTY_CELL.test(c[1] ?? "")) return null;
    parts.push({ label: name[1].trim(), amount: value(figures[0]), line: lines[i] });
  }
  const total = Math.round(parts.reduce((t, p) => t + p.amount * 100, 0));
  return parts.length > 1 && total === Math.round(premium * 100) ? parts : null;
}
const labelOf = (l: string) => l.replace(/[\t:]+/g, " ").replace(/\s+/g, " ").trim();
/** A premium printed as a figure on a line of its own, with only its currency sign and how often it is paid
 * ("S$399.24 (MONTHLY)"), whose plain premium label is the line just below or above it ("PREMIUM"): a schedule that sets
 * each value over its label. One label line beside it, never two, and a label line holds no figure. */
const STACKED_FIGURE = new RegExp(String.raw`^[ \t]*${MONEY_SIGN}?[ \t]*(\d[\d,]*\.\d{2})[ \t]*(?:\(?[ \t]*(monthly|quarterly|half[\s-]yearly|yearly|annual(?:ly)?|single)[ \t]*\)?)?[ \t]*$`, "i");
/** A schedule's currency row ("CURRENCY\tSINGAPORE DOLLARS", "MATA WANG\tRM"): a key and a currency, nothing else. */
const CURRENCY_ROW = /^[ \t]*(?:currency|mata[ \t]+wang)[ \t]*[\t:][ \t:]*(?:singapore[ \t]+dollars?|(?:us|united[ \t]+states)[ \t]+dollars?|hong[ \t]+kong[ \t]+dollars?|australian[ \t]+dollars?|ringgit(?:[ \t]+malaysia)?|pounds?[ \t]+sterling|euros?|SGD|USD|HKD|AUD|MYR|RM|GBP|EUR)[ \t]*$/i;
export function stackedPremiumLines(text: string, takaful = false): { figureLine: string; label: string; amount: number; frequency: string | null }[] {
  // Blank lines are not read: PDF text puts them between rows, and a figure two lines from its label is still beside it.
  const lines = text.split("\n").filter((l) => l.trim());
  const isLabel = (i: number) => lines[i] != null && !/\d/.test(lines[i]) && isPlainPremium(labelOf(lines[i]), takaful);
  const isFigure = (i: number) => lines[i] != null && STACKED_FIGURE.test(lines[i]);
  // The figure's other side could be the figure's own label (a schedule that prints each label above its value, or a header
  // row of field names over it), so only the page's currency row is harmless there. The label's other side could be the
  // label's own value ("Waived", "S$212.40 per month"), so only the page's edge, the currency row, or a header row of three
  // or more field names with no figure is harmless there (Critic R297 H1, H2; TE pr161 A1-A4, B1-B3).
  const cells = (i: number) => lines[i].trim().split(/\t+|\s*:\s*|\s{2,}/).filter(Boolean).length;
  const figureSideHarmless = (i: number) => lines[i] != null && CURRENCY_ROW.test(lines[i]);
  const labelSideHarmless = (i: number) => lines[i] == null || CURRENCY_ROW.test(lines[i]) || (!/\d/.test(lines[i]) && cells(i) >= 3);
  // Each figure beside exactly one label, and each such label beside exactly one figure: a label between two figures, or a
  // figure between two labels, cannot be told apart, and then the page gives none (TE pr158: two stacked premiums).
  const pairs: { figure: number; label: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isFigure(i)) continue;
    const labels = [i - 1, i + 1].filter(isLabel);
    if (labels.length > 1) return [];
    if (labels.length === 1) pairs.push({ figure: i, label: labels[0] });
  }
  if (pairs.some((p) => [p.label - 1, p.label + 1].filter(isFigure).length !== 1)) return [];
  if (pairs.some(({ figure, label }) => !figureSideHarmless(2 * figure - label) || !labelSideHarmless(2 * label - figure))) return [];
  return pairs.map(({ figure, label }) => {
    const m = STACKED_FIGURE.exec(lines[figure])!;
    return { figureLine: lines[figure], label: labelOf(lines[label]), amount: Number(m[1].replace(/,/g, "")), frequency: m[2] ?? null };
  });
}
/** A line printed as fields side by side, each "Label: value" in its own tab cell ("Sum assured: S$200,000 <tab> Annual
 * premium: S$2,480.00 <tab> Cover ends: 31 May 2059"): its cells, or null for any other line. */
const FIELD = /^\s*[\p{L}][\p{L} .'’/&()$£€-]{1,48}:\s*\S/u;
const fieldsOf = (l: string) => { const cells = l.split("\t").map((c) => c.trim()).filter(Boolean); return cells.length >= 2 && cells.every((c) => FIELD.test(c)) ? cells : null; };
/** The plain premium fields on the page's field lines: a cell whose label is a plain premium's and whose value prints a
 * figure ("Annual premium: S$2,480.00"). Each counts as one of the page's plain premium lines (fresh review round 2). */
/** A premium field's value starts with its figure, with or without a money sign, and the figure is money: never a count of
 * months or years or a percentage ("Annual premium: 12 months", "Annual premium: 5% discount applied"; Critic on #679),
 * never the first group of a number grouped with spaces ("S$ 2 480" is not 2; SPACE_GROUPED), and never a bare count before
 * a frequency word ("12 monthly": no money sign and no cents; Test engineer on #679). */
const SPACE_GROUPED = /^[ \u00a0\u202f\u2009]\d{3}(?!\d)/;
const PREMIUM_FIELD_FIGURE = new RegExp(String.raw`^\s*(${MONEY_SIGN})?\s*(\d[\d,]*(?:\.\d+)?)(?![\d,.])`, "i");
const premiumFieldValue = (value: string) => {
  const m = PREMIUM_FIELD_FIGURE.exec(value);
  if (!m) return false;
  const after = value.slice(m[0].length);
  if (SPACE_GROUPED.test(after) || /^\s*(?:%|per\s*cent|(?:months?|years?|yrs?|days?|weeks?|instal(?:l)?ments?)\b)/i.test(after)) return false;
  return !!m[1] || m[2].includes(".") || !/^\s*(?:monthly|weekly|fortnightly|quarterly|yearly|annual(?:ly)?|half[\s-]yearly)\b/i.test(after);
};
const premiumFieldCells = (text: string, takaful: boolean) => text.split("\n").flatMap((l) => fieldsOf(l) ?? []).filter((c) => premiumFieldValue(c.slice(c.indexOf(":") + 1)) && isPlainPremium(labelOf(c.slice(0, c.indexOf(":"))), takaful));
/** The page's plain premium lines: a label and its figure on one line ("Instalment Premium : 470.85"), and a figure set over
 * or under its label (stackedPremiumLines). */
const plainPremiumLineCount = (text: string, takaful: boolean) =>
  text.split("\n").filter((l) => !fieldsOf(l) && /\d/.test(l) && isPlainPremium(labelOf(l.replace(/[\t:]+/g, " ").replace(PREMIUM_FIGURE_ON, "")), takaful)).length + stackedPremiumLines(text, takaful).length
  + premiumFieldCells(text, takaful).length;

/** capSource: where the percentage's printed cap is, next to the row. capUnread: the row's words say it is capped ("up to",
 * "whichever is lesser") but no cap was read and checked, so no amount is worked out for it. */
export type CheckedBenefit = ReadBenefit & { source: Source; currency: string | null; /** As CheckedCover.fromSettings. */ fromSettings?: boolean; baseSource: Source | null; capSource: Source | null; capUnread: boolean; droppedConditions: string[];
  /** The words this benefit's own row prints to say it is not in force, read from the page like a cover's (row-status.ts):
   * a schedule that lists a rider's benefit on a row of its own under an in-force plan ("Medical Reimbursement III  Manual
   * Lapse  1,000.00", live check 23 Dec) prints that rider's status there, whatever cover the reader tied the row to. */
  notInForce?: string;
  /** The row is the most paid for several benefits' or policies' claims in total (combinedLimit below), not a benefit. */
  combinedLimit?: boolean;
  /** The row is printed under a heading that names the limits of compensation (LIMITS_HEADING). */
  limitsHeading?: boolean;
  /** "Limited to N% of the Sum Insured" on a document printed for one life names the row's share, not a money cap
   * (ownShareNamed in checkReading): the table may work it out like any other share (assemble.ts baseFigure). */
  ownShareNamed?: boolean;
  /** The reading did not say the share is of the sum insured ("other"), but the row's own words print it as a share of the
   * policy's own headline sum by one of HEADLINE_SUM's names ("25% of the Sum Covered"): percentOf is "sum_insured", and
   * the table works it out only when the person's policy prints one such sum (assemble.ts headlineSumProblem). */
  baseFromWords?: boolean;
  /** With baseFromWords: the share's own printed words, from the quote to the end of its sentence (assemble.ts
   * headlineSumProblem reads whose sum it names there, not only in the quote). */
  shareSentence?: string;
  /** A row paid as its words say whose printed money figures only say when or how a large claim is paid in parts (verify.ts
   * scheduleFigure): shown as a payment schedule, not as "no figure printed". */
  paymentSchedule?: boolean;
  /** Its printed figure is the starting sum of a cover that falls over time (lib/documents/falling-sum): said as that, not
   * as "no figure printed" beside the figure itself (TE2 on #1469). */
  startingSum?: true;
  /** Its figure is printed in thousands or millions (lib/benefit-table/in-thousands.ts): said as that. */
  inThousands?: true;
  /** From an age its document prints, every benefit pays a share of the amount shown (lib/documents/age-step). */
  ageStep?: AgeStep;
  /** The currency the row's cap itself prints ("up to S$15,000"), when it prints one: a cap in another currency than the
   * amount it limits cannot be compared with it, so no amount is worked out (assemble.ts). */
  capCurrency?: string | null;
  /** The whole printed line or lines the row's quote is on, and the line after them, as the page prints them (assemble.ts
   * perPersonRow: a row whose own line or the next prints another figure, such as an age or a child's rate, is not every
   * named insured's). Unset when the quote was not placed on its page. */
  rowText?: string; nextLine?: string; prevLine?: string;
  /** Its line prints two amounts joined as a range (amount-range.ts): shown as printed, with no figure read. */
  range?: string;
  /** The line whose words may stand beside the amount, where the page prints the quote on lines that differ (own-words.ts): null when
   * which one is this row's can't be told. Unset: rowText and nextLine. */
  ownWords?: { line: string | null; next: string | null };
  /** Whose this row is, where its line prints each person's own amount beside their name (lib/policies/line-person lineAmounts). */
  lineLife?: string;
  /** Its own whole line says the figure is each insured person's, and no other line of the document may leave one of them out
   * (each-person-line.ts). */
  eachPersonOwnLine?: true;
  /** It covers the home, vehicle or pet the people on the document share (thing-insured.ts). */
  thing?: ThingInsured;
  /** Those of its conditions the reading did not give: sentences the document prints about it elsewhere (taken-off.ts). */
  quoted?: string[];
  /** A child's share printed in the row's own amount cell ("100% of the Sum Insured. For an insured child under 18,
   * limited to 25% of the Sum Insured.", lib/benefit-table/child-limit.ts): the row's own share is for everyone else, and
   * this one only for a person the schedule's own line proves is that child (assemble.ts baseFigure). Set only when the
   * cell prints nothing else but the row's own share (no cap, no money, no other percentage). */
  childLimit?: ChildLimit;
  /** The row's child share was read two ways (its cell and a row of its own under a child column that disagree,
   * foldChildColumns): no amount is worked out for it. */
  childLimitConflict?: boolean;
  /** A percentage of the sum insured whose document prints a child-limit sentence outside the row's own cell (a note, a
   * footnote, another row: child-limit.ts childLimitNotes, gates R4-H3, R5-H1): no child share, and its own share is worked
   * out only for a person the schedule's own line proves is not that child (assemble.ts baseFigure). `age`: the highest
   * age those sentences print, or null. */
  childNote?: { age: number | null };
  /** The footnote marks printed on the row's column heading ("Limit per insured person*"), on its own words or where the
   * page prints it (headingMarks): assemble.ts reads a per-person column with its note (plain-table gate round 5, R5-H2). */
  columnMarks?: string[];
  /** The row is a cover's own printed schedule line, made when the stored reading gave no benefit rows at all (checkStored):
   * it belongs to no heading, so it is placed only by that line (assemble.ts ownLineCovers), never by a section link. */
  coverLine?: boolean };
export type Dropped = { what: string; why: string };
/** periodFrom and periodTo: the document's own period of cover, each kept only when the document prints it. */
/** The lettered currencies the document's pages name (a bare "$" names none), and whether every page's text is known: what
 * household-currency.ts needs to tell a bare amount from one that may be in another currency. */
export type PageCurrencies = { named: string[]; allKnown: boolean };
export type CheckedReading = { documentId: string; document: string; pageCurrencies?: PageCurrencies; kind: Reading["document"]["kind"]; product: string | null; plan: string | null; namedPeople: string[];
  periodFrom?: string | null; periodTo?: string | null; covers: CheckedCover[]; benefits: CheckedBenefit[]; dropped: Dropped[];
  /** What the document's own pages say the plan is, when they say savings or investment (lib/coverage/plan-type.ts). */
  planType?: PlanType | null;
  /** The document is an amendment that sets the policy's sum insured to a new figure (lib/benefit-table/sum-amendment.ts). */
  setsSum?: WholeSum;
  /** The document is an amendment that sets only the death benefit to this figure. */
  setsDeath?: NewSum;
  /** The document's own field lines that say what kind of plan or insured it is ("Coverage type: Family", "Plan: Elite
   * (Family plan)", "Insured: Child"): a field label, then a value naming a family, child, individual or age group. Read by
   * assemble.ts tierProblem; never a benefit row's label. */
  tierLines?: string;
  /** Every person the reading gave a cover to whose name the document prints, kept or dropped: the document's insured lives
   * (assemble.ts lifeLostCover). */
  coverPeople?: string[];
  /** The document's printed lines that name a kind of life or an age ("Benefits for children under 18 are halved", "Note:
   * for insured children the limits are 50% of those shown"), or name an insured person and say something about an amount
   * ("Benefits for Grace Okafor are halved"), and are neither a benefit row's own line nor a cover's own line: notes that
   * may change any row for some of the lives (lifeNotesOf). Read by assemble.ts perPersonRows, where any
   * such note keeps every fixed-amount row of the document from being shown for each named person. */
  lifeNotes?: string[];
  /** What the household pays of a claim itself, as lines of the document print it (pay-part.ts). */
  payPart?: string[];
  /** The document's printed lines, off a cover's own line, that make a figure one limit shared by all the lives ("Limits are
   * per family unless stated otherwise", "Aggregate limit for all insured persons GBP 10,000"; SHARED_LIMIT): assemble.ts
   * plainTable then gives no fixed row to each named person. */
  sharedNotes?: string[];
  /** The document's printed lines, off every benefit row's and cover's own line, that tie a limit to the lives together
   * ("Limits are per family", "One limit for everyone on this certificate", "For couple plans the limits apply to both
   * insured persons jointly"; tiesLimitToLives, by clause: a tie within a few words of a limit word): assemble.ts gives no row under a per-person column to each named person.
   * Never a row's own "in total" or "combined with travel delay", an aggregate per event or conveyance, "all persons named
   * above" or "total liability ... the limits shown" (per-person-shared gate round 1). */
  tiedNotes?: string[];
  /** The document's note lines that set a cap for the lives together as a multiple of each person's own limit ("For Family
   * Plan, the most we pay for all insured persons combined is twice the limit shown"; capsAsMultiple): each person keeps
   * their per-person rows, with the note as a condition (assemble.ts). */
  capNotes?: string[];
  /** The document's note sentences, off every row, that tie anything to the lives together (TIED_TO_LIVES or livesTogether),
   * with or without a limit word: a per-person row whose label such a sentence names ("Personal liability is shared by the
   * family.") is withheld (assemble.ts perPersonColumnRow; gate round 7). */
  tieLines?: string[];
  /** Each line starting with a footnote mark ("Note (a):", "(b)", "*"), with the line that continues it: a row printing that
   * mark is read with its note (assemble.ts plainTable). */
  footnotes?: { mark: string; text: string }[];
  /** The document's lines outside its benefit rows and cover lines that are none of the closed set of lines a plain family
   * schedule prints (lifeNotesOf structural: title, insurer, policy number and period, the insured persons lines, the
   * premium, column headings, page furniture, admin lines that print no money, share, person, kind of life or word tied to
   * the amounts, and the footnotes a row points to). Any such line keeps assemble.ts plainTable from giving a fixed row to
   * each named person (TE gate round 2: an allow-list, not a list of words to refuse). */
  plainBlockers?: string[];
  /** The money figures printed on the document's premium lines: a row with one of them is never a benefit for each person. */
  premiumFigures?: number[];
  /** The lines printed over and inside the benefit table (its title, column headings and any sub-heading among its rows;
   * lifeNotesOf): an unmarked row is each named person's only when every one of them is plain (assemble.ts plainHeads). */
  tableHeads?: string[];
  /** The lines lifeNotesOf passed as admin only by its word list (no word tied to the amounts), at most 40 and then a
   * sentinel: a rule that must read every line holds each to a closed set of shapes (assemble.ts planColumnHolders). */
  adminProse?: string[];
  /** The role the document prints beside each named person ("Employee: Ann Lee", "Ben Lee (spouse)"), by the name as
   * printed (lib/benefit-table/roles.ts printedRoles). Read by assemble.ts: a row in a role column ("Employee" beside
   * "Dependants") is kept from a person whose printed role the column is not for. */
  roles?: Record<string, Role> };

// The same lists as evidence.ts's printedFigures (#260): a currency printed right beside a figure, and words before a
// figure that make it a number other than money.
const SIGN_BEFORE = /(?<![A-Za-z])(?:([A-Z]{3})|[A-Z]{1,2}\$|R\$|Rp\.?|RM|€|£|¥|₹|₩|₱|฿|₫|Fr\.|kr\.?|zł|KD|BD)[ \u00a0\u202f]?$/u;
const SIGN_AFTER = /^[ \u00a0\u202f]?(?:€|£|₫|kr\b|zł|Kč|Ft|lei|([A-Z]{3})(?![A-Za-z]))/u;
// A three-letter code counts only when it is a currency on this closed list: "TPD 1.500" is no money sign.
const DOT_CODES = /^(?:SGD|USD|EUR|GBP|JPY|CNY|HKD|AUD|NZD|CAD|CHF|MYR|IDR|THB|INR|PHP|KRW|TWD|VND|AED|SAR|QAR|BND|MOP|SEK|NOK|DKK|ZAR|BRL|MXN|RUB|TRY|ILS|LKR|PKR|BDT|ARS|CLP|COP|PEN|PLN|CZK|HUF|RON|BHD|KWD|OMR|JOD|TND|LYD|IQD)$/;
// Currencies whose market groups thousands with dots, and the three-decimal ones: DOT_MARKET (lib/format/printed-number).
const NOT_MONEY_BEFORE = /\b(?:section|sect\.|table|version|ver\.|v|clause|item|article|art\.|para(?:graph)?|page|p\.|no\.|number|year|years|age|aged|ages|rule|schedule|part|chapter|form|code|ref(?:erence)?|multiplier|factor|rate|ratio|times)\W{0,3}$/i;
const RUN_SPACE = "[ \\u00a0\\u202f]";
/** A word right after a figure that makes it a count or part of a date, never a thousands group of the figure before. */
const COUNT_OR_DATE_AFTER = /^\s*(?:days?|nights?|hours?|hrs?|weeks?|months?|years?|yrs?|visits?|sessions?|treatments?|times|claims?|admissions?|trips?|persons?|people|children|members?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i;
/** A figure as printed: digits, with any comma, dot or apostrophe groups ("1,500", "250.00", "12'000"). */
const TOKEN = String.raw`\d+(?:[.,'’]\d+)*`;
/** Where the printed line holds a figure whose digits cannot be told apart safely. No figure inside such a span is read
 * on its own, so a piece of it never counts as printed (a wrong amount):
 * - figures a single space apart (plain, no-break or narrow space) form one run, while a tab, a wider gap, a word or a
 *   currency sign parts runs. A run's figures that each delimit themselves ("S$1,500 2,000 2,500", "RM 250.00 300.00")
 *   still read one by one, as does a bare figure before one whose first group could not carry it on ("Ward 4 1,200.00").
 *   Any other run ("S$ 1 500", "S$ 150 250 350", "RM 1,000 500 000", "S$ 1 500.00") prints nothing: which digits belong to
 *   which figure is not known, and DearPolicy reads figures grouped with commas only.
 * - a figure grouped with apostrophes ("12'000") prints nothing, never 12.
 * After a section, table, year, rate or reference word, a run is no money and its figures read one by one, as before. */
function unclearRuns(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\d.,'’])${TOKEN}(?:${RUN_SPACE}${TOKEN})+(?![\d]|[.,'’]\d)`, "g"))) {
    if (NOT_MONEY_BEFORE.test(text.slice(Math.max(0, m.index! - 24), m.index!))) continue;
    const tokens = [...m[0].matchAll(new RegExp(TOKEN, "g"))].map((t) => ({ at: m.index! + t.index!, raw: t[0] }));
    const delimited = (t: string) => /[.,'’]/.test(t);
    const parts: (typeof tokens)[] = [];
    for (const [i, t] of tokens.entries()) {
      // A figure carries on the one before it as a thousands group only when it could be one: the one before is 1 to 3
      // plain digits or already in the run, and this one's first group is exactly 3 digits and is
      // no count or date ("S$250 120 days", "S$200 01 Jan 2024", "2025 600,000", "600000 1000000" are separate figures).
      const prev = tokens[i - 1], part = parts[parts.length - 1];
      const firstGroup = t.raw.match(/^\d+/)![0];
      const carries = i > 0 && (part.length > 1 || /^\d{1,3}$/.test(prev.raw)) && firstGroup.length === 3
        && !COUNT_OR_DATE_AFTER.test(text.slice(t.at + t.raw.length, t.at + t.raw.length + 14));
      // A lakh grouping printed with a space ("₹ 1 50,000" is 1,50,000): a 1-digit figure, or a 1-2 digit one right after
      // a currency sign, before a figure grouped in twos then three, is one figure, never 50,000 (TE #339).
      const lakh = i === 1 && /^\d{1,2}$/.test(prev.raw) && /^\d{2}(?:,\d{2})*,\d{3}(?:\.\d+)?$/.test(t.raw)
        && (prev.raw.length === 1 || /(?:₹|rs\.?|inr|[$£€]|[A-Z]{3})\s*$/i.test(text.slice(Math.max(0, m.index! - 6), m.index!)));
      if (carries || lakh) part.push(t); else parts.push([t]);
    }
    // A run of plain figures with a percent sign after it ("Co-insurance 10 20 %") is one unclear share, never 10.
    const lastToken = tokens[tokens.length - 1];
    if (tokens.length > 1 && /^\d+$/.test(lastToken.raw) && /^\s*%/.test(text.slice(lastToken.at + lastToken.raw.length))) {
      spans.push([tokens[0].at, lastToken.at + lastToken.raw.length]);
      continue;
    }
    for (const part of parts) {
      if (part.length < 2) continue;
      const last = part[part.length - 1];
      spans.push([part[0].at, last.at + last.raw.length]);
    }
  }
  for (const m of text.matchAll(/(?<![\d.,'’])\d+(?:[.,]\d+)*['’]\d[\d.,'’]*/g)) spans.push([m.index!, m.index! + m[0].length]);
  return spans;
}
/** Dot-grouped figures read whole, and where they stand. */
function dotGrouped(text: string, unclear: [number, number][]): { figures: number[]; spans: [number, number][] } {
  const figures: number[] = [], spans: [number, number][] = [];
  // A market that groups thousands with dots ("Rp 500.000.000", "€50.000", "2.400,00") prints its figure whole: read by
  // the one shared figure reader (lib/format/printed-number.ts). Before, such a quote printed no figure, so the whole cover
  // was dropped (cross-page check, 31 Oct). Read only where the quote makes the grouping certain, the rule #260 settled
  // for evidence.ts (Critic #262 H1: "Section 1.500", "Multiplier 1.250", "Policy year 2.026" are no fifteen hundred):
  // a currency printed right beside the figure, or a figure that shows its grouping itself (two or more dot groups, or a
  // ",dd" decimal). Never before a percent sign, "times" or a scale word ("€1.500 million" is no 1,500, and which of
  // 1.5 or 1,500 million is meant is not known, so nothing is read), nor after a section, table, year, rate or factor word.
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\d.,'’])(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?)(?![\d]|[.,]\d)` + NO_SCALE_AFTER, "g"))) {
    const raw = m[1], at = m.index!, before = text.slice(Math.max(0, at - 24), at), after = text.slice(at + raw.length, at + raw.length + 12);
    if (unclear.some(([from, to]) => at >= from && at < to)) continue;
    if (/^\s*(?:%|per\s*cent|percent|pct|times\b|x\b|×)/i.test(after) || NOT_MONEY_BEFORE.test(before)) continue;
    const sign = (m: RegExpMatchArray | null) => (!m ? null : m[1] ? (DOT_CODES.test(m[1]) ? m[1] : null) : m[0].trim() === "KD" ? "KWD" : m[0].trim() === "BD" ? "BHD" : m[0].trim());
    const code = sign(before.match(SIGN_BEFORE)) ?? sign(after.match(SIGN_AFTER));
    // A lone group ("1.500") is thousands only beside a currency of a market that groups with dots, or a three-decimal one
    // (read as a decimal below): beside S$, US$, RM, £, ₹, HK$ or A$ the dot is a decimal point, so "S$1.500" is no
    // fifteen hundred (TE #262 F1). Two or more groups, or a ",dd" decimal, show their grouping wherever they stand.
    if (!/^\d{1,3}(?:\.\d{3}){2,}(?:,\d{1,2})?$/.test(raw) && !/,\d{1,2}$/.test(raw) && !(code && DOT_MARKET.test(code))) continue;
    // A three-decimal currency beside it ("BHD 1.500", "KD 1.500") reads it as a decimal (printedNumber).
    const n = printedNumber(raw, code);
    if (n != null) { figures.push(n); spans.push([at, at + raw.length]); }
  }
  return { figures, spans };
}
/** Every number printed in a text, commas removed ("S$600,000" -> 600000, "1 million" -> 1000000), and a figure grouped
 * with dots read whole ("Rp 500.000.000" -> 500000000). */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  let gluedEnd = -2;
  const scaleAfter = new RegExp(String.raw`^\s*(${SCALE_WORD})(?![A-Za-z0-9])`);
  const unclear = unclearRuns(text), dotted = dotGrouped(text, unclear);
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)/g)) {
    // A figure is read once, as its whole printed token: a piece of an unclear run, or of a dot-grouped figure read whole
    // ("Rp 250.000" is 250000, never also 250), is no figure of its own.
    if ([...unclear, ...dotted.spans].some(([from, to]) => m.index! >= from && m.index! < to)) continue;
    // Two figures glued together ("13,500.00100,000.00", "181.44181.44") print neither, nor any piece of their tail: which
    // digits belong to which is not known. A rate with more decimals ("1.375") is one figure (Critic R175-a, R176).
    if (m.index! === gluedEnd + 1) { gluedEnd = m.index! + m[1].length; continue; }
    if (/^[.,]\d/.test(text.slice(m.index! + m[1].length)) && /\.\d{3,}$/.test(m[1])) { gluedEnd = m.index! + m[1].length; continue; }
    const after = text.slice(m.index! + m[1].length);
    // A figure ending in a comma and one or two digits ("150,00", "3,50", "1,250,50") is not grouped with commas: it prints
    // nothing, never 15000 or 350.
    if (/,\d{1,2}$/.test(m[1]) && !/\./.test(m[1])) continue;
    const n = Number(m[1].replace(/,/g, ""));
    // A scale word after the figure multiplies it only from a closed list per currency, with that currency printed
    // directly beside the figure (coordinator, 31 Oct: strict first). "1.5 million" and "1.5m" read as before (a million,
    // never the bare figure), except that a figure reading two ways ("2.500 m", "1,5 million" read as 15) gives none.
    const scale = scaleAfter.exec(after) ?? ABBREVIATION_AFTER.exec(after);
    if (scale) {
      const word = scale[1].toLowerCase();
      const k = ABBREVIATIONS[word] ?? scaleOf(scale[1]);
      const currency = currencyBeside(text.slice(Math.max(0, m.index! - 8), m.index!), after.slice(scale[0].length));
      const allowed = SCALE_CURRENCIES[word.replace(/s$/, "")] ?? SCALE_CURRENCIES[word];
      const v = scaledFigure(m[1], null, { scaled: true });
      if (/^(?:million|m)$/.test(word)) { if (v != null) out.push(v * 1e6); continue; }
      if (allowed && currency && (allowed === "any" || allowed.has(currency))) { if (v != null && Number.isFinite(k)) out.push(v * k); continue; }
      // Otherwise the figure prints nothing, never the bare figure: with no currency, or one the word does not go with,
      // which it scales cannot be told ("Cover 3 Mio.", "2 juta", "S$2 juta", "€5 mil", "100 MD consultations") (TE #265 F3).
      continue;
    }
    if (Number.isFinite(n)) out.push(n);
  }
  out.push(...dotted.figures.filter((n) => !out.includes(n)));
  return out;
}
const ABBREVIATIONS: Record<string, number> = { jt: 1_000_000, rb: 1_000, cr: 10_000_000, tr: 1_000_000, mil: 1_000_000 };
const ABBREVIATION_AFTER = /^\s*(jt|rb|cr|tr)\.?(?![\p{L}\p{N}])/iu;
/** Which currencies print each scale word: a closed list per word. English words go with any currency. */
const LAKH = new Set(["INR", "PKR", "NPR", "BDT", "LKR"]), EURO = new Set(["EUR", "CHF"]), ID_MY = new Set(["IDR", "MYR"]);
const SCALE_CURRENCIES: Record<string, Set<string> | "any"> = {
  k: "any", mn: "any", bn: "any", billion: "any", thousand: "any",
  lakh: LAKH, lac: LAKH, crore: LAKH, cr: LAKH,
  juta: ID_MY, jt: ID_MY, rb: ID_MY, miliar: new Set(["IDR"]), milyar: new Set(["IDR"]),
  tr: new Set(["VND"]),
  mil: new Set(["SGD", "MYR"]), // a million where English papers print it; a thousand in Spanish and Portuguese
  mio: EURO, tsd: EURO, mrd: EURO, md: EURO, mln: new Set(["EUR", "PLN"]), mld: new Set(["EUR", "PLN"]),
};
/** The currency printed directly before a figure ("S$", "Rp ", "€", "USD ") or directly after its scale word ("2 Mio. €"),
 * from a closed list of signs and three-letter codes; null when none or one several currencies print. */
const SIGNS: Record<string, string> = { "₹": "INR", "RS": "INR", "RS.": "INR", "৳": "BDT", "TK": "BDT", "RP": "IDR", "RP.": "IDR", "RM": "MYR", "₫": "VND", "Đ": "VND",
  "€": "EUR", "£": "GBP", "S$": "SGD", "US$": "USD", "A$": "AUD", "HK$": "HKD", "NZ$": "NZD", "R$": "BRL", "¥": "JPY", "₱": "PHP", "₩": "KRW", "฿": "THB", "ZŁ": "PLN" };
/** The runtime's closed list of ISO 4217 codes; none where the runtime has no list (then only signs count). */
let isoList: Set<string> | undefined;
function isoCodes(): Set<string> {
  if (!isoList) {
    try { isoList = new Set((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("currency") ?? []); }
    catch { isoList = new Set(); }
    for (const word of ["ALL", "TOP", "CUP", "BOB", "SOS", "GEL", "MAD"]) isoList.delete(word); // codes that are also printed words
  }
  return isoList;
}
function currencyBeside(before: string, afterScale: string): string | null {
  const b = /(?:(?<![A-Za-z])([A-Z]{3})|((?<![A-Za-z])[A-Z]{1,3}\$|(?<![A-Za-z])(?:Rp\.?|RM|Rs\.?)|Tk|zł|\p{Sc}))\s?$/u.exec(before);
  const a = /^\.?\s?(?:([A-Z]{3})(?![A-Za-z])|([A-Z]{1,3}\$|Rp\.?(?![A-Za-z])|RM(?![A-Za-z])|Rs\.?(?![A-Za-z])|Tk(?![A-Za-z])|\p{Sc}|zł|đ(?![\p{L}])))/u.exec(afterScale);
  const code = b?.[1] ?? a?.[1];
  if (code) return isoCodes().has(code) ? code : null; // "TPD 2 mn" is no money
  const sign = (b?.[2] ?? a?.[2])?.toUpperCase();
  return sign ? SIGNS[sign] ?? null : null;
}
/** The first paid day a quote states, always next to the word "day": "from the 11th day", "from day 11", "from 11th to
 * 40th day" are day 11, "after the 10th day", "after 10 days" are day 11. undefined when it states none; null when it
 * states more than one, or only a limit ("not payable after the 30th day"). */
export function startDay(text: string): number | null | undefined {
  const days = new Set<number>();
  // "Not payable after the 30th day" is a limit, not a start: a day after a not/no/never in its own clause (up to a comma) never counts,
  // and a quote with only such a limit states no first paid day, whatever was read (TE #108).
  let limit = false;
  const negated = (at: number) => {
    const no = /\b(?:not|no|never|cannot)\b|n['’]t\b/i.test(text.slice(0, at).split(/[.,;:\n]/).pop() ?? "");
    limit ||= no;
    return no;
  };
  for (const m of text.matchAll(/\bfrom\s+(?:the\s+)?(?:day\s+(\d+)|(\d+)(?:st|nd|rd|th)\s+(?:(?:to|-|until)\s+(?:the\s+)?\d+(?:st|nd|rd|th)\s+)?(?:consecutive\s+)?day)\b/gi)) if (!negated(m.index)) days.add(Number(m[1] ?? m[2]));
  // The same day in words ("payable from the third consecutive day", TE-ACC-20261113): a closed list of ordinals.
  for (const m of text.matchAll(new RegExp(String.raw`\bfrom\s+(?:the\s+)?(${Object.keys(ORDINAL_DAY).join("|")})\s+(?:consecutive\s+|full\s+)?day\b`, "gi"))) if (!negated(m.index)) days.add(ORDINAL_DAY[m[1].toLowerCase()]);
  // "After" counts only for a day of the stay ("after the 10th day", "after 10 days in hospital"), never a waiting period
  // ("payable after 30 days of continuous cover", Critic R149-1). "Beyond the 30th day" is as often a limit as a start,
  // so it never counts (TE #108 B6).
  for (const m of text.matchAll(/\bafter\s+(?:the\s+)?(?:first\s+)?(?:(\d+)(?:st|nd|rd|th)\s+day\b|(\d+)\s+(?:consecutive\s+)?days?\s+(?:of\s+(?:hospital\w*|confinement|stay|admission)|in\s+(?:the\s+)?hospital)\b)/gi)) if (!negated(m.index)) days.add(Number(m[1] ?? m[2]) + 1);
  return days.size === 0 ? (limit ? null : undefined) : days.size === 1 ? [...days][0] : null;
}
export const printsNumber = (text: string, value: number) => numbersIn(text).some((n) => Math.abs(n - value) < 0.005);

const DECLARED = /\(\s*(S\$|SGD|US\$|USD|RM|MYR|HK\$|HKD)\s*\)|\b(?:amounts?|figures?|limits?)\b[^.\n]{0,40}\b(?:in|are in)\s+(S\$|SGD|Singapore dollars?)/i;
/** The currency a page declares for its table ("Benefits (S$)"), or for every figure on it (a policy schedule's "Currency :
 * Singapore Dollar", the chat's own pageCurrency), or null. */
export function declaredCurrency(pageText: string): string | null {
  const m = pageText.match(DECLARED);
  // "All amounts in Singapore Dollar unless stated otherwise" does not settle a figure's currency (TE #97, R59-5).
  if (!m || /\b(?:unless|otherwise|except)\b/i.test(pageText.slice(m.index!, m.index! + m[0].length + 60))) return pageCurrency(pageText);
  const word = m[1] ?? m[2];
  return /singapore/i.test(word) ? "SGD" : statedCurrencyCode(word);
}

function asHousehold(doc: SourceDoc): Household {
  const d: HouseholdDocument = { policyId: doc.id, name: doc.name, insurer: null, productName: null, policyNumber: null, documentType: null, documentRole: null,
    effectiveDate: null, expiryDate: null, uploadedAt: null, uploadedFor: null, linkedPeople: [], supersededAt: null,
    processingStatus: doc.readable ? "ready" : "failed", pages: doc.pages };
  return { accountId: "", members: [], documents: [d] };
}


const SPLIT_FIGURE = new RegExp(String.raw`(${MONEY_SIGN}${RUN_SPACE}?\d{1,3})${RUN_SPACE}*\t[\t \u00a0\u202f]*(?=\d{3}(?!\d))`, "gi");
/** A row's own text with its table cells kept apart by tabs, except a cell break inside one spaced money figure. */
export const cellsApart = (row: string) => row.replace(SPLIT_FIGURE, "$1 ");
/** A printed date (""06/10/2022", "1 June 2040") is kept only when its digits are printed together on the page. */
/** A cover's premium end date, premium term and maturity date, each kept only where printed (check.ts covers): a date in
 * the cover's own quote, or on one page line that names it (premium or maturity) and prints that date; a term only where
 * its words are on the page. Nothing is worked out. */
export function termDates(c: { premiumEndDate?: unknown; premiumTerm?: unknown; maturityDate?: unknown }, quote: string, page: string): { premiumEndDate?: string; premiumTerm?: string; maturityDate?: string } {
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const lined = (date: string | null, label: RegExp) => !date ? null : dateOnPage(date, quote) ?? (page.split("\n").some((l) => label.test(l) && dateOnPage(date, l) != null) ? date : null);
  // A maturity line that says there is none ("No maturity benefit is payable on 27 Jun 2112", "Maturity: not applicable")
  // gives no maturity date (Critic on #1260; the same words maturity-date.ts never takes).
  const premiumEndDate = lined(s(c.premiumEndDate), /premium/i), maturityDate = lined(s(c.maturityDate), /^(?!.*(?:\b(?:no|nil|not|without|none|n\/a)\b|n't\b)).*matur/i);
  const term = s(c.premiumTerm), premiumTerm = term && squashed(page).includes(squashed(term)) ? term : null;
  return { ...(premiumEndDate ? { premiumEndDate } : {}), ...(premiumTerm ? { premiumTerm } : {}), ...(maturityDate ? { maturityDate } : {}) };
}
/** A value's age, policy year and illustrated rate, each kept only where printed: the age and year in the row's own quote,
 * the rate on the row's page. */
/** A row keeps the age or policy year it is printed for only when it is a value row, or when its document prints the same
 * benefit in the same column for two or more different ages or years (a table by year, whatever the reader called its
 * rows: Critic #562 MED-8 and its follow-up). An age limit on an ordinary benefit ("Death or TPD before age 70") is one row
 * on its own, so it reads as a current figure, as on main. */
/** Whether the row's own age or policy year is printed as a band of when the benefit pays ("before age 40", "from age 60",
 * "age 40 to 60", "during policy year 1", "from policy year 2", "year 2 onwards"): a limit, never a point the row is printed
 * for (TE F5, F6). Only the row's own number counts, so "payable up to age 100" beside an age-55 row of an illustration is
 * not a band (Critic MED-11), and a range never reads into an amount ("Age 55 - 120,500"). */
function printedAsBand(text: string, age: number | null | undefined, year: number | null | undefined): boolean {
  const n = (x: number) => `0*${x}(?![\\d,.])`;
  const range = (lead: string, x: number) => new RegExp(`\\b${lead}\\s+(?:\\d{1,3}\\s*(?:-|–|to)\\s*${n(x)}|${n(x)}\\s*(?:-|–|to)\\s*\\d{1,3}(?![\\d,.]))`, "i");
  if (age != null && (new RegExp(`\\b(?:before|under|below|up\\s+to|until|till|from|over|above|after|to|between|aged)\\s+(?:the\\s+)?(?:age|ages|anb|alb)\\s+${n(age)}`, "i").test(text)
    || range("(?:age|ages)", age).test(text)
    || new RegExp(`\\b(?:age|ages)\\s+${n(age)}\\s*(?:and|or)\\s+(?:above|over|below|under|older|younger)\\b`, "i").test(text))) return true;
  // "in policy year 10" is a point in time, not a band (Critic L/M-12); a year range ends the phrase, never a column of numbers.
  const yearEnd = `(?![\\d,.])(?!\\s*[-–]\\s*\\d)`;
  if (year != null && (new RegExp(`\\b(?:during|from|after|before|until|till|up\\s+to|within(?:\\s+the\\s+first)?)\\s+(?:the\\s+)?(?:policy\\s+)?years?\\s+${n(year)}`, "i").test(text)
    || new RegExp(`\\b(?:policy\\s+)?years?\\s+(?:\\d{1,3}\\s*(?:-|–|to)\\s*0*${year}|0*${year}\\s*(?:-|–|to)\\s*\\d{1,3})${yearEnd}`, "i").test(text)
    || new RegExp(`\\b(?:policy\\s+)?year\\s+${n(year)}\\s*(?:onwards?|and\\s+(?:after|above|thereafter|beyond)|\\+)`, "i").test(text))) return true;
  return false;
}
export function byYearOnly<T extends { benefit: string; section?: string | null; column?: string | null; pays?: unknown; atAge?: number | null; atPolicyYear?: number | null; rate?: string | null; quote?: string | null }>(rows: T[]): T[] {
  // The same benefit in the same section and column: a step-down schedule ("before age 65", "from 65 to 70") prints two ages,
  // an illustration prints policy years, or at least three ages (first row, every fifth year, last: Critic MED-9).
  const norm = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const key = (r: T) => `${norm(r.benefit)}|${norm(r.section)}|${norm(r.column)}`;
  const years = new Map<string, Set<number>>(), ages = new Map<string, Set<number>>();
  for (const r of rows) {
    if (r.atPolicyYear != null) years.set(key(r), new Set([...(years.get(key(r)) ?? []), r.atPolicyYear]));
    if (r.atAge != null) ages.set(key(r), new Set([...(ages.get(key(r)) ?? []), r.atAge]));
  }
  return rows.map((r) => {
    if (r.atAge == null && r.atPolicyYear == null && r.rate == null) return r;
    // A value row keeps its ages and years.
    if (r.pays === "value") return r;
    // Otherwise a row whose own age or year is printed as a band is a limit on when it pays, read as a current figure as
    // on main; and the rest keep theirs only as a table: two or more policy years, or three or more ages.
    if (!printedAsBand(`${r.benefit} ${r.quote ?? ""}`, r.atAge, r.atPolicyYear)
      && ((years.get(key(r))?.size ?? 0) >= 2 || (ages.get(key(r))?.size ?? 0) >= 3)) return r;
    const { atAge: _a, atPolicyYear: _y, rate: _r, ...rest } = r;
    return rest as T;
  });
}

export function valueAt(b: { atAge?: unknown; atPolicyYear?: unknown; rate?: unknown }, quote: string, page: string): { atAge?: number; atPolicyYear?: number; rate?: string } {
  const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 130 ? v : null);
  const inQuote = (n: number | null) => n != null && numbersIn(quote.replace(/[,]/g, " ")).includes(n) ? n : null;
  const atAge = inQuote(whole(b.atAge)), atPolicyYear = inQuote(whole(b.atPolicyYear));
  const r = typeof b.rate === "string" ? b.rate.trim() : "";
  // The rate as its own figure on the page: "5%" is not read inside "4.25%".
  const printed = /^\d{1,2}(?:\.\d{1,2})?\s?%$/.test(r) && new RegExp(`(?<![\\d.])${r.replace(/\s+/g, "").replace(".", "\\.").replace("%", "\\s?%")}`).test(page);
  const rate = printed ? r : null;
  return { ...(atAge != null ? { atAge } : {}), ...(atPolicyYear != null ? { atPolicyYear } : {}), ...(rate ? { rate } : {}) };
}
export function dateOnPage(date: string | null, pageText: string): string | null {
  if (!date) return null;
  const digits = date.match(/\d+/g);
  if (!digits) return null;
  // Each part of a printed date is read on its own ("31 12 2025" and "31 Dec 2025" print 31, 12 and 2025): the parts are
  // parted by tabs, so they are no space-grouped run (numbersIn reads no such run).
  const page = numbersIn(pageText.replace(/[/.-]/g, " ").replace(/(\d)[ \u00a0\u202f]+(?=\d)/g, "$1\t")).map(String);
  return digits.every((d) => page.includes(String(Number(d)))) ? date : null;
}
const squashed = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A row that is a limit on what other benefits pay together, not a benefit of its own: the most an insurer pays for
 * several benefits' claims, or across policies, on one life ("Limits of compensation: most paid for TI and critical
 * illness (CI) claims in total on the same life"). It never pays on an event, so it is never a person's cover in a
 * category, and never what a claim pays (live 27f35c1: a whole-life plan's S$2,000,000 limit row was read as critical
 * illness cover). Decided on the head of the row's own name (before the first ":", dash, bracket or comma), like the
 * accident names of #142: the head must be limit wording ("Limits of compensation", "Overall limit", "Maximum amount
 * payable", "Most paid"), and the name or quote must give a scope wider than one benefit ("the same life", "all policies", "all
 * benefits combined"). A row whose head names a benefit ("TPD benefit: 100% of sum assured, up to S$5,000,000 for all
 * policies on the same life") is that benefit, whatever cap its line adds, and its heading alone never makes it a limit
 * (Critic R251 Q1): a wrong mark here hides real cover. */
const COMPENSATION_LIMIT = /^\s*(?:the\s+)?limits?\s+of\s+compensation\b/i;
/** A heading that names the limits of compensation ("LIMITS OF COMPENSATION", "Benefits and limits of compensation"):
 * its rows are decided when the table is put together, against the cover's sum insured (assemble.ts, TE P150-2). */
export const LIMITS_HEADING = /\blimits?\s+of\s+compensation\b/i;
const LIMIT_HEAD = /^\s*(?:the\s+)?(?:limits?\s+of\s+compensation|(?:overall|aggregate|combined|maximum|total)\s+(?:limit|benefit\s+limit|amount\s+payable)|maximum\s+(?:amount|sum)\s+payable|most\s+(?:paid|payable|we\s+(?:will\s+)?pay))\b/i;
const COMBINED_SCOPE = /\b(?:on|for|of|under|to)\s+the\s+same\s+life\b|\b(?:all|across)\s+(?:of\s+)?(?:the\s+|your\s+|its\s+)?(?:policies|plans|contracts)\b|\btotal\s+of\s+all\s+(?:the\s+)?benefits\b|\ball\s+(?:the\s+)?benefits\s+(?:combined|together|in\s+total|in\s+aggregate)\b/i;
/** A row named as a limit (NAMED_LIMIT) is a limit across policies when its sentence mentions any policy other than this
 * one ("this and other policies", "any other policy", "all our policies", "policies we have issued", "the same life"), or
 * several benefits together: that limit is not what this policy pays, and an unsure mention gives no amount, never a
 * wrong one (TE pr180). "Any policy year" and "other policy years" are periods, not policies. Plans count only as other
 * holdings ("this plan and any other plans", "plans you hold", "plans with us"): a schedule's "same for all plans" or
 * "(all plans)" says its plan columns print the same, not that the limit is shared (Critic R320 H1). */
const OTHER_POLICIES = new RegExp([
  String.raw`\b(?:other|another)\s+(?:of\s+(?:our|your|the)\s+)?(?:polic(?:y|ies)|contracts?)\b(?!\s+(?:years?|periods?|anniversar\w*|months?)\b)`,
  String.raw`\b(?:all|any|every|across)\s+(?:of\s+)?(?:(?:our|your|the|its|such)\s+)?(?:policies|contracts)\b`,
  String.raw`\bpolicies\s+(?:that\s+|which\s+)?we\s+(?:have\s+)?(?:issued?|underwrit\w*)\b`,
  String.raw`\bsame\s+life\b`,
  String.raw`\b(?:this|the)\s+(?:policy|plan)\s+and\s+(?:any\s+|all\s+)?(?:(?:of\s+)?(?:our|your|the)\s+)?other\s+plans?\b`,
  String.raw`\bplans?\s+(?:that\s+|which\s+)?(?:you|we)\s+(?:have\s+)?(?:hold|held|have|issued?|underwrit\w*)\b`,
  String.raw`\bplans?\s+(?:you\s+hold\s+)?with\s+us\b`,
  String.raw`\b(?:all|any|every)\s+(?:of\s+)?your\s+(?:other\s+)?plans\b`,
  String.raw`\btotal\s+of\s+all\s+(?:the\s+)?benefits\b|\ball\s+(?:the\s+)?benefits\s+(?:combined|together|in\s+total|in\s+aggregate)\b`,
].join("|"), "i");
/** Wording that says the limit is this plan's own even though other plans are named ("applies separately to this plan and
 * any other plans you hold", "not shared with any other policies", "claims under other policies do not reduce it"): an
 * allow-list, so the row stays this plan's limit. */
const OWN_LIMIT = /\b(?:appl(?:y|ies|ied)|counted|calculated|assessed)\s+separately\b|\bseparately\s+(?:to|for|under|from)\b|\bnot\s+shared\b|\bdo(?:es)?\s+not\s+(?:reduce|count\s+towards?|affect)\b/i;
/** A row named only as a limit: at most ten words, the last of them "limit", "limits", "cap" or "caps" ("TI/CI limit", "TI
 * benefits limit within the TI/CI limit", "TI/CI cap"). Not "Sub-limit", and not a name that goes on past the word
 * ("Limit of indemnity"), and not a benefit's name that says it is capped. */
const NAMED_LIMIT = (head: string) => { const w = head.trim().split(/\s+/); return w.length <= 10 && /^(?:limits?|caps?)$/i.test(w[w.length - 1] ?? "")
  // A benefit's name that says it is capped ("Critical Illness Benefit limited to the same life cap") is that benefit; a
  // limit's name that says it sits under another ("TI benefits limit subject to the TI/CI limit") is still a limit.
  && !/\b(?:limited|capped|subject)\b/i.test(head.replace(/^.*?\b(?:limits?|caps?)\s+subject\s+to\b/i, "")); };
/** A sentence that opens by pointing at the one before it ("Of this amount, the TI benefits cannot be more than
 * S$1,000,000.", "Out of this limit", "Within the above total"): its scope is that sentence's. */
const POINTS_BACK = /^\s*(?:of|out\s+of|within)\s+(?:this|that|the\s+above|the\s+said)\s+(?:amount|limit|total|sum)\b/i;
/** A sentence's end: a full stop before a space, or a blank line. Not the stop of "i.e.", "e.g.", "etc.", "No." and
 * the like, and not a semicolon, which runs a sentence on (TE pr180 A4, A5). */
const SENTENCE_STOP = /(?<![A-Za-z]\.[A-Za-z])(?<!\b(?:etc|no|nos|vs|approx|incl|cf|ref|art|cl|para|pg|pp))\.(?=\s)|\n\s*\n/gi;
/** Page text read as one line: a word split by its line's end ("poli-\ncies") is joined (TE pr180 A9). */
const asLine = (t: string) => t.replace(/([A-Za-z])-[ \t]*\n[ \t]*([a-z])/g, "$1$2").replace(/\s+/g, " ").trim();
/** A line a sentence may be read across: printed text with no table cell and no figure of its own (a row, a heading
 * with a figure, another benefit's amount are never crossed: Critic R318 H1). */
const CROSSABLE = (line: string) => !!line.trim() && !line.includes("\t") && !/\d/.test(line);
/** A line that carries on the sentence of the line above: the line above does not end one, and either this line starts
 * in lower case or the line above stops on a word no sentence or heading ends on ("issued by\nKestrel Mutual Life",
 * "on the same life for\nTI and CI claims": TE pr180 A18, A19). */
const CONTINUES = (above: string, line: string) => !/[.!?:]\s*$/.test(above)
  && (/^\s*[a-z(]/.test(line) || /\b(?:by|for|of|on|in|to|with|under|from|at|and|or|the|a|an|any|all|other|our|your|its|their|which|that|than|is|are|be)\s*$/.test(above));
/** A table cell that carries on the cell printed above it in the same column: CONTINUES, or a cell above that stops on a
 * comma, an ampersand, a slash or a hyphen ("10% of the Sum Covered," over "up to RM 5,000"). */
const CELL_CONTINUES = (above: string, cell: string) => CONTINUES(above, cell) || /[,&/–-]\s*$/.test(above);
/** Words compared as locateQuote compares them: no spaces, one case, one kind of quote mark and dash. */
const squashCell = (s: string) => !/[^\x20-\x7e]|&/.test(s) ? s.toLowerCase().replace(/\s+/g, "").replace(/`/g, "'") : s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").toLowerCase()
  .replace(/\s+/g, "").replace(/[“”„"]/g, "\"").replace(/[‘’‚`´]/g, "'").replace(/[‐‑‒–—―−]/g, "-");
const WRAP_LINES = 4;
/** A page's lines with their table cells, and the lines of two or more cells by the first three characters of their first
 * cell (squashed; a shorter first cell under itself), made once per page text: every quote not found otherwise is looked for here, on every page. Emptied
 * once it holds about 8 million characters. */
type TableLines = { lines: { from: number; text: string; cells: string[]; head: string }[]; byStart: Map<string, number[]> };
const tableLines = new Map<string, TableLines>();
const NO_CELLS: string[] = [];
let tableLineChars = 0;
function tableLinesOf(pageText: string): TableLines {
  const hit = tableLines.get(pageText);
  if (hit) return hit;
  if (tableLineChars + pageText.length > 8_000_000) { tableLines.clear(); tableLineChars = 0; }
  const lines: TableLines["lines"] = [], byStart = new Map<string, number[]>();
  let at = 0;
  for (const text of pageText.split("\n")) {
    const tab = text.indexOf("\t");
    const cells = tab >= 0 ? text.split("\t").map((c) => c.trim()).filter(Boolean) : NO_CELLS;
    const head = cells.length >= 2 ? squashCell(cells[0]) : "";
    // A first cell of one or two characters ("5", "2a") is kept under itself.
    if (head) { const key = head.slice(0, 3), list = byStart.get(key); if (list) list.push(lines.length); else byStart.set(key, [lines.length]); }
    lines.push({ from: at, text, cells: tab >= 0 ? cells : text.trim() ? [text.trim()] : NO_CELLS, head });
    at += text.length + 1;
  }
  const made = { lines, byStart };
  tableLines.set(pageText, made); tableLineChars += pageText.length;
  return made;
}
/** A table row whose cells wrap over two to four printed lines ("Angioplasty and other invasive treatment for\t10% of the
 * Sum Covered, up to a maximum of" over "coronary artery\tRM 25,000"), quoted in reading order: each column's parts
 * together, column by column ("Angioplasty … for\tcoronary artery\t10% … maximum of\nRM 25,000"), which is not the
 * page's order, so locateQuote does not find it (TE R3 H2-A t2). An allow-list, every test needed:
 * - the quote, spacing aside, is exactly every cell of the printed lines, column by column and top to bottom within a
 *   column: every part of the page is used once, nothing is left out, repeated or added (no other figure or percentage
 *   enters), and no part moves to another column, so a figure stays with the benefit and plan it is printed under;
 * - the lines are consecutive; the first prints at least two cells and no later one prints more; a later line with fewer
 *   cells prints no digit (which column it is in is not printed, so no figure is placed by guess) and puts its cells in
 *   the first or the last columns, and only one such placement may give the quote;
 * - every cell after the first line carries on the cell above it in its column (CELL_CONTINUES: the cell above does not
 *   end a sentence, and the cell starts in lower case or the one above stops on a joining word or a comma): one row's
 *   wrapped parts, never the next row's label or figure;
 * - the row starts on its first line and ends on its last: no cell of the first line carries on the line before it, and
 *   no cell of the line after carries on the last, so a part of the row is never left out of the quote;
 * - no ellipsis in the quote (locateQuote's gaps are never taken here).
 * Returns each place on the page that gives the quote: the start and end of its lines, and the row read column by column
 * (squashed), in which a part of the row (its cap) can be looked for. */
export function wrappedRowsAt(pageText: string, quote: string): { start: number; end: number; reading: string }[] {
  if (/\.{3}|…/.test(quote)) return [];
  const want = squashCell(quote);
  return wrappedRowsOf(want, startsFor(want, wrapStartsOf([{ page: 1, text: pageText }]))).map(({ start, end, reading }) => ({ start, end, reading }));
}
/** The lines of two or more cells of every page of a document, by the first three characters of their first cell (as
 * tableLinesOf), made once per document's pages: a quote not found otherwise is looked up once, not on every page. */
type WrapStart = { page: number; tl: TableLines; i: number };
const wrapStarts = new WeakMap<object, { texts: string[]; byStart: Map<string, WrapStart[]> }>();
function wrapStartsOf(pages: { page: number; text: string }[]): Map<string, WrapStart[]> {
  // The same pages, with the same texts: a page edited in place is read afresh.
  const hit = wrapStarts.get(pages);
  if (hit && hit.texts.length === pages.length && hit.texts.every((t, k) => t === pages[k].text)) return hit.byStart;
  const byStart = new Map<string, WrapStart[]>();
  for (const p of pages) {
    const tl = tableLinesOf(p.text);
    for (const [key, is] of tl.byStart) {
      const list = byStart.get(key) ?? [];
      for (const i of is) list.push({ page: p.page, tl, i });
      byStart.set(key, list);
    }
  }
  wrapStarts.set(pages, { texts: pages.map((p) => p.text), byStart });
  return byStart;
}
/** The places that give a squashed quote (wrappedRowsAt), among the lines it may start on. */
function wrappedRowsOf(want: string, starts: WrapStart[]): (WrapStart & { start: number; end: number; reading: string })[] {
  if (want.length < 8) return [];
  // Any cell of `line` carries on a cell of `above`: the same column when both print as many cells, else any of them.
  const runsOn = (above: string[], line: string[]) => !!above.length && !!line.length && (above.length === line.length
    ? line.some((c, x) => CELL_CONTINUES(above[x], c)) : line.some((c) => above.some((a) => CELL_CONTINUES(a, c))));
  const hits: (WrapStart & { start: number; end: number; reading: string })[] = [];
  for (const at of starts) {
    const { tl: { lines }, i } = at;
    const first = lines[i].cells, c = first.length;
    if (!want.startsWith(lines[i].head)) continue;
    if (i > 0 && runsOn(lines[i - 1].cells, first)) continue;
    // Each later line's cells, placed in the first or the last columns: every way to place them, built line by line.
    let ways: number[][][] = [[first.map((_, x) => x)]];
    for (let k = 1; k < WRAP_LINES && i + k < lines.length; k++) {
      const cells = lines[i + k].cells, m = cells.length;
      // A line of fewer cells does not show which columns they are in: it may carry only words, never a figure, so no
      // figure is ever placed under a column by guess.
      if (!m || m > c || (m < c && /\d/.test(lines[i + k].text))) break;
      const places = m === c ? [cells.map((_, x) => x)] : [cells.map((_, x) => x), cells.map((_, x) => c - m + x)];
      ways = ways.flatMap((w) => places.map((p) => [...w, p]));
      const block = lines.slice(i, i + k + 1);
      const readings = ways.map((w) => {
        const columns: string[][] = Array.from({ length: c }, () => []);
        for (let j = 0; j < block.length; j++) {
          for (let x = 0; x < block[j].cells.length; x++) {
            const col = columns[w[j][x]], cell = block[j].cells[x];
            if (j > 0 && (!col.length || !CELL_CONTINUES(col[col.length - 1], cell))) return null;
            col.push(cell);
          }
        }
        return squashCell(columns.flat().join(""));
      }).filter((r): r is string => r != null);
      const fits = readings.filter((r) => r === want);
      if (!fits.length) continue;
      const last = lines[i + k], after = lines[i + k + 1];
      if (fits.length === 1 && !(after && runsOn(last.cells, after.cells)))
        hits.push({ ...at, start: lines[i].from + (lines[i].text.length - lines[i].text.trimStart().length), end: last.from + last.text.trimEnd().length, reading: fits[0] });
      break;
    }
  }
  return hits;
}
const startsFor = (want: string, byStart: Map<string, WrapStart[]>) => [1, 2, 3].flatMap((n) => byStart.get(want.slice(0, n)) ?? []);
/** The sentence of its page a quote is printed in, with the one before it when it opens by pointing back. It is read
 * only on the quote's own lines and the lines its sentence runs over (each in lower case after one that does not end, no
 * table cell, no figure): a heading, a table row or another clause beside the quote is never its sentence. */
export function quoteSentence(pageText: string, start: number, end: number): string {
  const lines: { from: number; text: string }[] = [];
  for (let at = 0; at <= pageText.length;) { const e = pageText.indexOf("\n", at); const to = e < 0 ? pageText.length : e; lines.push({ from: at, text: pageText.slice(at, to) }); at = to + 1; }
  const lineOf = (pos: number) => { let k = 0; while (k + 1 < lines.length && lines[k + 1].from <= pos) k++; return k; };
  let first = lineOf(start), last = lineOf(Math.max(start, end - 1));
  const own = lines.slice(first, last + 1).some((l) => l.text.includes("\t"));
  if (!own) {
    while (first > 0 && CONTINUES(lines[first - 1].text, lines[first].text) && CROSSABLE(lines[first - 1].text)) first--;
    while (last + 1 < lines.length && CONTINUES(lines[last].text, lines[last + 1].text) && CROSSABLE(lines[last + 1].text)) last++;
  }
  const blockFrom = lines[first].from, block = pageText.slice(blockFrom, lines[last].from + lines[last].text.length);
  const qs = start - blockFrom, qe = Math.min(block.length, end - blockFrom);
  const before = block.slice(0, qs), after = block.slice(qe);
  const starts = [...before.matchAll(SENTENCE_STOP)].map((m) => m.index! + m[0].length);
  const from = starts.length ? starts[starts.length - 1] : 0;
  const tail = [...(after.replace(/\s+$/, "") + " ").matchAll(SENTENCE_STOP)][0];
  const sentence = asLine(before.slice(from) + block.slice(qs, qe) + after.slice(0, tail ? tail.index! + 1 : after.length));
  if (!POINTS_BACK.test(sentence) || starts.length < 1) return sentence;
  const prior = asLine(before.slice(starts.length > 1 ? starts[starts.length - 2] : 0, from));
  return `${prior} ${sentence}`;
}
export function combinedLimit(b: { benefit: string; section?: string | null; quote?: string | null; sentence?: string | null }): boolean {
  return limitKind(b) === "combined";
}
/** "combined": a limit on several benefits together (above). "benefit_cap": limit wording whose head also names one
 * benefit ("Total amount payable for death: S$500,000 for all plans"): the row is that benefit, and its cap is said with
 * it as a condition (Critic R253 L1). null: neither. */
export function limitKind(b: { benefit: string; section?: string | null; quote?: string | null; sentence?: string | null }): "combined" | "benefit_cap" | null {
  const head = b.benefit.split(/\(|\s[-–—]\s|[,;:]/)[0];
  // A row named only as a limit whose own sentence on the page (or name, or quote) caps several policies on one life ("The
  // most we will pay ... for the policy and other policies ... is S$2,000,000 (the TI/CI limit)") is that limit, never what
  // the policy pays (audit of 1912d73: such a row showed "up to S$2,000,000" as a terminal illness card). Its figure is
  // the limit itself, so it is combined even when it names one benefit.
  if (!LIMIT_HEAD.test(head) && NAMED_LIMIT(head)) {
    const text = asLine([b.benefit, b.quote ?? "", b.sentence ?? ""].join("\n"));
    return !OWN_LIMIT.test(text) && OTHER_POLICIES.test(text) ? "combined" : null;
  }
  if (!LIMIT_HEAD.test(head) || !COMBINED_SCOPE.test([b.benefit, b.quote ?? ""].join("\n"))) return null;
  // "Limits of compensation" names only the limit, whatever benefit follows it; other limit wording that names a benefit
  // ("Total amount payable for death") is that benefit.
  return COMPENSATION_LIMIT.test(head) || !categoryOfBenefit(head) ? "combined" : "benefit_cap";
}

/** The figures a text prints with a scale word ("US$2 million", "RM 1.5m", "2 million USD"), as numbersIn reads them, each with
 * the currency beside it: "US$2 million" is no money figure of 2,000,000 to anyMoneyFigures, so the row's currency was lost. */
function scaledMoney(text: string): { value: number; currency: string | null }[] {
  return [...text.matchAll(new RegExp(String.raw`(?<![\d.,])\d[\d,]*(?:\.\d+)?\s*(?:${SCALE_WORD}|jt|rb|cr|tr)\.?(?![\p{L}\p{N}])`, "giu"))].flatMap((m) => {
    const before = text.slice(Math.max(0, m.index - 8), m.index), after = text.slice(m.index + m[0].length), values = numbersIn(before.replace(/\d/g, " ") + m[0] + after.slice(0, 5).replace(/\d/g, " "));
    const named = new RegExp(String.raw`^\s*${NAMED_WORD.source}`, "i").exec(after)?.[1];
    return values.length === 1 ? [{ value: values[0], currency: currencyBeside(before, after) ?? (named ? WORD_CODE(named) : null) }] : [];
  });
}
/** The currency of the row's own figure ("Up to S$8,000, capped at US$200 per day": S$ for 8,000), never another figure's on
 * the line (TE pr157 F1, F3). A figure printed without one (a bare "$") or not found takes the page's declared currency; a figure
 * printed in more than one way ("S$8,000 (US$8,000 if overseas)", or "$8,000" beside "S$8,000") has none. */
function figureCurrency(excerpt: string, value: number, bare: string | null, page: string = excerpt): string | null {
  const text = plainText(excerpt), figures = anyMoneyFigures(text).filter((f) => Math.abs(f.value - value) < 0.005);
  const codes = new Set([...figures.map((f) => statedCurrencyCode(text.slice(f.index, f.index + f.length))),
    ...scaledMoney(text).filter((f) => Math.abs(f.value - value) < 0.005).map((f) => f.currency)]);
  if (codes.size > 1) return null;
  if ([...codes][0]) return [...codes][0];
  // "KSh 20,000", "TTD 1,500.00": a mark anyMoneyFigures does not read as part of the figure still names its currency.
  const marks = markedFigures(text, page).filter((f) => Math.abs(f.value - value) < 0.005), marked = new Set(marks.map((f) => f.currency));
  if (!marked.size) return bare;
  // "KSh 20,000 abroad, $20,000 at home": which of the two the row means is not known.
  const unmarked = figures.some((f) => !marks.some((m) => m.index < f.index + f.length && f.index < m.index + m.length));
  return marked.size > 1 || unmarked ? null : [...marked][0]!;
}
/** Currencies a page names: signs and codes (a dollar sign counts with or without a figure after it: "bills in US$") ("S$", "US$", "RM", "£", "USD") and currency names ("Singapore dollars"). */
const NAMED_SIGN = /(?<![A-Za-z])(SG?\$|US\$|HK\$|AU?\$|NZ\$|RM(?=[ \u00a0]?\d|[ \u00a0]*\)))|(?<![A-Za-z])(SGD|USD|MYR|HKD|AUD|NZD|GBP|EUR|IDR|THB|PHP|CNY|JPY|INR)(?![A-Za-z])|([£€])/g;
const NAMED_WORD = /\b(singapore\s+dollars?|u\.?s\.?\s+dollars?|united\s+states\s+dollars?|hong\s+kong\s+dollars?|australian\s+dollars?|ringgit|pounds?\s+sterling|euros?)\b/gi;
const SIGN_CODE: Record<string, string> = { "S$": "SGD", "SG$": "SGD", "US$": "USD", "HK$": "HKD", "A$": "AUD", "AU$": "AUD", "NZ$": "NZD", RM: "MYR", "£": "GBP", "€": "EUR" };
const WORD_CODE = (w: string) => /^sing/i.test(w) ? "SGD" : /^(?:u\.?s|united)/i.test(w) ? "USD" : /^hong/i.test(w) ? "HKD" : /^austr/i.test(w) ? "AUD" : /^ring/i.test(w) ? "MYR" : /^pound/i.test(w) ? "GBP" : "EUR";
/** A cell that is only a premium-type label before its figure: premium (annual, monthly, modal or total; "payable"),
 * contribution, instalment, levy, tax, GST, VAT, stamp duty or policy fee ("Premium: USD 120", "Policy fee - USD 25").
 * Any other fee or charge ("Service charge", "Surgical fees") is a benefit (cross-row gate round 6). */
const PREMIUM_LABEL_CELL = /^[ \t(]*(?:(?:annual|monthly|modal|total)\s+)?(?:premiums?|contributions?|instal(?:l)?ments?|levy|tax(?:es)?|gst|vat|stamp\s+duty|policy\s+fees?)(?:\s+payable)?[ \t]*[:\-–]?[ \t]*$/i;
/** "paid-up capital", "issued capital" or "share capital" (optionally "of") directly before the currency. */
const CAPITAL_BEFORE = /\b(?:paid[\s-]*up|issued|share)\s+capital\s+(?:of\s+)?$/i;
/** A word that makes a cell a benefit, whatever its label: a refund, a waiver, a benefit, a reimbursement. */
const BENEFIT_WORD = /\b(?:refunds?|refunded|refundable|waiver|waive[ds]?|benefits?|reimburs\w*)\b/i;
/** A currency printed with a figure right after it ("US$1,000", "USD 120", "RM 100"). */
const WITH_FIGURE = /^(?:[A-Z]{3}|[A-Z]{0,3}\$|RM|[£€])[  ]?\d/;
/** Whether a currency mention at `index` on a line counts as one the page's benefits may be in (cross-row gate rounds 5
 * and 6: every mention counts but two closed shapes, and only on a line outside the benefit table, before its first
 * heading or row or after its last row; between them every mention counts):
 * (a) a figure in a cell that is only a premium-type label before it (PREMIUM_LABEL_CELL), with no refund, waiver or
 *     benefit word anywhere on the line;
 * (b) a figure directly after "paid-up / issued / share capital (of)".
 * A currency named without a figure ("(USD)", "in USD", "Limit (USD)") always counts. */
function mentionCounts(line: string, index: number, outsideTable: boolean): boolean {
  if (!outsideTable || !WITH_FIGURE.test(line.slice(index))) return true;
  const before = line.slice(0, index), cellFrom = before.lastIndexOf("\t") + 1;
  if (BENEFIT_WORD.test(line)) return true;
  if (PREMIUM_LABEL_CELL.test(before.slice(cellFrom))) return false;
  if (CAPITAL_BEFORE.test(before)) return false;
  return true;
}
/** A heading that starts a benefit table ("TABLE OF BENEFITS", "Schedule of Benefits", "Benefits", "Benefit limits"). */
export const BENEFIT_HEADING = /\b(?:table|schedule|summary)\s+of\s+(?:benefits?|cover(?:age)?)\b|\bbenefits?\s+(?:table|schedule|summary|limits?)\b|^\s*(?:benefits?|cover(?:age)?)\s*(?:\(|:|\t|$)/i;
const pageCurrencyCache = new Map<string, { declared: string | null; mixed: boolean }>();
/** The page's declared currency, and whether the page also names another one in a mention that counts (mentionCounts).
 * `table`: where the page's benefit rows are printed (first start, last end), from the reading; the table starts at the
 * first benefit heading if one comes before them. On a mixed page a bare figure or a bare cap gets no currency, and so no
 * amount: which currency it is in is never inferred from a heading (cross-row gate round 2, R2-H3). Only figures printed
 * with their own currency keep it. */
export function pageCurrencyOf(page: string, table: [number, number] | null = null): { declared: string | null; mixed: boolean } {
  const key = `${table?.[0] ?? ""},${table?.[1] ?? ""}\u0000${page}`;
  const hit = pageCurrencyCache.get(key);
  if (hit) return hit;
  let from = table?.[0] ?? Infinity, to = table?.[1] ?? -1;
  for (let at = 0; at < page.length;) {
    const e = page.indexOf("\n", at), end = e < 0 ? page.length : e;
    if (BENEFIT_HEADING.test(page.slice(at, end))) { from = Math.min(from, at); to = Math.max(to, end); break; }
    at = end + 1;
  }
  const declared = declaredCurrency(page);
  const named = new Set<string>();
  for (let at = 0; at <= page.length;) {
    const e = page.indexOf("\n", at), end = e < 0 ? page.length : e, line = page.slice(at, end);
    const outside = end < from || at > to;
    for (const m of line.matchAll(NAMED_SIGN)) if (mentionCounts(line, m.index!, outside)) named.add(m[2] ?? SIGN_CODE[m[1] ?? m[3]] ?? "");
    for (const m of line.matchAll(NAMED_WORD)) if (mentionCounts(line, m.index!, outside)) named.add(WORD_CODE(m[1]));
    at = end + 1;
  }
  named.delete("");
  const out = { declared, mixed: !!declared && [...named].some((c) => c !== declared) };
  if (pageCurrencyCache.size > 200) pageCurrencyCache.clear();
  pageCurrencyCache.set(key, out);
  return out;
}
function capFigureCurrency(excerpt: string, value: number, bare: string | null): string | null {
  const text = plainText(excerpt);
  const figures = anyMoneyFigures(text).filter((f) => Math.abs(f.value - value) < 0.005);
  const codes = new Set(figures.map((f) => statedCurrencyCode(text.slice(f.index, f.index + f.length))).filter((c): c is string => !!c));
  if (codes.size === 1) return [...codes][0];
  if (codes.size > 1) return null;
  return figures.some((f) => /\$/.test(text.slice(f.index, f.index + f.length))) ? bare : null;
}
/** What a percentage is of may be the sum insured only when the row says so, read with ALLOW-lists in any wording (Critic
 * audit of 5c1075d7, A1 and B1: a list of other bases leaks, "10% Basic Premium", "5% Initial Investment Amount"). After
 * the percentage, with an optional "of"/"on" (Malay "daripada"/"dari"), the row must go on with words that name the sum
 * insured, or end, or go on with a neutral continuation (a table cell's next figure, punctuation, "per", "payable", "up
 * to", "subject to", "whichever"). Anything else is another base, and a share of it is never worked out on the sum
 * insured. */
const SUM_INSURED_WORDS = /^(?:(?:the|your|this|its|basic|base|main|initial|original|current|prevailing|total|policy(?:'s|’s)?|plan(?:'s|’s)?|rider(?:'s|’s)?|benefit|coverage|cover)\s+)*(?:sum\s+(?:insured|assured|covered|at\s+risk)|insured\s+amount|amount\s+(?:insured|assured)|face\s+(?:amount|value)|coverage\s+amount|amount\s+of\s+(?:cover|coverage|insurance)|s\.?\s?[ia]\.?(?![\p{L}])|jumlah\s+(?:diinsuranskan|dijamin|dilindungi))/iu;
/** What may follow a percentage without naming its base: the row's next figure (a table cell), a closing bracket or a full
 * stop, or words that say how or how much it pays. */
const NEUTRAL_AFTER = /^(?:$|[\d$£€¥₱)*^]|\.(?:\s|$)|(?:s|us|hk|nz|a|sg)\$|(?:sgd|usd|myr|rm|hkd|gbp|eur|aud|nzd|idr|php|thb)\b|not\s+covered\b|(?:per|payable|paid|up\s+to|subject\s+to|max(?:imum)?|limited\s+to|not\s+exceeding|capped|whichever|each|a\s+(?:day|week|month|year)|daily|weekly|monthly|yearly|annually|for\s+(?:each|every|any|one)|of\s+(?:each|every)|(?:less|more|greater)\s+than|at\s+least|equals?\s+to|(?:or|and)\s+(?:more|less|above|below|over))\b)/iu;
/** A separator after a percentage says nothing by itself: the words after it are read again (Critic B3, "10% - annual
 * premium", "10% and premium refund"). */
const SEPARATOR = /^(?:[-–—:;,/|]|(?:and|or|but)\b)\s*/iu;
/** A bracket that only spells the percentage out ("(one hundred per cent)") is read through. */
const SPELLED_PERCENT = /^\(\s*[\p{L}\s-]*\bper\s*cent\s*\)\s*/iu;
/** The policy's own headline sum, by name: a closed ALLOW-list of the words that can only mean the one sum the plan insures
 * (Failure 3 of TE-ACC-20261114-R3: a takaful schedule's "25% of the Sum Covered" was read as a share of "other", so no
 * amount was shown although the certificate prints its Sum Covered). Each name, and why it is here:
 * - "sum insured", "sum assured": the general and life-insurance names of the plan's own sum;
 * - "sum covered": the takaful name for the same sum (a takaful certificate covers, it does not insure or assure);
 * - "basic"/"base" before those three: the basic plan's own sum (refused on a rider's cover in assemble.ts);
 * - "face amount": the life-insurance name of the policy's own death sum, printed on its face;
 * - Malay "jumlah diinsuranskan" (sum insured) and "jumlah dilindungi" (sum covered), as printed on Malaysian documents.
 * Left out on purpose: "coverage amount" (on a health plan it is the annual limit), "amount covered" (the eligible bill),
 * "benefit amount" (every benefit has one), "sum at risk", "insured amount", "annual limit", and any name with another
 * benefit's, plan's or life's words before it ("death sum assured", "rider sum assured", "Basic Coverage Amount"). */
const KIND_OF_LIFE_WORDS = String.raw`\b(?:child(?:ren)?|kids?|minors?|infants?|juniors?|sons?|daughters?|adults?|seniors?|elderly|spouses?|dependants?|dependents?|principal|parents?)\b`;
const HEADLINE_SUM_NAME = String.raw`(?:(?:the|your|its)\s+)?(?:(?:(?:basic|base)\s+)?sum\s+(?:insured|assured|covered)|face\s+amount|jumlah\s+(?:diinsuranskan|dilindungi))`;
/** A money figure with its currency printed: a code or a sign, "$" only with its letters ("S$", "US$"). A bare "$" never
 * sets a currency, so a maximum printed with one leaves the share as read. */
const CELL_MONEY = String.raw`(?:[A-Z]{1,3}\$\s?|RM\s?|£\s?|€\s?|(?:SGD|USD|MYR|HKD|GBP|EUR|AUD|NZD|IDR|PHP|THB|CNY|INR)\s?)\d[\d,]*(?:\.\d+)?`;
/** What may follow the name, each a closed phrase: a printed maximum with its figure, "whichever is lower", "once per
 * lifetime", "payable in one lump sum". Nothing else: "per day", "in instalments", "plus bonuses", "under the rider",
 * "for each child", "of the basic plan", "less any amount already paid", "ditolak ..." all leave the share as read. */
const CELL_TAIL = String.raw`(?:(?:up\s+to|subject\s+to|to|not\s+exceeding|limited\s+to|capped\s+at)\s+(?:a\s+)?(?:(?:maximum|max\.?)\s+)?(?:amount\s+)?(?:of\s+)?${CELL_MONEY}|(?:maximum|max\.?)\s+(?:of\s+)?${CELL_MONEY}|whichever\s+is\s+(?:lower|less|lesser|smaller)|once\s+(?:per|in\s+a|in\s+the)\s+lifetime|once\s+only|(?:(?:payable|paid)\s+)?(?:in\s+one|as\s+a|in\s+a)\s+lump\s+sum)`;
/** The whole cell from the percentage on: "<n>% of <name>", then only closed phrases, each after an optional comma. */
const HEADLINE_CELL = new RegExp(String.raw`^\d+(?:[.,]\d+)?\s*(?:%|per\s?cent)\s+(?:of|daripada|dari)\s+${HEADLINE_SUM_NAME}(?:\s*,?\s*${CELL_TAIL})*\s*\.?$`, "iu");
/** Words for one life among several, a second life or a role ("Wife", "Death (Life 2)", "Juvenile", "Isteri"): such a
 * row's share is of that life's sum, which this rule cannot settle. Wider than KIND_OF_LIFE (assemble.ts's list too). */
const SHARE_LIFE = new RegExp(String.raw`${KIND_OF_LIFE_WORDS}|\b(?:wi(?:fe|ves)|husbands?|partners?|juveniles?|policy\s*holders?|bab(?:y|ies)|students?|aged|isteri|suami|pasangan|anak|joint|co-?(?:life|insured|assured)|second|additional|other\s+(?:life|insured))\b|\b(?:life|lives|insured|assured|member|person|participant|peserta|tertanggung)[ ]?[-#(]?[ ]?(?:\d(?![\d,.])|i{1,3}\b|iv\b|two\b|kedua\b)|\bLA\s*\d`, "i");
/** Words that take something off what is paid, in any cell or condition: never settled as a share of the sum. */
const TAKES_OFF = /\b(?:less|minus|deduct\w*|reduc\w*|net\s+of|exclud\w*|subtract\w*|balance|offset\w*|previously\s+paid|already\s+paid|paid\s+earlier|after\s+deducting|ditolak|tolak|potong\w*)\b/i;
/** A line that starts a new table row: a label starting with a capital, a tab, and its own figure, percentage or words for
 * not covered; never one opening with a preposition, an article or a joining word ("Under The Rider", "Per Day"), which
 * continues the cell above. */
const ROW_STOP = /^(?:under|of|per|the|for|in|on|with|and|or|less|plus|minus|up|subject|payable|paid|excluding|each|whichever|to|by|from|at|after|before)\b/i;
const NEW_ROW = new RegExp(String.raw`^\p{Lu}[^\t]*\t\s*(?:\d|${CELL_MONEY}|(?:not\s+covered|nil|n\/a|no\s+cover)\b)`, "u");
/** Whether a row whose reading did not settle its percentage's base prints it, in its WHOLE cell, as exactly "<n>% of
 * <the policy's headline sum>" with only closed phrases after it (HEADLINE_CELL). `cell` is every printed line the row's
 * quote is on; `next` is the line after it, which must start a new row (a label before a tab) or be empty; `words` are the
 * row's name, section, column and conditions, which must name no life (SHARE_LIFE) and take nothing off (TAKES_OFF). */
const PAY_VERB = /\b(?:will|shall|would|must)\s+(?:\w+\s+){0,2}pay\b|\b(?:we|the\s+company|the\s+insurer|the\s+plan|the\s+policy|it)\s+pays\b|\bwe\s+pay\b/i;
export function headlineSumShare(cell: string, value: number, next = "", words = ""): boolean {
  const all = cell.normalize("NFKC");
  if (SHARE_LIFE.test(`${all}\n${next}\n${words}`) || TAKES_OFF.test(`${all}\n${next}\n${words}`)) return false;
  // The line after the cell is a new row only when it reads like one: a left cell starting with a capital and a right cell
  // starting with its own figure, percentage or "not covered" (NEW_ROW). Anything else may continue the cell, unquoted
  // ("for deaths abroad<TAB>under the rider"), so the share is left as read.
  if (next.trim() && (!NEW_ROW.test(next) || ROW_STOP.test(next))) return false;
  const pcts = [...all.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|per\s?cent\b)/gi)];
  if (pcts.length !== 1 || Math.abs(Number(pcts[0][1].replace(",", ".")) - value) > 0.0001) return false;
  // Only the label may come before the share; every later line is the share's own (continuations start with a tab or are
  // wrapped words), and is read with it.
  const from = all.slice(pcts[0].index!).replace(/\s+/g, " ").trim();
  // A label is words before a table cell, never a sentence that pays ("We will pay 100% of the Sum Assured."): such a
  // sentence is prose, settled only by proseHeadlineShare, which reads its whole provision (Critic on #544, NEW-HIGH A).
  // Only the share's own cell, after the last tab: a label may say who pays ("Amount we pay<TAB>100% of Sum Insured",
  // Critic on #544 re-check 2), a sentence has no tab.
  const lead = all.slice(0, pcts[0].index!);
  if (PAY_VERB.test(lead.slice(lead.lastIndexOf("\t") + 1))) return false;
  return HEADLINE_CELL.test(from);
}
/** What may follow the headline sum's name in a sentence: "of this Basic Benefit", "of this Policy", "under this Plan" (the
 * plan the wording is for). A rider's own words ("of this Rider") are not here: assemble.ts settles a "basic" wording only
 * on the basic plan's cover, and a rider's sum is not this rule's to settle. */
const OF_THIS_PLAN = String.raw`(?:\s+(?:of|under)\s+(?:this|the)\s+(?:(?:basic|base)\s+)?(?:benefit|plan|policy|certificate))?`;
/** A sentence that pays a share of the policy's own headline sum, in prose, for a row whose reading left the share's base
 * unsettled (live re-read 18 Nov: "We will pay one hundred percent (100%) of the Sum Assured of this Basic Benefit in one
 * (1) lump sum." was read once as of the sum insured and once as of "other", so the same page lost its S$300,000). The
 * sentence holding the row's one percentage must be, whole, "We/The Company/The Insurer will/shall pay", the share (its
 * figure may be spelled out before it in words and printed in brackets), "of <the policy's headline sum>", optionally
 * "of this (Basic) Benefit/Plan/Policy", then only the closed phrases of CELL_TAIL, and its full stop. Like
 * headlineSumShare, the cell, the line after it, the row's words and the whole provision it is in (provisionAround) must
 * name no other life (SHARE_LIFE) and take nothing off (TAKES_OFF), so "less any amount paid under Early Stage" anywhere in
 * the clause leaves the share as read. */
/** The words a share's figure is spelled out in before its digits ("one hundred percent (100%)"); no other word ("up to",
 * "a further", "the balance of") may stand between the pay verb and the share. */
const SPELLED_NUMBER = String.raw`(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|and|point|per\s?cent)`;
/** A prose sentence's closed tail: CELL_TAIL, and "in one (1) lump sum" as wordings print it. Not in CELL_TAIL: a table cell
 * never needs it, and a sentence must take the provision check (Critic on #544, NEW-HIGH A). */
const PROSE_TAIL = String.raw`(?:${CELL_TAIL}|(?:(?:payable|paid)\s+)?in\s+one\s+\(\s*1\s*\)\s+lump\s+sum)`;
const PROSE_SHARE = new RegExp(String.raw`\b(?:we|the\s+company|the\s+insurer|the\s+plan|the\s+policy|it)\s+(?:(?:will|shall)\s+pay|pays?)\s+(?:${SPELLED_NUMBER}[\s-]+){0,10}\(?\s*(\d+(?:[.,]\d+)?)\s*(?:%|per\s?cent)\s*\)?\s+of\s+${HEADLINE_SUM_NAME}${OF_THIS_PLAN}(?:\s*,?\s*${PROSE_TAIL})*\s*\.(?:\s|$)`, "iu");
/** Words that make a benefit share its sum with another payment: "counted towards this benefit", "together pay at most",
 * "combined". Such a provision's share is left as read (Critic on #544, MEDIUM). */
const SHARED_WITH = /\b(?:count(?:ed|s)?\s+(?:towards|against)|together\b[^.;]{0,60}\bat\s+most|in\s+total\b[^.;]{0,60}\bat\s+most|combined|aggregate|what\s+remains|what\s+is\s+left|remaining\s+(?:sum|amount|balance))\b/i;
const REPEATED = /\b(?:monthly|weekly|quarterly|annually|yearly|every\s+(?:month|week|year|quarter)|each\s+(?:month|week|year|quarter)|per\s+(?:month|week|annum|year)|instal+ments?|for\s+\w+\s*(?:\(\d+\)\s*)?(?:consecutive\s+)?(?:months|years|weeks))\b/i;
export function proseHeadlineShare(cell: string, value: number, next = "", words = "", provision = ""): boolean {
  // Spaces and line breaks read as one space; a tab stays, so a row's label cell before the sentence is seen as one.
  const all = cell.normalize("NFKC").replace(/[^\S\t]+/g, " ").replace(/ *\t[\s]*/g, "\t");
  // The whole provision the sentence is in (provisionAround), not only its own lines: "Subject to the deduction of any amount
  // previously paid," on the line above, "If Life Assured 2 is diagnosed," or a later paragraph's "will be reduced by any
  // amount paid under the Early Stage Benefit" each leave the share as read (Critic on #544, NEW-HIGH).
  const around = `${all}\n${next}\n${words}\n${provision.normalize("NFKC")}`;
  if (SHARE_LIFE.test(around) || TAKES_OFF.test(around) || SHARED_WITH.test(around)) return false;
  // A share paid again and again ("This is paid monthly for 24 months", "each year") is not one sum: a percentage row has no
  // period, so it is left as read (TE on #544).
  // The next line only when it continues the sentence, never another table row ("Monthly Hospital Income<TAB>S$100 a
  // day", Critic on #544, U7).
  if (REPEATED.test(all) || (!NEW_ROW.test(next) && REPEATED.test(next) && !/\b(?:premiums?|contributions?)\b/i.test(next))) return false;
  // Any sentence of the provision that says how this is paid, again and again ("It is paid monthly for 24 months", "in
  // 10 equal instalments"); a premium's own schedule is not the benefit's (TE on #544).
  if (provision.normalize("NFKC").replace(/\s+/g, " ").split(/(?<=[.;])\s+/).some((t) => /\b(?:paid|payable|pay|payment|payout)\b/i.test(t) && REPEATED.test(t) && !/\b(?:premiums?|contributions?)\b/i.test(t))) return false;
  const pcts = [...all.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:%|per\s?cent\b)/gi)];
  if (pcts.length !== 1 || Math.abs(Number(pcts[0][1].replace(",", ".")) - value) > 0.0001) return false;
  const m = PROSE_SHARE.exec(all);
  // The pay verb opens the sentence (nothing but a clause's comma before it), and the matched share is the row's own.
  if (!m || m.index! > pcts[0].index! || m.index! + m[0].length <= pcts[0].index!) return false;
  const before = all.slice(0, m.index!).trimEnd();
  // Nothing before the pay verb, a clause ending in punctuation, or a table row's label cell ("Death<TAB>We will pay ...").
  return before === "" || /[.,:;]$/.test(before) || /\t$/.test(all.slice(0, m.index!)) && !before.includes("\t");
}
/** A numbered clause line ("3.1 Critical Illness Benefit", "4. Exclusions") and its number: the number is followed by a word
 * with a capital, so a wrapped line that opens "12 months of the diagnosis" or "30 days of the claim" is never a clause. */
const CLAUSE_LINE = /^\s*(\d+(?:\.\d+)*)\.?[ \t]+\p{Lu}/u;
/** The provision a sentence at [start, end) of a page is in: back to the nearest numbered clause line above it (or the page's
 * top), and on to the next numbered clause that is not one of that clause's own sub-clauses ("3.2" or "4" after "3.1", but
 * not "3.1.1"), or the page's end when no clause number was found above. At most 80 lines each way; the caller joins the pages around it. */
/** Whether clause number `a` comes after `b` in a document's order ("3.2" and "4" after "3.1"; "1" and "3" do not). */
function clauseAfter(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let k = 0; k < Math.max(x.length, y.length); k++) { const p = x[k] ?? -1, q = y[k] ?? -1; if (p !== q) return p > q; }
  return false;
}
/** Whether a numbered line is a clause heading: a dotted number ("3.1"), a number before a heading in capitals ("4
 * EXCLUSIONS"), or, only on a page that numbers no clause with dots, one number before a short heading alone on its line
 * ("3. Critical Illness Benefit": at most six words, no closing punctuation), or on a dotted page the next top-level
 * clause after `after` ("4 Death Benefit" after "3.1"), that is not one of a list (another such line
 * numbered one more or one less within two lines: "1 Major Cancer" / "A malignant tumour." / "2 Heart Attack").
 * Critic on #544 re-checks 7 and 8, TE R1. */
const CAPS_HEADING = /^[A-Z][A-Z0-9 &'()\/,-]{2,}$/;
function clauseHeading(lines: string[], i: number, num: string, dotted: boolean, after: string | null = null): boolean {
  if (num.includes(".")) return true;
  const rest = lines[i].replace(/^\s*\d+\.?[ \t]+/, "").trim();
  if (CAPS_HEADING.test(rest)) return true;
  if (/[.;:!?]$/.test(rest) || rest.split(/\s+/).length > 6 || !/^\p{Lu}/u.test(rest)) return false;
  // On a page with dotted clauses a one-number heading is only the next top-level clause ("4 Death Benefit" after "3.1"),
  // never a list item that happens to count past it ("3 Stroke" inside "2.1").
  if (dotted && !(after && Number(num) === Number(after.split(".")[0]) + 1)) return false;
  const n = Number(num);
  for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j++) {
    const m = j !== i ? CLAUSE_LINE.exec(lines[j]) : null;
    if (m && !m[1].includes(".") && Math.abs(Number(m[1]) - n) === 1) return false;
  }
  return true;
}
const DOTTED_CLAUSE = /^\s*\d+\.\d+(?:\.\d+)*\.?[ \t]+\p{Lu}/u;
export function provisionAround(text: string, start: number, end: number): string {
  const lines = text.split("\n");
  const dotted = lines.some((l) => DOTTED_CLAUSE.test(l));
  let at = 0, first = 0, last = lines.length - 1;
  for (let i = 0, pos = 0; i < lines.length; pos += lines[i].length + 1, i++) { if (pos <= start) at = i; if (pos <= end) last = i; }
  const own = last;
  let num: string | null = null, nearest: string | null = null, nearestAt = -1;
  // Upwards the clause starts only at a dotted number or a heading in capitals; a one-number line ("1 Major Cancer",
  // "3. Critical Illness Benefit") may be a list item inside it, so the text is read past it, to the top of the page if
  // need be (Critic on #544, U1, U10, X1, X3). The nearest one-number heading still sets where the clause ends below.
  for (let i = at; i >= Math.max(0, at - 80); i--) {
    const m = CLAUSE_LINE.exec(lines[i]); first = i;
    if (!m) continue;
    const rest = lines[i].replace(/^\s*\d+\.?[ \t]+/, "").trim();
    if (m[1].includes(".") || CAPS_HEADING.test(rest)) { num = m[1]; break; }
    if (!nearest && clauseHeading(lines, i, m[1], dotted)) { nearest = m[1]; nearestAt = i; }
  }
  num = num ?? nearest;
  last = Math.min(lines.length - 1, own + 80);
  // Only a later clause heading ends it: "3.2" or "4 EXCLUSIONS" after "3.1"; never a sub-clause ("3.1.1") or a list in
  // the clause, however it counts ("1. The illness ...", "4. The claim is made within 6 months.", "3 Stroke").
  // Once a one-number line has appeared in the clause, any later one is the same list counting on, however long its items'
  // descriptions ("3 Stroke" ... "4 Kidney Failure" inside 3.1; Critic on #544 re-check 9, Y1, X2).
  const bare = (l: string) => { const m = CLAUSE_LINE.exec(l); return !!m && !m[1].includes(".") && !CAPS_HEADING.test(l.replace(/^\s*\d+\.?[ \t]+/, "").trim()); };
  // Counted from the clause's own heading line (a one-number heading is the clause's, not a list item).
  let listOpen = lines.slice(Math.max(first, num === nearest ? nearestAt : first) + 1, own + 1).some(bare);
  for (let i = own + 1; i <= Math.min(lines.length - 1, own + 80); i++) {
    const m = CLAUSE_LINE.exec(lines[i]);
    // A line introduced by a colon ("The illness covered is:") opens a list too (Critic on #544 re-check 10, Y2, X2).
    const prev = lines.slice(0, i).reverse().find((l) => l.trim()) ?? "";
    const listItem = (listOpen || /:\s*$/.test(prev)) && bare(lines[i]);
    if (bare(lines[i])) listOpen = true;
    if (m && num && !listItem && clauseHeading(lines, i, m[1], dotted, num) && m[1] !== num && !m[1].startsWith(`${num}.`) && clauseAfter(m[1], num)) { last = i - 1; break; }
  }
  return lines.slice(first, last + 1).join("\n");
}
/** A share's fixed base printed over its own table, for a row whose reading left the base unsettled (live walk 17 Nov:
 * the Product Summary's "Arm, Elbow, Wrist or Ribs<TAB>25%" under "Simple Fracture Benefit Limit: S$5,000" and "(% of
 * S$5,000)" was shown as "25% of the figure its table prints", with no amount). Every one of these must hold, else null:
 * - the row's own line is a label, then the bare share and nothing after it ("25%"): a row that names its own base
 *   ("80% of reasonable expenses", "200% of the daily benefit") is never settled here;
 * - the block above the row (its share rows, then its heading lines up to the nearest bullet, blank line or another
 *   table's share row) prints its base once, with a stated currency, as a
 *   column heading "(% of S$5,000)", which must be printed (TE on #520: a limit line alone may be what a co-payment is
 *   taken off), and any "<name> Benefit Limit: S$5,000" line, whose name's words must all be in the row's
 *   section or benefit name, or the bullet heading the block opens with ("Simple Fracture" for "Simple Fracture due to
 *   Accident");
 * - nothing in the block names another base or limit ("(% of Medical Expenses Limit)", the sum insured), an overall,
 *   yearly or maximum limit, a plan, or a line with "only" (Critic on #520, NEW-HIGH 1).
 * Returns that figure and the line that prints it. */
export function tableBase(text: string, rowStart: number, names = ""): { amount: number; currency: string; line: string } | null {
  const lineStart = text.lastIndexOf("\n", rowStart - 1) + 1;
  const lineEnd = (() => { const e = text.indexOf("\n", rowStart); return e < 0 ? text.length : e; })();
  const own = text.slice(lineStart, lineEnd).normalize("NFKC");
  // A label, a tab or spaces, then the share alone.
  if (!/^[^\t%]*\p{L}[^\t%]*(?:\t|\s{2,}|\s)\s*\d+(?:\.\d+)?\s*%\s*[#*^†‡]?\s*$/u.test(own)) return null;
  const above = text.slice(0, lineStart).split("\n");
  above.pop();
  const block: string[] = [];
  // The table's own rows run up to its heading lines; a share row above a heading line is another table's (Critic on
  // #520: a Burns table's "(% of S$10,000)" above a "Fracture due to Accident" title was used for the arm).
  // A "(% of S$N)" column heading is the table's only when it sits right above the table's share rows, with no title
  // between (Critic on #520: "Burns due to Accident (% of S$10,000)" over a "Fracture due to Accident" title).
  let heading = false;
  for (let i = above.length - 1; i >= 0 && block.length < 30; i--) {
    const line = above[i];
    if (!line.trim()) break;
    const columnHeading = /\(\s*%\s*of\b/i.test(line);
    // Any line with a share not followed by "of" is a share row, whatever follows it ("Head 10% S$1,000", "10% (note 2)").
    const shareRow = !columnHeading && /\d+(?:\.\d+)?\s*%(?!\s*of\b)/i.test(line) || /^\s*[#*^†‡]\s*$/.test(line);
    if (shareRow && heading) break;
    if (columnHeading && heading) return null;
    if (!shareRow) heading = true;
    block.unshift(line);
    if (/^\s*[•▪●◦·\u2022\u25aa\u25cf]/.test(line)) break;
  }
  const words = (t: string) => t.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1 && !["benefit", "benefits", "limit", "the", "of", "for", "due", "to"].includes(w));
  // The row's own names, and the heading its block opens with ("• Simple Fracture due to Accident").
  const own_names = new Set(words([names, /^\s*[•▪●◦·\u2022\u25aa\u25cf]/.test(block[0] ?? "") ? block[0] : ""].join(" ")));
  const HEADING = new RegExp(String.raw`^\(\s*%\s*of\s+(${CELL_MONEY})\s*\)$`, "iu");
  const HEADING_IN = new RegExp(String.raw`\(\s*%\s*of\s+(${CELL_MONEY})\s*\)\s*$`, "iu");
  const LIMIT = new RegExp(String.raw`^\s*((?:\p{L}+\s+){1,5})benefit\s+limit\s*:?\s*(${CELL_MONEY})\s*$`, "iu");
  const BAD = new RegExp(String.raw`\b(?:overall|aggregate|total|maximum|max|annual|yearly|per\s+(?:policy\s+)?year|per\s+(?:claim|event|incident|life|person)|plans?|only|lifetime)\b|${HEADLINE_SUM_NAME}`, "i");
  const found: { amount: number; currency: string; line: string }[] = [];
  for (const raw of block) {
    const line = raw.normalize("NFKC").trim();
    if (BAD.test(line)) return null;
    const h = HEADING.exec(line) ?? HEADING_IN.exec(line), l = LIMIT.exec(line);
    const money = l ? l[2] : h ? h[1] : null;
    if (!money) {
      // Any other words that speak of a base or a limit name one this rule cannot read.
      if (/%\s*of\b|\blimit\b/i.test(line)) return null;
      continue;
    }
    if (l && !words(l[1]).every((w) => own_names.has(w))) return null;
    const currency = statedCurrencyCode(money);
    const amount = Number(money.replace(/^[^\d]*/, "").replace(/,/g, ""));
    if (!currency || !Number.isFinite(amount) || amount <= 0) return null;
    found.push({ amount, currency, line });
  }
  // The column heading "(% of S$N)" is what says the shares are of that figure; a limit line alone may be what a
  // co-payment, deductible or reimbursement rate is taken off, never their base (TE on #520).
  if (!found.some((f) => !/benefit\s+limit/i.test(f.line))) return null;
  if (new Set(found.map((f) => f.amount)).size !== 1 || new Set(found.map((f) => f.currency)).size !== 1) return null;
  return found.find((f) => /benefit\s+limit/i.test(f.line)) ?? found[0];
}
/** Whether the row leaves its percentage's base unsettled (anything but the sum insured, a neutral continuation or the
 * row's end follows it). False when no percentage equal to the value is printed. */
function percentBaseUnsettled(row: string, value: number): boolean {
  const t = row.normalize("NFKC").replace(/[ \t]+/g, " ");
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)) {
    if (Math.abs(Number(m[1].replace(",", ".")) - value) > 0.0001) continue;
    // Only the rest of the percentage's own line counts: a line below is the row's next line or the next row. A
    // percentage that ends its line with its "of ..." wrapped onto the next ("10%\nof the annual premium") reads on.
    const lines = t.slice(m.index! + m[0].length).split("\n");
    let after = (!lines[0].trim() && /^\s*(?:of|on|daripada|dari)\s/iu.test(lines[1] ?? "") ? lines[1] : lines[0]).trim();
    // The ")" closing "(100%)", a bracket spelling the percentage out, an opening bracket and separators are read through.
    for (let i = 0; i < 6; i++) {
      const next = after.replace(/^\)\s*/, "").replace(SPELLED_PERCENT, "").replace(/^\(\s*/, "").replace(SEPARATOR, "");
      if (next === after) break;
      after = next;
    }
    const of = after.match(/^(?:of|on|daripada|dari)\s+/iu);
    // "fifteen percent (15%) of the [line break] Sum Insured": the base's own name goes on on the next line.
    const wrapped = of && after.length < 24 && !SUM_INSURED_WORDS.test(after) ? `${after} ${(lines[lines[0].trim() ? 1 : 2] ?? "").trim()}` : after;
    if (of) { if (!SUM_INSURED_WORDS.test(wrapped.slice(of[0].length))) return true; continue; }
    if (!SUM_INSURED_WORDS.test(after) && !NEUTRAL_AFTER.test(after)) return true;
  }
  return false;
}
/** Words that name one kind of life among several ("an insured child", "adults", "seniors"). */
export const KIND_OF_LIFE = new RegExp(KIND_OF_LIFE_WORDS, "i");
/** A line that names a kind of life or an age group: KIND_OF_LIFE, a few more words for one life among several, or a number
 * read as an age ("under 18", "aged 65", "70 years old"; never "over 3 days" or "above 50%"). */
const LIFE_NOTE = new RegExp(String.raw`${KIND_OF_LIFE.source}|\b(?:infants?|bab(?:y|ies)|juveniles?|students?|elderly|wi(?:fe|ves)|husbands?|partners?|policy\s*holders?|grand(?:children|child|parents?)|(?:first|second|third|fourth|fifth|main|joint|other|additional)\s+(?:insured|life|lives|person|adult|member)s?)\b`
  + String.raw`|\b(?:under|below|over|above|aged?|age\s+of)\s+(?:the\s+age\s+of\s+)?(?:\d{1,3}|[a-z]+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b(?!\s*(?:days?|hours?|weeks?|months?|%|per\s*cent|[,.]\d))|\b\d{1,3}\s*(?:years?|yrs?)\s+(?:old|of\s+age|and\s+(?:over|above|under|below)|or\s+(?:older|younger|over|above|under|below))\b`, "i");
/** See CheckedReading.lifeNotes. A line counts as a row's own only when it is a line of that row's printed text (rowText):
 * a note on the line after a row may be about the whole table, so it counts as a note. A cover's own line (an insured
 * persons table's "Grace Okafor  Child  09/04/2017  GBP 20,000") is who is insured, not a note. */
const CHANGES_A_FIGURE = /\b(?:benefits?|amounts?|pa(?:id|ys?|yable)|half|halved|double[ds]?|%|per\s*cent|limit(?:ed|s)?|reduc\w*|less|only|maximum|up\s+to|not\s+covered|exclud\w*|instead)\b|\d[\d,]*(?:\.\d+)?\s*%/i;
/** Words that give some of the lives another figure, with or without naming them ("halved", "reduced cover", "for the second
 * and subsequent insured persons", "those still in full-time education receive half"). */
export const FIGURE_CHANGE = /\b(?:half|halved|halves|reduc\w*|double[ds]?|second|subsequent|thereafter|for\s+those|those\s+(?:who|still|in|aged|under|over))\b/i;
/** Words that make a figure one limit shared by all the lives (per family, per policy, in aggregate, combined). */
export const SHARED_LIMIT = /\b(?:aggregate[ds]?|in\s+aggregate|combined|together(?!\s+with)|in\s+total|shared|share\s+(?:one|a|the)|per\s+(?:policy|certificate|household|family|schedule)|all\s+(?:the\s+)?(?:insured\s+)?(?:persons|people|lives|members)|whole\s+family|(?:maximum|most|total)\s+(?:\w+\s+){0,3}under\s+this\s+(?:policy|certificate|schedule))\b/i;
/** Words that say a line or a row's note is about every row of the table, not its own ("All benefits for children are half
 * the amounts shown in this table"). */
const WHOLE_TABLE = /\b(?:all|every|each|other|any)\s+(?:the\s+)?(?:benefits?|amounts?|limits?|sections?)\b|\bthe\s+(?:amounts?|limits?|benefits?|figures?)\s+(?:shown|above|below|in\s+this)\b|\bin\s+this\s+(?:table|schedule)\b/i;
/** A footnote mark at the start of a line ("Note (a):", "(b)", "a)", "*", "†"), and the mark it names. */
const NOTE_MARK = /^\s*(?:notes?\s*)?(?:\(([a-z]|\d{1,2})\)|([a-z]|\d{1,2})[.):](?=\s)|(\*{1,3}|†|‡))/i;
export const noteMarkOf = (line: string): string | null => { const m = NOTE_MARK.exec(line); return m ? (m[1] ?? m[2] ?? m[3]).toLowerCase() : null; };
/** Whether a row's own words print a footnote mark: "(note a)", "(a)" after its words, or a "*", "†" or "‡". */
export function marksIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\(\s*(?:note\s+)?([a-z]|\d{1,2})\s*\)|\bnote\s+([a-z]|\d{1,2})\b/gi)) {
    const k = (m[1] ?? m[2]).toLowerCase();
    // "(1)" after a figure or as a list number, "(s)" in "person(s)": only a letter in brackets after a space, or "note x".
    if (m[2] || /^[a-z]$/.test(k) && /\s$/.test(text.slice(0, m.index))) out.add(k);
  }
  for (const m of text.matchAll(/\*{1,3}|†|‡/g)) out.add(m[0]);
  return [...out];
}
/** The footnote marks a column heading prints: in the heading the reader gave ("Limit per insured person*"), or right after
 * it wherever the page prints it, when the reader left the mark off. */
export function headingMarks(pageText: string, column: string): string[] {
  const out = new Set(marksIn(column));
  const c = column.replace(/(?:\s|\*|†|‡)+$/, "").trim();
  if (c.length < 3) return [...out];
  const at = new RegExp(c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[ \\t]+") + String.raw`[ \t]*(\*{1,3}|†|‡|\(\s*(?:note\s+)?[a-z]\s*\))`, "gi");
  for (const m of pageText.matchAll(at)) for (const k of marksIn(` ${m[1]}`)) out.add(k);
  return [...out];
}
/** Words that tie a limit to the insured lives together, not to each of them (per-person-shared gate round 1): per family,
 * household, couple, party, group, booking, certificate or policy; shared or jointly; one limit for; for everyone, all of
 * you, the group; however many; as a whole; regardless of the number; a family's or household's own limit. */
export const TIED_TO_LIVES = new RegExp(String.raw`\b(?:per\s+(?:famil(?:y|ies)|households?|couples?|party|parties|group|booking|certificate|policy|schedule)`
  + String.raw`|shared(?!\s+(?:rooms?|wards?|accommodation))|sharing|shares?\s+(?:one|a|the|this|their)\s+(?:limit|maximum|amount|sum)|jointly|joint\s+limits?`
  + String.raw`|(?:one|single|a\s+single)\s+(?:limit|maximum|amount|sum)\s+(?:for|applies|covers)`
  + String.raw`|for\s+(?:everyone|everybody|all\s+of\s+you|both\s+of\s+you|you\s+all|(?:the|your)\s+(?:whole\s+)?(?:group|party|family|household|couple))`
  + String.raw`|however\s+many|as\s+a\s+whole|as\s+a\s+unit|pool(?:ed|s)?|(?:regardless\s+of|whatever)\s+(?:the\s+)?numbers?|for\s+the\s+(?:whole\s+)?certificate|(?:all|every)\s+(?:the\s+)?travell?ers?|for\s+both(?=\s*(?:$|\n|\)|of\s+you|insured|travell?ers|persons|people))|whole\s+(?:family|household|group|party)`
  + String.raw`|between\s+(?:the\s+|all\s+)?(?:insured|you|both|them)|(?:famil(?:y|ies)|households?|couples?)(?:'s|’s|\s+(?:limits?|maximum|aggregate|total|sum))`
  + String.raw`)\b`, "i");
/** A limit word a note line's tie must sit near (per-person-shared gate round 2). */
const LIMIT_WORD = /\b(?:limits?|maximum|amounts?|benefits?|sums?\s+insured|sums?|cover|most\s+we(?:\s+will)?\s+pay)\b/gi;
/** The lives taken together: insured persons (plural), all insured, travellers, all or both or the two of you, everyone, a
 * couple, family or household; named persons, persons named, every (insured) person (gate round 13). Never one insured person. */
const LIVES = /\b(?:(?:the\s+|all\s+(?:the\s+)?)?insured\s+(?:persons|people|lives|members)|(?:all\s+(?:the\s+)?)?named\s+(?:insured\s+)?(?:persons|people)|(?:insured\s+)?persons\s+named|every\s+(?:insured\s+|named\s+)?person(?:\s+named)?|all\s+(?:the\s+)?insured|travell?ers|all\s+of\s+you|both\s+of\s+you|the\s+two\s+of\s+you|everyone|everybody|couples?|famil(?:y|ies)|households?)\b/gi;
/** Whether words name the insured lives taken together (LIVES): the family, all insured persons, travellers, both of you. */
export const namesTheLives = (text: string) => new RegExp(LIVES.source, "i").test(text);
/** Words that put the lives together when they sit next to them. */
const TOGETHER = /\b(?:shared?|share|jointly|together|combined|in\s+total|total|in\s+aggregate|aggregate|collectively|pool(?:ed|s)?)\b/gi;
/** Phrases that tie a limit to the lives together on their own. */
const OWNER_TIE = new RegExp(String.raw`\b(?:per\s+(?:famil(?:y|ies)|households?|couples?|party|parties|group)`
  + String.raw`|for\s+(?:the|your)\s+(?:whole\s+)?(?:family|household|group|party|couple)|whole\s+(?:family|household|group|party)`
  + String.raw`|(?:famil(?:y|ies)|households?|couples?)(?:'s|’s|\s+(?:limits?|maximum|aggregate|total))`
  + String.raw`|one\s+(?:limit|maximum|amount|sum)\s+(?:applies\s+)?(?:for|to)\s+(?:everyone|everybody|all\s+of\s+you|both\s+of\s+you|all\b)`
  + String.raw`|(?:apply|applies)\s+(?:jointly\s+)?to\s+(?:the\s+two\s+of\s+you|both\s+of\s+you|all\s+of\s+you|everyone|everybody)`
  + String.raw`|as\s+a\s+whole|as\s+a\s+unit|not\s+(?:per|for\s+each)\s+(?:insured\s+)?(?:person|travell?er)|(?:all|every)\s+(?:the\s+)?travell?ers?`
  + String.raw`|(?:draw|claim)\s+(?:on|from|against)\s+the\s+same|up\s+to\s+the\s+limits?\s+shown\s+in\s+total|for\s+both(?!\s+(?:adults?|children|trips?|sections?|benefits?))`
  + String.raw`|(?:maximum|most|total|limits?)\s+(?:\w+\s+){0,3}for\s+(?:this|the)\s+(?:certificate|policy)(?!\s+(?:period|year|term))`
  + String.raw`|for\s+all\s+(?:the\s+)?(?:insured\s+persons|travell?ers|insured)\s+on\s+(?:this|the)\s+(?:certificate|policy)`
  + String.raw`|per\s+(?:certificate|policy|booking|plan)(?!\s+(?:period|year|term|claim|type))`
  + String.raw`|(?:regardless\s+of|whatever)\s+(?:the\s+)?numbers?\s+of\s+(?:insured|persons|people|travell?ers|lives))\b`, "gi");
/** A clause about the premium or payment, a dispute between the lives and the insurer, or a cap per event or conveyance:
 * never a limit shared by the lives (each person's own limit still applies). */
const NOT_A_TIE_CLAUSE = /\b(?:between\s+(?:you|the\s+insured|insured\s+persons?|the\s+insured\s+persons?)\s+and\s+us|per\s+(?:event|occurrence|incident|accident|conveyance)|any\s+one\s+(?:event|conveyance|occurrence|accident|incident))\b/i;
/** Travel or admin "together" that puts no limit together (per-person-shared gate round 11): travelling together, on the same
 * trip, buying or submitting something together, under one policy or certificate. These words are taken out before any tie
 * is looked for, and no row is named from inside them. */
const TRAVEL_TOGETHER = new RegExp(String.raw`\b(?:(?:travel(?:s|led|ed|ling|ing)?|depart(?:s|ed|ing)?|journey(?:s|ed|ing)?)\s+together(?:\s+with\s+(?:an?\s+|the\s+)?(?:insured\s+)?(?:adults?|parents?|persons?))?`
  + String.raw`|(?:on|for)\s+the\s+same\s+(?:trip|journey|booking)(?:\s+and\s+(?:the\s+same\s+)?(?:booking|trip|journey))?`
  + String.raw`|(?:buy|buys|bought|buying|purchase[sd]?|purchasing|take\s+out|takes\s+out)\s+(?:\w+\s+){0,3}?together`
  + String.raw`|submit(?:s|ted|ting)?\s+(?:\w+\s+){0,2}?together|under\s+(?:one|a\s+single|the\s+same)\s+(?:policy|certificate|plan)`
  // Paid in full, at a time: "paid in total once the claim is approved" (gate round 15) is no aggregate.
  + String.raw`|(?:paid|payable|settled|reimbursed)\s+in\s+(?:total|full)(?=\s+(?:once|when|after|on|within|as\s+soon)\b))\b`, "gi");
export const withoutTravelTogether = (text: string) => text.replace(TRAVEL_TOGETHER, " ");
/** A clause saying each insured person keeps their own limit ("apply to each insured person", "for each of the insured
 * persons", "can still claim their own limit"), with no word putting the lives together left in it: no tie, as "Limits
 * apply per insured person" (per-person-shared gate round 11). */
const EACH_OWN = /\b(?:(?:to|for)\s+each\s+(?:of\s+(?:the\s+)?)?(?:insured\s+)?(?:persons?|travell?ers?|of\s+you)|each\s+insured\s+(?:person|traveller|traveler)|each\s+of\s+the\s+insured(?:\s+persons)?|(?:their|his\s+or\s+her|your)\s+own\s+(?:\w+\s+)?limits?)\b/i;
const SHARE_WORD = /\b(?:shared?|shares|sharing|jointly|pool(?:ed|s)?|combined|together|collectively|in\s+aggregate|aggregate|between|as\s+a\s+(?:whole|unit)|whole|not\s+(?:per|for\s+each)|in\s+total)\b/i;
const MOST_FOR_LIVES = /\b(?:most|maximum|total|limits?|sum)\b[^.;]*?\bfor\s+(?:(?:the\s+|your\s+|all\s+(?:the\s+)?)(?:whole\s+)?(?:famil|household|couple|group|party|insured\s+persons|travell)|everyone|everybody|all\s+of\s+(?:you|them)|both\s+of\s+you|you\s+all)/i;
/** The rule (per-person-shared gate rounds 13, 14): a sentence shares a limit when it binds a limit or amount to a group of
 * people, or to the certificate, policy or plan as the unit, in the same clause, or when it says so in a strong sharing
 * word.
 * - Strong words share on their own, group or not: share(s/d), sharing, jointly, pooled, "not multiplied by the number of",
 *   "however many", "(only) once, whoever ...". Their one excuse is joining sections, or benefits after "between" / "for
 *   both" / "across", rather than people ("the limit is shared between cancellation and curtailment"; "Both sections ...";
 *   "Section 1 and Section 2 limits are shared"); never a bare "Medical and dental expenses are shared" (gate round 17).
 * - Weak words share only with the group side present: one / single / only one, once, combined, in total, the same, a common
 *   or the certificate limit. Joining benefits, sections, items, events, days or trips they share nothing ("The single
 *   article limit is S$500"; "paid once per trip"; "Medical and dental expenses combined").
 * - The group side: the lives (LIVES), the unit (UNIT), whoever or no matter who with a limit or payment word, or they,
 *   their or them in a clause with a sharing word ("their combined limit"). */
const UNIT = /\b(?:per\s+(?:certificate|policy|booking|party|parties|group|plan)(?!\s+(?:period|year|term|claim|type))|under\s+(?:one|a\s+single|the\s+same)\s+(?:certificate|policy)|for\s+(?:the|this)\s+(?:whole\s+)?(?:certificate|policy)(?!\s+(?:period|year|term))|between\s+(?:the\s+|all\s+)?(?:insured|you|both|them)|for\s+both\s+of\s+you|(?:you\s+and\s+)?(?:your|their|his|her)\s+(?:travel(?:ling)?\s+)?companions|however\s+many\s+(?:of\s+you|insured|persons|people|travell?ers|claims?|claimants|members|children|famil))\b/i;
const WHOEVER = /\b(?:whoever|no\s+matter\s+who)\b/i;
const LIMIT_OR_PAY = /\b(?:limits?|maximum|sums?|amounts?|benefits?|cover|pay|paid|payable)\b/i;
const PRONOUN = /\b(?:they|their|them|theirs)\b/i;
/** "Per insured person per policy" is each person's limit: the policy there is no unit the limit is bound to. */
const perPersonOnly = (text: string) => text.replace(/\b(?:per|for\s+each)\s+(?:insured\s+)?(?:person|traveller|traveler|life)\s+per\s+(?:policy|certificate|plan|trip)\b/gi, "per insured person");
const unitSide = (text: string) => UNIT.test(text) || (WHOEVER.test(text) && LIMIT_OR_PAY.test(text));
/** Whether words name a group of people or the certificate as the unit (travel-together phrases aside). */
export const namesTheGroup = (text: string) => namesTheLives(withoutTravelTogether(text)) || unitSide(perPersonOnly(text));
/** Whether words bind a limit, sum or benefit to the certificate or policy as the unit ("per policy" for an excess binds none). */
export const limitForTheUnit = (text: string) => unitSide(perPersonOnly(text)) && /\b(?:limits?|maximum|sums?\s+insured|sums?|amounts?|benefits?|cover)\b/i.test(text);
/** Each person's claims drawn from one pool ("Claims for each insured person come out of a single limit"): the people are
 * the group side even though each is named alone. */
const POOL = /\b(?:out\s+of|from|towards|against|draws?\s+on|drawn\s+from|deducted\s+from|counts?\s+(?:towards|against))\s+(?:a|one|the\s+same|a\s+single|a\s+common|one\s+common)\s+(?:\w+\s+)?(?:limits?|sums?(?:\s+insured)?|amounts?|maximum)\b/i;
const EACH_PERSON = /\beach\s+(?:insured\s+)?(?:person|traveller|traveler|of\s+you)\b/i;
const poolsEachPerson = (text: string) => POOL.test(text) && EACH_PERSON.test(text);
/** One limit, amount or benefit; paid once (with no time or event after it: "once a day", "once per trip", "once after 6
 * hours", "once the claim is approved" are none). A "one limit" clause going on to say each or per person is each
 * person's own ("one limit applies for each insured person"), unless it goes on "and their family". */
const ONE_OR_ONCE = /\b(?:(?:only\s+)?(?:one|a\s+single|single)\s+(?:[\w-]+\s+){0,2}?(?:limits?|amounts?|sums?|benefits?|maximum)\b(?![^.;,]*\b(?:each|per\s+(?:insured\s+)?(?:person|traveller|traveler|life))\b(?![^.;,]*\band\s+(?:their|the|your|his\s+or\s+her)\s+famil))|(?:paid|payable|pay|claimed)\s+(?:only\s+)?once\b(?!\s+(?:a|an|per|each|every|after|before|when|while|the|you|your|in|on|during|within|if|it|we|they|for\s+each|to\s+each|for\s+every)\b))/i;
/** Further weak sharing words: for all of them or everyone, for you and your companions, as a family, combined, in total, a
 * common or the certificate limit, and the same limit only with a pooling verb ("the same limit covers all", "draw on the
 * same limit"; never "have the same limits"). */
const SHARE_SIGNAL = /\b(?:(?:to|for)\s+(?:them|you)\s+(?:all|together|both)|for\s+(?:all\s+of\s+(?:them|you)|everyone|everybody|both\s+of\s+you|you\s+all|(?:you\s+and\s+)?your\s+(?:travel(?:ling)?\s+)?companions)|as\s+a\s+(?:family|couple|household|group|whole|unit)|combined|in\s+total|(?:common|certificate|policy)\s+(?:\w+\s+)?(?:limits?|maximum|sums?(?:\s+insured)?|amounts?|cover)|same\s+(?:\w+\s+)?(?:limits?|maximum|sums?(?:\s+insured)?|amounts?|cover)\s+(?:covers?|applies\s+to\s+(?:all|every|both|everyone))|(?:draws?|drawn|claims?|paid)\s+(?:on|from|against|out\s+of)\s+the\s+same|share\s+the\s+same)\b/i;
const sharingWord = (text: string) => ONE_OR_ONCE.test(text) || SHARE_SIGNAL.test(text);
/** The strong sharing words. */
const STRONG = /\b(?:shared(?!\s+(?:rooms?|wards?|accommodation))|shares?|sharing(?!\s+(?:a\s+)?(?:rooms?|wards?|accommodation))|jointly|joint\s+limits?|(?:is|are)\s+joint(?!\s+and\s+several)|(?<!\b(?:cover|type|basis)\s*):\s*(?:joint|pooled)\b(?!\s+(?:polic|account|owner|holder|name|applicant|life|lives|tenan|cover|type|basis|and\s+several))|(?:is|are|be|been)\s+pooled|pooled\s+(?:limits?|cover|benefits?|sums?|amounts?)|pool\s+of\s+(?:cover|benefits?|limits?|money|funds?)|not\s+multiplied\s+by\s+the\s+number|however\s+many\s+(?:of\s+you|insured|persons|people|travell?ers|claims?|claimants|members|children|famil)|(?:only\s+)?once,?\s+(?:whoever|however|no\s+matter))\b/i;
/** Words joining benefits, sections or items, with no person named: the strong word's one excuse. */
const BENEFIT_JOIN = /\b(?:both\s+(?:sections?|benefits?|parts?|covers?|items?)|sections?\s+\d+(?:\s*,\s*\d+)*\s+(?:and|or|&)\s+(?:sections?\s+)?\d+|(?:section|part)\s+\w+\s+(?:and|or|&)\s+(?:section|part)\s+\w+|parts?\s+[a-z]\s+(?:and|or|&)\s+[a-z]\b|between\s+[\w-]+(?:\s+[\w-]+){0,2}\s+(?:and|or)\s+[\w-]+|for\s+both\s+[\w-]+(?:\s+[\w-]+)?\s+and\s+[\w-]+|(?:combined|shared|pooled)\s+(?:for|between|across)\s+[\w-]+(?:\s+[\w-]+)?\s+(?:and|or)\s+[\w-]+)\b/i;
const PEOPLE_WORD = /\b(?:you|your|spouse|partners?|child(?:ren)?|adults?|members?|dependants?|parents?|companions?|persons?|people|travell?ers?|they|them|their|we|us|famil(?:y|ies)|households?|couples?|everyone|everybody|insured)\b/i;
/** The join excuse holds only when the subject of a bare "is / are shared, pooled or joint" is the join alone ("Section 1 and
 * Section 2 limits are shared."); with more words ("Medical expenses and both sections are shared.") the note is read by
 * the shared-note rule (gate round 19). */
const BARE_SHARED = /^(.*?)\b(?:is|are)\s+(?:(?:also|likewise|similarly|equally|still|then)\s+)?(?:shared|pooled|joint)\b(?!\s+(?:between|across|among(?:st)?|for)\b)/i;
const joinIsMore = (c: string) => {
  const subject = BARE_SHARED.exec(c)?.[1];
  if (subject === undefined) return false;
  return /\w/.test(subject.replace(new RegExp(BENEFIT_JOIN.source, "gi"), " ").replace(/\b(?:the|their|your|limits?|cover|benefits?|sums?(?:\s+insured)?|amounts?)\b/gi, " "));
};
const sharesStrongly = (c: string, group: boolean) => STRONG.test(c) && (group || !BENEFIT_JOIN.test(c) || PEOPLE_WORD.test(c) || joinIsMore(c));
/** The group side of a clause (c: travel-together phrases out; cu: the clause with "per insured person per policy" read as
 * each person's). */
const groupSide = (cu: string, c: string) => namesTheGroup(cu) || (PRONOUN.test(c) && (sharingWord(c) || STRONG.test(c)));
/** Whether a sharing note binds its limit to a group of people or to the certificate as the unit (assemble.ts: such a note
 * naming no row withholds every row). */
export const bindsToGroup = (text: string) => namesTheLives(withoutTravelTogether(text)) || limitForTheUnit(text) || poolsEachPerson(text)
  || (PRONOUN.test(text) && (sharingWord(text) || STRONG.test(text)));
/** Whether a note shares a limit in a strong word with no group named ("The limits shown are held jointly."): assemble.ts
 * withholds the rows it names, or every row when it names none but names a limit. */
export const sharesLimitStrongly = (text: string) => {
  const c = withoutTravelTogether(text);
  return sharesStrongly(c, false) && (new RegExp(LIMIT_WORD.source, "i").test(c) || (ONCE_WHOEVER.test(c) && LIMIT_OR_PAY.test(c)));
};
const ONCE_WHOEVER = /\bonce,?\s+(?:whoever|however|no\s+matter)\b/i;
/** The people a strong sharing word shares among: by, between or among them, or "you and your ...". */
const PEOPLE_SIDE = /\b(?:(?:by|between|among(?:st)?)\s+(?:you\b|your\s|the\s|all\s|both\s|them\b|insured|famil|spouse|partner|child|adult|member|dependant|parent|companion|travell?er)|you\s+and\s+your\b)/i;
/** Whether a note shares in a strong word among a group of people ("Sections 1 and 2 are shared by all insured persons.";
 * "Both sections are shared by you and your spouse."): assemble.ts withholds every row when it names none (gate round 15). */
export const sharesStronglyAmong = (text: string) => {
  const c = withoutTravelTogether(text);
  return STRONG.test(c) && (bindsToGroup(text) || PEOPLE_SIDE.test(c));
};
const eachOwnClause = (clause: string, group: boolean) => EACH_OWN.test(clause) && !SHARE_WORD.test(clause) && !STRONG.test(clause) && !(group && sharingWord(clause)) && !poolsEachPerson(clause) && !MOST_FOR_LIVES.test(clause) && !new RegExp(OWNER_TIE.source, "i").test(clause);
/** Whether a note sentence, read clause by clause with the travel-together phrases out, ties something to the lives together
 * (a sharing note: assemble.ts withholds the rows it names, or every row when it names none). */
export const sharesWithLives = (sentence: string) => sentence.split(/[.;!?](?=\s|$)/).some((clause) => {
  const cu = perPersonOnly(clause);
  const c = withoutTravelTogether(cu);
  const group = groupSide(cu, c);
  if (NOT_A_TIE_CLAUSE.test(c) || eachOwnClause(c, group)) return false;
  if (sharesStrongly(c, group)) return true;
  if (livesTogether(c) || (group && sharingWord(c)) || poolsEachPerson(c)) return true;
  // In a clause about travelling, buying or submitting together, a bare "for the family" says whose the trip or the claims
  // are, not that a limit is shared ("Baggage claims for the family must be submitted together." ties nothing; gate round 12).
  const t = c === cu ? c : c.replace(WEAK_OWNER, " ");
  return new RegExp(OWNER_TIE.source, "i").test(t) || (TIED_TO_LIVES.test(t) && (namesTheLives(t) || unitSide(cu)));
});
/** A clause that ties nothing to the lives together: a dispute with us, a cap per event or conveyance, or each person's own limit. */
const noTieClause = (clause: string) => NOT_A_TIE_CLAUSE.test(clause) || eachOwnClause(clause, groupSide(perPersonOnly(clause), clause));
const WEAK_OWNER = /\bfor\s+(?:the|your)\s+(?:famil(?:y|ies)|households?|couples?|group|party)\b/gi;
const wordAt = (text: string, re: RegExp) => [...text.matchAll(re)].map((m) => text.slice(0, m.index).split(/\s+/).filter(Boolean).length);
/** Whether the words name the lives taken together ("combined for all insured", "in total for the travellers", "insured
 * persons share"): a lives word and a together word within six words. */
export function livesTogether(text: string): boolean {
  const lives = wordAt(text, LIVES);
  return lives.length > 0 && wordAt(text, TOGETHER).some((t) => lives.some((l) => Math.abs(l - t) <= 6));
}
/** A cap for the lives together set as a multiple of each person's own limit ("twice the limit shown", "200% of the individual
 * limit", "2 times the per insured person limit"): it confirms each person's own limit is the column's figure (a family
 * plan's cap on top of it; per-person-shared gate round 3). */
/** Each person's own limit named in a note: "the limit shown", "the individual limit", "the per insured person limit". Any such
 * phrase in a clause about the lives together ties the limit to them, unless the whole line is one of the closed family-cap
 * shapes (capsAsMultiple). */
const OF_OWN_LIMIT = new RegExp(String.raw`\b(?:(?:individual|per[\s-]+(?:insured[\s-]+)?person|single|each\s+person'?s?|personal|own|shown|stated)\s+(?:\w+\s+)?limits?`
  + String.raw`|limits?\s+(?:shown|stated|per\s+(?:insured\s+)?person|for\s+(?:one|each|an?)\s+(?:insured\s+)?(?:person|individual)))\b`, "i");
/** A clause about the lives together: an owner phrase, the lives with a together word, or a family, couple or group plan. */
const aboutLivesTogether = (clause: string) => wordAt(clause, OWNER_TIE).length > 0 || livesTogether(clause) || /\b(?:famil(?:y|ies)|couples?|group)\b/i.test(clause);
/** The family-cap multiples a keep shape may print (a closed list), and their values. */
const M = String.raw`(twice|double|treble|triple|thrice|(?:two|three|four|five|six)\s+times|\d+(?:\.\d+)?\s*(?:times|x)|x\d+(?:\.\d+)?|\d+(?:\.\d+)?\s?(?:%|per\s?cent))`;
const MULTIPLE_WORD: Record<string, number> = { twice: 2, double: 2, treble: 3, triple: 3, thrice: 3, two: 2, three: 3, four: 4, five: 5, six: 6 };
function multipleValue(token: string): number {
  const t = token.toLowerCase().trim();
  const word = /^([a-z]+)/.exec(t)?.[1];
  if (word && word !== "x" && MULTIPLE_WORD[word]) return MULTIPLE_WORD[word];
  const n = Number(/(\d+(?:\.\d+)?)/.exec(t)?.[1] ?? NaN);
  return /%|cent/.test(t) ? n / 100 : n;
}
const OWN = String.raw`(?:of\s+)?(?:the\s+|your\s+)?(?:individual\s+limits?|limits?\s+shown|per[\s-]+insured[\s-]+person\s+limits?|limits?\s+per\s+insured\s+person)`;
const PLAN = String.raw`(?:the\s+|your\s+)?[a-z][a-z-]*(?:\s+[a-z][a-z-]*){0,2}\s+plans?`;
const LEAD = String.raw`(?:(?:(?:for|under)\s+${PLAN}\s*,?|${PLAN}\s*[:,])\s*)?`;
const ALL_LIVES = String.raw`(?:all\s+(?:the\s+)?insured\s+persons|(?:the\s+|your\s+)(?:whole\s+)?family|both\s+of\s+you)`;
const TAIL = String.raw`(?:\s+for\s+each\s+benefit)?(?:\s*,\s*whether\s+or\s+not\s+you\s+travel\s+together)?\s*\.?\s*$`;
const MOST = String.raw`(?:the\s+most\s+we\s+(?:will\s+)?pay|the\s+maximum\s+(?:amount\s+)?(?:payable|we\s+(?:will\s+)?pay)|the\s+total\s+(?:amount\s+)?(?:payable|paid|we\s+(?:will\s+)?pay))`;
/** A leading footnote mark or "Note:" before a note's words. */
const NOTE_LEAD = /^\s*(?:\*{1,3}|†|‡|\(\s*[a-z0-9]{1,2}\s*\)|notes?\s*:)\s*/i;
/** The closed shapes of a family plan's cap set as a multiple above one of each person's own limit (per-person-shared gate
 * rounds 6, 7: an allow-list over the whole sentence, after PR #472's lesson, never a parse around the multiple), after an
 * optional footnote mark or "Note:" and an optional "For / Under (the) <Plan> plan(,)" or "<Plan> plan:" lead-in:
 * A) "the most we (will) pay / the maximum (amount) payable / we (will) pay / the total payable for all (the) insured
 *    persons / (the|your) (whole) family / both of you [combined | together | in total | in aggregate] is / shall not exceed
 *    <M> (of) (the) individual limit / limit shown / per insured person limit / limit per insured person."
 * B) "<M> (of) the ... limit for (the|your) whole family / all insured persons / both of you [combined | in aggregate]."
 * C) "Family / Couple (plan) maximum / limit: <M> (of) (the) ... limit[, in aggregate]."
 * each with an optional "for each benefit" and ", whether or not you travel together". <M> is from the closed list and above
 * one; nothing else may be printed in the sentence (no money, no other limit, no "which is", "formerly", "but", "only",
 * "for <benefit>", no negation). */
const KEEP_SHAPES = [
  new RegExp(String.raw`^\s*${LEAD}${MOST}\s+for\s+${ALL_LIVES}(?:\s+(?:combined|together|in\s+total|in\s+aggregate))?\s+(?:is|(?:shall|will)\s+not\s+exceed)\s+${M}\s+${OWN}${TAIL}`, "i"),
  new RegExp(String.raw`^\s*${LEAD}${M}\s+${OWN}\s+for\s+${ALL_LIVES}(?:\s+(?:combined|in\s+aggregate))?${TAIL}`, "i"),
  new RegExp(String.raw`^\s*(?:family|couple)\s+(?:plan\s+)?(?:maximum|limit)\s*:\s*${M}\s+${OWN}(?:\s*,\s*in\s+aggregate)?${TAIL}`, "i"),
];
/** Whether a note sentence is, as a whole, one of the closed family-cap shapes with a multiple above one: kept with each
 * person's rows as a condition (capNotes), never withholding them. A sentence left open (no full stop, with a line after it
 * that may carry it on) is none. Any other sentence naming each person's own limit about the lives together is a tie
 * (tiesLimitToLives). */
export function capsAsMultiple(sentence: string, open = false): boolean {
  if (open) return false;
  const t = sentence.replace(NOTE_LEAD, "").trim();
  for (const re of KEEP_SHAPES) {
    const m = re.exec(t);
    if (m) return multipleValue(m[1]) > 1;
  }
  return false;
}
export function tiesLimitToLives(line: string, open = false): boolean {
  return !capsAsMultiple(line, open) && tiesInClauses(line);
}
/** A cheap first look: a sentence with none of these words can tie nothing to the lives together, set no family cap and name
 * no shared benefit (every word OWNER_TIE, TOGETHER, LIVES, TIED_TO_LIVES and KEEP_SHAPES need starts here). */
const TIE_HINT = /(?:once|named|common|joint|\bplan\b|companion|multiplied|whoever|no\s+matter|they|their|them|out\s+of|draws?\s+on|famil|household|couple|part(?:y|ies)|group|shar|joint|together|combined|total|aggregate|collectiv|pool|every|\ball\b|both|two\s+of\s+you|however|whole|unit|regardless|whatever|travell?er|insured\s+(?:persons|people|lives|members)|not\s+(?:per|for)|same|between|\bone\b|single|certificate|polic|booking|schedule)/i;
function tiesInClauses(line: string): boolean {
  for (const clause of withoutTravelTogether(perPersonOnly(line)).split(/[.;!?](?=\s|$)/)) {
    if (noTieClause(clause)) continue;
    // Each person's own limit named in a clause about the lives together, in any shape but the closed family-cap ones: one
    // limit, or some share of one, for all of them (per-person-shared gate round 6).
    if (OF_OWN_LIMIT.test(clause) && aboutLivesTogether(clause)) return true;
    const limits = wordAt(clause, LIMIT_WORD);
    if (!limits.length) continue;
    const lives = wordAt(clause, LIVES);
    const ties = [...wordAt(clause, OWNER_TIE), ...wordAt(clause, TOGETHER).filter((t) => lives.some((l) => Math.abs(l - t) <= 6))];
    if (ties.some((t) => limits.some((l) => Math.abs(l - t) <= 8))) return true;
  }
  return false;
}
export type DocumentNotes = { tieLines: string[]; capNotes: string[]; tiedNotes: string[]; lifeNotes: string[]; sharedNotes: string[]; footnotes: { mark: string; text: string }[]; plainBlockers: string[]; premiumFigures: number[]; tableHeads: string[]; adminProse: string[] };
/** Words that change a figure for whoever a line names: a printed share, a cut or a rise (TE gate round 2, R2-M1: never "paid",
 * "only" or "limited", which ordinary lines about who may be insured print). */
const STRICT_CHANGE = /\b(?:half|halved|halves|doubl\w*|reduc\w*|less|lower|instead|not\s+covered|exclud\w*|subsequent|benefits?|amounts?|limits?|rates?|maximum|pays?)\b|%|\bper\s*cent\b/i;
/** A role that is no kind of life on its own: the policyholder is the payer and the payee, named on most schedules. */
const ROLE_ONLY = /\b(?:policy\s*holders?|proposers?)\b/gi;
/** Words a plain schedule's own admin lines never print (TE gate round 2: "for you and your family", "one limit applies to
 * everyone", "the policy as a whole", "regardless of the number of insured persons"). A line with any of them is not an
 * admin line. Used only as part of the closed set of structural lines (plainLine), never on its own to give a row. */
const ADMIN_SCOPE = /\b(?:amounts?|limits?|most|maximum|max|each|every|everyone|everybody|all|family|families|household|per|one|once|whole|regardless|however|many|together|share[ds]?|aggregate[ds]?|combined|total|same|half|halved|halves|reduc\w*|doubl\w*|second|subsequent|those|only|less|lower|up\s+to|apply|applies|applied|you|your|yours|we|us|our|instead|except|unless|but|rates?|pays?|payable|covered|cover|differ\w*|some|certain|var(?:y|ies|ied|ious|iable)|adjust\w*|depend(?:s|ing)?|according|different)\b|%/i;
/** Words an insured persons line prints beside a name: a relationship or role, a date of birth, a sum (TE gate round 2). */
const PERSON_LINE_WORDS = new Set(("policyholder policy holder spouse partner husband wife child son daughter insured person persons main joint life assured " +
  "relationship dependant dependent principal member mr mrs ms miss dr and date of birth dob sum name").split(" "));
/** Each printed line's money figures and its flat text, kept with the document's own pages: a long document is checked once for every part it
 * was read in, over the same pages (service.ts checkStored). Forgotten with the pages. */
const lineFigures = new WeakMap<object, Map<string, number[]>>(), lineFlat = new WeakMap<object, Map<string, string>>();
const plainFlat = (s: string) => flat(s);
/** The document's printed lapse, worked out once for the same page texts (see lineFigures). */
const lapseSeen = new WeakMap<object, { texts: string[]; lapse: ReturnType<typeof printedPolicyLapse> }>();
function lapseOf(pages: { page: number; text: string }[]): ReturnType<typeof printedPolicyLapse> {
  const seen = lapseSeen.get(pages);
  if (seen && seen.texts.length === pages.length && pages.every((p, i) => p.text === seen.texts[i])) return seen.lapse && { ...seen.lapse };
  const lapse = printedPolicyLapse(pages.map((p) => ({ page: p.page, text: p.text ?? "" })));
  lapseSeen.set(pages, { texts: pages.map((p) => p.text), lapse });
  return lapse && { ...lapse };
}
/** See CheckedReading.lifeNotes, sharedNotes, footnotes, plainBlockers and premiumFigures. */
export function lifeNotesOf(pages: { text: string }[], reading: Pick<CheckedReading, "covers" | "benefits" | "namedPeople"> & { kind?: CheckedReading["kind"]; product?: string | null; insurer?: string | null }): DocumentNotes {
  // Only a person's own schedule or certificate gives a row to each named insured person (assemble.ts perPersonRows needs
  // its own proof, plainTable a personal_proof): any other document's notes are never read, so its pages are not walked
  // (benefit-table:speed-test: a 360-page household of wordings went from about 0.5 s to 4.8 s when every line was).
  if (reading.kind != null && reading.kind !== "personal_proof") return { tieLines: [], capNotes: [], tiedNotes: [], lifeNotes: [], sharedNotes: [], footnotes: [], plainBlockers: [], premiumFigures: [], tableHeads: [], adminProse: [] };
  const asked = pages;
  const flats = lineFlat.get(asked) ?? new Map<string, string>();
  lineFlat.set(asked, flats);
  const flat = (s: string): string => {
    let is = flats.get(s);
    if (is === undefined) flats.set(s, is = plainFlat(s));
    return is;
  };
  // Invisible characters inside a word ("sha\u00ADred") are no character of it (gate round 23).
  pages = pages.map((p) => /[\u200B-\u200D\u2060\uFEFF\u00AD]/.test(p.text) ? { ...p, text: p.text.replace(INVISIBLE, "") } : p);
  // List items printed on their own lines under "The following (limits) are (not) shared [by <group>]:", each starting with
  // a list marker, are read as one line with it (gate round 25).
  pages = pages.map((p) => LIST_LEAD.test(p.text) ? { ...p, text: joinListItems(p.text) } : p);
  const own = new Set<string>();
  for (const b of reading.benefits) for (const l of (b.rowText ?? "").split("\n")) if (flat(l)) own.add(flat(l));
  // A row kept as words, whose line was not read around it (a percentage quote holding two percentages): its own table
  // line, a line of two or more cells, one of its first two the row's label, holding the row's quote.
  // Read once, not for every line of every page (speed-test).
  const wordsRows = reading.benefits.filter((b) => !b.rowText && flat(b.benefit).length >= 3).map((b) => ({ label: flat(b.benefit), quote: flat(b.source.excerpt) }));
  const tableLine = (line: string) => { if (!wordsRows.length || !line.includes("\t")) return false;
    const cells = line.split("\t").map(flat);
    if (cells.length < 2) return false;
    const whole = flat(line);
    return wordsRows.some((b) => cells.slice(0, 2).includes(b.label) && whole.includes(b.quote)); };
  const coverLines = reading.covers.map((c) => flat(c.source.excerpt)).filter((x) => x.length >= 6);
  const people = [...new Set([...reading.namedPeople, ...reading.covers.map((c) => c.person)].map(flat).filter((n) => n.length >= 3 && n.includes(" ")))];
  const sums = reading.covers.map((c) => c.sumInsured).filter((n): n is number => n != null);
  // The marks the rows print: a footnote line starting with one is that row's note, read with the row (assemble.ts).
  const referenced = new Set(reading.benefits.flatMap((b) => marksIn(b.rowText ?? b.source.excerpt)));
  const markRows = new Map<string, typeof reading.benefits>();
  for (const b of reading.benefits) for (const m of marksIn(b.rowText ?? b.source.excerpt)) markRows.set(m, [...(markRows.get(m) ?? []), b]);
  const firstNames = [...new Set([...reading.namedPeople, ...reading.covers.map((c) => c.person)].map((n) => flat(n).split(" ")[0]).filter((n) => n && n.length >= 3))];
  /** Whether a footnote a row prints the mark of is that row's own (TE gate round 3, R3-H1): an allow-list. It names no
   * section, row or benefit but its own row's, no whole table ("every", "all", "this table", "sections"), no person or life
   * (a kind of life, an age, "youngest", "first/last named", "subsequent", "only", "not available", a covered person's full
   * or first name), and any money figure in it is its row's own figure or cap ("Note (a): a compound fracture is paid at
   * double the Section 3 amount, still subject to the GBP 1,500 maximum per accident" is row 3's own). Any other note is a
   * note on the document: it blocks every plain row (plainBlockers). */
  const ownNote = (mark: string, text: string): boolean => {
    const rows = markRows.get(mark) ?? [];
    if (!rows.length) return false;
    const t = flat(text), w = ` ${t.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `;
    // Each row's own section number (section-id.ts rowSectionCode: its own line's leading number, else a bare section or
    // one carrying only the row's own label, "3 Fracture of arm, wrist or leg"); otherwise as before (a bare number only).
    const ownNumbers = new Set(rows.map((b) => rowSectionCode(b.section, b.benefit, b.rowText ?? b.source.excerpt) != null ? rowSectionNumber(b.section, b.benefit, b.rowText ?? b.source.excerpt)
      : (() => { const m = /^\s*(?:(?:section|part|item|benefit)\s+)?(\d{1,3})[.)]?\s*$/i.exec(b.section ?? ""); return m ? Number(m[1]) : null; })()));
    for (const m of t.matchAll(/\b(?:section|row|item|benefit|part)\s+(\d{1,3})\b/g)) if (!ownNumbers.has(Number(m[1]))) return false;
    if (/\b(?:sections|rows|items|parts)\b/.test(t)) return false;
    if (reading.benefits.some((b) => !rows.includes(b) && flat(b.benefit).length >= 5 && w.includes(` ${flat(b.benefit).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `))) return false;
    if (/\b(?:every|all|each|any|other|others|table|schedule|policy|whole|also|throughout|everyone|everybody|together|shared|you|your)\b/.test(t)) return false;
    if (LIFE_NOTE.test(text) || /\b(?:youngest|eldest|oldest|first|last|second|third|fourth|named|subsequent|only|not\s+available|do(?:es)?\s+not\s+apply|excluded|policy\s*holders?)\b/.test(t)) return false;
    if (people.some((n) => w.includes(` ${n.replace(/[^a-z0-9 ]+/g, " ")} `)) || firstNames.some((n) => w.includes(` ${n} `))) return false;
    return anyMoneyFigures(text).every((f) => rows.some((b) => [b.value, b.cap].some((v) => v != null && Math.abs(v - f.value) < 0.005)));
  };
  /** A footnote line and the line that continues it (one starting in lower case). */
  const noteText = (lines: string[], i: number) => /^\s*[a-z]/.test(lines[i + 1] ?? "") ? `${lines[i].trim()} ${lines[i + 1].trim()}` : lines[i].trim();
  const out: DocumentNotes = { tieLines: [], capNotes: [], tiedNotes: [], lifeNotes: [], sharedNotes: [], footnotes: [], plainBlockers: [], premiumFigures: [], tableHeads: [], adminProse: [] };
  const add = (list: string[], line: string) => { if (!list.includes(line.trim()) && list.length < 20) list.push(line.trim()); };
  const seen = lineFigures.get(asked) ?? new Map<string, number[]>();
  lineFigures.set(asked, seen);
  const money = (line: string): readonly number[] => {
    let figures = seen.get(line);
    if (!figures) seen.set(line, figures = anyMoneyFigures(line).map((f) => f.value));
    return figures;
  };
  const peopleWords = people.map((n) => ` ${n.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `);
  const named = (l: string) => { if (!people.length) return []; const t = ` ${l.replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `; return people.filter((_, i) => t.includes(peopleWords[i])); };
  const words = (t: string) => flat(t).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(Boolean);
  const strip = (t: string) => {
    let x = ` ${flat(t)} `;
    for (const n of [reading.product, reading.insurer]) if (n && flat(n).length >= 4) x = x.split(flat(n)).join(" ");
    // A currency's name is no pronoun: "US dollars" names the currency, never "us" the insurer (ADMIN_SCOPE).
    x = x.replace(/\b(?:u\.?\s?s\.?|united\s+states)\s+dollars?\b/g, " dollars ");
    // "(all amounts in GBP)": what currency the table is printed in.
    return x.replace(/\(?\s*(?:all\s+)?(?:amounts?|figures?)\s+(?:are\s+)?(?:shown\s+|stated\s+)?in\s+[a-z ]{3,20}\)?/g, " ")
      // A heading over the table: "TABLE OF BENEFITS", "Schedule of benefits", "Benefit schedule".
      .replace(/\b(?:(?:table|schedule|summary)\s+of\s+benefits?|benefits?\s+(?:table|schedule|summary))\b/g, " ");
  };
  // An admin line: no money figure, no share, no person, no kind of life or age (the policyholder aside), none of the
  // words that would tie it to the amounts (ADMIN_SCOPE).
  // The money test last: it is the costly one (speed-test), and the others settle most lines.
  const admin = (line: string) => !ADMIN_SCOPE.test(strip(line)) && !LIFE_NOTE.test(line.replace(ROLE_ONLY, " ")) && !named(flat(line)).length && !money(line).length;
  /** The premium line test alone (the premium branch of structural), for a document whose blockers list is already full. */
  const premiumLine = (line: string, l: string) => {
    if (/\b(?:premiums?|contributions?|instal?l?ments?|direct\s+debit)\b/i.test(line) && !named(l).length && !LIFE_NOTE.test(line.replace(ROLE_ONLY, " "))) out.premiumFigures.push(...money(line));
  };
  /** One of the closed set of lines a plain family schedule prints outside its benefit rows (assemble.ts plainTable). */
  // The lines passed as admin by a word list: no word tied to the amounts (admin()), or a line naming an insured person. Kept, so a rule
  // that must read every line can hold each to a closed set of shapes (assemble.ts planColumnHolders).
  const noteProse = (line: string) => { if (out.adminProse.length < 40) out.adminProse.push(line.trim()); else if (out.adminProse.at(-1) !== "\u0000") out.adminProse.push("\u0000"); };
  const structural = (line: string, l: string, prevStructural: "admin" | "footnote" | null, full: string): "admin" | "footnote" | "other" | null => {
    if (/^\s*(?:page\s+)?\d{1,3}(?:\s*(?:of|\/)\s*\d{1,3})?\s*$/i.test(line)) return "admin";
    // Column headings: two or more cells, no figure, no kind of life, and only words that say what a column is.
    const cells = line.split("\t").map((c) => c.trim()).filter(Boolean);
    if (cells.length >= 2 && !/\d/.test(line) && !LIFE_NOTE.test(line.replace(ROLE_ONLY, " ")) && !named(l).length
      && !ADMIN_SCOPE.test(l.replace(/\b(?:amounts?|limits?|maximum|max|benefits?|payable|sum|insured|cover)\b/g, " "))) return "admin";
    // The premium the household pays (its figures are never a benefit's: assemble.ts).
    if (/\b(?:premiums?|contributions?|instal?l?ments?|direct\s+debit)\b/i.test(line) && !named(l).length && !LIFE_NOTE.test(line.replace(ROLE_ONLY, " "))) {
      out.premiumFigures.push(...money(line)); return "admin";
    }
    // An insured persons line: names, a relationship or role, a date of birth, the person's own sum.
    const names = named(l);
    if (names.length) {
      let rest = ` ${l} `;
      for (const n of names) rest = rest.split(n).join(" ");
      rest = rest.replace(/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/g, " ");
      const figs = anyMoneyFigures(rest);
      if (figs.some((f) => !sums.some((v) => Math.abs(v - f.value) < 0.005))) return null;
      for (const f of [...figs].reverse()) rest = rest.slice(0, f.index) + " " + rest.slice(f.index + f.length);
      if (!(words(rest).every((w) => PERSON_LINE_WORDS.has(w)) && !/\d/.test(rest))) return null;
      noteProse(line); return "admin";
    }
    // A footnote a row prints the mark of: read with that row, and its continuation.
    const mark = noteMarkOf(line);
    if (mark && referenced.has(mark)) return ownNote(mark, full) ? "footnote" : null;
    if (prevStructural === "footnote" && /^\s*[a-z]/.test(line)) return "footnote";
    if (admin(line)) { noteProse(line); return "admin"; }
    // A few admin lines with words admin() refuses (TE gate round 3, LOW): a line saying every limit is each person's,
    // "Exclusions apply.", and a short field of the plan's kind ("Plan type: Family", "Cover level: Couple").
    if (/^\s*(?:all\s+|the\s+)?(?:limits|amounts|benefits|figures)(?:\s+shown)?\s+(?:are|apply)\s+(?:per|for\s+each|to\s+each)\s+insured\s+person\.?\s*$/i.test(line)) return "admin";
    if (/^\s*(?:exclusions|terms(?:\s+and\s+conditions)?|conditions|limits\s+and\s+exclusions)\s+apply\.?\s*$/i.test(line)) return "admin";
    const field = /^\s*((?:plan|cover|coverage|policy)\s+(?:type|level|basis|category))\s*:\s*([A-Za-z][A-Za-z ]{0,20}?)\s*$/i.exec(line);
    if (field && !named(l).length && !LIFE_NOTE.test(field[2]) && field[2].split(/\s+/).every((x) => /^(?:family|couple|individual|single|joint|standard|annual|plan|cover)$/i.test(x))) return "admin";
    // The rest of a wrapped admin line ("of this policy: Pounds sterling (GBP)", "2025)").
    if (prevStructural === "admin" && /^\s*[a-z(\d]/.test(line) && admin(line)) { noteProse(line); return "admin"; }
    return null;
  };
  // Every page's lines in one run too, so a note sentence is read across a page break (gate round 8, R8-H1).
  const pageLines = pages.map((p) => p.text.split(/\r?\n/));
  const all = pageLines.flat();
  // For each line, the next printed line at or after it: blank lines and page numbers ("Page 3 of 5", "3/5", "3") are
  // skipped, however many (gate round 9, R9-H1 and D2). Built once, from the end.
  const PAGE_NUMBER = /^\s*(?:page\s+)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?\s*$/i;
  const nextPrinted = new Array<number>(all.length + 1).fill(all.length);
  for (let k = all.length - 1; k >= 0; k--) nextPrinted[k] = flat(all[k]) && !PAGE_NUMBER.test(all[k]) ? k : nextPrinted[k + 1];
  let pageStart = 0, carriedTo = 0;
  for (const lines of pageLines) {
    const off = pageStart;
    pageStart += lines.length;
    let prev: "admin" | "footnote" | null = null;
    lines.forEach((line, i) => {
      const l = flat(line);
      if (!l) return;
      const mark = noteMarkOf(line);
      if (mark) {
        // The note and the line that continues it (one starting in lower case).
        out.footnotes.push({ mark, text: noteText(lines, i) });
      }
      const isCover = coverLines.some((c) => l.includes(c) || (l.length >= 6 && c.includes(l)));
      if (isCover) { prev = "admin"; return; }
      const rowLine = own.has(l) || tableLine(line);
      // A shared or aggregate limit, on a row's own line or any other: every figure may be shared by all the lives.
      if (SHARED_LIMIT.test(line)) add(out.sharedNotes, line);
      // The note's whole sentence: this line and the lines that carry it on (starting in lower case), up to its full stop;
      // the family-cap shape and the tie are judged on the same sentence the row's condition shows (gate round 7, R7-H1).
      // TIE_HINT first, so a page of ordinary lines costs one test each.
      // A line already read as the rest of the sentence above it is not read again on its own.
      // Lines are counted across pages (g), so the sentence runs on over a page break and blank lines at a page's foot.
      const g = off + i;
      const nextText = (from: number) => { const k = nextPrinted[Math.min(from, all.length)]; return k < all.length ? { k, line: all[k] } : null; };
      if (!rowLine && g >= carriedTo && (TIE_HINT.test(line) || /^\s*[a-z]/.test(nextText(g + 1)?.line ?? ""))) {
        const parts = [line.trim()];
        let j = g + 1;
        for (let n = nextText(j); n && parts.length < 8 && !/[.!?]\s*$/.test(parts.at(-1)!) && /^\s*[a-z]/.test(n.line) && !own.has(flat(n.line)); n = nextText(j)) { parts.push(n.line.trim()); j = n.k + 1; }
        carriedTo = j;
        const sentence = parts.join(" ");
        if (TIE_HINT.test(sentence)) {
          // Left open: a line follows that is no row's, and either the sentence has no full stop (another line, or another
          // page, may carry it on) or that line starts in lower case ("…twice the limit shown." / "or S$5,000, whichever is
          // less."; gate round 8, C5).
          const after = nextText(j);
          const open = !!after && !own.has(flat(after.line)) && !tableLine(after.line) && (!/[.!?]\s*$/.test(sentence) || /^\s*[a-z]/.test(after.line));
          // Each sentence of the line on its own (gate round 15), only the last left open; but a sentence that refers back
          // ("This limit is for all of you."; "Everything else is too."; "So are the rest.") is judged with the one before
          // it, and a family-cap sentence followed by anything but neutral admin words ("Or S$5,000, whichever is less.";
          // "This does not apply to medical expenses.") is no known shape: the whole is judged as one (gate round 16).
          const subs = noteSentences(sentence);
          subs.forEach((one, k) => {
            const keep = capsAsMultiple(one, k === subs.length - 1 && open);
            if (keep) add(out.capNotes, one);
            else if (tiesInClauses(one)) add(out.tiedNotes, one);
            // A sentence that ties something to the lives together, printed for one benefit ("Personal liability is shared by
            // the family."): that row is no one's own (assemble.ts, by the row's label).
            // Never a kept family cap, nor a cap per event or conveyance or a dispute with us, nor travelling together or each
            // person's own limit (each person's own limit stands; gate round 11).
            if (!keep && !NOT_A_TIE_CLAUSE.test(one) && sharesWithLives(one)) add(out.tieLines, one);
          });
        }
      }
      // A note printed on a row's own line about every row ("All benefits for children are half the amounts shown").
      if (rowLine) {
        prev = null;
        if (LIFE_NOTE.test(line) && WHOLE_TABLE.test(line)) add(out.lifeNotes, line);
        // A footnote another row prints the mark of, read as a row of its own: still a note, held to the same test.
        if (mark && (markRows.get(mark) ?? []).some((b) => flat((b.rowText ?? "").split("\n")[0]) !== l)) {
          if (ownNote(mark, noteText(lines, i))) prev = "footnote"; else add(out.plainBlockers, line);
        }
        return;
      }
      // Once the blockers list is full (add keeps 20), a line's kind can add nothing to it: only a premium line's figures
      // are still read (speed-test: a long personal document no longer runs every line through the structural tests).
      if (out.plainBlockers.length >= 20) premiumLine(line, l);
      else {
        const kind = structural(line, l, prev, mark ? noteText(lines, i) : line);
        prev = kind === "admin" || kind === "footnote" ? kind : null;
        if (!kind) add(out.plainBlockers, line);
      }
      // A line naming an insured person is a note when it prints an amount, a share or a change to one ("Grace Okafor:
      // hospital cash GBP 25 a day", "Benefits for Grace Okafor are halved"); one that only says who they are ("Spouse:
      // Daniel Okafor") is not. A line naming a kind of life or an age group (the policyholder alone is no kind of life) is
      // a note when it prints a money figure or a share, says something about an amount, or is a short heading over rows
      // ("Children (under 18)", "Second insured person"); a definition or a rule about who may be insured ("Partner means
      // your spouse ...", "Children are covered free of charge up to age 18", "Cover for persons over 70 is limited to trips
      // of 31 days") is not (TE gate H4, R2-H1, R2-M1). A line that gives some lives another figure without naming them
      // ("Those still in full-time education receive half") is a note too, unless it is the footnote of a row that prints
      // its mark (read with that row).
      // The line's figures only when it names a person or a kind of life (the costly money test; speed-test).
      const figures = () => money(line).filter((v) => !sums.some((x) => Math.abs(x - v) < 0.005));
      const heading = l.split(" ").length <= 5 && !/[.:;]\s*$/.test(line.trim());
      const life = LIFE_NOTE.test(line.replace(ROLE_ONLY, " "));
      const isNote = named(l).length ? figures().length > 0 || STRICT_CHANGE.test(line) || FIGURE_CHANGE.test(line)
        : life ? figures().length > 0 || STRICT_CHANGE.test(line) || FIGURE_CHANGE.test(line) || heading
          : FIGURE_CHANGE.test(line) && !(mark && referenced.has(mark) && ownNote(mark, noteText(lines, i)));
      // A line giving some lives the same limits as everyone ("Insured persons aged 70 and above have the same limit for
      // medical expenses") gives them no other figure (gate round 14), unless it also prints a figure or another change.
      const sameAsAll = life && SAME_FIGURE.test(line) && !OTHER_THAN_SAME.test(line) && !figures().length;
      if (isNote && !sameAsAll) add(out.lifeNotes, line);
    });
  }
  // The lines printed over and inside the table, on each page that prints a benefit row: from the line after the page's
  // last cover line above its first row (or the page's top) down to its last row, rows and cover lines aside (each-person
  // gate round 2, EP-H2: a title or column heading such as "BENEFITS FOR THE POLICYHOLDER" or "Amount payable for her").
  for (const lines of pageLines) {
    const isRow = (line: string) => { const l = flat(line); return !!l && (own.has(l) || tableLine(line)); };
    const isCover = (line: string) => { const l = flat(line); return !!l && coverLines.some((c) => l.includes(c) || (l.length >= 6 && c.includes(l))); };
    const first = lines.findIndex(isRow);
    if (first < 0) continue;
    let last = first;
    lines.forEach((line, i) => { if (isRow(line)) last = i; });
    let start = 0;
    for (let i = first - 1; i >= 0; i--) if (isCover(lines[i])) { start = i + 1; break; }
    for (let i = start; i <= last; i++) {
      const line = lines[i];
      if (!flat(line) || isRow(line) || isCover(line) || PAGE_NUMBER.test(line)) continue;
      // Past the cap, a line no word list allows: the document's table heads are not all read, so they are not all plain.
      if (out.tableHeads.length >= 40) { out.tableHeads.push("\u0000"); break; }
      out.tableHeads.push(line.trim());
    }
  }
  return out;
}
/** The same limits, cover or benefits as everyone; and the words that would still change a figure next to them. */
const SAME_FIGURE = /\b(?:the\s+)?same\s+(?:\w+\s+)?(?:limits?|cover|benefits?|amounts?|sums?(?:\s+insured)?)\b/i;
const OTHER_THAN_SAME = /\b(?:half|halved|double[ds]?|reduc\w*|less|lower|higher|only|except|but|not|instead|up\s+to|maximum)\b|%|per\s*cent/i;
/** A sentence that refers back to the one before it, or carries its point on: judged with it (gate round 16). */
const REFERS_BACK = /^\s*(?:this|these|that|those|it|they|everything|the\s+(?:rest|remainder|others?|same)|all\s+(?:the\s+)?others?|all\s+other|each\s+other|every\s+other|same|ditto|so|likewise|similarly|also|as\s+(?:is|are|do|does)|or|and|but|except|unless|other\s+than|apart\s+from)\b|\b(?:too|as\s+well|also|likewise|ditto)\b|:\s*(?:the\s+)?same\b/i;
/** A sentence saying the rest are each person's: the per-person part, judged on its own (gate round 18). */
const REST_PER_PERSON = /^\s*(?:the\s+(?:rest|remainder|others?)|all\s+(?:the\s+)?others?|(?:all\s+)?other\s+(?:limits|benefits|sections))\s+(?:apply|are|is)\s+(?:paid\s+)?(?:per|for\s+each|to\s+each)\s+(?:insured\s+)?(?:person|traveller|traveler)\b/i;
/** Neutral admin sentences that may follow a family-cap sentence on its line without changing it. */
const NEUTRAL_ADMIN = /^\s*(?:terms\s+and\s+conditions\s+apply|exclusions\s+apply|claims\s+must\s+be\s+(?:made|submitted|notified)\s+within\s+\d+\s+days|(?:or\s+)?call\s+us|(?:or\s+)?call\s+(?:us\s+)?(?:on\s+)?\+?\d[\d\s-]{5,}\d(?:\s+for\s+help)?|(?:(?:also|or)\s+)?see\s+(?:page|section|the\s+(?:policy\s+)?wording)\b[^.]*|please\s+read\b[^.]*|page\s+\d+(?:\s+of\s+\d+)?|(?:all\s+)?(?:limits|amounts|figures)\s+(?:are\s+)?(?:shown\s+)?in\s+(?:singapore\s+)?dollars|(?:the\s+)?(?:policy|certificate)\s+(?:wording|schedule)\s+applies)\s*\.?\s*$/i;
/** The sentences of a note line: split at a full stop before a capital, each sentence that refers back joined to the one
 * before it; a family-cap sentence with anything but neutral admin sentences beside it leaves the line whole. */
function noteSentences(text: string): string[] {
  const out: string[] = [];
  for (const one of text.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
    if (out.length && REFERS_BACK.test(one) && !NEUTRAL_ADMIN.test(one) && !REST_PER_PERSON.test(one)) out[out.length - 1] = `${out[out.length - 1]} ${one}`;
    else out.push(one);
  }
  if (out.length > 1 && out.some((x) => capsAsMultiple(x)) && out.some((x) => !capsAsMultiple(x) && !NEUTRAL_ADMIN.test(x))) return [text];
  return out;
}
/** Words that say a figure is capped: a percentage row with them pays at most a printed limit. */
export const CAP_WORDS = /\bup\s+to\b|\bmax(?:imum)?\b|\bwhichever\s+is\s+(?:the\s+)?(?:lower|lesser|less|smaller)\b|\bnot\s+(?:to\s+)?exceed|\blimited\s+to\b|\bcapped\b|\bsubject\s+to\s+(?:a\s+)?(?:maximum|limit)\b/i;
/** A line whose numbers are plainly no limit of the row above it: a page number, or a length of time ("fewer than 10 days between
 * each one", "Waiting period 90 days"). A closed list: "Child: 25,000", "500 per day", "10 times monthly salary" and "over 70
 * years: half" below a row are lower limits of it (Critic on #1593). */
const NO_LIMIT_BELOW = (l: string) => !/\d/.test(l) || /^\s*(?:page\s*:?\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?\s*$/i.test(l)
  || (!/\d/.test(l.replace(/(?<![\d.,])\d{1,3}\s+(?:calendar\s+|consecutive\s+|working\s+)?(?:hours?|days?|weeks?|months?|years?)\b(?!['\u2019])/gi, ""))
    && !/^[\s.,;(]|\b(?:per|salar(?:y|ies)|wages?|earnings|income|pay|aged?|over|above|below|under|child(?:ren)?|half|double)\b/i.test(l));
/** "Whichever is lower" beside a number that is neither the row's share nor its cap: a second limit. A row that ends with
 * its own "15% of Sum Insured or up to S$50,000, whichever is lesser" has named both, so a page number or a length of time
 * in the lines below is no limit of it (live check, 26 Dec: "Page 12 of 36" left the printed S$50,000 out of a 15% share). */
function whicheverOfMore(row: string, near: string, cap: number | null, value: number | null): boolean {
  if (!/\bwhichever\b/i.test(`${row}\n${near}`)) return false;
  const settled = cap != null && printsNumber(row, cap) && /\bwhichever\s+is\s+(?:the\s+)?(?:lower|lesser|less|smaller)(?:\s+amount)?\s*[.;)]*\s*$/i.test(row)
    && !near.split("\n").some((l) => CONNECTIVE.test(l) || NEAR_CAP.test(l) || !NO_LIMIT_BELOW(l));
  // "If you die within 90 days of a storm, we pay 15% of the Sum Insured or S$50,000, whichever is lesser.": the length of time
  // before the share says when it is paid, and "whichever" is said of the share and the cap that end the row.
  const cells = row.replace(ITEM_MARKER, ""), share = settled ? new RegExp(String.raw`\b${value}\s*%[^%\d]*\bor\b[^%\d]*\d[\d,]*(?:\.\d+)?\s*,?\s*whichever\b[^\n]*$`, "i").exec(cells) : null;
  const said = share ? cells.slice(0, share.index).replace(/\b(?:within|after|for|at\s+least|more\s+than)\s+(?:the\s+first\s+)?\d{1,3}\s+(?:calendar\s+|consecutive\s+)?(?:hours?|days?|weeks?|months?)\b/gi, "") + cells.slice(share.index) : cells;
  return [...`${said}${settled ? "" : `\n${near}`}`.matchAll(/\d[\d,]*(?:\.\d+)?/g)].some((m) => ![cap, value].includes(Number(m[0].replace(/,/g, ""))));
}
/** A list lead line and the marked item lines after it (gate round 25). */
const LIST_LEAD = /^[ \t]*(?:the\s+following\s+(?:limits\s+|benefits\s+)?(?:is|are)\s+(?:not\s+)?(?:shared|pooled|joint|per\s+(?:insured\s+)?person)\b|(?:shared|pooled|joint)\s+(?:by|between|among(?:st)?|for|with)\b)[^:\n]*:[ \t]*$/im;
const LIST_ITEM = /^[ \t]*(?:\(\s*(?:[a-z]|i{1,3}|iv|vi{0,3}|ix|x|\d{1,2})\s*\)|(?:[a-z]|i{1,3}|iv|vi{0,3}|ix|x|\d{1,2})[).]|[\u2022\-\u2013])\s+\S/i;
const joinListItems = (text: string) => {
  const lines = text.split("\n"), out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    if (new RegExp(LIST_LEAD.source, "i").test(l)) while (i + 1 < lines.length && LIST_ITEM.test(lines[i + 1])) l = `${l} ${lines[++i].trim()}`;
    out.push(l);
  }
  return out.join("\n");
};
const flat = (s: string) => s.replace(INVISIBLE, "").toLowerCase().replace(/\s+/g, " ").trim();
/** Characters a page may hold inside a word that print nothing (zero-width space, soft hyphen; gate round 23). */
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
/** The row's words without "limited to" whose object is the row's own percentage: "For an insured child under 18, limited
 * to 25% of the Sum Insured" names the share itself, not a money limit on it, so it never marks the row as capped
 * (TE-ACC-20261113: it left the child's accidental death with "a maximum applies, but it was not captured"). Only "limited
 * to": "up to 50%" or "a maximum of 50% according to the Scale of Fractures" says the share varies up to that, so the row
 * still counts as capped and no fixed amount is worked out (Critic #449 F3). Only the row's own percentage: "100% ...,
 * limited to 25% for a child" or a cap word before any other figure still marks it. Used only on a document printed for
 * one life (checkReading): on a family schedule, whose life the share is for is not settled (Critic #449 rounds 1-4). */
export function withoutOwnShareCap(text: string, percent: number | null): string {
  if (percent == null || !(percent > 0)) return text;
  const own = String(percent).replace(".", "\\.");
  // Only of the sum insured itself, with nothing naming another life's sum after it ("of the Sum Insured of the Principal
  // Insured", "applicable to the Insured Parent": Critic #449 round 4).
  return text.replace(new RegExp(String.raw`\blimited\s+to\s+(?<![\d.])${own}(?:\.0+)?\s*(?:%|per\s?cent)\s+of\s+(?:the\s+|your\s+)?sum\s+(?:insured|assured)(?!\s*(?:of|for|applicable|payable|under|in\s+respect|as\s+per|according)\b)(?=\s*(?:$|[.;,)\n]))`, "gi"), " ");
}
/** Whether a printed line is a row's own: one of its tab cells is the row's benefit name, whole, after at most a section
 * number ("1\tAccidental death\t...", "1. Accidental death\t..."); a line with no tab cells starts so and goes on with its
 * figure ("1 Accidental death 100% of ..."). A label carrying a footnote mark ("Accidental death*", "Accidental death
 * (a)") is not the row's own name: its note may limit a child's benefit (gate R4-H2), so it gets no child share.
 * Compared without case, spacing or end punctuation. And it is the row's only such line (gate R3-H2): a section or item
 * number the line starts with is the row's own section, and no other line of the page with a figure carries the same
 * label. */
export function ownLabelLine(line: string, benefit: string, section: string | null = null, page = ""): boolean {
  const n = (t: string) => t.toLowerCase().replace(/\s+/g, " ").replace(/^(?:section\s+)?\d{1,3}[.)]?\s+/, "")
    .replace(/[\s:.;,-]+$/, "").trim();
  const name = n(benefit);
  if (!name) return false;
  const labelled = (l: string) => {
    const cells = l.split("\t");
    if (cells.length >= 2) return cells.some((c) => n(c) === name);
    const flatLine = n(l);
    return flatLine.startsWith(`${name} `) && /^\s*\d/.test(flatLine.slice(name.length));
  };
  if (!labelled(line)) return false;
  const lead = /^\s*(?:section\s+)?(\d{1,3})[.)]?(?:\t|\s)/i.exec(line)?.[1];
  // The row's own section number: a bare section or one carrying only the row's own label ("1", "Section 1", "1 Accidental
  // death"; section-id.ts rowSectionCode, with no line: the line here is the one being tested); otherwise as before.
  const code = rowSectionCode(section, benefit);
  const own = code != null ? (/^\d{1,3}$/.test(code) ? code : undefined) : /^\s*(?:section\s+)?(\d{1,3})[.)]?\s*$/i.exec(section ?? "")?.[1];
  if (lead != null && lead !== own) return false;
  return page.split("\n").filter((l) => /\d/.test(l) && labelled(l)).length <= 1;
}
/** A child's share the reader put in a row of its own (TE-ACC-20261114-R3: the cell "100% of the Sum Insured. For an
 * insured child under 18, limited to 25% of the Sum Insured." read as that row plus a second "Accidental death" row with
 * column "Insured child under 18" and 25%). Folded into its parent, so the parent's child share decides each person's
 * amount (assemble.ts baseFigure) and no column is left to block the document's plain table (assemble.ts plainTable).
 * Folded only when all hold: the column names only a child class (child-limit.ts childColumn); exactly one row has the
 * same benefit name and section, no column, and the same page; that parent's own cell was read with a child share
 * (childLimit) for the same age; the column row pays that same percentage of the sum insured with no cap; and its quote
 * is part of the parent's printed child sentence. A column row that disagrees with the parent's printed sentence also
 * takes the child share off the parent, which then has no amount (the reading is in doubt). Anything else is kept as
 * read. Applied again after a stored reading's parts are merged (service.ts checkStored). */
export function foldChildColumns(benefits: CheckedBenefit[], dropped: Dropped[]): CheckedBenefit[] {
  const key = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // Every child column row's parent first, then each parent's verdict on all of its rows together (order-independent).
  const parentOf = new Map<CheckedBenefit, CheckedBenefit>();
  for (const x of benefits) {
    const col = key(x.column) ? childColumn(x.column) : undefined;
    const parents = col ? benefits.filter((p) => p !== x && !key(p.column) && key(p.benefit) === key(x.benefit) && key(p.section) === key(x.section) && p.source.page === x.source.page) : [];
    if (col && parents.length === 1 && parents[0].childLimit) parentOf.set(x, parents[0]);
  }
  const agrees = (x: CheckedBenefit, p: CheckedBenefit) => {
    const limit = p.childLimit!, col = childColumn(x.column)!;
    const words = flat(limit.words), quote = flat(x.source.excerpt);
    return col.belowAge === limit.belowAge && x.pays === "percent" && x.value != null && Math.abs(x.value - limit.percent) < 1e-9
      && x.percentOf === "sum_insured" && x.cap == null && quote.length >= 10 && words.includes(quote);
  };
  const conflict = new Set([...parentOf].filter(([x, p]) => !agrees(x, p)).map(([, p]) => p));
  const out: CheckedBenefit[] = [];
  for (const b of benefits) {
    const p = parentOf.get(b);
    if (p && !conflict.has(p)) { dropped.push({ what: `benefit "${b.benefit}" [${b.column}]`, why: "the child's share printed in its parent row's own cell; folded into that row" }); continue; }
    if (conflict.has(b)) {
      // Its child share was read two ways: a copy with no child share and no amount (the parent object is never changed).
      const rest: CheckedBenefit = { ...b };
      delete rest.childLimit;
      dropped.push({ what: `benefit "${b.benefit}"`, why: "its child's share was read two ways (its own cell and a row under a child column); no amount is worked out for it" });
      out.push({ ...rest, childLimitConflict: true });
      continue;
    }
    out.push(b);
  }
  return out;
}
/** The money figures of a row, in any currency (S$, RM, £, € or a code such as MYR or GBP, and a bare "$"), with where
 * each starts in flat(row). A row in ringgit or pounds is read as one in Singapore dollars is: its cap, and a second
 * limit beside it, count the same way (parity test, 25 Oct: "up to RM 200,000 or RM 100,000 after age 65" kept the
 * RM 200,000 cap that the same row in S$ refuses). */
/** NFKC without footnote marks: a superscript after a figure ("S$400,000¹") is never part of it (TE round 3). */
const plainText = (s: string) => s.replace(/[\u00B9\u00B2\u00B3\u2070-\u2079]/g, "").normalize("NFKC");
function moneyIn(row: string): { value: number; index: number; length: number }[] {
  return anyMoneyFigures(plainText(row).replace(/\s+/g, " ").trim());
}
/** The one money figure a percentage row's own words cap it at: printed right after a cap word, and the only money figure in
 * the row. Null otherwise. */
function capInRow(row: string): number | null {
  const text = flat(plainText(row)), found = moneyIn(row);
  const values = new Set(found.map((m) => m.value));
  if (values.size !== 1 || !found.length) return null;
  // A cap for some insured persons only ("Child: limited to S$50,000", "maximum S$200,000 above age 70") is not the row's
  // (Critic R169-1).
  if (/\b(?:child(?:ren)?|juveniles?|minors?|adults?|age[ds]?|years?\s+old|spouses?|dependants?|elderly|above|below|over|under)\b/.test(text)) return null;
  const before = text.slice(Math.max(0, found[0].index - 70), found[0].index);
  const after = text.slice(found[0].index + found[0].length, found[0].index + found[0].length + 30);
  // An excess ("subject to an excess not exceeding S$100") is not a cap, and a cap for each day or item ("up to S$200 per
  // day") is not the row's whole amount (TE pr113 A2, A11).
  if (/\b(?:excess|deductible|co-?pay\w*|co-?insurance)\b/.test(before)) return null;
  if (/^\s*(?:(?:per|a|an|each|every|for\s+(?:each|every)|\/)\s*(?:day|week|month|year|night|hour|visit|session|item|article|tooth|treatment)\b|daily\b)/.test(after)) return null;
  // "15% of the Sum Insured or S$50,000, whichever is lesser": the row's own share, or this figure where it is less.
  // Only the share's own base stands between them ("or your loan or S$50,000" compares a third thing), and never what the household
  // pays ("You pay 15% of the Sum Insured or …").
  if (/%\s*\)?\s*of\s+(?:the\s+|your\s+)?(?:basic\s+)?(?:sum\s+(?:insured|assured)|cover(?:age)?\s+amount)\s*,?\s*or\s+$/.test(before) && !/\byou(?:\s+(?:must|will|have\s+to))?\s+(?:pay|bear)\b/.test(before) && /^\s*,?\s*whichever\s+is\s+(?:the\s+)?(?:lower|lesser|less|smaller)\b/.test(after)) return [...values][0];
  return /(?:\bup\s+to|\bmax(?:imum)?(?:\s+amount)?(?:\s+of)?|\bcapped\s+at|\bnot\s+(?:to\s+)?exceed(?:ing)?|\blimited\s+to)\b[^%\d]{0,60}$/.test(before) ? [...values][0] : null;
}
const otherMoneyThan = (row: string, cap: number) => moneyIn(row).some((m) => m.value !== cap);
// Signs that a line is another row: an item marker ("(b)", "ii.", "3)"), its own percentage, an upper-case label with a
// figure, or tab-separated cells (Critic R96-1, R98-1, R99).
const ITEM_MARKER = /^[ \t]*\(?(?:[a-z]{1,3}|[ivx]{1,5}|\d{1,3})[.)]\s/i;
// A following line goes on with the row only when it starts with a connective or a cap word, optionally after "(":
// "or up to S$50,000, whichever is lesser", "(max. S$5,000)", "subject to a maximum of ...". Nothing else joins (TE L12-L14).
const CONNECTIVE = /^[ \t,;:(]*(?:or|and|up\s+to|subject|whichever|max(?:imum)?|min(?:imum)?|limit(?:ed)?|not\s+(?:to\s+)?exceed(?:ing)?|capped)\b/i;
const TAB_CELLS = /\S\t+\S/;
const PERCENT = /\d\s*%/;
/** A cell with a percentage or a money figure in any currency. */
const FIGURE_IN_CELL = new RegExp(String.raw`\d\s*%|${ANY_MONEY_FIGURE}`, "u");
const LABEL_FIGURE = new RegExp(String.raw`^[ \t,;:]*[A-Za-z][A-Za-z'&/ -]*?\s(?:${ANY_MONEY_FIGURE})`, "u");
/** How many lines below the row are looked at for a cap that was not joined to it. */
const LINES_BELOW = 3;
/** The row as printed, and the text near it whose cap words withhold the row's amount unless a cap is tied to the row.
 * text: the quoted words (by their place on the page); then, from the rest of their line, the part up to the next tab
 * cell or the next label with a percentage, when it starts with a connective or cap word; then up to three following
 * lines that start with a connective or cap word and have no tab cells or percentage of their own.
 * near: the whole rest of the row's own line, never filtered (TE L22), every line below that starts with a connective
 * or cap word, and any other of the next three lines that does not plainly start another row, up to the first that
 * does. Cap words (NEAR_CAP) in it mark the row capped, so it shows no amount rather than a neighbour's cap or an
 * uncapped figure. otherPercent: a second percentage limit printed with the row's own cap. */
function rowSegment(pageText: string, start: number, end: number): { text: string; near: string; otherPercent: boolean } {
  const lineEnd = (i: number) => { const e = pageText.indexOf("\n", i); return e < 0 ? pageText.length : e; };
  let seg = pageText.slice(start, end);
  const near: string[] = [];
  // Another percentage on the row's own line or on a connective line below ("… up to S$50,000 or 10% of annual salary,
  // whichever is lower") is a second limit: the row withholds its amount even with its cap read (Critic R101-2).
  let otherPercent = false;
  const tail = pageText.slice(end, lineEnd(end));
  if (tail.trim()) {
    // A tab cell holding its own label and then a cell with its own percentage is the next row ("Hip\t75%\tWrist\t20% up
    // to S$5,000"): its limit is that row's, not near this one (follow-up to TE L22 control). A label with a cap word
    // ("Payable up to\t50% of S$100,000") or starting with a connective ("Or\t10% …") may be this row's limit, so it
    // stays near (Critic R105, TE layout 32).
    const nextRowCells = tail.match(/^\t+([A-Z][^\t%\d]*)\t+[^\t]*\d\s*%/);
    if (!nextRowCells || CONNECTIVE.test(nextRowCells[1]) || NEAR_CAP.test(nextRowCells[1])) near.push(tail);
    // In a two-column extraction the rest of the line may hold the next row (TE L19-L23): only the part before the next
    // tab cell or the next label with a percentage can be this row's.
    const cell = tail.split("\t").find((c) => c.trim()) ?? "";
    // The next row starts with an upper-case label; "or 10% of annual salary" is this row's second limit (Critic R101-2).
    // A label never starts with a connective: "Or 10% of annual salary" is still this row's (Critic R102-2).
    const next = [...cell.matchAll(/\s+([A-Z][^%\d]*\d+(?:\.\d+)?\s*%)/g)].find((m) => !CONNECTIVE.test(m[1]))?.index ?? -1;
    const own = next < 0 ? cell : cell.slice(0, next);
    otherPercent = PERCENT.test(own);
    if (CONNECTIVE.test(own) && !PERCENT.test(own)) seg += own;
  }
  let pos = lineEnd(end);
  let joining = true;
  for (let k = 0, below = 0; pos < pageText.length && below < LINES_BELOW && k < 3 + LINES_BELOW; k++) {
    const line = pageText.slice(pos + 1, lineEnd(pos + 1));
    pos = lineEnd(pos + 1);
    if (!line.trim()) { joining = false; continue; }
    // A line with its own percentage is never joined, even after "Maximum" ("Maximum Disablement 20% up to S$5,000").
    if (joining && k < 3 && CONNECTIVE.test(line) && !TAB_CELLS.test(line) && !PERCENT.test(line)) { seg += " " + line; continue; }
    joining = false;
    below++;
    if (CONNECTIVE.test(line) && PERCENT.test(line)) otherPercent = true;
    if (CONNECTIVE.test(line) || !otherRow(line)) near.push(line);
    // Lines after the next row belong to it ("Knee 10%\nElbow 10%\nAmbulance up to S$500"): stop there (TE control).
    else break;
  }
  return { text: seg, near: near.join("\n"), otherPercent };
}
// A line below that plainly starts another row has its own limit, not this row's: an item marker or its own percentage
// ("Wrist 20% up to S$5,000"), tab cells with a figure ("•\tAmbulance Cost*\tUp to S$500"), or an upper-case label with
// a figure. A lower-case line ("which is payable up to S$50,000") may be this row's limit (Critic R99-1, TE L12-L14).
const otherRow = (l: string) => (TAB_CELLS.test(l) && FIGURE_IN_CELL.test(l))
  || ITEM_MARKER.test(l) || PERCENT.test(l) || (/^[ \t]*[A-Z]/.test(l) && LABEL_FIGURE.test(l) && !NEAR_CAP.test(l));
/** Cap words near a row, including a bare "limit" ("Per accident limit S$50,000", Critic R100). An upper-case line with
 * a figure and these words may go on with the row's own cap ("Payable up to S$50,000 per accident"). */
const NEAR_CAP = new RegExp(`${CAP_WORDS.source}|\\blimit\\b`, "i");

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** See CheckedReading.tierLines: a short field label ending in a plan or cover word, then its value, which names a tier. */
const TIER_FIELD = /^\s*([^:\t\n]{0,40}?\b(?:type|option|category|plan|cover(?:age)?|basis|insured|class)\b)\s*(?::|\t)\s*([^\n]+)$/i;
const TIER_VALUE = /\b(?:family|child(?:ren)?|individual|single|couple|senior|adult|aged?\s+\d|\d{1,3}\s*(?:years?|yrs?))\b/i;
export function tierLinesOf(pages: { text: string }[]): string {
  const lines: string[] = [];
  for (const p of pages) for (const line of p.text.split(/\r?\n/)) {
    const m = TIER_FIELD.exec(line);
    // The value is words, not a figure: "Baggage overall limit for family plan  S$12,500" is a benefit row, not a field.
    if (m && TIER_VALUE.test(m[2]) && !/\d[\d,]*(?:\.\d+)?\s*$/.test(m[2].replace(/\b(?:years?|yrs?)(?:\s+old)?\b.*$/i, "")) ) lines.push(line.trim());
    if (lines.length >= 20) break;
  }
  return lines.join("\n");
}

/** The page text reaches the model escaped as markup (reading.ts renderDocument: "&" as "&amp;"), and the model can copy
 * the escape back ("Accident Death&amp;Dismemberment"). Every string it returns is read back as the page prints it. */
function unescaped(v: unknown): unknown {
  if (typeof v === "string") return v.includes("&") ? v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&") : v;
  if (Array.isArray(v)) return v.map(unescaped);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unescaped(x)]));
  return v;
}

/** coverLineRows: the stored reading, all its parts together, lists no benefit rows at all (service.ts checkStored); then a
 * cover's own printed line is its row (below). `notesKind`: the kind of the document a part's reading is merged into
 * (checkStored), so a later part stored with its own kind ("other", none) still works out the document's notes, which
 * mergeReadings intersects (#474 perf gate, P474-H1). */
/** The most cover a plan offers, printed as an offer to buy: a clause that OPENS with "Be insured up to (a maximum coverage
 * of)", "Stay insured for up to", or "Choose/Select/Apply for (a sum insured/cover/coverage of) up to", on its own line after
 * any bullet or number, with the figure straight after those words, and no rate or benefit after the figure ("per day",
 * "each accident", "for accidental death"). Wording that names a limit ("Maximum cover for baggage", "Maximum sum insured
 * per accident", "Be covered up to S$50,000 for accidental death", "Medical expenses: insured for up to S$20,000") is a
 * limit on a claim and is kept (Critic and TE #528). */
const OFFER_START = /^(?:(?:be|stay)\s+insured\s+(?:for\s+)?up\s+to(?:\s+an?\s+maximum\s+(?:coverage|cover|sum\s+(?:insured|assured))\s+of)?|(?:choose|select|apply\s+for)\s+(?:an?\s+)?(?:(?:sum\s+(?:insured|assured)|coverage|cover)\s+)?(?:of\s+)?up\s+to)\s*$/i;
const LINE_MARK = /^[\s•·*\-–—]*(?:\(?(?:\d{1,2}|[a-z])[.)]\s+)?/i;
const RATE_AFTER = /^\s*(?:per|a|an|each|every|for|against|on|in\s+respect\s+of)\b/i;
function offerFigure(line: string, value: number): boolean {
  const text = plainText(line);
  const spans = anyMoneyFigures(text).filter((f) => Math.abs(f.value - value) < 0.005);
  return spans.length > 0 && spans.every((f) => {
    const before = text.slice(Math.max(0, text.lastIndexOf("\n", f.index) + 1), f.index).replace(/(?:S\$|US\$|SGD|RM|MYR|\$|£|€)\s?$/i, "").replace(LINE_MARK, "");
    return OFFER_START.test(before) && !RATE_AFTER.test(text.slice(f.index + f.length));
  });
}

export function checkReading(doc: SourceDoc, raw: unknown, o: { coverLineRows?: boolean; notesKind?: CheckedReading["kind"] } = {}): CheckedReading {
  const r = (unescaped(raw) ?? {}) as Partial<Reading>;
  const d = (r.document ?? {}) as Partial<Reading["document"]>;
  const kind = (DOCUMENT_KINDS as readonly string[]).includes(d.kind as string) ? d.kind! : "other";
  const out: CheckedReading = { documentId: doc.id, document: doc.name, kind, product: str(d.product), plan: str(d.plan),
    namedPeople: Array.isArray(d.namedPeople) ? d.namedPeople.filter((n): n is string => !!str(n)) : [], covers: [], benefits: [], dropped: [] };
  // The document's period of cover counts only where a page prints it.
  const printedPeriod = (v: unknown) => doc.pages.map((p) => dateOnPage(str(v), p.text)).find(Boolean) ?? null;
  out.periodFrom = printedPeriod(d.periodFrom); out.periodTo = printedPeriod(d.periodTo);
  out.planType = planTypeOfPages(doc.pages);
  // An endorsement that sets the sum insured to a new figure (lib/benefit-table/sum-amendment.ts): its cover replaces the
  // same policy's earlier schedule on Coverage (assemble.ts coversOf; round 43 #1).
  const whole = wholeSumChange(doc.pages);
  if (whole) out.setsSum = whole;
  else { const death = setsDeathBenefit(doc.pages); if (death != null) out.setsDeath = death; }
  out.tierLines = tierLinesOf(doc.pages);
  const household = asHousehold(doc);
  const pageText = (n: number) => doc.pages.find((p) => p.page === n)?.text ?? "";
  // The page's own step, or the only one a one-product document prints on another page.
  const steps = doc.pages.map((p) => ({ page: p.page, step: ageStep(p.text) })).filter((x) => x.step && !doc.pages.some((o) => o.page !== x.page && takesStepBack(o.text)));
  const oneProduct = new Set(((raw as { covers?: { product?: unknown }[] } | null)?.covers ?? []).map((c) => squashed(str(c?.product) ?? ""))).size === 1;
  const stepFor = (n: number): AgeStep | null => steps.find((x) => x.page === n)?.step ?? (steps.length === 1 && oneProduct && !mayChangeStep(pageText(n)) ? steps[0].step : null);
  const documentLapse = lapseOf(doc.pages);
  const takaful = doc.pages.some((p) => TAKAFUL_CUE.test(p.text));
  // Where on its page each located quote is printed, for reading the row around it.
  const placed = new Map<Source, { start: number; end: number }>();
  const lineEndAt = (text: string, i: number) => { const e = text.indexOf("\n", i); return e < 0 ? text.length : e; };
  // A label cell that wraps onto the next line ("Comprehensive Critical\t300,000.00\t269.05\nIllness Benefit"), copied
  // whole by the model ("Comprehensive Critical\tIllness Benefit\t300,000.00\t269.05"): the row is its own line without
  // that cell, and only when the very next line prints that cell alone, with no figure. One reading only.
  const wrappedLabel = (quote: string) => {
    const cells = quote.split("\t");
    const flatten = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const hits = [];
    for (let j = 1; j < cells.length - 1; j++) {
      if (!/[a-z]/i.test(cells[j]) || /\d/.test(cells[j]) || !/[a-z]/i.test(cells[0])) continue;
      const g = locateQuote(household, [...cells.slice(0, j), ...cells.slice(j + 1)].join("\t"), 0);
      if (!g || g.excerpt.includes("\n")) continue;
      const text = pageText(g.page), end = lineEndAt(text, g.offset);
      if (flatten(text.slice(end + 1, lineEndAt(text, end + 1))) === flatten(cells[j])) hits.push(g);
    }
    return hits.length === 1 ? hits[0] : null;
  };
  // A table row quoted as its label and the cell it was read from, leaving out the cells between them ("Emergency
  // accidental outpatient\t¥146,705,900" from "Emergency accidental outpatient\t¥56,400 per day\t¥146,705,900\t..."): the
  // row is the one printed line whose first cell is that label and whose later cells include every quoted cell, whole and
  // in that order. Only a quote of whole cells on one line, and only when one line in the document fits. A figure is then
  // read only from the quoted cells, never from a cell the quote left out (cellsQuoted, printedIn).
  // The cell a named column takes in a tabbed table row: walking up from the row through its own table only (the lines
  // just above it that are tabbed with the same number of cells), the first line that prints no figure is its header, and
  // it must name the column, whole (spacing, case and currency marks aside: "Plan A (S$)" names "Plan A"), at exactly one
  // cell after the label. A line that is not tabbed or has another number of cells ends the table: an earlier table's
  // header is never this row's (Critic #481 H2). No header, one not naming the column, or one naming it twice: no cell
  // (Critic #481 H1: a percentage of plan C or of John Tan is never Basic's or Mary Tan's by its value alone). Fails closed.
  const CURRENCY_MARK = /\(\s*(?:in\s+)?(?:[A-Z]{0,3}\$|RM|SGD|USD|MYR|HKD|AUD|GBP|EUR|JPY|CNY|IDR|THB|INR|PHP|NZD|CAD|CHF|[¥£€₹₩₱฿₫%])\s*\)|(?<![A-Za-z])(?:[A-Z]{1,3}\$|RM)(?![A-Za-z])|\b(?:SGD|USD|MYR|HKD|AUD|GBP|EUR|JPY|CNY|IDR|THB|INR|PHP|NZD|CAD|CHF)\b|[$¥£€₹₩₱฿₫]/g;
  const flatCell = (c: string) => c.replace(/\s+/g, " ").trim().toLowerCase();
  const headerName = (c: string) => flatCell(c.replace(CURRENCY_MARK, " "));
  // A cell printing a figure: a currency mark or code beside digits ("S$50", "RM 200"), a percentage, or a long number.
  // A header's bare mark ("(S$)") is not one.
  const HEADER_FIGURE = /(?:[A-Z]{0,3}\$|RM|[¥£€₹₩₱฿₫]|\b(?:SGD|USD|MYR|HKD|AUD|GBP|EUR|JPY|CNY|IDR|THB|INR|PHP|NZD|CAD|CHF))\s?\d|\d[\d,.]*\s*%|\d{1,3}(?:,\d{3})+|\d{3,}/;
  const columnCell = (text: string, lineStart: number, cellCount: number, column: string | null): number | null => {
    if (!column || cellCount < 2) return null;
    const want = headerName(column);
    if (!want) return null;
    const above = text.slice(0, lineStart).split("\n").slice(0, -1).reverse();
    for (const line of above) {
      const cells = line.split("\t");
      if (cells.length !== cellCount) return null;
      if (cells.slice(1).some((c) => HEADER_FIGURE.test(c))) continue;
      const at = cells.map((c, i) => (i > 0 && headerName(c) === want ? i : -1)).filter((i) => i > 0);
      return at.length === 1 ? at[0] : null;
    }
    return null;
  };
  const cellsQuoted = new Map<Source, string>();
  // The quoted cell must be the one under the row's own column (columnCell), with the other quoted cells in order before
  // and after it; the figure is then read from that one cell only (Critic #481 M1: Elite's cell quoted under Basic).
  const skippedCells = (quote: string, column: string | null): (Found & { cells: string }) | null => {
    if (quote.includes("\n") || !column) return null;
    const want = quote.split("\t").map(flatCell);
    if (want.length < 2 || want.some((c) => !c) || !/[a-z]/.test(want[0])) return null;
    const inOrder = (cells: string[], from: number, to: number, ws: string[]) => {
      let k = 0;
      for (let i = from; i < to && k < ws.length; i++) if (flatCell(cells[i]) === ws[k]) k++;
      return k === ws.length;
    };
    const hits: (Found & { cells: string })[] = [];
    for (const p of doc.pages) {
      let at = 0;
      for (const line of p.text.split("\n")) {
        const start = at; at += line.length + 1;
        const cells = line.split("\t");
        if (cells.length <= want.length || flatCell(cells[0]) !== want[0]) continue;
        const col = columnCell(p.text, start, cells.length, column);
        if (col == null) continue;
        const j = want.findIndex((w, i) => i > 0 && w === flatCell(cells[col]) && inOrder(cells, 1, col, want.slice(1, i)) && inOrder(cells, col + 1, cells.length, want.slice(i + 1)));
        if (j < 0) continue;
        const lead = line.length - line.trimStart().length;
        hits.push({ docIndex: 0, page: p.page, excerpt: line.replace(/[ \t]+/g, " ").trim(), offset: start + lead, end: start + line.trimEnd().length, cells: cells[col] });
      }
    }
    return hits.length === 1 ? hits[0] : null;
  };
  // A row whose cells wrap over several lines, quoted column by column (wrappedRowsAt): one place on the page the model
  // gave, else one place in the whole document. Its reading is kept, so the row's cap can be found in it.
  const wrappedReadings = new Map<Source, string>();
  const wrappedRow = (quote: string, page: number | null): Source | null => {
    if (!doc.readable) return null;
    if (/\.{3}|…/.test(quote)) return null;
    const want = squashCell(quote);
    const hits = wrappedRowsOf(want, startsFor(want, wrapStartsOf(doc.pages)));
    const onStated = page != null ? hits.filter((h) => h.page === page) : [];
    const one = onStated.length ? onStated : hits;
    if (one.length !== 1) return null;
    const { start, end, reading } = one[0];
    const src: Source = { documentId: doc.id, document: doc.name, page: one[0].page, excerpt: pageText(one[0].page).slice(start, end).replace(/[ \t]+/g, " ").trim() };
    placed.set(src, { start, end });
    wrappedReadings.set(src, reading);
    return src;
  };
  const find = (quote: string | null, page: number | null, column: string | null = null): Source | null => {
    if (!quote) return null;
    const plain = locateQuote(household, quote, 0) ?? wrappedLabel(quote);
    const skipped = plain ? null : skippedCells(quote, column);
    const f = plain ?? skipped;
    if (!f) return wrappedRow(quote, page);
    const at = (g: { page: number; excerpt: string; offset: number; end?: number }) => {
      const src: Source = { documentId: doc.id, document: doc.name, page: g.page, excerpt: g.excerpt };
      placed.set(src, { start: g.offset, end: g.end ?? lineEndAt(pageText(g.page), g.offset) });
      if (skipped && g === skipped) cellsQuoted.set(src, skipped.cells);
      return src;
    };
    if (skipped) return at(skipped);
    // The page the words are on, which is shown; the model's page only breaks a tie (locateQuote takes the first page).
    if (page != null && f.page !== page) {
      const onStated = locateQuote({ ...household, documents: [{ ...household.documents[0], pages: doc.pages.filter((p) => p.page === page) }] }, quote, 0);
      if (onStated) return at({ ...onStated, page });
    }
    return at(f);
  };
  // A figure counts as printed on its row as the page prints it: the quote's own span of the page, with its table cells
  // still parted by tabs. The excerpt joins cells with single spaces (locateQuote), so a year, age or count cell before
  // a figure ("60\t143,309", "1\t75%") would read as one space-grouped run and print nothing (#339 live regression).
  // A cell break inside one spaced figure ("Room\tS$ 1\t500") parts nothing: a cell ending in a currency sign and 1 to 3
  // digits, before a cell that opens with exactly 3 digits, is one unclear run, and prints neither piece (Critic and TE #352).
  const printedIn = (src: Source, value: number) => {
    const quoted = cellsQuoted.get(src);
    if (quoted != null) return printsNumber(cellsApart(quoted), value);
    const p = placed.get(src);
    return printsNumber(p ? cellsApart(pageText(src.page).slice(p.start, p.end)) : src.excerpt, value);
  };
  // The row's own lines inside its quote (own-row.ts): rows 1 is the whole quote, as before; with two or more rows, the
  // text of the one whose label is the benefit's, or null when that is not told (wrapped-quote gate P1).
  const ownRowOf = (src: Source, benefit: string, column: string | null) => {
    const p = placed.get(src);
    return p ? ownRowText(pageText(src.page), p.start, p.end, benefit, column) : { rows: 1, text: src.excerpt };
  };
  // A cap's words in their cell, with the page words printed right after them: a cap quote that stops at its number ("up to a maximum of
  // 2") is read with what follows it on the page ("procedures per year", also on the next line when that line goes on in
  // lower case: cross-row gate round 2, P2).
  const withWordsAfter = (src: Source, words: string) => {
    const p = placed.get(src);
    if (!p) return words;
    const text = pageText(src.page), cellStart = Math.max(text.lastIndexOf("\t", p.start - 1), text.lastIndexOf("\n", p.start - 1)) + 1;
    const after = text.slice(p.end, p.end + 60).replace(/[ \t]*\n[ \t]*(?=[a-z])/g, " ");
    return plainText(`${text.slice(cellStart, p.start)}${words.replace(/\s+/g, " ")}${after}`).replace(/[ \t]+/g, " ").trim();
  };
  const printedOnOwnRow = (own: { rows: number; text: string | null }, value: number) => own.rows <= 1 || (own.text != null && printsNumber(cellsApart(own.text), value));
  const segmentOf = (src: Source) => { const p = placed.get(src); return p ? rowSegment(pageText(src.page), p.start, p.end) : { text: src.excerpt, near: "", otherPercent: false }; };

  const readCovers = Array.isArray(r.covers) ? r.covers : [];
  /** The page's one line that is labelled as a sum insured and prints this figure (see the cover loop). */
  const ownSumLine = (page: number, person: string, value: number): Source | null => {
    const text = pageText(page);
    const sameLife = readCovers.filter((x) => str(x?.person) && normalizePersonName(str(x.person)!) === normalizePersonName(person)
      && (int(x.page) == null || int(x.page) === page));
    if (sameLife.length !== 1 || otherLife(text, person, doc.people ?? [])) return null;
    // A line labelled as a sum insured, with no word before the label but the policy's own ("Sum Insured", "Basic Sum
    // Assured (RM)"): never a total, a rider's or a benefit's (Critic #454 H1).
    const lines = text.split("\n").filter((l) => {
      if (fieldsOf(l)) return false;
      const label = l.trim().split(/\t|:/)[0].trim();
      const m = SUM_INSURED_WORDS.exec(label);
      return !!m && !/\b(?:total|aggregate|combined|overall|rider|benefit|plan)\b/i.test(m[0].replace(/\b(?:sum|insured|assured|amount|coverage)\b/gi, ""))
        && /^\s*(?:\([^)\n]*\))?\s*$/.test(label.slice(m[0].length)) && numbersIn(cellsApart(l)).length > 0;
    });
    // The same label as one field among several on a line of fields, each cell its own "Label: value" ("Sum assured:
    // S$200,000 <tab> Annual premium: S$2,480.00 <tab> Cover ends: 31 May 2059"): the sum's own cell stands for the line.
    // Every cell of the line must be such a field (a table row's cells carry no label of their own), and the sum's cell
    // prints one figure (second review round, 12 Dec: a schedule laid out this way showed "Sum insured not printed" and
    // none of its "25% of the sum assured" amounts).
    const fieldCells = text.split("\n").flatMap((l) => {
      return (fieldsOf(l) ?? []).filter((c) => {
        const label = c.slice(0, c.indexOf(":")).trim(), m = SUM_INSURED_WORDS.exec(label);
        return !!m && m.index === 0 && !/\b(?:total|aggregate|combined|overall|rider|benefit|plan)\b/i.test(m[0].replace(/\b(?:sum|insured|assured|amount|coverage)\b/gi, ""))
          && /^\s*(?:\([^)\n]*\))?\s*$/.test(label.slice(m[0].length)) && numbersIn(c.slice(c.indexOf(":") + 1)).length > 0;
      });
    });
    // One line (or one field), printing one figure: a line with a figure for each column is the table's, not this cover's (Critic H2).
    // Any other field labelled as a sum ("Additional sum assured: S$50,000", "Accident sum assured", "Total sum assured")
    // leaves it unknown which sum a share is of: no sum then (Test engineer on #674).
    const sumLabelled = text.split("\n").flatMap((l) => fieldsOf(l) ?? []).filter((c) => /\bsum\s+(?:insured|assured|covered|at\s+risk)\b|\b(?:insured|assured)\s+(?:amount|sum)\b|\bamount\s+(?:insured|assured|of\s+(?:cover|insurance))\b|\bcover(?:age)?\s+amount\b/i.test(c.slice(0, c.indexOf(":"))));
    if (lines.length === 0 && fieldCells.length === 1) {
      if (sumLabelled.length !== 1) return null;
      const cell = fieldCells[0], own = cell.slice(cell.indexOf(":") + 1);
      if (numbersIn(own).length !== 1 || !printsNumber(own, value)) return null;
      const at = find(cell, page);
      return at && at.page === page && !at.excerpt.includes("\n") && printsNumber(at.excerpt, value) ? at : null;
    }
    if (fieldCells.length || lines.length !== 1 || numbersIn(cellsApart(lines[0])).length !== 1 || !printsNumber(cellsApart(lines[0]), value)) return null;
    const at = find(lines[0].trim(), page);
    return at && at.page === page && !at.excerpt.includes("\n") ? at : null;
  };
  const allText = doc.pages.map((p) => p.text).join("\n");
  out.coverPeople = [...new Set(readCovers.map((c) => str(c?.person)).filter((n): n is string => !!n && nameOnPage(n, allText)))];
  out.roles = Object.fromEntries(printedRoles(doc.pages, [...out.namedPeople, ...out.coverPeople]));
  // The lines premium-waiver riders were read from (page and words, spacing aside), with the figure each waives: a row on
  // one of them that prints that same figure is the waived premium. Another figure on the line (a cover a glued line joins
  // to the waiver's, Critic #460) keeps its own amount.
  const waiverLines = new Map<string, number[]>();
  const lineAt = (at: Source) => `${at.page}\u0000${at.excerpt.toLowerCase().replace(/\s+/g, " ").trim()}`;
  const scaled = (at: Source, value: number) => inThousands(doc.pages, at.page, at.excerpt, value);
  for (const c of readCovers) {
    const label = `cover "${c?.cover}" for ${c?.person}`;
    const person = str(c?.person), product = str(c?.product), cover = str(c?.cover), quote = str(c?.quote);
    if (!person || !product || !cover || !quote) { out.dropped.push({ what: label, why: "incomplete row" }); continue; }
    let source = find(quote, int(c.page));
    if (!source) { out.dropped.push({ what: label, why: "quote not found in this document" }); continue; }
    if (!nameOnPage(person, pageText(source.page))) { out.dropped.push({ what: label, why: "person's name not printed on that page" }); continue; }
    // A sample page gives no one cover; a person printed only inside a sentence (a brochure's example person, a letter's
    // greeting, a worked example) is not the person the page insures (lib/documents/own-figure).
    if (OWN_FIGURE_CHECKS.on && (specimenPage(pageText(source.page)) || (doc.pages.length > 1 && specimenHeading(doc.pages[0].text)))) { out.dropped.push({ what: label, why: "the page is a sample" }); continue; }
    if (OWN_FIGURE_CHECKS.on && personOnlyInExample(person, doc.pages.map((p) => p.text))) { out.dropped.push({ what: label, why: "person named only in an example, a greeting or a sentence about them, never as the document's insured" }); continue; }
    let sumInsured = num(c.sumInsured);
    // A sum its page prints only as what another scheme pays, a total with another plan, an example, a projection or a
    // premium is not this cover's sum: the cover is kept without it.
    const sumWhy = OWN_FIGURE_CHECKS.on && sumInsured != null ? amountOnlyInContext(pageText(source.page), sumInsured, { premium: true }) : null;
    if (sumWhy) { out.dropped.push({ what: label, why: `sum insured ${sumInsured} is printed only as ${figureContextWords(sumWhy)}; kept the cover without it` }); sumInsured = null; }
    // A premium-waiver rider pays the policy's premiums, never a sum of its own: the figure in its sum column is the premium
    // it waives (live 13 Nov: "Crisis Waiver III  150.00" shown as a S$150 cover). The cover stays, with no sum (the same
    // rule as intake, lib/documents/waiver-rider).
    // The cover's own name only: its quote may be a glued line whose first cell is another rider (Critic #460).
    const waived = namesWaiverRider(cover) ? num(c.sumInsured) : null;
    if (waived != null) waiverLines.set(lineAt(source), [...(waiverLines.get(lineAt(source)) ?? []), waived]);
    if (sumInsured != null && namesWaiverRider(cover)) {
      out.dropped.push({ what: label, why: `sum insured ${sumInsured} is on a premium-waiver rider's line: the premium it waives, not a sum it pays; kept the cover without it` });
      sumInsured = null;
    }
    // A sum the quote does not print is taken from the page's one sum insured line instead, on the same tests as a premium
    // on its own line: the page is about this life only, and the reading gives this person no other cover there. Else the
    // cover is kept without the sum, on the same footing as a cover read with no sum: an unproved sum never costs the
    // person their cover, whose rows would then go to nobody or to another holder of the cover type (#449 repro).
    const quoted = source;
    // Only a quote that prints no money figure of its own (the name line): a quote printing another figure says the sum is
    // not this one (Critic #454 H1).
    if (sumInsured != null && !printedIn(source, sumInsured)) {
      // A figure the quote prints as the reading's premium says nothing about the sum (Critic #454 L1).
      const readPremium = num(c.premium);
      const notPremium = (v: number) => readPremium == null || Math.abs(v - readPremium) >= 0.005;
      const ownFigure = anyMoneyFigures(source.excerpt).some((f) => notPremium(f.value))
        || [...source.excerpt.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g)].some((m) => notPremium(Number(m[0].replace(/,/g, ""))));
      const sumLine = ownFigure ? null : ownSumLine(source.page, person, sumInsured);
      if (sumLine) source = sumLine;
      else { out.dropped.push({ what: label, why: `sum insured ${sumInsured} not printed in the quote or on the page's one sum insured line for this life only; kept the cover without it` }); sumInsured = null; }
    }
    // "Figures in S$'000": the bare figure is not the sum (lib/benefit-table/in-thousands.ts).
    const sumScaled = sumInsured != null && scaled(source, sumInsured);
    if (sumScaled) { out.dropped.push({ what: label, why: `sum insured ${sumInsured} is printed in thousands or millions; kept the cover without it` }); sumInsured = null; }
    let premium = num(c.premium);
    // A premium printed on its own line counts only on the cover's own page, on a line that says it is a premium.
    if (premium != null && (scaled(source, premium) || scaled(quoted, premium))) { out.dropped.push({ what: label, why: `premium ${premium} is printed in thousands or millions; kept the cover without it` }); premium = null; }
    let premiumSource: Source | null = null, premiumLabel: string | null = null;
    // A premium equal to the cover's sum insured is not proved by the quote that prints the sum insured: it needs its own
    // premium line (TE pr161 R1), and a stacked figure equal to the sum insured is not one (TE pr162 S1).
    if (premium != null && (!(printedIn(source, premium) || printedIn(quoted, premium)) || (sumInsured != null && Math.abs(premium - sumInsured) < 0.005))) {
      const at = find(str(c.premiumQuote), source.page);
      const stacked = at && at.page === source.page ? stackedPremiumLines(pageText(source.page), takaful).find((x) => x.figureLine.trim() === at.excerpt.trim() && Math.abs(x.amount - premium!) < 0.005 && (sumInsured == null || Math.abs(x.amount - sumInsured) >= 0.005)) : undefined;
      const said = stacked ? stacked.label : at && !at.excerpt.includes("\n") ? premiumLineLabel(at.excerpt, premium) : null;
      // One plain premium line on the page: two (one per life, or per policy on a combined schedule) cannot be told apart.
      if (at && at.page === source.page && said && isPlainPremium(said, takaful) && plainPremiumLineCount(pageText(source.page), takaful) === 1 && !otherLife(pageText(source.page), person, doc.people ?? [])) { premiumSource = at; premiumLabel = said; }
      else { out.dropped.push({ what: label, why: `premium ${premium} not printed in the quote or on the page's one plain premium line for this life only; kept the cover without it` }); premium = null; }
    }
    const currency = sumInsured == null && premium == null ? null
      : statedCurrencyCode(source.excerpt) ?? (premiumSource ? statedCurrencyCode(premiumSource.excerpt) : null) ?? declaredCurrency(pageText(source.page));
    const page = pageText(source.page);
    // A number whose digits the page check held back ("NTP-[amount not checked]-[amount not checked]") is no number to show.
    const policyNumber = str(c.policyNumber) && !str(c.policyNumber)!.includes(NOT_CHECKED_MARK) && squashed(page).includes(squashed(str(c.policyNumber)!)) ? str(c.policyNumber) : null;
    // A page that says its sum insured is not what is paid (a bonus base): the figure is kept for matching only.
    // The note governs the basic plan: a rider listed on the same page keeps its own fixed sum (TE O1, Critic L4).
    const notional = sumInsured != null && printsNotionalSum(page) && !str(c.riderOf) && !RIDER_NAME.test(`${cover ?? ""} ${product ?? ""} ${quote}`);
    // A decreasing cover's printed sum is what it started at, not what it pays now (TE2 round 157).
    const falling = sumInsured != null && !notional && !str(c.asOf) ? fallingSum({ names: [cover, str(c.plan), str(c.riderOf) ? null : product], line: source.excerpt, rider: !!str(c.riderOf) || RIDER_NAME.test(`${cover ?? ""} ${quote}`) }, page) : null;
    out.covers.push({ person, product, cover, plan: str(c.plan), riderOf: str(c.riderOf), policyNumber, sumInsured: notional || falling ? null : sumInsured, ...(notional || falling ? { notionalSum: sumInsured } : {}), ...(falling ? { fallingWords: falling } : {}), ...(sumScaled ? { inThousands: true as const } : {}), ...(sumInsured != null && !notional && !falling && stepFor(source.page) ? { ageStep: stepFor(source.page) } : {}), premium,
      premiumFrequency: premium == null ? null : premiumLineFrequency(premiumSource?.excerpt ?? source.excerpt, premium) ?? (!str(c.premiumFrequency) || !squashed(page.replace(BENEFIT_PERIOD, " ")).includes(squashed(str(c.premiumFrequency)!)) ? null : str(c.premiumFrequency)), asOf: dateOnPage(str(c.asOf), page),
      startDate: dateOnPage(str(c.startDate), page), endDate: dateOnPage(str(c.endDate), page), page: source.page, quote, source, currency, premiumSource, premiumLabel,
      // A status the page prints on this cover's own row ("Manual Lapse"): read from the page's words, never the model's.
      // A document that prints the policy itself lapsed ("This policy lapsed on 1 March 2026 due to non-payment"): every
      // cover in it says so on its card, the same rule Premiums uses to leave its premium out (TE2 round 37 #3).
      notInForce: notInForceOnPage(page, source.excerpt, [cover, str(c.plan), product]) ?? (kind === "personal_proof" ? notTakenOnPage(page, source.excerpt) : null) ?? (documentLapse && lapseIsFor(documentLapse, { number: policyNumber ?? str(c.policyNumber), page: source.page, product }, readCovers.filter((o) => o !== c).map((o) => ({ number: str(o.policyNumber), page: num(o.page), product: str(o.product) }))) ? lapsedStatus(documentLapse) : null),
      // Premium end and maturity dates count only in the cover's own line (a table row prints its dates side by side), or on
      // a page line that names a premium or maturity and prints the date; a premium term only in those words on the page.
      ...termDates(c, source.excerpt, page) });
  }
  // A premium the reading did not give is taken from the cover's page when the page prints exactly one plain premium line
  // and names no other life, the same test as a premium the reading gave (release-set A6: "Instalment Premium : 470.85",
  // "Premium paid : S$73.17"). It goes on the first cover of that page and person only, as one premium is for the policy.
  const seen = new Set<string>();
  for (const c of out.covers) {
    const key = `${c.page}|${normalizePersonName(c.person)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (out.covers.some((o) => o.page === c.page && normalizePersonName(o.person) === normalizePersonName(c.person) && o.premium != null)) continue;
    const text = pageText(c.page);
    // A plain premium field on a line of fields is its own cell, never the whole line (premiumFieldCells).
    const lines = [...text.split("\n").filter((l) => !fieldsOf(l) && /\d/.test(l) && isPlainPremium(labelOf(l.replace(/[\t:]+/g, " ").replace(PREMIUM_FIGURE_ON, "")), takaful)), ...premiumFieldCells(text, takaful)];
    const stacked = stackedPremiumLines(text, takaful);
    if (lines.length + stacked.length !== 1 || otherLife(text, c.person, doc.people ?? [])) continue;
    const line = lines[0] ?? stacked[0].figureLine;
    const amount = new RegExp(String.raw`^[^\d]*?${MONEY_SIGN}?\s*(\d[\d,]*(?:\.\d+)?)`).exec(line);
    // The first group of a number grouped with spaces ("Premium : S$ 2 480") is not the premium: none then (TE on #679).
    if (amount && SPACE_GROUPED.test(line.slice(amount.index + amount[0].length))) continue;
    const premium = amount ? Number(amount[1].replace(/,/g, "")) : NaN;
    // A stacked figure equal to the cover's sum insured may be the sum insured set over the wrong label: never the premium.
    if (!Number.isFinite(premium) || premium <= 0 || (stacked.length && (c.sumInsured ?? c.notionalSum) != null && Math.abs(premium - (c.sumInsured ?? c.notionalSum)!) < 0.005)) continue;
    const at = find(line.trim(), c.page);
    const said = !at || at.page !== c.page || at.excerpt.includes("\n") ? null : stacked.length ? stacked[0].label : premiumLineLabel(at.excerpt, premium);
    if (!at || !said || !isPlainPremium(said, takaful) || scaled(at, premium)) continue;
    const currency = statedCurrencyCode(at.excerpt) ?? declaredCurrency(text);
    if (c.currency && currency && c.currency !== currency) continue;
    const frequencies = premiumFrequencies(text, takaful);
    c.premium = premium; c.premiumSource = at; c.premiumLabel = said; c.premiumCurrency = currency;
    // A stacked premium's own line may say how often it is paid ("S$399.24 (MONTHLY)").
    if (stacked[0]?.frequency) frequencies.push(stacked[0].frequency);
    c.premiumFrequency = new Set(frequencies.map((f) => f.toLowerCase())).size === 1 ? frequencies[0] : null;
    // Its own line may say it after the figure ("Premium: £14.20 a month"; TE2 round 204 #4), when nothing else on the page
    // does. Its label alone ("Annual premium") still does not say how it is paid.
    // A label naming another period ("Annual premium: £14.20 a month") leaves it unsaid.
    if (!frequencies.length) { const after = premiumLineFrequency(at.excerpt.replace(/^\D+/, ""), premium); c.premiumFrequency = after && premiumLineFrequency(at.excerpt, premium) === after ? after : null; }
  }
  // The premium line's page also printing a first-year premium (a first-year discount): the plain premium is not what is
  // paid in the first policy year, so the row says so (release-set A6).
  // That first-year premium is given too, when the page prints it once, as a figure on a line of its own (release-set A6:
  // the schedule's 376.68): from the same page and person as the premium, so the same tests hold.
  for (const c of out.covers) {
    if (c.premium == null) continue;
    const page = (c.premiumSource ?? c.source).page;
    if (!/^[ \t]*first[ \t]+(?:policy[ \t]+)?year\b[^\n]*\bpremium/im.test(pageText(page))) continue;
    c.premiumNote = "the page prints a different premium for the first policy year";
    const lines = pageText(page).split("\n").filter((l) => /^[ \t]*first[ \t]+(?:policy[ \t]+)?year\b[^\n]*\bpremium/i.test(l));
    const m = lines.length === 1 ? new RegExp(String.raw`^[ \t]*(first[ \t]+(?:policy[ \t]+)?year[^\d\n]*?\bpremium)[ \t*]*[:\t][ \t]*${MONEY_SIGN}?[ \t]*(\d[\d,]*\.\d{2})[ \t]*$`, "i").exec(lines[0]) : null;
    const at = m ? find(lines[0].trim(), page) : null;
    if (!m || !at || at.page !== page || otherLife(pageText(page), c.person, doc.people ?? [])) continue;
    c.firstYearPremium = Number(m[2].replace(/,/g, "")); c.firstYearSource = at; c.firstYearLabel = m[1].replace(/\s+/g, " ").trim();
    // The day the first policy year starts, from the same page: a policy start labelled as such, never an issue or letter
    // date. Two different such dates on the page give none (Critic R284 M3).
    const starts = [...pageText(page).matchAll(POLICY_START)].map((x) => x[1].trim());
    c.firstYearFrom = new Set(starts.map((x) => printedDay(x))).size === 1 && printedDay(starts[0]) != null ? starts[0] : null;
  }

  for (const c of out.covers) {
    if (c.premium == null || (c.premiumSource && c.premiumSource.page !== c.page) || otherLife(pageText(c.page), c.person, doc.people ?? [])) continue;
    const parts = premiumPartsOf(pageText(c.page), c.sumInsured ?? c.notionalSum ?? null, c.premium);
    const sources = parts?.map((p) => find(p.line.trim(), c.page));
    if (parts && sources && sources.every((s) => s && s.page === c.page))
      c.premiumParts = parts.map((p, i) => ({ label: p.label, amount: p.amount, source: sources[i]! }));
  }

  // The date of birth and relationship each cover's own line prints in its table's columns (who a child's share is for):
  // only from a line that names the person.
  for (const c of out.covers) {
    const p = placed.get(c.source);
    if (!p) continue;
    const text = pageText(c.source.page), index = text.slice(0, p.start).split("\n").length - 1;
    const lines = text.split("\n");
    const have = new Set((lines[index] ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u));
    if (!normalizePersonName(c.person).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((w) => have.has(w))) continue;
    const life = printedLife(lines, index, c.person, [...out.covers.map((x) => x.person), ...out.namedPeople, ...(doc.people ?? [])]);
    if (life.birth || life.relationship) c.life = life;
  }
  // A document printed for one life: every cover and every named person is the same person.
  const lives = new Set([...out.covers.map((c) => c.person), ...out.namedPeople].map((n) => normalizePersonName(n)).filter(Boolean));
  const oneLife = lives.size === 1;
  // A cover read from its own printed line with its sum on it ("Accelerated Disability  In Force  13,500.00 ..."), when the
  // whole stored reading gives no benefit rows at all (o.coverLineRows), gets the line as its row: the sum it pays, through every check below. So
  // a schedule's covers never vanish from Benefits because a reading listed them only as covers (live 13 Nov: EJ7, read
  // again, gave five covers and no rows, and Benefits showed none of them). A line whose figures the page check held back
  // ("[amount not checked]") is kept as a row with no figure, as its cover is. Read at read time: stored readings too.
  const flatOne = (t: string) => t.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const fromCoverLine = new WeakSet<object>();
  // A line that gives each person their own amount is a row for each (lib/policies/line-person lineAmounts).
  const everyone = [...out.namedPeople, ...(doc.people ?? []), ...out.covers.map((c) => c.person ?? "")], eachRow = new Set<string>(), lineLife = new WeakMap<object, string>();
  const givenRows = Array.isArray(r.benefits) ? r.benefits : [];
  const readRows = givenRows.flatMap((b): ReadBenefit[] => {
    const quote = str(b?.quote), value = num(b?.value), page = int(b?.page) ?? -1;
    if (out.kind !== "personal_proof" || !quote || value == null || str(b.column) || b.cap != null) return [b];
    const all = pageText(page).split("\n"), lines = all.map((l, i) => ({ l: l.trim(), next: all[i + 1] })).filter((x) => flatOne(x.l).includes(flatOne(quote)));
    // Words the line goes on with may be one person's or everyone's, and may be a limit: such a line is left as it was (Critic on people-line).
    if (new Set(lines.map((x) => flatOne(x.l))).size !== 1 || lines.some((x) => carriesOn(x.next))) return [b];
    const line = lines[0].l, each = lineAmounts(line, str(b.benefit) ?? "", everyone);
    if (!each?.some((e) => Math.abs(e.value - value) < 0.005)) return [b];
    return each.flatMap((e) => {
      const key = `${page} ${flatOne(line)} ${e.name}`;
      if (eachRow.has(key)) return [];
      eachRow.add(key);
      // Their own reading where there is one, and never what it says of another person on the line.
      const others = each.filter((x) => x.name !== e.name).flatMap((x) => flatOne(x.name).split(" ")).filter((w) => w.length > 1 && !flatOne(e.name).split(" ").includes(w));
      const ofOther = (c: string) => flatOne(c).split(/[^\p{L}]+/u).some((w) => others.includes(w));
      const same = givenRows.filter((x) => int(x?.page) === page && str(x?.benefit) === str(b.benefit) && num(x?.value) === e.value && !str(x.column) && !!str(x.quote) && flatOne(line).includes(flatOne(str(x.quote)!)));
      const from = same.find((x) => !(x.conditions ?? []).some((c) => ofOther(String(c)))) ?? same[0] ?? b;
      const own: ReadBenefit = { ...from, value: e.value, quote: line, conditions: (from.conditions ?? []).filter((c) => !ofOther(String(c))) };
      lineLife.set(own, e.name);
      return [own];
    });
  });
  const coverLineRows: ReadBenefit[] = readRows.length || !o.coverLineRows ? [] : out.covers.filter((c) => !c.source.excerpt.includes("\n") && (c.sumInsured != null || c.source.excerpt.includes(NOT_CHECKED_MARK)))
    .map((c) => {
      const row: ReadBenefit = { section: null, column: null, benefit: c.cover, pays: c.sumInsured != null ? "amount" : "words", value: c.sumInsured ?? null, period: null, basis: null,
        asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: c.source.page, quote: c.source.excerpt };
      fromCoverLine.add(row);
      return row;
    });
  const flatLine = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  // Where each page's benefit rows are printed (the first start and the last end of their quotes), so a premium or capital
  // line is told from a line of the benefit table (pageCurrencyOf, cross-row gate round 6).
  const tableSpan = new Map<number, [number, number]>();
  for (const b of [...readRows, ...coverLineRows]) {
    const at = str(b?.quote) ? find(str(b.quote), int(b.page)) : null, p = at ? placed.get(at) : null;
    if (!at || !p) continue;
    const t = tableSpan.get(at.page);
    tableSpan.set(at.page, t ? [Math.min(t[0], p.start), Math.max(t[1], p.end)] : [p.start, p.end]);
  }
  const curOf = (page: number) => pageCurrencyOf(pageText(page), tableSpan.get(page) ?? null);
  const bareOf = (page: number) => { const c = curOf(page); return c.mixed ? null : c.declared; };
  for (const b of [...readRows, ...coverLineRows]) {
    const label = `benefit "${b?.benefit}"${b?.column ? ` [${b.column}]` : ""}`;
    const benefit = str(b?.benefit), quote = str(b?.quote);
    let pays = (PAYS as readonly string[]).includes(b?.pays as string) ? b.pays : null;
    if (!benefit || !quote || !pays) { out.dropped.push({ what: label, why: "incomplete row" }); continue; }
    const source = find(quote, int(b.page), str(b.column));
    if (!source) { out.dropped.push({ what: label, why: "quote not found in this document" }); continue; }
    if (fromCoverLine.has(b) && out.benefits.some((x) => x.source.page === source.page && flatLine(x.source.excerpt).includes(flatLine(source.excerpt)))) continue;
    let value = num(b.value), falls: string | null = null;
    // A figure printed in thousands or millions, read bare or multiplied out: the row stays, with no amount.
    const valueScaled = value != null && pays !== "percent" && scaled(source, value);
    if (valueScaled) { out.dropped.push({ what: label, why: `figure ${value} is printed in thousands or millions; kept the row without it` }); pays = "words"; value = null; }
    if (value != null && !printedIn(source, value)) { out.dropped.push({ what: label, why: `figure ${value} not printed in the quote` }); continue; }
    // A quote that runs over two rows prints the other row's figure too: a figure printed only on another row's line is
    // never this row's. The row stays, paid as its words say, with no figure (wrapped-quote gate P1).
    const ownRow = ownRowOf(source, benefit, str(b.column));
    if (value != null && !printedOnOwnRow(ownRow, value)) {
      out.dropped.push({ what: label, why: `figure ${value} is printed on another row's line in the quote, not this row's; kept the row without it` }); pays = "words"; value = null;
    }
    // A figure printed with no currency of its own, on a page that declares one currency and names another, is in neither
    // for sure: the row stays with no figure (cross-row gate round 2, R2-H3). A figure printed with its currency keeps it.
    if (value != null && pays !== "percent" && curOf(source.page).mixed
      && !anyMoneyFigures(plainText(ownRow.text ?? source.excerpt)).some((f) => Math.abs(f.value - value!) < 0.005 && !!statedCurrencyCode(plainText(ownRow.text ?? source.excerpt).slice(f.index, f.index + f.length)))
      && !scaledMoney(plainText(ownRow.text ?? source.excerpt)).some((f) => Math.abs(f.value - value!) < 0.005 && !!f.currency)) {
      out.dropped.push({ what: label, why: `figure ${value} is printed with no currency on a page that names more than one; kept the row without it` }); pays = "words"; value = null;
    }
    // A number printed only before a count noun ("up to a maximum of 2 procedures", "10 sessions") is a count, never an
    // amount (wrapped-quote gate P2).
    if (value != null && pays !== "percent" && printedOnlyAsCount(ownRow.text ?? source.excerpt, value, (({ declared, mixed }) => !!declared && !mixed)(curOf(source.page)))) {
      out.dropped.push({ what: label, why: `figure ${value} is printed only as a count, not an amount; kept the row without it` }); pays = "words"; value = null;
    }
    // Every quote on a tabbed table row, however much of the row it copies: when the header above the row names the column
    // the reader read it under (columnCell), the figure must be printed in that column's own cell, not a neighbour's
    // ("Trip cancellation\t50%" read under Mary Tan, whose cell is 100%: TE #481 W1). With no header naming the column,
    // a quote found as printed keeps main's reading.
    // A quote over several lines (a row whose cells wrap, found by wrappedRow) is held to its first line's header the
    // same way: the figure must be in that column's cell on one of its lines of the same width (Critic merge look on #481).
    if (value != null && str(b.column)) {
      const span = placed.get(source), text = pageText(source.page);
      if (span) {
        const lineStart = text.lastIndexOf("\n", span.start - 1) + 1, width = text.slice(lineStart, lineEndAt(text, lineStart)).split("\t").length;
        const col = columnCell(text, lineStart, width, str(b.column));
        const rows = text.slice(lineStart, lineEndAt(text, Math.max(span.end - 1, lineStart))).split("\n").map((l) => l.split("\t")).filter((c) => c.length === width);
        if (col != null && !rows.some((c) => printsNumber(cellsApart(c[col]), value!))) {
          out.dropped.push({ what: label, why: `figure ${value} is not in the ${str(b.column)} column's own cell` }); continue;
        }
      }
    }
    // A row whose line prints a figure for each plan ("Emergency evacuation S$50,000 S$150,000 S$300,000", "Trip
    // cancellation S$5,000 S$10,000") gives a figure only with the plan column it was read under: without one, the figure
    // may be any plan's (Critic R364 H1, the FWD plan-column regression). Fails closed whatever the reader did, including
    // a table whose header is on another page. The line tested is the one that prints the value, so a quote of two plan
    // lines is judged line by line. Two figures on a line are kept only when one is a rate ("RM200 per day RM8,000"); a
    // sum and its premium are already set aside by figuresDifferByPlan.
    // "Surgery: S$500 - S$5,000" looks like two plans' figures, and may be one amount's two ends. Which can't be told from every page, so
    // the row keeps the printed words and no figure, where it was dropped whole (Critic on #1609). A line read with a figure is as it was.
    const range = value != null && !str(b.column) && !lineLife.has(b) && plansOnValueLine(source.excerpt, value)
      ? amountRange(source.excerpt, benefit, pageText(source.page), value, [...out.namedPeople, ...(doc.people ?? []), ...out.covers.map((c) => c.person ?? "")]) : null;
    if (range) { value = null; pays = "words"; }
    if (value != null && !str(b.column) && !lineLife.has(b) && plansOnValueLine(source.excerpt, value)) {
      out.dropped.push({ what: label, why: `figure ${value} is one of several plans' figures on its line, read with no plan column` }); continue;
    }
    // A figure equal to the sum insured its page says is not what is paid (lib/documents/notional-sum) is that notional
    // sum: the row stays, paid as its wording says, with no figure.
    if (value != null && pays !== "percent" && out.covers.some((c) => c.notionalSum != null && (!c.fallingWords || saysStartingSum(source.excerpt)) && c.page === source.page && Math.abs(c.notionalSum - value!) < 0.005)) {
      out.dropped.push({ what: label, why: `figure ${value} is the sum insured its page says is not the amount paid; kept the row without it` });
      falls = out.covers.find((c) => c.fallingWords && saysStartingSum(source.excerpt) && c.notionalSum != null && c.page === source.page && Math.abs(c.notionalSum - value!) < 0.005)?.fallingWords ?? null;
      pays = "words"; value = null;
    }
    // A figure its quote prints only as what another scheme or plan pays, a total with another plan, an example or a
    // projection is not this benefit's: the row stays, paid as its words say, with no figure (lib/documents/own-figure).
    const valueWhy = OWN_FIGURE_CHECKS.on && value != null && pays !== "percent" ? amountOnlyInContext(source.excerpt, value, { title: pageText(source.page) }) : null;
    if (valueWhy) { out.dropped.push({ what: label, why: `figure ${value} is printed only as ${figureContextWords(valueWhy)}; kept the row without it` }); pays = "words"; value = null; }
    // A figure that only says when or how a large claim is paid in parts ("If the sum payable ... is above S$200,000, the
    // Company will first pay a lump sum of S$200,000 and pay the balance in ... instalments"), read with the whole sentence
    // its quote is in: how the benefit is paid, never what it pays (verify.ts scheduleFigure). The row stays, with no figure.
    const scheduleWords = (() => { const p = placed.get(source), text = pageText(source.page);
      return p ? (() => { const back = text.slice(Math.max(0, p.start - 400), p.start), after = text.slice(p.end, p.end + 800), ends = [...after.matchAll(/[.;](?:\s|$)/g)].map((e) => e.index! + 1);
        return back.slice(Math.max(0, back.search(/[^.;]*$/))) + text.slice(p.start, p.end) + after.slice(0, ends[2] ?? after.length); })() : source.excerpt; })();
    if (value != null && pays !== "percent") {
      if (scheduleFigure(source.excerpt, value) || scheduleFigure(scheduleWords, value)) { out.dropped.push({ what: label, why: `figure ${value} is when or how a large claim is paid in parts, not what it pays; kept the row without it` }); pays = "words"; value = null; }
    }
    // A row paid as its words say whose printed money is only a payment schedule's (its threshold or first part) says so,
    // never "no figure printed": the figure is printed, it is just not an amount of cover (live check of #545, 18 Nov).
    const paymentSchedule = pays === "words" && value == null && (() => {
      // Every money figure: one with a currency sign or code at any size ("S$500"), or one with thousands separators.
      const figures = [...source.excerpt.matchAll(/(?:(?:[A-Z]{1,3}\$|RM|£|€|\$|\b(?:SGD|USD|MYR|HKD|GBP|EUR|AUD))\s?(\d[\d,]*(?:\.\d+)?))|(?<![\d.,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?)(?![\d,])/g)].map((m) => Number((m[1] ?? m[2]).replace(/,/g, "")));
      return figures.length > 0 && figures.every((v) => scheduleFigure(source.excerpt, v) || scheduleFigure(scheduleWords, v));
    })();
    // The most cover a plan offers, on a document that names no one's own cover ("Be insured up to a maximum coverage of
    // S$1,000,000 at S$1.37 per day"): the most anyone may buy, not what this person holds or a limit on a claim. The row
    // is no benefit and is left out; the person's own sum is on their certificate or schedule (live 17 Nov).
    if (value != null && out.kind !== "personal_proof" && offerFigure(ownRow.text ?? source.excerpt, value)) {
      out.dropped.push({ what: label, why: `figure ${value} is the most cover the plan offers, not anyone's own cover` }); continue;
    }
    // A row read from a premium-waiver rider's own cover line that prints the figure the rider waives: that figure is a
    // premium, never an amount paid out, so the row stays with no figure. Only that line: a benefit that describes a waiver in its own words ("Waiver
    // of Premium Benefit up to S$5,000 of future premiums") keeps them.
    if (value != null && (waiverLines.get(lineAt(source)) ?? []).some((w) => Math.abs(w - value!) < 0.005)) { out.dropped.push({ what: label, why: `figure ${value} is on a premium-waiver rider's line: the premium it waives, not an amount it pays; kept the row without it` }); pays = "words"; value = null; }
    const FIGURED = ["amount", "up_to", "per_day", "per_period", "percent", "value"];
    // A row whose figures the page check held back ("[amount not checked]") stays, with no figure, as its cover does: a sum
    // not proved never costs the row (live 13 Nov: two riders' rows vanished from Benefits after a re-read, 5 rows to 3).
    if (FIGURED.includes(pays) && value == null && source.excerpt.includes(NOT_CHECKED_MARK)) { out.dropped.push({ what: label, why: "its figure was not checked against the page; kept the row without it" }); pays = "words"; }
    if (FIGURED.includes(pays) && value == null) { out.dropped.push({ what: label, why: `"${pays}" row with no figure` }); continue; }
    if (!FIGURED.includes(pays)) value = null;
    // A limit's period ("up to $20,000 a year") is kept when the row's own printed words say it: an annual limit is not a
    // total (TE2 round 41 #1). A payment's period is the reader's, as before.
    // A limit the reader left without a period takes the one printed for that very figure, when exactly one is (TE2 on #996:
    // "up to HK$500,000 a year" showed as a plain limit).
    const printedPeriods = pays === "up_to" && b.period == null ? PERIODS.filter((p) => limitPeriodPrinted(p, ownRow.text ?? source.excerpt, value)) : [];
    const period = (PERIODS as readonly string[]).includes(b.period as string)
      ? (pays === "per_period" ? b.period! : pays === "up_to" && limitPeriodPrinted(b.period!, ownRow.text ?? source.excerpt, value) ? b.period! : null)
      : printedPeriods.length === 1 ? printedPeriods[0] : null;
    if (pays === "per_period" && !period) { out.dropped.push({ what: label, why: "payment with no period" }); continue; }
    const basis = (BASES as readonly string[]).includes(b.basis as string) ? b.basis! : null;
    let percentOf = pays === "percent" && (PERCENT_OF as readonly string[]).includes(b.percentOf as string) ? b.percentOf! : null;
    // A share the reading left unsettled ("other", or none) whose own words print it as a share of the policy's own headline
    // sum ("25% of the Sum Covered") is of the sum insured (HEADLINE_SUM): stored readings are settled here too, unread.
    const cellOf = () => { const p = placed.get(source); if (!p) return null; const text = pageText(source.page), from = text.lastIndexOf("\n", p.start - 1) + 1, to = lineEndAt(text, p.end);
      const next = to < text.length ? text.slice(to + 1, lineEndAt(text, to + 1)) : "";
      // The share's own words as printed, the whole sentence the quote is in (at most the next line): a quote that
      // stops before "of the Policy" still carries the words that name whose sum it is (Critic Q1 on the share-sum fix).
      const upTo = to < text.length ? lineEndAt(text, to + 1) : to, after = text.slice(p.end, upTo), stop = /[.;](?=\s|$)/.exec(after);
      // ...and back to its sentence's own start (the last "." ";" or ":" before it, a blank line, or at most three lines up),
      // label cells included: "For the Whole Life Plan, we will pay 50% of the Sum Assured" (Critic P1 to P3).
      let back = from;
      for (let k = 0; k < 3 && back > 0; k++) { const up = text.lastIndexOf("\n", back - 2) + 1; if (!text.slice(up, back - 1).trim()) break; back = up; }
      const lead = text.slice(back, p.start), mark = /[\s\S]*[.;:](?=\s)/.exec(lead), begin = mark ? back + mark[0].length : back;
      return { cell: text.slice(from, to), next, sentence: text.slice(begin, stop ? p.end + stop.index + 1 : upTo) }; };
    const cell = pays === "percent" && value != null && (percentOf === "other" || percentOf == null) ? cellOf() : null;
    const rowWords = [benefit, str(b.section) ?? "", str(b.column) ?? "", ...(Array.isArray(b.conditions) ? b.conditions.map((c) => str(c) ?? "") : [])].join("\n");
    const baseFromWords = !!cell && (headlineSumShare(cell.cell, value!, cell.next, rowWords)
      || proseHeadlineShare(cell.cell, value!, cell.next, rowWords, (() => {
        // The pages before and after too: a clause runs across a page break (Critic on #544, NEW-HIGH B).
        const before = pageText(source.page - 1), at = placed.get(source)!, shift = before ? before.length + 1 : 0;
        const joined = [before, pageText(source.page), pageText(source.page + 1)].filter((t, k) => k === 1 || t).join("\n");
        return provisionAround(joined, at.start + shift, at.end + shift);
      })()));
    if (baseFromWords) percentOf = "sum_insured";
    const shareSentence = baseFromWords && cell ? cell.sentence : null;
    let baseAmount: number | null = null, baseSource: Source | null = null;
    if (percentOf === "fixed_amount") {
      baseAmount = num(b.baseAmount);
      baseSource = find(str(b.baseQuote), source.page);
      if (baseAmount == null || !baseSource || baseSource.page !== source.page || !printedIn(baseSource, baseAmount) || scaled(baseSource, baseAmount)) {
        // The row stays with its share as printed and no amount: what it is a share of is not settled on its page.
        out.dropped.push({ what: label, why: "fixed base not printed on the row's page; kept the row with no amount" });
        percentOf = null; baseAmount = null; baseSource = null;
      }
    }
    // A share whose base the reading left unsettled, under a table that prints its own fixed base (tableBase).
    if (pays === "percent" && value != null && (percentOf === "other" || percentOf == null) && placed.has(source)) {
      const t = tableBase(pageText(source.page), placed.get(source)!.start, [str(b.section) ?? "", benefit].join(" "));
      const at = t ? find(t.line, source.page) : null;
      if (t && at && at.page === source.page && printedIn(at, t.amount) && !scaled(at, t.amount)) { percentOf = "fixed_amount"; baseAmount = t.amount; baseSource = at; }
    }
    const currency = pays === "percent"
      ? (baseSource ? statedCurrencyCode(baseSource.excerpt) ?? declaredCurrency(pageText(source.page)) : null)
      : value == null ? null : figureCurrency(source.excerpt, value, bareOf(source.page), pageText(source.page));
    const conditions: string[] = [], droppedConditions: string[] = [];
    for (const cond of Array.isArray(b.conditions) ? b.conditions : []) {
      const words = str(cond);
      if (!words) continue;
      (find(words, null) ? conditions : droppedConditions).push(words);
    }
    // The starting sum of a cover that falls over time stays on its row in the document's own words, beside why it isn't used.
    if (falls) for (const words of [source.excerpt, falls]) if (!conditions.some((c) => flat(c).includes(flat(words)))) conditions.push(words);
    // A percentage's printed cap is kept only when its words, with the figure, are printed in the row itself or the lines
    // that continue it (never a neighbouring row's limit); a cap that
    // is claimed but not found, or a row whose words say it is capped with no cap read, gets no worked-out amount.
    let cap: number | null = null, capSource: Source | null = null, capUnread = false, ownShareNamed = false;
    // A percentage row's quote holds one row: two percentages mean it runs into the next row (R95-2, N3).
    // A percentage in the row's own label ("Burns: greater than 2% but less than 5%") is the label's, not another row's.
    const percents = (t: string) => (t.match(/\d+(?:\.\d+)?\s*%/g) ?? []).length;
    // The row itself stays, as words with no figure: its quote cannot tell which percentage is its own.
    // A child's share printed in the row's own cell ("100% of the Sum Insured. For an insured child under 18, limited to
    // 25% of the Sum Insured"): read only when the cell prints nothing else beside the row's own share, then the child's
    // sentence is left out of the row's own checks (lib/benefit-table/child-limit.ts). Anything else is as before.
    let childLimit: ChildLimit | null = null, childNote: { age: number | null } | null = null, childDoubt = false;
    let childOthers: { benefit: string; section: string | null }[] = [], childSums: { person: string; sum: number }[] = [];
    if (pays === "percent" && value != null && percentOf === "sum_insured" && placed.has(source)) {
      // Every page of the document, leaving out only the row's own cell (its line, from the quote's start to the end of
      // the line its quote ends on) and the people table's relationship cells.
      const p = placed.get(source)!, text = pageText(source.page);
      const pages = doc.pages.map((x) => ({ page: x.page, text: x.text })), ownCell = { page: source.page, from: text.lastIndexOf("\n", p.start - 1) + 1, to: lineEndAt(text, p.end) };
      const people = [...out.covers.map((x) => x.person), ...out.namedPeople, ...(doc.people ?? []), ...readCovers.map((x) => str(x?.person) ?? "")];
      const notes = childLimitNotes(pages, ownCell, people);
      if (notes.found) childNote = { age: notes.age };
      // Decision (1): a child's share from the cell only when everything else in the document that carries a figure or a
      // limiting word is accounted for (child-limit.ts childShareAllowed, gate R8-H1).
      childOthers = readRows.map((x) => ({ benefit: str(x?.benefit) ?? "", section: str(x?.section) })).filter((x) => x.benefit);
      // Each person's sum insured as read: a people line's sum insured must be that one (gate R10-L1).
      childSums = out.covers.flatMap((x) => x.sumInsured != null && x.person ? [{ person: x.person, sum: x.sumInsured }] : []);
      childDoubt = !childShareAllowed(pages, ownCell, people, { benefit, section: str(b.section) }, childOthers, childSums);
    }
    if (pays === "percent" && value != null && percentOf === "sum_insured" && num(b.cap) == null && placed.has(source)) {
      const p = placed.get(source)!, text = pageText(source.page);
      const cell = text.slice(p.start, p.end) + text.slice(p.end, lineEndAt(text, p.end)).split("\t")[0];
      // Only on the row's own line: one of the line's own cells is the row's benefit name, whole (with at most a section
      // number before it), so a quote such as "100% of the Sum Insured" found first in another row's cell ("Accidental
      // death" for a "Death" row, "Burns (third degree)" for "Burns") is never given that row's child share (gate H4).
      const line = text.slice(text.lastIndexOf("\n", p.start - 1) + 1, lineEndAt(text, p.end));
      // Nothing else on the page may speak of children (gate R4-H3, childNote): a note under the table limiting a child's
      // benefit would make the cell's own sentence only half the rule.
      const found = ownLabelLine(line, benefit, str(b.section), text) && !childNote && !childDoubt ? childLimitIn(cell.replace(/\t/g, " "), value) : null;
      if (found) {
        const seg = segmentOf(source);
        const rest = [source.excerpt, cell, seg.text, seg.near, ...conditions].map((t) => withoutChildLimit(t, found));
        const ownOnly = (t: string) => [...t.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|per\s?cent)/gi)].every((m) => Math.abs(Number(m[1]) - value!) < 1e-9);
        if (rest.every((t) => ownOnly(t) && !NEAR_CAP.test(t) && !moneyIn(t).length && !/\bwhichever\b/i.test(t))) childLimit = { ...found, others: childOthers, sums: childSums };
      }
    }
    // One printed table row, its cells parted by tabs, read under a named column, whose percentage is a whole cell of that
    // row ("Missed connection\t30%\t20%", column "Basic", 30): the quote runs into no other row, and the column says which
    // cell is its own, as it does for a row of plan amounts (plansOnValueLine). Not a quote of two lines, nor a figure
    // printed only inside a longer cell.
    // The percentage must be the cell under that column's own header (columnCell, Critic #481 H1); a quote of part of
    // the row must still reach that cell.
    const ownCell = (c: string) => { const m = /^(\d+(?:\.\d+)?)\s*%(?:\s+of\s+(?:the\s+)?sum\s+(?:insured|assured))?$/i.exec(c.trim()); return m ? Number(m[1]) : null; };
    const oneTableRow = (() => {
      const span = placed.get(source), text = pageText(source.page);
      if (!span || value == null || !str(b.column) || text.slice(span.start, span.end).includes("\n")) return false;
      const lineStart = text.lastIndexOf("\n", span.start - 1) + 1, line = text.slice(lineStart, lineEndAt(text, lineStart));
      const cells = line.split("\t");
      const col = columnCell(text, lineStart, cells.length, str(b.column));
      if (col == null || ownCell(cells[col]) !== value) return false;
      const cellEnd = lineStart + cells.slice(0, col + 1).join("\t").length;
      return span.start <= lineStart + line.length - line.trimStart().length && span.end >= cellEnd - (cells[col].length - cells[col].trimEnd().length);
    })();
    if (pays === "percent" && !oneTableRow && percents(childLimit ? withoutChildLimit(source.excerpt, childLimit) : source.excerpt) > percents(benefit) + 1) {
      out.dropped.push({ what: label, why: "quote holds more than one percentage; kept the row with no figure" });
      out.benefits.push({ section: str(b.section), column: str(b.column), benefit, pays: "words", value: null, period: null, basis, asOf: null, percentOf: null, baseAmount: null,
        baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions, page: source.page, quote, source, currency: null, baseSource: null, capSource: null,
        capUnread: false, droppedConditions, combinedLimit: false, limitsHeading: LIMITS_HEADING.test(str(b.section) ?? ""), ...(fromCoverLine.has(b) ? { coverLine: true } : {}) });
      continue;
    }
    if (pays === "percent" && !childLimit) {
      const { text: row, near, otherPercent } = segmentOf(source);
      const claimed = num(b.cap);
      // A wrapped row's cap is one run of the row read column by column ("up to a maximum of" over "RM 25,000"): it is
      // printed in the row itself, so the row is its source, as a cap read from the row's own words is below. Looked for
      // there first: the same words printed in another row are that row's cap.
      const capRun = wrappedReadings.get(source), capWords = str(b.capQuote);
      const ownCap = !!capRun && !!capWords && claimed != null && squashCell(capWords).length >= 4 && capRun.includes(squashCell(capWords))
        && printsNumber(capWords, claimed) && CAP_WORDS.test(capWords);
      const s = claimed == null || claimed <= 0 ? null : ownCap ? source : find(capWords, source.page);
      const tied = s && claimed != null && s.page === source.page && printedIn(s, claimed) && CAP_WORDS.test(s.excerpt) && flat(row).includes(flat(s.excerpt))
        && moneyCapPrinted(ownCap ? capWords! : withWordsAfter(s, s.excerpt), claimed, curOf(s.page).declared, curOf(s.page).mixed) && printedOnOwnRow(ownRow, claimed);
      // Another money figure in the row besides its cap ("up to S$50,000 or S$500 per day, whichever is lower") is a second
      // limit too (Critic R102-1).
      const otherMoney = moneyIn(row).some((m) => m.value !== claimed);
      // "Whichever" with any other number near the row ("or 500 per day, whichever is lower") is a second limit (Critic R103-1).
      // A leading item number ("1. Hip 75%") is the row's own.
      const otherWhichever = whicheverOfMore(row, near, claimed, value);
      if (tied && (otherPercent || otherMoney || otherWhichever)) {
        out.dropped.push({ what: label, why: `cap ${claimed} printed with another limit; no amount is worked out for it` });
        capUnread = true;
      } else if (tied) {
        cap = claimed; capSource = s;
      } else if (claimed == null && capInRow(row) != null && !otherPercent && !otherMoneyThan(row, capInRow(row)!) && !NEAR_CAP.test(near)
        && moneyCapPrinted(withWordsAfter(source, plainText(row)), capInRow(row)!, curOf(source.page).declared, curOf(source.page).mixed) && printedOnOwnRow(ownRow, capInRow(row)!)
        && !whicheverOfMore(row, near, capInRow(row), value)) {
        // No cap read, but the row's own words print exactly one money figure right after a cap word ("100% Sum Insured (up
        // to S$400,000)", "subject to a maximum amount of S$25,000"): that is its cap (overnight run 23 Oct, N016, N083).
        cap = capInRow(row); capSource = source;
      } else {
        if (claimed != null) out.dropped.push({ what: label, why: s && printedIn(s, claimed) && !moneyCapPrinted(withWordsAfter(s, s.excerpt), claimed, curOf(s.page).declared, curOf(s.page).mixed)
          ? `cap ${claimed} is not printed as money (a count, or a bare figure on a page that declares no currency); no amount is worked out for it`
          : `cap ${claimed} not printed in the row; no amount is worked out for it` });
        // "Limited to 25%" names the share only when the row prints no money beside it ("limited to 25% of the Sum Insured
        // or AUD 15,000" is capped, whatever words join them: Critic #449 round 3).
        // Only on a document printed for one life (one person's covers): on a family or joint schedule the share's life is
        // not settled by the row (Critic #449 rounds 1-4).
        // Nor when the row names a kind of life ("an insured child under 16"): the one life may not be that kind (Critic
        // #449 round 5: a child's 25% worked out on an adult's own certificate).
        const own = (t: string) => oneLife && !KIND_OF_LIFE.test(`${benefit} ${str(b.column) ?? ""} ${row} ${near} ${conditions.join(" ")}`)
          && !(moneyIn(row).length || moneyIn(near).length || conditions.some((c) => moneyIn(c).length)) ? withoutOwnShareCap(t, value) : t;
        capUnread = claimed != null || CAP_WORDS.test(own(source.excerpt)) || conditions.some((c) => CAP_WORDS.test(own(c)))
          || CAPPED.test(own(row)) || NEAR_CAP.test(own(near));
        ownShareNamed = !capUnread && own(source.excerpt) !== source.excerpt;
      }
    }
    // A share read as of the sum insured whose row names another base ("10% of the annual premium", "50% of the Death
    // Benefit") is not of the sum insured: the row keeps its words and gets no amount.
    if (percentOf === "sum_insured" && value != null && percentBaseUnsettled(pays === "percent" ? segmentOf(source).text : source.excerpt, value)) {
      out.dropped.push({ what: label, why: `${value}% is not printed as a share of the sum insured; no amount is worked out for it` });
      percentOf = null;
    }
    // A figure that is not a share, with a money cap its own row prints beside it ("$150 per day, up to $4,500"; "S$200 per
    // visit, maximum S$2,000 per policy year"): no amount is worked out from the cap, but its printed words stay with the
    // row as a condition, so the figure is never shown without its limit (fresh review 12 Dec: Coverage showed "S$150 a
    // day" and dropped "up to $4,500"). Only when the reading's cap words are printed in the row's own words with the
    // cap's figure as money, after a cap word, and no condition already says them.
    if (pays !== "percent" && FIGURED.includes(pays) && value != null) {
      const claimed = num(b.cap), capWords = str(b.capQuote);
      // On a row of several columns the cap must stand in the figure's own cell ("$150 per day <tab> $100 per day, up to
      // $2,000": the cap is the second column's only; Test engineer #666).
      const cells = (ownRow.text ?? source.excerpt).split("\t");
      const inOwnCell = cells.some((cell) => flat(cell).includes(flat(capWords ?? "\u0000")) && printsNumber(cell, value));
      if (claimed != null && claimed > 0 && Math.abs(claimed - value) >= 0.005 && capWords && CAP_WORDS.test(capWords) && inOwnCell
        && moneyCapPrinted(capWords, claimed, curOf(source.page).declared, curOf(source.page).mixed) && printedOnOwnRow(ownRow, claimed)
        && !conditions.some((c) => flat(c).includes(flat(capWords)) || printsNumber(c, claimed)))
        conditions.push(capWords.trim());
    }
    if (cap != null && capSource && scaled(capSource, cap)) {
      out.dropped.push({ what: label, why: `cap ${cap} is printed in thousands or millions; no amount is worked out for it` });
      cap = null; capSource = null; capUnread = true;
    }
    const capCurrency = cap != null && capSource ? capFigureCurrency(capSource.excerpt, cap, bareOf(capSource.page)) : null;
    // Day counts are figures too: one the quote does not print is not kept.
    const day = (v: unknown) => { const n = int(v); return n != null && printedIn(source, n) && printedOnOwnRow(ownRow, n) ? n : null; };
    // "Payable after the 10th day" is first paid on day 11: the same day, worded from the day before (live run 23 Oct, B3).
    // The first paid day the quote states, parsed once as a number, is the row's: "after the 10th day" is day 11, "from day
    // 1" is day 1, whatever the reading said (live run 23 Oct, B3; TE #108 B2, B4). A quote that states two is none; one
    // that states none keeps the reading's day when it is printed.
    const firstDay = (v: unknown) => { const printed = pays === "per_day" || int(v) != null ? startDay(source.excerpt) : undefined; return printed === undefined ? day(v) : printed; };
    const fromDay = firstDay(b.fromDay), maxDays = day(b.maxDays);
    const at = placed.get(source);
    const lines = at ? (() => {
      const text = pageText(source.page), from = text.lastIndexOf("\n", at.start - 1) + 1, to = lineEndAt(text, at.end);
      const prevFrom = from > 0 ? text.lastIndexOf("\n", from - 2) + 1 : -1;
      return { rowText: text.slice(from, to), nextLine: to < text.length ? text.slice(to + 1, lineEndAt(text, to + 1)) : "",
        prevLine: prevFrom >= 0 ? text.slice(prevFrom, from - 1) : "", ...ownWords(text, source.excerpt, benefit) };
    })() : null;
    const columnMarks = str(b.column) ? headingMarks(pageText(source.page), str(b.column)!) : [];
    const kind = limitKind({ benefit, section: str(b.section), quote: source.excerpt, sentence: at ? quoteSentence(pageText(source.page), at.start, at.end) : null });
    // Only on a page whose rows print their own status, as another row's "In Force" shows: a condition cell of a wording's
    // table ("Lapsed (within 12 months)", "Cancelled (within 14 days)") is never a benefit's status (Critic on PR 1247).
    const rowStatus = (printsInForceRow(pageText(source.page)) ? notInForceOnPage(pageText(source.page), source.excerpt, [benefit]) : null)
      ?? (out.kind === "personal_proof" && value != null ? notTakenOnPage(pageText(source.page), source.excerpt) : null);
    out.benefits.push({ section: str(b.section), column: str(b.column), benefit, pays, value, period, basis, ...(range ? { range: range.words } : {}), ...(rowStatus ? { notInForce: rowStatus } : {}), asOf: dateOnPage(str(b.asOf), pageText(source.page)),
      percentOf, baseAmount, baseQuote: str(b.baseQuote), cap, capQuote: cap != null ? str(b.capQuote) : null,
      fromDay, maxDays, conditions: kind === "benefit_cap" && !conditions.includes(source.excerpt) ? [...conditions, source.excerpt] : conditions,
      page: source.page, quote, source, currency, baseSource, capSource, capUnread, droppedConditions, combinedLimit: kind === "combined",
      limitsHeading: LIMITS_HEADING.test(str(b.section) ?? ""), ...(capCurrency ? { capCurrency } : {}), ...(columnMarks.length ? { columnMarks } : {}),
      ...(ownShareNamed ? { ownShareNamed } : {}), ...(baseFromWords && percentOf === "sum_insured" ? { baseFromWords, ...(shareSentence ? { shareSentence } : {}) } : {}), ...(falls ? { startingSum: true as const } : {}), ...(valueScaled ? { inThousands: true as const } : {}), ...(stepFor(source.page) ? { ageStep: stepFor(source.page)! } : {}), ...(paymentSchedule && pays === "words" ? { paymentSchedule } : {}), ...(lines ?? {}), ...(childLimit ? { childLimit } : {}), ...(childNote ? { childNote } : {}),
      ...(b.forWhom === "each_named_insured" || b.forWhom === "some_insured" ? { forWhom: b.forWhom } : {}),
      // Only a value row (a table of values by year) keeps its age or year: an age limit on an ordinary benefit ("Death or
      // TPD before age 70") is never a year the row is printed for (Critic MED-8).
      ...valueAt(b, source.excerpt, pageText(source.page)),
      ...(lineLife.has(b) ? { lineLife: lineLife.get(b)! } : {}),
      ...(fromCoverLine.has(b) ? { coverLine: true } : {}) });
  }
  out.benefits = byYearOnly(out.benefits);
  out.benefits = foldChildColumns(out.benefits, out.dropped);
  Object.assign(out, lifeNotesOf(doc.pages, { ...out, kind: o.notesKind ?? out.kind, insurer: str(d.insurer) }));
  for (const b of out.benefits) if (b.forWhom === "each_named_insured" && eachPersonLine(b.rowText ?? b.source.excerpt, b.benefit)
    && noOneLeftOut(doc.pages, b.rowText ?? b.source.excerpt, [...out.namedPeople, ...out.covers.map((c) => c.person)])) b.eachPersonOwnLine = true;
  // A joint home, car or pet plan's row is the thing's own. Printed twice, whose or which it is isn't known.
  const thing = out.kind === "personal_proof" ? oneThing(doc.pages, out.covers, out.product, out.namedPeople) : null;
  if (thing) for (const b of out.benefits) if (b.forWhom == null && thingRow(b, thing, [...out.namedPeople, ...(doc.people ?? [])]) && out.benefits.filter((x) => flat(x.benefit) === flat(b.benefit)).length === 1) b.thing = thing;
  const own = out.kind === "personal_proof" ? payPartLines(doc.pages, [...out.namedPeople, ...out.covers.map((c) => c.person ?? "")]) : [];
  if (own.length) out.payPart = own;
  // "An early stage payment is taken off the major stage amount.": on both rows, so the two are not taken as one sum.
  const names = [...new Set([...out.benefits.map((b) => b.benefit), ...out.covers.map((c) => c.cover ?? "")])].filter(Boolean);
  const ties = takenOffSentences(doc.pages, { product: out.product, people: [...out.namedPeople, ...out.covers.map((c) => c.person ?? ""), ...(doc.people ?? [])], benefits: names });
  if (ties.length) for (const b of out.benefits) for (const said of takenOffFor(b.benefit, names, ties, { benefits: out.benefits.map((x) => x.benefit), line: b.rowText ?? b.source.excerpt })) if (!b.conditions.some((c) => flat(c).includes(flat(said)))) { b.conditions = [...b.conditions, said]; b.quoted = [...(b.quoted ?? []), said]; }
  // "Payable only if death happens after the first 12 months." on the line under the amount.
  if (out.kind === "personal_proof") for (const b of out.benefits) {
    const said = b.value != null || b.pays === "as_charged" ? lineBelow(b, doc.pages, out.benefits.map((x) => x.benefit), [...out.namedPeople, ...out.covers.map((c) => c.person ?? ""), ...(doc.people ?? [])]) : null;
    // The row's own, as if the reading had kept it: Home and every total take it as a condition (Critic).
    if (said) b.conditions = [...b.conditions, said];
  }
  return out;
}

/** The row's own words print this period for its limit: "a year", "per annum", "each policy year", "annual", "yearly",
 * "p.a." for a year; "a month", "monthly" for a month; and so on. Words only, never the reader's say-so. */
// A limit's period counts only when it qualifies THIS figure (Critic on #988): printed right after it ("up to S$20,000 a
// year", "S$20,000 per policy year") or as the limit's own label right before it ("Annual limit: S$20,000"). Period words
// elsewhere in the row ("S$300 monthly benefit up to S$20,000", "premium payable yearly") belong to something else, and
// "per year of age" / "every month after the first" are not a limit's period. The figure must be printed once.
const LIMIT_PERIOD_AFTER: Record<string, string> = {
  year: String.raw`(?:a|per|each|every|any\s+one)\s+(?:policy\s+|calendar\s+)?year|per\s+annum|annually|yearly|p\.\s?a\.?(?![a-z])`,
  half_year: String.raw`(?:every|each|per)\s+(?:six\s+months|half[\s-]?year)|half[\s-]?yearly|semi[\s-]?annually|six[\s-]?monthly`,
  quarter: String.raw`(?:a|every|each|per)\s+(?:quarter|three\s+months)|quarterly`,
  month: String.raw`(?:a|per|each|every)\s+month|monthly`,
  week: String.raw`(?:a|per|each|every)\s+week|weekly`,
};
const LIMIT_PERIOD_LABEL: Record<string, string> = {
  year: String.raw`annual|yearly|per\s+annum|(?:policy|calendar)\s+year(?:'s)?`,
  half_year: String.raw`half[\s-]?yearly|semi[\s-]?annual|six[\s-]?monthly`,
  quarter: String.raw`quarterly`,
  month: String.raw`monthly`,
  week: String.raw`weekly`,
};
// After the period: nothing that turns it into something else ("of age", "after the first", "for the first 3 months").
const NOT_A_LIMIT_PERIOD = /^\s*(?:of\b|after\b|for\s+the\s+first\b|thereafter\b|from\s+the\b)/i;
const NUMBER = /(?<![\d.,])\d[\d,]*(?:\.\d+)?(?![\d,]*\d)/g;
export function limitPeriodPrinted(period: string, text: string | null | undefined, value: number | null | undefined): boolean {
  const after = LIMIT_PERIOD_AFTER[period], label = LIMIT_PERIOD_LABEL[period];
  if (!after || !label || !text || value == null) return false;
  const at = [...text.matchAll(NUMBER)].filter((m) => Math.abs(Number(m[0].replace(/,/g, "")) - value) < 0.005);
  if (at.length !== 1) return false;
  const money = anyMoneyFigures(text);
  const figure = money.find((f) => f.index <= at[0].index! && at[0].index! < f.index + f.length);
  const from = figure ? figure.index : at[0].index!, to = figure ? figure.index + figure.length : at[0].index! + at[0][0].length;
  const tail = text.slice(to, to + 40);
  const m = new RegExp(String.raw`^\s*[,(]?\s*(?:${after})(?![a-z])`, "i").exec(tail);
  if (m && !NOT_A_LIMIT_PERIOD.test(tail.slice(m[0].length))) return true;
  // A currency printed apart from a bare figure ("SGD 20,000") is taken off first, case-sensitive: "of age" is no code.
  const head = text.slice(Math.max(0, from - 50), from).replace(new RegExp(String.raw`(?:\b(?:${ISO_CODES})|[A-Z]{0,2}\p{Sc})\s?$`, "u"), "");
  // "Annual limit: S$20,000", and "Limit per policy year: S$20,000" / "Maximum per year S$20,000" (TE2 on PR 988).
  return new RegExp(String.raw`\b(?:(?:${label})\s+(?:aggregate\s+|overall\s+|benefit\s+)?(?:limit|maximum|cap|deductible|excess)|(?:limit|maximum|max|cap|deductible|excess)\s+(?:${after}))\)?\s*(?:of\s+|is\s+|:\s*|-\s*|–\s*)?(?:up\s+to\s+)?$`, "iu").test(head);
}

