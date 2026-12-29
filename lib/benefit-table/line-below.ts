/** The sentence printed straight under a benefit that limits it, where the reading kept no word of it: "Funeral benefit: S$8,000" and, on the
 * next line, "Payable only if death happens after the first 12 months." showed as a plain S$8,000. Quoted whole as one of the row's
 * conditions; no amount is changed or worked out. Closed openings only, and only where the sentence can be about no other benefit: it stands
 * between this row and the next one, it says "this benefit", or the document prints one benefit. Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";
import { printedDay, singaporeDay } from "./dates";

const flat = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " ").trim();
const PAID = String.raw`(?:payable|paid)`;
/** "12 months", "third day", "4th day". */
const COUNT = String.raw`(?:\d{1,3}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|tenth|two|three|four|five|six|seven|ten|twelve)\b`;
/** It names the row itself. */
const THIS = /^(?:this|the)\s+(?:benefit|amount|sum)\b/iu;
const OPENS = new RegExp([
  String.raw`(?:only\s+|not\s+)?${PAID}\s+(?:only\b|once\b|if\b|after\s+(?:the\s+first\s+)?${COUNT}|from\s+(?:the\s+${COUNT}|day\s+\d|age\s+\d)|until\s+(?:age\b|you\b|the\s+age\b)|up\s+to\s+(?:age\b|${COUNT})|for\s+(?:up\s+to|at\s+most|a\s+maximum|no\s+more|${COUNT}|the\s+first)\b|at\s+(?:most|half)\b)`,
  String.raw`not\s+${PAID}\s+(?:for|in|within|during|when|until)\b`,
  String.raw`this\s+(?:benefit|amount|sum)\s+(?:is|will\s+be|can\s+be)\s+(?:only\s+|not\s+)?${PAID}\b`,
  String.raw`we\s+(?:only\s+|do\s+not\s+|will\s+not\s+|will\s+(?:only\s+)?)?pay\s+(?:this\s+(?:benefit\s+)?|it\s+)?(?:half|only|once|from|if|when|after|until|up\s+to|for\s+(?:up\s+to|at\s+most|the\s+first)|in\s+the\s+first|within)\b`,
  String.raw`payments?\s+(?:will\s+)?(?:start|begin|stop|end)s?\s+(?:only\s+)?(?:after|at|on|from|when|if|once)\b`,
  String.raw`(?:the\s+)?first\s+(?:\d{1,3}|two|three|four|five|six|seven|ten)\s+(?:days?|weeks?|months?)\s+(?:is|are)\s+not\s+(?:${PAID}|covered)\b`,
  String.raw`(?:you\s+can\s+claim\s+(?:this\s+)?)(?:only\s+)?once\b`,
].map((x) => `^${x}`).join("|"), "iu");
/** "Payable from 1 March 2030.": a day still to come limits it, one already past does not (Critic). */
const opens = (l: string) => {
  const from = /^(?:only\s+)?(?:payable|paid)\s+(?:only\s+)?from\s+([^.]*\d{4})\.$/iu.exec(l)?.[1], day = from ? printedDay(from) : null;
  return day != null ? day > singaporeDay(new Date()) : OPENS.test(l);
};
/** About the whole paper, its price or another part of it: whose words they are can't be told. */
const NOT_THE_ROW = /\b(?:premiums?|instal?ments?|bonus(?:es)?|riders?|plans?|polic(?:y|ies)|options?|these|those|all\s+(?:benefits?|amounts?|claims?)|benefits|amounts|sums|limits|above|following|below|loans?|each\s+insured|insured\s+persons?|spouse|child(?:ren)?|section|clause|page|example|interest|surrender|cash\s+value)\b/iu;
const ROW = /^\p{L}[^\t:]{2,60}(?:\s*:\s*|\t\s*)(?:(?:up\s+to|maximum(?:\s+of)?)\s+)?(?:[A-Z]{0,3}\p{Sc}|[A-Z]{3}\s?\d|as\s+charged|\d+\s?%)/iu;

type Row = { benefit: string; column: string | null; conditions: string[]; rowText?: string; source: { page: number; excerpt: string } };
/** The sentence below this row, or null. `benefits`: every row's name; `people`: everyone named. */
export function lineBelow(b: Row, pages: readonly { page: number; text: string }[], benefits: readonly string[], people: readonly string[]): string | null {
  if ((b.column ?? "").trim() || !b.rowText) return null;
  const lines = String(pages.find((p) => p.page === b.source.page)?.text ?? "").split("\n").map((l) => l.replace(/ +/g, " ").trim()).filter(Boolean);
  const row = b.rowText.split("\n").at(-1)!.replace(/ +/g, " ").trim(), at = lines.indexOf(row);
  if (at < 0 || lines.lastIndexOf(row) !== at || !ROW.test(row)) return null;
  // Whole, over at most two lines: "Payable only if death happens after" / "the first 12 months."
  let said = lines[at + 1] ?? "", after = at + 2;
  if (opens(said) && !/[.]$/.test(said) && /^\p{Ll}|^\d/u.test(lines[after] ?? "") && /[.]$/.test(lines[after])) said = `${said} ${lines[after++]}`;
  if (!opens(said) || !/\p{L}[.]$|\d[.]$/u.test(said) || said.length > 180 || said.includes("\t") || /[.;]\s+\p{Lu}/u.test(said) || NOT_THE_ROW.test(said) || anyMoneyFigures(said).length) return null;
  const words = new Set(flat(said).split(" ")), names = people.flatMap((p) => flat(p).split(" ")).filter((w) => w.length > 1);
  if (names.some((w) => words.has(w))) return null;
  // Another benefit's name in it: "Payable only if the hospital cash is claimed". One word ("Death") may be the event itself.
  const own = flat(b.benefit), others = [...new Set(benefits.map(flat))].filter((x) => x && x !== own);
  if (others.some((x) => x.includes(" ") && ` ${flat(said)} `.includes(` ${x} `))) return null;
  const rows = lines.filter((l) => ROW.test(l) && !/^(?:(?:monthly|yearly|annual|total)\s+)?premiums?\b/iu.test(l)).length;
  if (!(ROW.test(lines[after] ?? "") || THIS.test(said) || (rows === 1 && !others.length))) return null;
  // The reading has it, in the paper's words or its own.
  const figures = (t: string) => new Set(flat(t).match(/\d+/g) ?? []), printed = figures(said);
  // One that lacks a number the sentence prints ("Payable only if death happens") or has another says less, or something else.
  const has = b.conditions.some((c) => { const kept = figures(c); if ([...printed].some((n) => !kept.has(n))) return false; const w = flat(c).split(" ").filter((x) => x.length > 2 || /\d/.test(x)); return flat(c).includes(flat(said)) || (w.length > 1 && w.filter((x) => words.has(x)).length / w.length >= 0.6); });
  return has ? null : said;
}
