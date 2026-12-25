/**
 * The day a renewal notice asks to be paid by ("Please pay S$236.00 by 14/01/2027 to keep your cover."). Home said only
 * "renewal on file to 14 Jan 2028" for it, which reads as already renewed, and no page showed the day (TE2 round 159 #1).
 * Only the day is said: never the amount, never that it was paid or not.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { dayOf, dayText, type PolicyDate } from "@/lib/policies/policy-dates";

const BY = String.raw`(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?`;
const SUM = String.raw`(?:[A-Z]{1,3}\s?)?[$£€]?\s?\d[\d,]*(?:\.\d{2})?`;
const OWN = String.raw`(?:(?:your|the|this|a|full|total|renewal|annual|yearly|monthly|quarterly|next|outstanding)\s+)*`;
const MONEY = String.raw`${OWN}(?:premium|payment|amount(?:\s+due)?|${SUM})(?:\s+(?:of\s+${SUM}|\(\s*${SUM}\s*\)))?`;
/** What is paid or renewed, and nothing else: not "attention to the changes", "the late fee", "your driving licence", "your
 * bank details for premium payment" or "the premium for your motor policy". */
const PAID = String.raw`(?:pay|remit|settle)(?:\s+${MONEY})?|(?:make|arrange|send|ensure)\s+${OWN}payment(?:\s+of\s+${SUM})?(?:\s+(?:is\s+(?:made|received)|reaches\s+us))?|renew(?:\s+(?:${OWN}(?:policy|plan|cover(?:age)?|insurance)|it))?`;
const HOW = String.raw`(?:\s+(?:to\s+us|in\s+full|online|to\s+(?:renew|keep|continue)\s+(?:your|the)\s+(?:policy|plan|cover(?:age)?)))*`;
/** "Dear Wren, ", "To avoid a break in cover, ". */
const OPENING = String.raw`(?:(?:dear\b[^,.]{1,40}|to\s+(?:renew|keep|continue|avoid|maintain|ensure|stay)\b[^,.]{0,60}),\s*)*`;
/** A sentence that asks for the payment: "Please pay S$236.00 by ...", "Your renewal premium is due by / on ...",
 * "Payment must reach us by ...", or a label of its own: "Payment due date: ...". */
