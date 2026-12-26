/**
 * The printed sentence that says a benefit starts later than its policy: "Maternity benefits start 10 months after the start
 * date.", "Not covered in the first 30 days." Coverage prints it beside the benefit; Benefits kept it in the closed Source
 * part, so "Normal delivery: up to S$8,000" read as payable now (TE2 round 185). Only the document's own words, each sentence
 * whole; no end day is worked out and nothing is said about whether it has passed. Pure.
 */
import { anyMoneyFigures } from "@/lib/format/currency";
import { rowDetail, shortFigure, type SummaryRow } from "@/lib/benefit-table/headline";
import { ownWords } from "@/lib/benefit-table/own-words";
import { PRINTED_DATE } from "@/lib/documents/letter-date";

const N = String.raw`(?:\d{1,3}|one|two|three|six|nine|ten|twelve)[\s-]*(?:consecutive\s+|calendar\s+)?(?:days?|weeks?|months?|years?)`;
const LATER = [
  // "start 10 months after the start date", "payable only after 12 months of cover"
  String.raw`\b(?:starts?|begins?|commences?|payable|paid|covered|applies|apply|available)\s+(?:only\s+)?(?:from\s+)?(?:after\s+)?${N}\s+(?:after|from|of)\s+(?:the\s+|your\s+|this\s+)?(?:policy|cover|plan|start|commencement|effective|insurance|issue)`,
  // "not covered in the first 30 days", "No benefit is paid for an illness found in the first 90 days"
  String.raw`\b(?:not|no)\b[^.]*\b(?:in|during|within|for)\s+(?:the|your)\s+first\s+(?:${N}|(?:policy\s+)?year\b)`,
  // "The first 90 days are not covered.", "Cover starts from day 31.", "Maternity cover starts in the second policy year."
  String.raw`^the\s+first\s+${N}\s+(?:of\s+(?:the\s+)?(?:policy|cover)\s+)?(?:is|are)\s+not\s+covered\b`,
  String.raw`\b(?:cover|benefits?)\s+(?:only\s+)?(?:starts?|begins?)\s+(?:from|on)\s+day\s+\d{1,3}\b(?!\s+of\b)`,
  String.raw`\b(?:starts?|begins?|payable|paid|covered)\s+(?:only\s+)?(?:in|from)\s+(?:the|your)\s+(?:second|third|fourth|2nd|3rd|4th)\s+(?:policy\s+)?year\b`,
  String.raw`\b(?:not|no)\b[^.]*\b(?:before|until)\s+${PRINTED_DATE}`,
  // "Waiting period: 10 months", "a 90-day waiting period applies"
  String.raw`\bwaiting\s+period\s*(?:of|is|:)?\s*${N}`, String.raw`\b${N}\s+waiting\s+period`,
].map((s) => new RegExp(s, "iu"));
/** The wait is waived or absent, or the days are a stay's own ("the first 3 days in hospital"). */
const NOT_A_WAIT = /\b(?:no|nil|without|waiv\w*)\s+(?:a\s+|any\s+)?waiting\b|\bwaiting\s+period[^.]*\b(?:waived|does\s+not\s+apply|nil|none)\b|\b(?:in|of)\s+(?:an?\s+|the\s+|your\s+|each\s+)?(?:hospital|stay|admission|confinement|birth|illness|disability|deferment)\b(?=(?:\s+(?:stay|admission))?\W*$)|\bafter\s+(?:birth|discharge)\b/iu;
/** A premium, an excess, a limit or a claim's own deadline is no wait for the benefit, and neither is the cover's end. */
const OTHER_TERM = /\bno\s+(?:\p{L}+\s+)?(?:premiums?|excess|deductible|co-?pay\w*|co-?insurance|limits?|sub-?limits?|(?:check|test|exam\w*|increase|change)s?)\b|\bpolicy\s+anniversary\b|\bclaims?\b[^.]*\b(?:sent|submitted|notified|reported|filed|refused)\b|\bnot\s+(?:be\s+)?(?:end|stop|expire|lapse|cancel)\w*|\b(?:policy|cover|plan)\s+(?:ends?|expires?|lapses?|stops?|is\s+cancelled)\b/iu;

export function startsLater(conditions: readonly (string | null | undefined)[]): string[] {
  const said = conditions.flatMap((c) => (c ?? "").normalize("NFKC").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u)).map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 12 && s.length <= 240 && LATER.some((re) => re.test(s)) && !NOT_A_WAIT.test(s) && !OTHER_TERM.test(s));
  return [...new Set(said)];
}

type TableRow = { benefit: string; column?: string | null; fromSettings?: true; conditions: string[]; besideAmount?: string; youPay?: true; eachPerson?: true; personId?: string; figure: { kind: string; amount?: number }; source: { documentId: string; page: number; excerpt: string } };
type TableRow = { benefit: string; column?: string | null; fromSettings?: true; conditions: string[]; besideAmount?: string; youPay?: true; eachPerson?: true; thing?: string; personId?: string; figure: { kind: string; amount?: number }; source: { documentId: string; page: number; excerpt: string } };
type StoredRow = { documentId: string; benefit: string; amount: number | null; page: number | null; quote: string | null };
const nameOf = (x: string) => x.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The checked benefit table's rows of this very row: the same document, page, name and, where both have one, amount, read from the
 * same printed line. */
