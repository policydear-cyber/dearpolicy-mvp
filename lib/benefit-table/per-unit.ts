/** The unit a row's printed figure is a limit for, printed straight after it: "Up to S$25,000 per disability",
 * "S$2,000 per accident", "S$500 each visit". It changes what the figure means (once per disability, not once in all), so it
 * is the row's qualifier and is never dropped (TE2 on PR 983: Coverage showed "Up to S$25,000" alone). Only right after
 * the row's own figure: a closed list of units, or a short plain phrase that runs to the end of its cell ("each article"); a day, a week, a month or a year is the figure's period, shown
 * elsewhere. Returns the printed words ("per disability"), or null. Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";

const UNIT = String.raw`(?:(?:per|each|any\s+one|for\s+each)\s+(?:disability|accident|injury|illness|sickness|disease|claim|event|occurrence|incident|admission|hospitali[sz]ation|confinement|visit|consultation|trip|journey|fracture|surgery|operation|lifetime|condition)s?\b|an?\s+(?:visit|consultation|session|admission|trip|claim|event|accident|stay)\b(?=\s*(?:$|[\n\t|.,;()]))|(?:per|each)\s+stay\b)`;
// Not when the unit runs on ("per event of terrorism", "per accident or illness"): the words after it are part of it.
const AFTER = new RegExp(String.raw`^\s*(?:\(\s*)?(${UNIT})(?!\s+(?:of|or|and)\b)`, "i");

// Any other short phrase, in plain small words up to the end of its cell or clause. Never a time (the figure's period), nor a
// phrase that joins, limits or points elsewhere ("each with an excess", "per policy terms").
const PHRASE = /^\s*\(?\s*((?:[Pp]er|[Ee]ach|[Ee]very|[Aa]ny\s+one|[Ff]or\s+(?:each|every|any\s+one))(?:\s+[a-z][a-z'\u2019-]*){1,3})\s*(?=$|[\n\t|.,;)])/;
const NOT_A_UNIT = /\b(?:hours?|days?|nights?|weeks?|months?|quarters?|years?|annum|and|or|of|the|with|without|if|when|where|that|which|to|for|from|in|on|at|by|as|up|under|after|before|than|subject|not|no|except|exclud\w*|only|terms?|policy|plan|schedule|certificate|list|clause|endorsement|section|table|page|note|agreed|agreement|approval|attached|our|your|time|premiums?|cent|child(?:ren)?|persons?|insureds?|adults?|members?|employees?|dependants?|dependents?|spouse|life|lives|family)\b/i;
/** Who the limit is for ("each person", "per person per trip"): said only where the row's own qualifier does not say it. */
const PEOPLE_UNIT = String.raw`(?:per|each|for\s+each|any\s+one)\s+(?:insured\s+|eligible\s+|covered\s+|named\s+)?(?:person|child|adult|member|employee|dependant|dependent|passenger|guest|family\s+member|traveller)`;
// To the end of its cell or clause: "per person aged 70+" is another limit than "per person" (Critic on #1529).
const PEOPLE = new RegExp(String.raw`^\s*(?:\(\s*)?(${PEOPLE_UNIT}(?:,?\s+${UNIT})?)\s*(?=$|[\n\t|.,;)])`, "i"), SET = /^\s*(?:\(\s*)?((?:per|each|any\s+one)\s+(?:pair|set)(?:\s+or\s+(?:pair|set))?)\s*(?=$|[\n\t|.,;)])/i;
export const isPeopleUnit = (unit: string) => new RegExp(`^${PEOPLE_UNIT}`, "i").test(unit);

/** Nothing but closing punctuation follows the unit in its cell, and the next line starts a row of its own: "per person" / "aged 70+",
 * "per article, limited to 3 articles" and "per person" / "(maximum S$5,000 per family)" are other limits (Critic on #1529). */
function unitEnds(after: string, next: string | null | undefined): boolean {
  const [line, ...more] = after.split("\n");
  if (/^[\s.;)]*[\t|]/.test(line)) return true;
  if (!/^[\s.;)]*$/.test(line)) return false;
  const below = (more.length ? more.join("\n") : next ?? "").trimStart();
  return !/^[a-z(,;+&\u2013\u2014-]/.test(below) && !/^(?:or|and|max(?:imum)?|limit(?:ed)?|subject|aged|up\s+to)\b/i.test(below);
}
export function printedPerUnit(text: string | null | undefined, amount: number | null | undefined, next?: string | null): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  // One printing of the figure only: two (another column, another row on the same line) could each carry a different unit.
  if (hits.length !== 1) return null;
  const rest = text.slice(hits[0].index + hits[0].length);
  const m = AFTER.exec(rest);
  // "S$1,500 | each claim S$300": the next cell's own words about its own figure.
  if (m) return /^\s*[\t|]/.test(rest) && moneyLeft(rest.replace(/^\s*[\t|]\s*/, "")) ? null : m[1].replace(/\s+/g, " ");
  const p = SET.exec(rest) ?? PHRASE.exec(rest);
  return p && !moneyLeft(rest) && unitEnds(rest.slice(p[0].length), next) && (SET.test(rest) || !NOT_A_UNIT.test(p[1].replace(/^for\s+/i, ""))) ? p[1].replace(/\s+/g, " ") : null;
}
/** A limit for one day ("up to S$900 a day"): the reader keeps no such period on a limit, and without it the figure
 * reads as the most in all (TE2 round 187). Never a rate that changes ("for the first 10 days", "then S$50"), nor a day that is part of
 * something else ("per day of delay", "per day surgery"); a number of days after it is a limit of its own, kept with the row. */
