/**
 * What a benefit's own printed line says beside its amount, when the reading brought back the amount without it. "Monthly
 * benefit: S$4,000 or 75% of salary, whichever is lower" showed as "S$4,000", and "Medical expenses overseas: S$500,000
 * (S$150,000 if aged 70 or over)" as "S$500,000". The reading is asked for a row's conditions, but nothing noticed when it
 * left one out. The words are shown under the amount as printed; no amount is changed or worked out, and Ask and the claim figures
 * go on reading the line themselves. Pure.
 *   Test: scripts/benefit-table/line-qualifier-test.ts
 */
import { anyMoneyFigures } from "@/lib/format/currency";

const NUMBER = String.raw`(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve)`;
/** Words that limit an amount, beside it on its own line. A closed list: "a year" or "per visit" is the figure's own unit. */
const LIMITS = new RegExp([
  String.raw`\bwhichever\b`, String.raw`\b(?:only\s+)?if\b`, String.raw`\b(?:unless|until|provided|except|excluding|subject\s+to|less|minus|after|when|only|once)\b`,
  String.raw`\b(?:for|up\s+to|max(?:imum)?(?:\s+of)?|limited\s+to)\s+${NUMBER}\s+\p{L}+`, String.raw`\b(?:limited\s+to|max(?:imum)?(?:\s+of)?|up\s+to)\s+(?:\p{Sc}|[A-Z]{1,3}\p{Sc})`,
  String.raw`\b${NUMBER}\s+(?:visits?|times?|claims?|items?|days?)\s+(?:a|per|each|every)\b`, String.raw`\b(?:from|after)\s+the\s+\d{1,3}(?:st|nd|rd|th)\b`, String.raw`\bfrom\s+(?:day|age)\s+\d`,
  String.raw`\b(?:aged?|below|above|under|over)\s+\d{1,3}\b`, String.raw`\d(?:\.\d+)?\s?%`, String.raw`\b(?:co-?insurance|co-?payment|deductible|excess)\b`, String.raw`\bfor\s+(?:each|every)\s+(?:full\s+)?\d`,
].join("|"), "giu");
const flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").trim();
const LONGEST = 240;

/** The line's words beside `amount`, or null when it prints no limit or the row already says each one. `said`: the row's
 * name, conditions and what its figure already shows. A table line is read by the one cell that prints the amount: another
 * column's figure is another plan's. */
export function lineQualifier(line: string | null | undefined, benefit: string, amount: number, said: readonly string[]): string | null {
  const cells = (line ?? "").split("\t").filter((c) => anyMoneyFigures(c).some((f) => Math.abs(f.value - amount) < 0.005));
  if (cells.length !== 1) return null;
  const cell = cells[0].replace(/\s+/g, " ").trim(), name = benefit.replace(/\s+/g, " ").trim();
  const own = cell.toLowerCase().startsWith(name.toLowerCase()) ? cell.slice(name.length).replace(/^\s*[:\-\u2013\u2014|]\s*/, "").trim() : cell;
  if (!own || own.length > LONGEST) return null;
  const known = said.map(flat).join(" | ");
  // "Up to S$600" straight before the row's own amount is the figure itself.
  const left = [...own.matchAll(LIMITS)].filter((m) => {
    const rest = own.slice(m.index);
    if (/^(?:up\s+to|max(?:imum)?(?:\s+of)?|limited\s+to)\s/i.test(m[0]) && Math.abs((anyMoneyFigures(rest)[0]?.value ?? NaN) - amount) < 0.005) return false;
    return !known.includes(flat(rest.slice(0, m[0].length + 14)).split(" ").slice(0, 4).join(" "));
  });
  // A second amount with its own words: "S$10,000 (S$5,000 for pre-existing conditions)", "S$5,000 total, S$500 per item".
  const figures = anyMoneyFigures(own), words = figures.reduceRight((t, f) => t.slice(0, f.index) + " " + t.slice(f.index + f.length), own);
  const second = /\p{L}{3,}/u.test(words) && figures.some((f) => Math.abs(f.value - amount) >= 0.005 && !said.some((t) => anyMoneyFigures(t).some((x) => x.value === f.value)));
  return left.length || second ? own : null;
}
