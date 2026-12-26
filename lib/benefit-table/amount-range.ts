/**
 * An amount printed as a range: "Surgery: S$500 - S$5,000", "between S$500 and S$5,000". The dash and "between" forms read as two
 * plans' figures, and the whole benefit was hidden (TE2 round 209). Its higher end is the most it pays, so the row says "Up to" that
 * and keeps the range beside it (line-qualifier.ts). Pure.
 */
import { anyMoneyFigures } from "@/lib/format/currency";

/** What joins the two ends, in one cell: a wider gap round the dash is an empty cell between two columns ("S$500   -   S$5,000"). */
export const RANGE_JOIN = /^ ?(?:to|-|\u2013|\u2014) ?$/i;
/** Two plans', people's or times' amounts, or an amount that changed or grows: not one range. */
const NOT_ONE = /\b(?:plans?|options?|tiers?|class|levels?|adults?|child(?:ren)?|spouse|basic|standard|premier|gold|silver|bronze|platinum|previous(?:ly)?|formerly|increas\w*|rais\w*|chang\w*|ris(?:es?|ing|en)|gr[eo]w\w*|upgrad\w*|revis\w*|amend\w*|step\w*|over\s+\d+|each\s+(?:policy\s+)?year\s+until|deductible|excess|premiums?|salary|income\s+of|if\s+you\s+earn|bills?\s+(?:of|between|from)|claims?\s+(?:of|between|from))\b/i;

/** The two ends of the only amounts on this line, where the line prints them as one range and `value` is one of them. */
export function amountRange(line: string, value: number): { low: number; high: number } | null {
  const figures = anyMoneyFigures(line).map((f) => ({ ...f, end: f.index + line.slice(f.index, f.index + f.length).replace(/[,.\s]+$/, "").length }));
  if (figures.length !== 2 || NOT_ONE.test(line)) return null;
  const [a, b] = figures, gap = line.slice(a.end, b.index), sign = (f: typeof a) => /^[^\d]*/.exec(line.slice(f.index, f.end))![0].trim().toUpperCase();
  if (!(a.value < b.value) || !sign(a) || sign(a) !== sign(b) || ![a.value, b.value].some((v) => Math.abs(v - value) < 0.005)) return null;
  const between = /^ and $/i.test(gap) && /\bbetween $/i.test(line.slice(0, a.index));
  return between || RANGE_JOIN.test(gap) ? { low: a.value, high: b.value } : null;
}

/** The range a quote prints, read on the page's own line: a quote closes up the gaps, and "S$500    -    S$5,000" is two columns with
 * an empty one between them. */
export function printedRange(quote: string, page: string, value: number): { low: number; high: number } | null {
  const close = (t: string) => t.replace(/\s+/g, " ").trim();
  for (const line of quote.split("\n").map(close)) {
    const range = amountRange(line, value);
    if (!range) continue;
    const printed = page.split("\n").filter((l) => close(l).includes(line));
    return printed.length && printed.every((l) => amountRange(l, value)) ? range : null;
  }
  return null;
}