export function printedPerDay(text: string | null | undefined, amount: number | null | undefined): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  if (hits.length !== 1) return null;
  const rest = text.slice(hits[0].index + hits[0].length), m = /^\s*(?:\(\s*)?((?:a|per|each|every|for\s+each)\s+day)\b/i.exec(rest);
  // Closed: the day ends the cell, or only a number of days follows. "per day surgery", "every day except weekends" are not this.
  return m && !moneyLeft(rest) && /^\s*\)?\s*(?:$|[.\n\t|](?!\d)|[,;(]?\s*(?:for\s+)?(?:up\s+to|max(?:imum)?\.?(?:\s+of)?)\s+\d{1,4}\s+days\b)/i.test(rest.slice(m[0].length)) ? m[1].replace(/\s+/g, " ").toLowerCase() : null;
}
/** Never read across a tab, a line break or a run of spaces: "Death benefit | S$100,000 | Monthly | S$50" prints how often the
 * premium is paid (Critic on #1588). */
/** How often an amount is paid, when the reading brought it back as one sum: "S$1,400 weekly", "S$3,500 p.m.", "S$600/day",
 * "S$200 for each day in hospital" all showed as the bare amount. Only the words straight after the figure, and only where they end
 * the cell, or a length, a comma or a bracket follows: "per year of service", "a month after the first" are something else. */
const HOW_OFTEN: [RegExp, string][] = [
  [/^(?:daily|\/\s*day|(?:for\s+)?(?:a|per|each|every)\s+(?:full\s+)?day)\b/i, "a day"], [/^(?:weekly|\/\s*(?:week|wk)|(?:for\s+)?(?:a|per|each|every)\s+(?:full\s+)?(?:week|wk))\b/i, "a week"],
  [/^(?:monthly\b|p\.\s?m\.?(?![a-z])|\/\s*(?:month|mth)\b|(?:for\s+)?(?:a|per|each|every)\s+(?:full\s+)?(?:month|mth)\b)/i, "a month"],
  [/^(?:(?:per|each|every)\s+(?:policy|calendar)\s+year)\b/i, ""], [/^(?:(?:yearly|annually|per\s+annum|\/\s*(?:year|yr)|(?:a|per|each|every)\s+(?:year|yr))\b|p\.\s?a\.?(?![a-z]))/i, "a year"],
];
const OFTEN_ENDS = /^\s*(?:$|[.,;)(\n\t|](?!\d)|(?:for\s+)?(?:up\s+to|max(?:imum)?\.?(?:\s+of)?)\s+\d|(?:for|till|until)\s+(?:\d|age\b)|(?:(?:you\s+are|spent)\s+)?in\s+(?:a\s+)?hospital\b\s*(?:$|[.,;)]))/i;
export function printedHowOften(text: string | null | undefined, amount: number | null | undefined): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  if (hits.length !== 1) return null;
  const rest = text.slice(hits[0].index + hits[0].length).replace(/^ ?\(? ?/, "");
  if (/[,.]\s*$/.test(text.slice(hits[0].index, hits[0].index + hits[0].length)) || moneyLeft(rest)) return null;
  for (const [words, said] of HOW_OFTEN) { const m = words.exec(rest); if (m) return OFTEN_ENDS.test(rest.slice(m[0].length)) ? said || m[0].replace(/\s+/g, " ").toLowerCase() : null; }
  return null;
}
/** The rest of the cell prints another amount ("each article, S$5,000 in all"): the unit alone would hide the total. */
const moneyLeft = (rest: string) => anyMoneyFigures(rest.split(/[\n\t|]/)[0]).length > 0;
export function printedPerPerson(text: string | null | undefined, amount: number | null | undefined, next?: string | null): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  if (hits.length !== 1) return null;
  const rest = text.slice(hits[0].index + hits[0].length);
  const m = PEOPLE.exec(rest);
  return m && !moneyLeft(rest) && unitEnds(rest.slice(m[0].length), next) ? m[1].replace(/\s+/g, " ") : null;
}
