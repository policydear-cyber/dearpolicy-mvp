/**
 * The printed sentence that says a benefit starts later than its policy: "Maternity benefits start 10 months after the start
 * date.", "Not covered in the first 30 days." Coverage prints it beside the benefit; Benefits kept it in the closed Source
 * part, so "Normal delivery: up to S$8,000" read as payable now (TE2 round 185). Only the document's own words, each sentence
 * whole; no end day is worked out and nothing is said about whether it has passed. Pure.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";

const N = String.raw`(?:\d{1,3}|one|two|three|six|nine|ten|twelve)[\s-]*(?:consecutive\s+|calendar\s+)?(?:days?|weeks?|months?|years?)`;
const LATER = [
  // "start 10 months after the start date", "payable only after 12 months of cover"
  String.raw`\b(?:starts?|begins?|commences?|payable|paid|covered|applies|apply|available)\s+(?:only\s+)?(?:from\s+)?(?:after\s+)?${N}\s+(?:after|from|of)\s+(?:the\s+|your\s+|this\s+)?(?:policy|cover|plan|start|commencement|effective|insurance|issue)`,
  // "not covered in the first 30 days", "No benefit is paid for an illness found in the first 90 days"
  String.raw`\b(?:not|no)\b[^.]*\b(?:in|during|within|for)\s+the\s+first\s+${N}`,
  String.raw`\b(?:not|no)\b[^.]*\b(?:before|until)\s+${PRINTED_DATE}`,
  // "Waiting period: 10 months", "a 90-day waiting period applies"
  String.raw`\bwaiting\s+period\s*(?:of|is|:)?\s*${N}`, String.raw`\b${N}\s+waiting\s+period`,
].map((s) => new RegExp(s, "iu"));
/** The wait is waived or absent, or the days are a stay's own ("the first 3 days in hospital"). */
const NOT_A_WAIT = /\b(?:no|nil|without|waiv\w*)\s+(?:a\s+|any\s+)?waiting\b|\bwaiting\s+period[^.]*\b(?:waived|does\s+not\s+apply|nil|none)\b|\b(?:in|of)\s+(?:an?\s+|the\s+|your\s+|each\s+)?(?:hospital|stay|admission|confinement|birth|illness|disability|deferment)\b(?=\W*$)|\bafter\s+(?:birth|discharge)\b/iu;

export function startsLater(conditions: readonly (string | null | undefined)[]): string[] {
  const said = conditions.flatMap((c) => (c ?? "").normalize("NFKC").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u)).map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 12 && s.length <= 240 && LATER.some((re) => re.test(s)) && !NOT_A_WAIT.test(s));
  return [...new Set(said)];
}

type TableRow = { benefit: string; conditions: string[]; figure: { kind: string; amount?: number }; source: { documentId: string } };
const nameOf = (x: string) => x.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** What the checked benefit table keeps beside the same benefit: the same document, name and, where both have one, amount. */
export function tableConditions(row: { documentId: string; benefit: string; amount: number | null }, rows: readonly TableRow[]): string[] {
  return rows.filter((r) => r.source.documentId === row.documentId && nameOf(r.benefit) === nameOf(row.benefit)
    && (row.amount == null || r.figure.amount == null || Math.abs(r.figure.amount - row.amount) < 0.005)).flatMap((r) => r.conditions);
}
/** Beside the amount on Benefits, in the document's words. */
export const startsLaterWords = (said: string[]) => (said.length ? `The document says ${said.map((s) => `“${s}”`).join(" ")}` : null);
