/**
 * The day a renewal notice asks to be paid by ("Please pay S$236.00 by 14/01/2027 to keep your cover."). Home said only
 * "renewal on file to 14 Jan 2028" for it, which reads as already renewed, and no page showed the day (TE2 round 159 #1).
 * Only the day is said: never the amount, never that it was paid or not.
 */
import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE, letterDay } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer } from "@/lib/policies/lapse-warning";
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
/** A reminder's words, once the first day has gone: "You can still renew if you pay S$192.00 by ...", "You have until ... to renew.",
 * "The last day to renew is ..." (TE2 round 197). The whole sentence, so nothing after the day changes it. */
const POLICY = String.raw`(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,3}?(?:policy|plan|cover(?:age)?|insurance)`, SO = String.raw`(?:\s+(?:by\s+paying|if\s+you\s+pay|if\s+we\s+receive)\s+${MONEY})?`;
/** "Your motor policy" in a paper that carries the home policy's number is another policy (TE2). Kinds, by the words a plan's own name uses. */
const KINDS: [RegExp, RegExp][] = [[/^(?:car|motor|vehicle|motorcycle|bike)$/i, /motor|auto|\bcar|vehicle|driv|bike|cycle/i], [/^(?:home|house|contents|household|fire|landlord|flat|building)$/i, /home|house|contents|fire|property|landlord|building/i], [/^(?:health|medical|hospital|hospitalisation|shield)$/i, /health|medi|hospital|shield|care/i],
  [/^(?:travel|trip|holiday)$/i, /travel|trip|holiday|journey/i], [/^(?:accident|injury)$/i, /accident|injury|\bpa\b/i], [/^(?:life|term|endowment|savings)$/i, /life|term|endow|saving/i], [/^(?:pet|dog|cat)$/i, /pet|dog|cat\b|paw/i], [/^(?:helper|maid|worker)$/i, /helper|maid|worker/i], [/^(?:dental)$/i, /dental/i], [/^(?:critical|illness|cancer)$/i, /critical|illness|cancer|\bci\b/i]];
const NAMED = /(?:your|the|this)\s+((?:[\p{L}-]+\s+){1,3}?)(?:policy|plan|cover(?:age)?|insurance)\b/giu;
type Own = { /** The names of its plan. */ plan: string; insurer: string };
/** A name printed before "policy" that this policy's own does not have, or a kind when its own name says another kind: "your motor
 * policy" may well be "Kestrel Gold". */
export const namesAnother = (s: string, own: Own) => [...s.matchAll(NAMED)].some((m) => m[1].trim().split(/\s+/).some((w) => {
  const kind = KINDS.find(([said]) => said.test(w));
  return kind ? !kind[1].test(own.plan) && KINDS.some(([, other]) => other.test(own.plan)) : /^\p{Lu}/u.test(w) && !/^(?:insurance|policy|plan|annual|yearly|renewal|renewed|current|existing|expired|own|group|family|personal)$/i.test(w) && !`${own.plan} ${own.insurer}`.toLowerCase().includes(w.toLowerCase());
}));
const TO_RENEW = String.raw`(?:\s+to\s+(?:(?:renew|keep|continue)(?:\s+(?:it|${POLICY}))?|stay\s+covered))?`;
const STILL = [
  new RegExp(String.raw`^${OPENING}you\s+(?:can|may)\s+still\s+renew(?:\s+(?:it|${POLICY}))?${SO}\s+${BY}${PRINTED_DATE}[.!]?$`, "iu"),
  new RegExp(String.raw`^${OPENING}you\s+(?:can|may)\s+(?:still\s+)?renew(?:\s+(?:it|${POLICY}))?\s+(?:until|up\s+to|up\s+until)\s+(?:the\s+)?${PRINTED_DATE}[.!]?$`, "iu"),
  new RegExp(String.raw`^${OPENING}(?:please\s+)?renew(?:\s+(?:it|${POLICY}))?\s+${BY}${PRINTED_DATE}${TO_RENEW}[.!]?$`, "iu"),
  new RegExp(String.raw`^${OPENING}${POLICY}\s+(?:can|may)\s+still\s+be\s+renewed${SO}\s+${BY}${PRINTED_DATE}[.!]?$`, "iu"),
  new RegExp(String.raw`^${OPENING}you\s+(?:still\s+)?have\s+until\s+(?:the\s+)?${PRINTED_DATE}\s+to\s+(?:renew(?:\s+(?:it|${POLICY}))?|pay(?:\s+${MONEY})?${TO_RENEW})[.!]?$`, "iu"),
  new RegExp(String.raw`^(?:the\s+)?(?:last|final)\s+(?:day|date)\s+to\s+renew(?:\s+(?:it|${POLICY}))?\s*(?::|is|will\s+be)?\s*${PRINTED_DATE}[.!]?$`, "iu"),
];
/** In a letter, what follows the day is the policy's renewal or nothing: "... to renew your driving licence" is not. */
const LETTER_END = new RegExp(String.raw`^${TO_RENEW}(?:\s+online)?[.!]?$`, "iu");
/** A letter that says in one sentence that the plan is up for renewal and in a later one "Please pay by 9 February 2027." (TE2 round
 * 213 #2: Home had no day to pay by). The bare ask is the renewal's only when nothing else to pay is spoken of, and it is not taken for them. */
