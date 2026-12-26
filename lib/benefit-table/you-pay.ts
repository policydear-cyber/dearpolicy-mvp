/** "GP visit: S$10 co-pay per visit" and "Specialist: you pay the first S$50" were listed as benefits of S$10 and S$50: the figure
 * is what the household pays. Said from the figure's own printed words only, in a closed list: in doubt the row stays as it is,
 * because a rental car's "Excess: S$1,500" is what the insurer pays. Pure; any insurer.
 *   Test: scripts/benefit-table/you-pay-test.ts */
import { anyMoneyFigures } from "@/lib/format/currency";

const SHARE = String.raw`(?:co-?\s?pay(?:ment)?|deductible)`;
/** Straight before the figure, from the start of its statement: "you pay the first", "you must pay a co-payment of". */
const BEFORE = new RegExp(String.raw`(?:^|[,;:.(\-\u2013\u2014]\s*)(?:(?:you|the\s+(?:insured(?:\s+person)?|member|patient|policyholder))\s+(?:(?:will|must|shall|should|only|just|have\s+to|has\s+to|need\s+to|needs\s+to)\s+)*(?:pays?|bears?)\s+(?:only\s+|just\s+)?(?:up\s+to\s+)?(?:(?:a|an|the)\s+)?(?:(?:first|flat|fixed)\s+)?(?:${SHARE}\s+of\s+)?|(?:with\s+)?(?:a\s+)?${SHARE}\s+of\s+)$`, "i");
/** Straight after it: "S$10 co-pay", "S$3,500 deductible", "S$800 excess applies", "S$20 payable by you". */
const AFTER = new RegExp(String.raw`^\s*\(?\s*(?:${SHARE}\b|excess\s+(?:applies|is\s+payable\s+by\s+you)\b|(?:is\s+|to\s+be\s+)?(?:payable|paid|borne)\s+by\s+(?:you|the\s+(?:insured|member|patient|policyholder))\b)`, "i");
/** The insurer takes it over, or pays it: "co-payment waiver", "we refund the S$10 co-pay". */
const TAKEN_OVER = /\b(?:waiv\w*|reimburs\w*|refund\w*|rebates?|cover(?:s|ed|age)?|cash\s?back|benefit|allowance|protect\w*|we\s+(?:will\s+)?pay|insurer\s+pays|no|not|nil|without|if\s+you\s+pay)\b/i;

/** The printed words, without the row's name, when they say so; null otherwise. */
export function youPayThis(text: string | null | undefined, benefit: string, amount: number | null | undefined): string | null {
  if (!text || amount == null) return null;
  const cells = text.split(/[\t\n]/).filter((c) => anyMoneyFigures(c).some((f) => f.value === amount));
  if (cells.length !== 1) return null;
  const name = benefit.trim(), whole = cells[0].trim(), cell = name && whole.toLowerCase().startsWith(name.toLowerCase()) ? whole.slice(name.length).replace(/^\s*[:\-\u2013\u2014|]?\s*/, "") : whole;
  const hits = anyMoneyFigures(cell).filter((f) => f.value === amount);
  if (hits.length !== 1 || TAKEN_OVER.test(cell) || TAKEN_OVER.test(name)) return null;
  return BEFORE.test(cell.slice(0, hits[0].index)) || AFTER.test(cell.slice(hits[0].index).replace(/^[^\d]*\d[\d,]*(?:\.\d+)?/, "")) ? cell.trim() : null;
}