const ASKS = [
  new RegExp(String.raw`^${OPENING}(?:please|kindly|you\s+(?:must|need\s+to|should))\s+(?:${PAID})${HOW}\s+${BY}${PRINTED_DATE}`, "i"),
  new RegExp(String.raw`^${OPENING}(?:pay|remit|settle)(?:\s+${MONEY})?${HOW}\s+${BY}${PRINTED_DATE}`, "i"),
  new RegExp(String.raw`^${OPENING}${MONEY}\s+(?:is|will\s+be|falls)\s+(?:due|payable)\s+(?:on\s+(?:the\s+)?|${BY})${PRINTED_DATE}`, "i"),
  new RegExp(String.raw`^${OPENING}${MONEY}\s+(?:must|should|needs?\s+to)\s+(?:be\s+(?:paid|made|received)|reach\s+us)\s+(?:by\s+us\s+)?${BY}${PRINTED_DATE}`, "i"),
  new RegExp(String.raw`^${OPENING}we\s+(?:(?:must|need\s+to|should)\s+receive|need|require)\s+${MONEY}\s+${BY}${PRINTED_DATE}`, "i"),
  new RegExp(String.raw`^(?:(?:renewal\s+)?(?:premium|payment)\s+(?:due|payable)(?:\s+(?:date|by|on))?|(?:please\s+)?pay(?:able)?\s+by|(?:last|final)\s+(?:day|date)\s+(?:to\s+pay|for\s+payment)|due\s+date\s+(?:for|of)\s+(?:payment|(?:the\s+|your\s+)?(?:renewal\s+)?premium))\s*[:.]?\s*${PRINTED_DATE}\.?$`, "i"),
  new RegExp(String.raw`^(?:total\s+)?(?:premium|amount|payment)(?:\s+(?:due|payable))?\s*:?\s*(?:${SUM}\s+)?by\s+${PRINTED_DATE}(?:\s*:?\s*${SUM})?\.?$`, "i"),
  new RegExp(String.raw`^total\s+payable\s*:?\s*${SUM}\s+by\s+${PRINTED_DATE}\.?$`, "i"),
];
/** "Due date: ..." alone may be the policy's renewal day: it is the day to pay by only beside an amount said to be due. */
const DUE_DATE = new RegExp(String.raw`^due\s+date\s*:?\s*${PRINTED_DATE}\.?$`, "i"), AMOUNT_DUE = /^(?:total\s+)?(?:amount|premium)\s+(?:due|payable)\b/i;
/** The ask is about paying, whatever the first shape's verb was. */
const PAY = /\b(?:pay(?:able|ment)?|premium|renew|remit|settle|amount|due)\b/i;
/** Paid for them, already paid, a part of it, or an offer: not a day this household must pay by. */
const NOT_THIS = /\b(?:giro|deduct\w*|debit\w*|auto[\s-]?(?:pay|renew\w*)|automatic\w*|charged?\s+to|discounts?|rebates?|save|early|bonus|gifts?|vouchers?|instal?lments?|riders?|add-?ons?|supplementary|optional|top[\s-]?up|loan|example|e\.g\.|sample|specimen|illustrat\w*|if|unless|should\s+you|were|was|has\s+been|have\s+been|already|do\s+not|not\s+need|no\s+payment|to\s+you|medisave|cpf|paid\s+from)\b/i;
/** "Please pay by ... if you wish to renew": the renewal is their choice, and this is still the day the notice asks for. */
const IF_RENEWING = /,?\s*\b(?:if\s+you\s+(?:wish|want|would\s+like|choose|decide)\s+to|should\s+you\s+wish\s+to)\s+(?:renew|continue|keep)\b[^.,]*,?\s*/gi;
/** The notice says the premium came, or is taken without them: no day to pay by. GIRO in a list of ways to pay is neither. */
const SETTLED = /\b(?:thank\s+you\s+for\s+(?:your|the)\s+(?:payment|premium|renewal)|(?:premium|payment)\s+(?:has\s+been|was)\s+received|(?:has|have)\s+been\s+(?:renewed|paid)|will\s+be\s+(?:(?:automatically|auto)\s+)?(?:deducted|debited|charged|collected|paid\s+(?:from|by|through|via))|no\s+(?:payment|action)\s+is\s+(?:needed|required)|(?:mode|method)\s+of\s+payment\s*:?\s*(?:inter-?bank\s+)?(?:giro|(?:recurring\s+)?credit\s+card|auto|medisave|cpf)|payment\s+(?:mode|method)\s*:?\s*(?:inter-?bank\s+)?(?:giro|(?:recurring\s+)?credit\s+card|auto|medisave|cpf)|(?:paid|pay(?:ing)?\s+(?:your\s+premiums?\s+)?|deducted|collected)\s+(?:by|through|via)\s+GIRO(?!\s*(?:,|or\b|\/)))\b/gi;
/** Said as a fact: "If payment has been received, thank you for your payment" is not. */
const settled = (text: string) => [...text.matchAll(SETTLED)].some((m) => !/\b(?:if|once|when|unless)\b[^.!?]*$/i.test(text.slice(Math.max(0, m.index - 160), m.index)) && !/\b(?:can|may)\b[^.!?]*$/i.test(text.slice(Math.max(0, m.index - 40), m.index)));
const MONTH_FIRST = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi;