const UP_FOR_RENEWAL = new RegExp(String.raw`^${POLICY}\s+(?:is\s+(?:now\s+)?(?:due|up)\s+for\s+renewal|(?:will\s+)?(?:renews?|be\s+renewed)|comes\s+up\s+for\s+renewal)(?:\s+(?:on|from)\s+(?:the\s+)?${PRINTED_DATE})?[.!]?$`, "iu");
const BARE_ASK = new RegExp(String.raw`^(?:please|kindly|you\s+(?:must|need\s+to|should))\s+(?:pay(?:\s+${MONEY}|\s+it)?|make\s+(?:the\s+|your\s+)?payment)${HOW}\s+${BY}${PRINTED_DATE}[.!]?$`, "iu");
const OTHER_MONEY = /\b(?:excess|(?<!\bno[\s-])claims?|loan|riders?|repairs?|bills?|fees?|fine|penalt\w*|tax|arrears|overdue|unpaid|missed|not\s+(?:yet\s+)?received|giro|deduct\w*|debit\w*|automatic\w*|charge\w*|optional|extra|additional|ow(?:e|es|ed|ing)|invoices?|balance|outstanding|instal?ments?|returned|collect\w*|taken?|(?:could|can)\s?not|unable|have\s+paid|not\s+need|no\s+need|nothing)\b/i;
/** ... and every sum in the letter is the price of the next term, or is asked for: "Your valuation costs S$80.00. Please pay by ..." is not. */
const ANY_SUM = /(?:\p{Sc}|\b(?:RM|[A-Z]{3}))\s?\d|\b\d[\d,]*\.\d\d\b/u, NEXT_PRICE = new RegExp(String.raw`^(?:(?:the|your|this)\s+)?(?:(?:new|next|total|annual|yearly|renewal|full|gross)\s+)*(?:(?:year['\u2019]s\s+)?premium|price|(?:year['\u2019]s\s+)?cost)\b(?:(?!\b(?:last|previous|was|not)\b)[^.;:]){0,60}?(?:\s|:)\s*${SUM}(?:\s*[,(]?\s*(?:including|with|inclusive\s+of)\s+(?:\d{1,2}\s?%\s+)?GST\)?|\s+(?:a|per)\s+year)?[.!]?$`, "iu");
const pricedOnly = (x: string, own?: Own) => (!ANY_SUM.test(x) || NEXT_PRICE.test(x) || BARE_ASK.test(x) || /\b(?:sum\s+insured|cover(?:ed|s)?\s+(?:up\s+to|for))\b/i.test(x)) && !(own && namesAnother(x, own));
/** Said as a fact in a letter: the policy was renewed, or it was cancelled or will not be renewed. No reminder stands after either. */
const COVER = String.raw`(?:policy|plan|cover(?:age)?|insurance)(?:\s+(?:number\s+|no\.?\s*)?[A-Z]{0,4}[-/]?\d[\w/-]*)?`;
const RENEWED = new RegExp(String.raw`\b(?:${COVER}\s+(?:has\s+(?:now\s+)?been|was|is)\s+(?:now\s+)?renewed|we\s+(?:have\s+|['’]ve\s+)?(?:now\s+)?renewed\s+(?:your|the|this)|thank\s+you\s+for\s+(?:renewing|your\s+renewal))\b`, "i");
const NOT_RENEWING = new RegExp(String.raw`\b(?:${COVER}\s+(?:has\s+(?:now\s+)?been|was|is)\s+(?:now\s+)?(?:cancell?ed|terminated)|we\s+(?:have\s+)?(?:cancell?ed|terminated)\s+(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,3}?${COVER}|(?:decided|chosen)\s+not\s+to\s+renew|(?:cannot|unable\s+to|will\s+not(?:\s+be)?)\s+(?:offer\s+(?:you\s+)?(?:a\s+)?)?renew(?:ed|al|ing)?)\b`, "iu");
const asFact = (pages: { text: string }[], re: RegExp, own?: Own) => pages.flatMap((p) => p.text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z])/)).some((x) => re.test(x) && !(own && namesAnother(x, own)) && !/\b(?:if|once|when|unless|until|otherwise|should)\b/i.test(x));
/** A letter that says, as a fact, that this policy was cancelled or will not be renewed. Pure. */
export const saysNotRenewing = (pages: { text: string }[], own?: Own) => asFact(pages, NOT_RENEWING, own);
/** "Due date: ..." alone may be the policy's renewal day: it is the day to pay by only beside an amount said to be due. */
const DUE_DATE = new RegExp(String.raw`^due\s+date\s*:?\s*${PRINTED_DATE}\.?$`, "i"), AMOUNT_DUE = /^(?:total\s+)?(?:amount|premium)\s+(?:due|payable)\b/i;
/** The ask is about paying, whatever the first shape's verb was. */
const PAY = /\b(?:pay(?:able|ment)?|premium|renew|remit|settle|amount|due)\b/i;
/** Paid for them, already paid, a part of it, or an offer: not a day this household must pay by. */
const NOT_THIS = /\b(?:giro|deduct\w*|debit\w*|auto[\s-]?(?:pay|renew\w*)|automatic\w*|charged?\s+to|discounts?|rebates?|save|early|bonus|gifts?|vouchers?|instal?lments?|riders?|add-?ons?|supplementary|optional|top[\s-]?up|loan|example|e\.g\.|sample|specimen|illustrat\w*|if|unless|should\s+you|were|was|has\s+been|have\s+been|already|do\s+not|not\s+need|no\s+payment|to\s+you|medisave|cpf|paid\s+from)\b/i;
/** "Please pay by ... if you wish to renew": the renewal is their choice, and this is still the day the notice asks for. */
const IF_RENEWING = /,?\s*\b(?:if\s+you\s+(?:still\s+)?(?:wish|want|would\s+like|choose|decide)\s+to|should\s+you\s+(?:still\s+)?wish\s+to)\s+(?:renew|continue|keep)\b[^.,]*,?\s*/gi;
/** The notice says the premium came, or is taken without them: no day to pay by. GIRO in a list of ways to pay is neither. */
const SETTLED = /\b(?:thank\s+you\s+for\s+(?:your|the)\s+(?:payment|premium|renewal)|(?:premium|payment)\s+(?:has\s+been|was)\s+received|(?:has|have)\s+been\s+(?:renewed|paid)|will\s+be\s+(?:(?:automatically|auto)\s+)?(?:deducted|debited|charged|collected|paid\s+(?:from|by|through|via))|no\s+(?:payment|action)\s+is\s+(?:needed|required)|(?:mode|method)\s+of\s+payment\s*:?\s*(?:inter-?bank\s+)?(?:giro|(?:recurring\s+)?credit\s+card|auto|medisave|cpf)|payment\s+(?:mode|method)\s*:?\s*(?:inter-?bank\s+)?(?:giro|(?:recurring\s+)?credit\s+card|auto|medisave|cpf)|(?:paid|pay(?:ing)?\s+(?:your\s+premiums?\s+)?|deducted|collected)\s+(?:by|through|via)\s+GIRO(?!\s*(?:,|or\b|\/)))\b/gi;
/** Said as a fact: "If payment has been received, thank you for your payment" is not. */
export const settled = (text: string) => [...text.matchAll(SETTLED)].some((m) => !/\b(?:if|once|when|unless)\b[^.!?]*$/i.test(text.slice(Math.max(0, m.index - 160), m.index)) && !/\b(?:can|may)\b[^.!?]*$/i.test(text.slice(Math.max(0, m.index - 40), m.index)));
const MONTH_FIRST = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi;

