/** "GP visit: S$10 co-pay per visit" and "Specialist: you pay the first S$50" were listed as benefits of S$10 and S$50: the figure
 * is what the household pays. Said from the figure's own printed words only, in a closed list: in doubt the row stays as it is,
 * because a rental car's "Excess: S$1,500" is what the insurer pays. Pure; any insurer.
 *   Test: scripts/benefit-table/you-pay-test.ts */
import { anyMoneyFigures } from "@/lib/format/currency";

const SHARE = String.raw`(?:co-?\s?pay(?:ment)?|deductible)`;
/** Straight before the figure, from the start of its statement: "you pay the first", "you must pay a co-payment of". */
const BEFORE = new RegExp(String.raw`(?:^|[,;:.(\-\u2013\u2014]\s*)(?:(?:you|the\s+(?:insured(?:\s+person)?|member|patient|policyholder))\s+(?:(?:will|must|shall|should|only|just|have\s+to|has\s+to|need\s+to|needs\s+to)\s+)*(?:pays?|bears?)\s+(?:only\s+|just\s+)?(?:up\s+to\s+)?(?:(?:a|an|the)\s+)?(?:(?:first|flat|fixed)\s+)?(?:${SHARE}\s+of\s+)?|(?:with\s+)?(?:a\s+)?${SHARE}\s+of\s+)$`, "i");
/** Straight after it, and ending there or with what it is paid for: "S$10 co-pay per visit", "S$3,500 deductible", "S$20 payable
 * by you". Never "S$500,000 (deductible S$3,500)" or "S$500 co-pay 10%", where the figure is the policy's own limit, nor a
 * share noted in a bracket or one that "applies" (Critic on #1598). */
const FOR_EACH = String.raw`(?:\s+(?:per|a|an|each|every|for\s+(?:each|every))\s+(?:\p{L}+\s?){1,3})?\s*(?:[.,;]|$)`;
const AFTER = new RegExp(String.raw`^\s*(?:${SHARE}(?:\s+only)?${FOR_EACH}|(?:${SHARE}\s+|excess\s+)?\(?(?:is\s+|to\s+be\s+)?(?:payable|paid|borne)\s+by\s+(?:you|the\s+(?:insured|member|patient|policyholder))\)?${FOR_EACH})`, "iu");
/** A car or other thing rented, and a cover named for an excess or a loss: the rental firm's excess is what the insurer pays. */
const OTHERS_EXCESS = /\b(?:(?:annual|overall|lifetime|yearly)\s+(?:limit|maximum)|rent(?:al|ed)?|hired?|loss\s+of|excess|deductible)\b/i;
/** The insurer takes it over, or pays it: "co-payment waiver", "we refund the S$10 co-pay". */
const TAKEN_OVER = /\b(?:waiv\w*|reimburs\w*|refund\w*|rebates?|cover(?:s|ed|age)?|cash\s?back|benefit|allowance|protect\w*|we\s+(?:will\s+)?pay|insurer\s+pays|free|return\w*|no|not|nil|without|if\s+you\s+pay)\b/i;

/** The printed words, without the row's name, when they say so; null otherwise. */
export function youPayThis(text: string | null | undefined, benefit: string, amount: number | null | undefined): string | null {
  if (!text || amount == null) return null;
  const cells = text.split(/[\t\n]/).filter((c) => anyMoneyFigures(c).some((f) => f.value === amount));
  if (cells.length !== 1) return null;
  const name = benefit.trim(), whole = cells[0].trim(), cell = name && whole.toLowerCase().startsWith(name.toLowerCase()) ? whole.slice(name.length).replace(/^\s*[:\-\u2013\u2014|]?\s*/, "") : whole;
  const hits = anyMoneyFigures(cell).filter((f) => f.value === amount);
  if (hits.length !== 1 || TAKEN_OVER.test(cell) || TAKEN_OVER.test(name) || OTHERS_EXCESS.test(name) || /\bcharged\s+by\b/i.test(cell)) return null;
  // Another figure or a percentage in the cell: which one is the share can't be told.
  if (anyMoneyFigures(cell).length > 1 || /\d\s?%/.test(cell)) return null;
  return BEFORE.test(cell.slice(0, hits[0].index)) || AFTER.test(cell.slice(hits[0].index).replace(/^[^\d]*\d[\d,]*(?:\.\d+)?/, "")) ? cell.trim() : null;
}