/** The one day the notice asks to be paid by (a day count), or null when it prints none, or two. Pure. */
export const renewalPayBy = (pages: { page: number; text: string }[]): number | null => renewalAsk(pages)?.day ?? null;
/** The same with `before`: "Pay before 14/01/2027" is not payment by that day, but before it (TE2 on #1464). Pure. */
export function renewalAsk(pages: { page: number; text: string }[]): { day: number; before: boolean } | null {
  if (settled(pages.map((p) => p.text.replace(/\s+/g, " ")).join(" "))) return null;
  const said = pages.flatMap((p) => p.text.replace(MONTH_FIRST, "$2 $1 $3").replace(/(?<!\n)\n(?=[ \t]*[a-z\d])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/)).map((x) => x.replace(/\s+/g, " ").trim());
  const amountDue = said.some((x) => AMOUNT_DUE.test(x));
  const days = new Set<number>();
  let before = false;
  for (const raw of said) {
    const s = raw.replace(IF_RENEWING, " ").trim();
    if (!s || s.length > 220 || !PAY.test(s) || NOT_THIS.test(s)) continue;
    const m = [...ASKS, ...(amountDue ? [DUE_DATE] : [])].map((re) => re.exec(s)).find(Boolean);
    const day = m ? dayOf(m[1].replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(",", "")) : null;
    if (m && day != null) { days.add(day); before ||= /(?<!\bon\s+or\s+)\bbefore\s+(?:the\s+)?(?:\w+day,?\s+)?$/i.test(m[0].slice(0, m[0].lastIndexOf(m[1]))); }
  }
  return days.size === 1 ? { day: [...days][0], before } : null;
}

/** Each policy whose next period comes from a renewal notice, with the day that notice asks to be paid by, when that day
 * has not passed and no payment for it is on file. Everything else about the policy stays as it is. */
export async function withRenewalPayBy(accountId: string, policies: PolicyDate[], today: number): Promise<PolicyDate[]> {
  const asked = policies.filter((p) => p.nextTerm && (p.state === "until" || p.state === "ends_soon" || p.state === "renewal_due"));
  if (!asked.length) return policies;
  const ids = asked.map((p) => p.nextTerm!.documentId);
  const [pages, papers, paid] = await Promise.all([
    query<{ policy_id: string; page_number: number; text: string | null }>(
      "SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number", [accountId, ids]),
    query<{ id: string; policy_number: string | null }>(`SELECT p.id::text AS id,p.policy_number FROM policies p WHERE p.account_id=$1 AND p.id::text=ANY($2::text[]) AND ${activePredicate("p")}`, [accountId, ids]),
    query<{ policy_id: string | null; source_document_id: string | null; policy_number: string | null; payment_date: string }>(
      "SELECT policy_id::text AS policy_id,source_document_id::text AS source_document_id,policy_number,payment_date::text AS payment_date FROM premium_records WHERE account_id=$1 AND payment_date IS NOT NULL", [accountId])]);
  return policies.map((p) => {
    if (!asked.includes(p)) return p;
    const notice = p.nextTerm!.documentId;
    const ask = renewalAsk(pages.rows.filter((x) => x.policy_id === notice).map((x) => ({ page: x.page_number, text: x.text ?? "" })));
    const day = ask?.day ?? null;
    // A day long before the new period, or long after it starts, is not this renewal's.
    if (!ask || day == null || day < today + (ask.before ? 1 : 0) || Math.abs(day - dayOf(p.nextTerm!.from)!) > 92) return p;
    const number = normalizedIdentifier(papers.rows.find((x) => x.id === notice)?.policy_number);
    // A payment of this policy made since the notice could have been sent, as lapse warnings are settled (lapse-warning.ts).
    // The notice's own record is not a payment: its date can be the day it asks for.
    const settled = paid.rows.some((r) => {
      const on = dayOf(r.payment_date);
      const doc = r.source_document_id ?? r.policy_id;
      return doc !== notice && on != null && on <= today && on >= day - 92
        && ((r.policy_id != null && p.documentIds.includes(r.policy_id)) || (!!number && normalizedIdentifier(r.policy_number) === number));
    });
    return settled ? p : { ...p, nextTerm: { ...p.nextTerm!, payByText: dayText(day), ...(ask.before ? { payBefore: true as const } : {}) } };
  });
}