/** The one day the notice asks to be paid by (a day count), or null when it prints none, or two. Pure. */
export const renewalPayBy = (pages: { page: number; text: string }[]): number | null => renewalAsk(pages)?.day ?? null;
/** The same with `before`: "Pay before 14/01/2027" is not payment by that day, but before it (TE2 on #1464). Pure. */
export function renewalAsk(pages: { page: number; text: string }[], /** An insurer's letter, not a renewal notice: only a sentence about renewing counts. */ letter = false, /** The policy's own name, to tell "your motor policy" from it. */ own?: Own): { day: number; before: boolean } | null {
  if (settled(pages.map((p) => p.text.replace(/\s+/g, " ")).join(" "))) return null;
  if (letter && (asFact(pages, RENEWED, own) || asFact(pages, NOT_RENEWING, own))) return null;
  const said = pages.flatMap((p) => p.text.replace(MONTH_FIRST, "$2 $1 $3").replace(/(?<!\n)\n(?=[ \t]*[a-z\d])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/)).map((x) => x.replace(/\s+/g, " ").trim());
  const amountDue = said.some((x) => AMOUNT_DUE.test(x));
  const days = new Set<number>(), upAt = letter ? said.findIndex((x) => UP_FOR_RENEWAL.test(x) && !(own && namesAnother(x, own))) : -1, renewsOn = upAt >= 0 ? dayOf(new RegExp(PRINTED_DATE, "iu").exec(said[upAt])?.[0]) : null, renewalOnly = upAt >= 0 && said.every((x) => !OTHER_MONEY.test(x) && pricedOnly(x, own));
  let before = false;
  for (const [i, raw] of said.entries()) {
    const s = raw.replace(IF_RENEWING, " ").trim();
    if (!s || s.length > 220 || (letter && !/\brenew/i.test(raw) && !(renewalOnly && i > upAt && BARE_ASK.test(raw)))) continue;
    if (own && namesAnother(s, own)) continue;
    const still = STILL.map((re) => re.exec(s)).find(Boolean);
    // "If you pay S$192.00 by ..." is how it is renewed, no condition.
    if ((!still && !PAY.test(s)) || NOT_THIS.test(still ? s.replace(/\bif\s+(?=(?:you\s+pay|we\s+receive)\b)/i, "") : s)) continue;
    const m = still ?? [...ASKS, ...(amountDue ? [DUE_DATE] : [])].map((re) => re.exec(s)).find(Boolean);
    if (m && letter && !still && !LETTER_END.test(s.slice(m[0].length))) continue;
    const day = m ? dayOf(m[1].replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(",", "")) : null;
    // A bare ask is the renewal's only near its day.
    if (m && day != null && renewsOn != null && !/\brenew/i.test(raw) && Math.abs(day - renewsOn) > 62) return null;
    if (m && day != null) { days.add(day); before ||= /(?<!\bon\s+or\s+)\bbefore\s+(?:the\s+)?(?:\w+day,?\s+)?$/i.test(m[0].slice(0, m[0].lastIndexOf(m[1]))); }
  }
  return days.size === 1 ? { day: [...days][0], before } : null;
}