function sameRows(row: StoredRow, rows: readonly TableRow[]): TableRow[] {
  const own = nameOf(row.quote ?? "");
  if (!own) return [];
  return rows.filter((r) => r.source.documentId === row.documentId && (row.page == null || r.source.page === row.page) && nameOf(r.benefit) === nameOf(row.benefit)
    && (row.amount == null || r.figure.amount == null || Math.abs(r.figure.amount - row.amount) < 0.005)
    && [nameOf(r.source.excerpt)].some((line) => !!line && (` ${line} `.includes(` ${own} `) || ` ${own} `.includes(` ${line} `))));
}
/** What it keeps beside the row. One schedule can print a benefit once for each person, so where the lines that match don't
 * all say the same wait, whose it is isn't known and nothing is said. */
export function tableConditions(row: StoredRow, rows: readonly TableRow[]): string[] {
  const same = sameRows(row, rows);
  return new Set(same.map((r) => JSON.stringify(startsLater(r.conditions).sort()))).size === 1 ? same[0].conditions : [];
}
/** The people the benefit table gives this very row's amount to by the line's own words: "up to S$150,000 a year for each insured person". */
export const eachPersons = (row: StoredRow, rows: readonly TableRow[]): Set<string> => new Set(row.amount == null ? [] : sameRows(row, rows).flatMap((r) => ((r.eachPerson || r.thing) && r.personId && r.figure.amount != null ? [r.personId] : [])));
/** The amounts it gives people from this row's own line, where the line prints each person's. */
export const personsAmounts = (row: StoredRow, rows: readonly TableRow[]): number[] => [...new Set(sameRows({ ...row, amount: null }, rows).flatMap((r) => (r.eachPerson && r.personId && r.figure.amount != null ? [r.figure.amount] : [])))];
/** What Coverage shows for a stored row that holds no amount ("The amount on page 1 could not be read" beside a printed "S$150 a day"). */
export type TableFigure = { text: string; amount: number; currency: string; fromSettings: boolean; beside: string[]; people: Set<string> | null };
/** The figure of that very printed row and all Coverage says beside it (its days and conditions), once for all its people, or once for each
 * where the line gives them their own. Only where the stored passage prints that amount itself: a bare name ("Room and board") can stand under
 * another heading. Nothing where any of its rows is a column's, has no currency, is what the household pays or is out of force, or where
 * people differ unsaid. */
export function tableFigures(row: Omit<StoredRow, "amount">, rows: readonly (TableRow & SummaryRow)[]): TableFigure[] {
  const printed = anyMoneyFigures(row.quote ?? ""), out = new Map<string, TableFigure>();
  for (const r of sameRows({ ...row, amount: null }, rows) as (TableRow & SummaryRow)[]) {
    const f = r.figure as { kind: string; amount?: number; currency?: string | null }, amount = f.amount;
    if (f.kind !== "printed" || amount == null || !f.currency || r.youPay || r.column || r.qualifier || r.valueAt || r.notInForce || r.coverEnded) return [];
    if (!printed.some((x) => Math.abs(x.value - amount) < 0.005)) return [];
    const text = [shortFigure(r).text, rowDetail({ ...r, conditions: [], besideAmount: undefined })].filter(Boolean).join(" · "), beside = [...r.conditions, r.besideAmount ?? ""].filter(Boolean);
    const key = JSON.stringify([text, beside]), held = out.get(key);
    if (held) { if (r.eachPerson && r.personId) held.people?.add(r.personId); else held.people = null; }
    else out.set(key, { text, amount, currency: f.currency, fromSettings: !!r.fromSettings, beside, people: r.eachPerson && r.personId ? new Set([r.personId]) : null });
    if (held) { if ((r.eachPerson || r.thing) && r.personId) held.people?.add(r.personId); else held.people = null; }
    else out.set(key, { text, amount, currency: f.currency, fromSettings: !!r.fromSettings, beside, people: (r.eachPerson || r.thing) && r.personId ? new Set([r.personId]) : null });
  }
  return out.size === 1 || [...out.values()].every((x) => x.people) ? [...out.values()] : [];
}
/** The words this row's own line prints beside its amount, as Coverage shows them ("S$200 per day, double in ICU", "up to S$2,000 a year
 * with 20% co-insurance"), and whether the household pays the amount. Benefits gave the amount alone (TE2 round 209). `page` is the
 * row's page: two people's lines can begin the same, so the words must be printed on the one line that is this row's (own-words.ts;
 * Critic on #1612). The benefit's name, and a person's before it, are on the row already. */
export function besideWords(row: StoredRow, rows: readonly TableRow[], page: string | null | undefined): { words: string | null; youPay: boolean } {
  const none = { words: null, youPay: false }, quote = nameOf(row.quote ?? "");
  if (row.amount == null || !page || !quote) return none;
  const own = ownWords(page, row.quote!, row.benefit).ownWords, held = page.split("\n").filter((l) => ` ${nameOf(l)} `.includes(` ${quote} `));
  const line = own ? own.line : held[0] ?? row.quote, same = sameRows(row, rows).filter((r) => r.figure.amount != null && !!line && !!r.besideAmount && ` ${nameOf(line)} `.includes(` ${nameOf(r.besideAmount)} `));
  if (!same.length || new Set(same.map((r) => `${r.besideAmount} ${!!r.youPay}`)).size > 1) return none;
  const words = same[0].besideAmount!, at = words.toLowerCase().indexOf(row.benefit.toLowerCase().trim());
  return { words: at < 0 ? words : words.slice(at + row.benefit.trim().length).replace(/^\s*[:\u2013\u2014-]?\s*/, "") || null, youPay: !!same[0].youPay };
}
/** Beside the amount on Benefits, in the document's words. */
export const startsLaterWords = (said: string[]) => (said.length ? `The document says ${said.map((s) => `“${s}”`).join(" ")}` : null);
