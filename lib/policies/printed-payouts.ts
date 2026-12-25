/** Cash a policy's own schedule prints as paid on a day still ahead, other than at maturity: "Cash payout: S$5,000 on
 * 01/09/2030", "Study payout: S$5,000 each year from 01/06/2030 to 01/06/2033" (TE2 rounds 167 #4 and 169 #2: Life stages
 * gave the premium end and the maturity and left these out). The whole line is quoted as printed: no figure is taken out of
 * it, added up or worked out. A document that prints anything not guaranteed, projected or illustrated says nothing here
 * unless the line itself says it is guaranteed: a qualifier may stand elsewhere on its pages. */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";

const MONEY = String.raw`(?:S\$|SGD|US\$|USD|RM|MYR|HK\$|HKD|A\$|AUD|£|€|\$)\s?\d[\d,]*(?:\.\d{1,2})?`;
/** A bare "cash benefit" is as often a hospital plan's daily cash, so it is no payout by itself. */
const LABEL = String.raw`(?!(?:(?:your|the)\s+)?cash\s+benefits?\b)(?:(?:your|the)\s+)?(?:(?:guaranteed|yearly|annual|monthly|regular|first|second|third|final|cash|study|education|university|college|school|survival|anniversary|milestone|retirement)\s+){0,3}(?:payouts?|pay-?outs?|cash\s?backs?|coupons?|cash\s+benefits?|survival\s+benefits?|education\s+benefits?|(?:guaranteed|retirement|cash)\s+(?:(?:yearly|annual|monthly)\s+)?income)`;
const EACH = String.raw`(?:(?:each|every|per|a)\s+(?:year|month|policy\s+year|policy\s+anniversary)|yearly|annually|monthly)`;
const PAYOUT = new RegExp(String.raw`^${LABEL}\s*(?::|\bof\b|[-–])?\s*${MONEY}\s*,?\s*(?:${EACH}\s*,?\s*)?(?:(?:is\s+|will\s+be\s+)?(?:paid|payable)\s+)?(?:${EACH}\s*,?\s*)?(?:on|from|starting\s+(?:on|from))\s+(?:the\s+)?${PRINTED_DATE}(?:\s+(?:to|until|till|up\s+to)\s+(?:the\s+)?${PRINTED_DATE})?\.?$`, "i");
/** Said anywhere in the document: a figure in it may not be what is paid. */
const NOT_SURE = /\b(?:non[\s-]?guaranteed|not\s+guaranteed|project(?:ed|ion)s?|illustrat\w*|estimat\w*|example|specimen|sample|indicative|hypothetical|assum(?:ed|ing|ptions?)|assumes?\s+(?:an?|that|the))\b/i;
/** Said of the payouts themselves: they may change, or are paid only on a condition the quoted line does not carry. */
const OF_PAYOUTS = /\b(?:pay-?outs?|cash\s?backs?|coupons?|cash\s+(?:benefits?|income)|survival\s+benefits?|education\s+benefits?|retirement\s+income|amounts?|figures?)\b/i;
const CONDITION = /\b(?:(?:may|might|can|could)\s+(?:\w+\s+)?(?:vary|change|differ|be\s+(?:changed|reduced|adjusted|lower|higher))|subject\s+to\s+(?!(?:(?:the|its|our|these)\s+)*(?:policy|terms|conditions|general))|depends?\s+on|expected|not\s+(?:fixed|certain)|only\s+(?:if|when|while)|provided\s+(?:that|the|you|no)|unless)\b/i;

/** The lines, as printed, whose last day is `today` or later, soonest first; none when there are more than twelve (a list
 * cut short would hide some). Pure. */
export function printedPayouts(pages: readonly string[], today: number): string[] {
  const unsure = pages.some((p) => NOT_SURE.test(p));
  if (pages.some((p) => p.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/).some((s) => OF_PAYOUTS.test(s) && CONDITION.test(s)))) return [];
  const found = new Map<string, { line: string; day: number }>();
  for (const raw of pages.flatMap((p) => p.split("\n"))) {
    const line = raw.replace(/\s+/g, " ").replace(/^[\s•·*–-]+/, "").trim(), m = PAYOUT.exec(line);
    if (!m || line.length > 160 || (unsure && !/^(?:(?:your|the)\s+)?guaranteed\b/i.test(line))) continue;
    const from = dayOf(m[1]), to = m[2] ? dayOf(m[2]) : from;
    if (from == null || to == null || to < from || to < today) continue;
    found.set(line.toLowerCase(), { line, day: from });
  }
  return found.size > 12 ? [] : [...found.values()].sort((a, b) => a.day - b.day).map((f) => f.line);
}

/** By document id: the payout lines of the household's own schedules and certificates among `documentIds`. */
export async function loadPrintedPayouts(accountId: string, documentIds: readonly string[], today: number): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!documentIds.length) return out;
  const rows = (await query<{ id: string; text: string }>(
    `SELECT pg.policy_id::text AS id,pg.text FROM policy_pages pg JOIN policies d ON d.id=pg.policy_id AND d.account_id=pg.account_id
      WHERE pg.account_id=$1 AND pg.policy_id=ANY($2::uuid[]) AND ${activePredicate("d")} AND d.document_role IN ('personal_schedule','certificate')
        AND EXISTS(SELECT 1 FROM policy_pages x WHERE x.policy_id=pg.policy_id AND x.account_id=pg.account_id AND x.text ~* '(pay-?outs?|cash ?back|coupon|benefit|income)[^\\n]*[0-9]{4}')
      ORDER BY pg.policy_id,pg.page_number`, [accountId, [...new Set(documentIds)]])).rows;
  for (const id of new Set(rows.map((r) => r.id))) { const lines = printedPayouts(rows.filter((r) => r.id === id).map((r) => r.text ?? ""), today); if (lines.length) out.set(id, lines); }
  return out;
}
