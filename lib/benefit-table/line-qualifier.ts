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

/** What the words stand beside: an amount, the share a row pays ("80%"), or "As charged". */
export type Beside = number | { percent: number } | "as_charged";
const AS_CHARGED = /\bas\s+charged\b/i;
const holds = (cell: string, what: Beside) => typeof what === "number" ? anyMoneyFigures(cell).some((f) => Math.abs(f.value - what) < 0.005)
  : what === "as_charged" ? AS_CHARGED.test(cell) : [...cell.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].some((m) => Number(m[1]) === what.percent);
/** Columns run together with spaces ("S$500 S$800 if referred"): whose words follow can't be told. */
const runTogether = (cell: string, what: Beside) => { const f = anyMoneyFigures(cell);
  return typeof what === "number" && f.some((x, i) => i > 0 && /^[\s|\-\u2013\u2014]*$/.test(cell.slice(f[i - 1].index + f[i - 1].length, x.index)) && [x, f[i - 1]].some((y) => Math.abs(y.value - what) < 0.005)); };

/** The line's words beside `what`, or null when it prints no limit or the row already says each one. `said`: the row's
 * name, conditions and what its figure already shows. A table line is read by the one cell that prints it: another
 * column's figure is another plan's. */
export function lineQualifier(line: string | null | undefined, benefit: string, what: Beside, said: readonly string[]): string | null {
  const cells = (line ?? "").split("\t").filter((c) => holds(c, what));
  if (cells.length !== 1 || runTogether(cells[0], what)) return null;
  const cell = cells[0].replace(/\s+/g, " ").trim(), name = benefit.replace(/\s+/g, " ").trim();
  const own = name && cell.toLowerCase().startsWith(name.toLowerCase()) ? cell.slice(name.length).replace(/^\s*[:\-\u2013\u2014|]\s*/, "").trim() : cell;
  if (!own || own.length > LONGEST) return null;
  const known = said.map(flat).join(" | "), amount = typeof what === "number" ? what : NaN;
  const left = [...own.matchAll(LIMITS)].filter((m) => {
    const rest = own.slice(m.index);
    // "Up to S$600" straight before the row's own amount is the figure itself, and so is the row's own share.
    if (/^(?:up\s+to|max(?:imum)?(?:\s+of)?|limited\s+to)\s/i.test(m[0]) && Math.abs((anyMoneyFigures(rest)[0]?.value ?? NaN) - amount) < 0.005) return false;
    if (typeof what === "object" && /%$/.test(m[0]) && holds((own.slice(0, m.index).match(/[\d.]*$/)?.[0] ?? "") + m[0], what)) return false;
    return !known.includes(flat(rest.slice(0, m[0].length + 14)).split(" ").slice(0, 4).join(" "));
  });
  // A second amount with its own words: "S$10,000 (S$5,000 for pre-existing conditions)", "S$5,000 total, S$500 per item".
  const figures = anyMoneyFigures(own), words = figures.reduceRight((t, f) => t.slice(0, f.index) + " " + t.slice(f.index + f.length), own);
  const second = typeof what === "number" && /\p{L}{3,}/u.test(words) && figures.some((f) => Math.abs(f.value - amount) >= 0.005 && !said.some((t) => anyMoneyFigures(t).some((x) => x.value === f.value)));
  return left.length || second ? own : null;
}

type Sum = { sumInsured: number | null; cover: string; fallingWords?: string | null; agedWords?: string | null; paidPart?: unknown; source: { documentId: string; page: number; excerpt: string } };
/** The same for a cover's own sum: "Death benefit: S$200,000 (S$100,000 in the first year)" showed as "S$200,000". Only words
 * that carry straight on from the sum in small letters, a comma or a bracket: a schedule's next column ("S$200,000 Age 65
 * S$1,234.00") is its term or premium. Null where a row under the card prints that line, or the card says it already. */
export function sumQualifier(cover: Sum, rows: readonly { source: { documentId: string; page: number; excerpt: string } }[]): string | null {
  const line = cover.source.excerpt, sum = cover.sumInsured;
  if (sum == null || !line || cover.fallingWords || cover.agedWords || cover.paidPart) return null;
  if (rows.some((r) => r.source.documentId === cover.source.documentId && r.source.page === cover.source.page && flat(r.source.excerpt) === flat(line))) return null;
  const cell = line.split("\t").find((c) => holds(c, sum)) ?? "", at = anyMoneyFigures(cell).find((f) => Math.abs(f.value - sum) < 0.005);
  if (!at || !/^\s*(?:[(,;]\s*\S|(?:less|or|if|until|after|only|subject|unless|provided|per|for|reducing|falling|with|on|when|except|excluding|in|and)\b)/.test(cell.slice(at.index + at.length))) return null;
  return lineQualifier(line, /^([^:\d]{2,60}):/.exec(cell.trim())?.[1] ?? "", sum, [cover.cover]);
}