type Papers = { id: string; policy_number: string | null; insurer: string | null; document_role: string | null; product_name: string | null };
/** Each policy whose renewal notice asks to be paid by a day that has not passed, when no payment for it is on file: beside
 * the next period where the notice prints one, else on its own ("Your policy ends on 09/01/2027. Please pay by 09/01/2027 to
 * renew." prints none, and the day was on no page: TE2 round 178 #1). Everything else about the policy stays as it is. */
export async function withRenewalPayBy(accountId: string, policies: PolicyDate[], today: number): Promise<PolicyDate[]> {
  const runs = policies.filter((p) => p.endsOn && (p.state === "until" || p.state === "ends_soon" || p.state === "renewal_due") && !p.maturesOnEnd && !p.shortTerm && !p.startsText);
  // A policy known only from its notice, or whose papers print no end: the notice's day was on no page (TE2 round 192 #1).
  const alone = policies.filter((p) => p.state === "no_date" && !p.nextTerm && !p.severalPolicies && !p.lapsed && !p.maturesOnEnd);
  const asked = [...new Set([...alone, ...policies.filter((p) => p.nextTerm && (p.state === "until" || p.state === "ends_soon" || p.state === "renewal_due")), ...runs.filter((p) => !p.nextTerm)])];
  if (!asked.length) return policies;
  const own = [...new Set(asked.flatMap((p) => [...p.documentIds, ...(p.nextTerm ? [p.nextTerm.documentId] : [])]))];
  const papers = (await query<Papers>(`SELECT p.id::text AS id,p.policy_number,p.insurer,p.document_role,p.product_name FROM policies p WHERE p.account_id=$1 AND ${activePredicate("p")}
      AND (p.id::text=ANY($2::text[]) OR (p.document_role IN ('renewal_statement','insurer_letter') AND p.superseded_at IS NULL AND p.processing_status='ready'))`, [accountId, own])).rows;
  const byId = new Map(papers.map((x) => [x.id, x]));
  // The notices of a policy that prints no next period: its own, or one carrying its number from the same insurer.
  const noticesOf = (p: PolicyDate): string[] => {
    const mine = p.documentIds.flatMap((id) => byId.get(id) ?? []);
    const matched = papers.filter((n) => (n.document_role === "renewal_statement" || n.document_role === "insurer_letter") && (p.documentIds.includes(n.id)
      || mine.some((m) => normalizedIdentifier(m.policy_number).length >= 5 && normalizedIdentifier(m.policy_number) === normalizedIdentifier(n.policy_number) && maybeSameInsurer(m.insurer, n.insurer)))).map((n) => n.id);
    return p.nextTerm ? [...new Set([p.nextTerm.documentId, ...matched])] : matched;
  };
  const ids = [...new Set(asked.flatMap(noticesOf))];
  if (!ids.length) return policies;
  const [pages, paid] = await Promise.all([
    query<{ policy_id: string; page_number: number; text: string | null }>(
      "SELECT policy_id::text AS policy_id,page_number,text FROM policy_pages WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) AND page_number<=3 ORDER BY page_number", [accountId, ids]),
    query<{ policy_id: string | null; source_document_id: string | null; policy_number: string | null; payment_date: string }>(
      "SELECT policy_id::text AS policy_id,source_document_id::text AS source_document_id,policy_number,payment_date::text AS payment_date FROM premium_records WHERE account_id=$1 AND payment_date IS NOT NULL", [accountId])]);
  return policies.map((p) => {
    if (!asked.includes(p)) return p;
    // A day long before the new period, or long after it starts, is not this renewal's.
    const from = dayOf(p.nextTerm?.from ?? p.endsOn) ?? today;
    const notices = noticesOf(p), ahead = (x: { day: number; before: boolean }) => x.day >= today + (x.before ? 1 : 0);
    // Its own papers' names, and its notice's ("Quill HomePlus" for "Quill Home Contents"); a letter's may be of another policy.
    const ownFor = (notice: string): Own => ({ insurer: p.insurer ?? "", plan: [p.name, ...[...new Set([...p.documentIds, notice])].map((id) => byId.get(id)).map((d) => (d && d.document_role !== "insurer_letter" ? d.product_name ?? "" : ""))].join(" ") });
    const all = notices.flatMap((notice) => {
      const ask = renewalAsk(pages.rows.filter((x) => x.policy_id === notice).map((x) => ({ page: x.page_number, text: x.text ?? "" })), byId.get(notice)?.document_role === "insurer_letter", ownFor(notice));
      // Once the cover has run out, the notice is on file whatever its day: Home asked for "the renewal notice" again (TE2 round 195).
      return ask && (ahead(ask) || (p.state === "renewal_due" && !p.nextTerm)) && Math.abs(ask.day - from) <= 92 ? [{ notice, ...ask }] : [];
    });
    // The notice of the next period speaks for it while its own day is still to come; a reminder only after that.
    const itsOwn = p.nextTerm ? all.filter((x) => x.notice === p.nextTerm!.documentId) : [], dated = itsOwn.length ? itsOwn : all;
    // A reminder's day still to come stands over the first notice's, now gone.
    const found = dated.some(ahead) ? dated.filter(ahead) : dated;
    // Two notices with two days: which one stands is not known.
    // Its day can't be said, and the notice is on file all the same: it is not asked for again.
    const unsaid = p.state === "renewal_due" && !p.nextTerm && dated.length ? { ...p, renewalNoticeOnFile: true as const } : p;
    if (!found.length) return unsaid;
    // The latest day stands for all of them when a payment is looked for.
    const { notice, day, before } = found.reduce((a, b) => (b.day > a.day ? b : a)), number = normalizedIdentifier(byId.get(notice)?.policy_number);
    // A payment of this policy made since the notice could have been sent, as lapse warnings are settled (lapse-warning.ts).
    // The notice's own record is not a payment: its date can be the day it asks for. A letter that asks for none may be the receipt.
    const settled = paid.rows.some((r) => {
      const on = dayOf(r.payment_date);
      const doc = r.source_document_id ?? r.policy_id;
      return !notices.some((id) => id === doc && (byId.get(id)?.document_role !== "insurer_letter" || all.some((x) => x.notice === id))) && on != null && on <= today && on >= day - 92
        && ((r.policy_id != null && p.documentIds.includes(r.policy_id)) || (!!number && normalizedIdentifier(r.policy_number) === number));
    });
    // A letter since then that says it was renewed, or that it was cancelled or will not be: no day to pay by stands.
    const since = (re: RegExp) => notices.some((id) => {
      if (byId.get(id)?.document_role !== "insurer_letter") return false;
      const its = pages.rows.filter((x) => x.policy_id === id).map((x) => ({ page: x.page_number, text: x.text ?? "" })), on = letterDay(its.find((x) => x.page === 1)?.text);
      return on != null && on <= today && on >= day - 92 && asFact(its, re, ownFor(id));
    });
    if (since(NOT_RENEWING)) return p;
    if (since(RENEWED)) return unsaid === p ? p : { ...unsaid, renewalPaymentOnFile: true as const };
    // Its receipt is on file too: only the new schedule is left to ask for.
    if (settled) return unsaid === p ? p : { ...unsaid, renewalPaymentOnFile: true as const };
    if (new Set(found.map((x) => x.day)).size > 1) return unsaid;
    const by = { payByText: dayText(day), ...(before ? { payBefore: true as const } : {}), ...(!ahead({ day, before }) ? { passed: true as const } : {}) };
    return p.nextTerm ? { ...p, nextTerm: { ...p.nextTerm, ...by } } : { ...p, renewalPayBy: by };
  });
}
