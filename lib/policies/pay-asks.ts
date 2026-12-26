/**
 * The day an insurer's letter asks for a payment by: "The first part is due on 05/01/2027.", "You must pay S$95.00 by
 * 05/01/2027 to keep your policy in force." It was on no page: no premium is said to be unpaid, so it is no lapse warning
 * (lapse-warning.ts), and it is no renewal notice (renewal-pay-by.ts) (TE2 round 180 #1). Home and Premiums give the day
 * and the policy, never the letter's amount.
 */
import { query } from "@/lib/db/client";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { CAME_IN, lapseWarningOf, lapseWarningTitle, maybeSameInsurer, NOT_COLLECTED, noticesAbout, WRONG_LETTER, type NoticeAbout } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { letterBody, letterSentences } from "@/lib/policies/letter-body";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { settled } from "@/lib/policies/renewal-pay-by";

const SUM = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\d[\d,]*(?:\.\d{1,2})?)`;
const ORDER = String.raw`(?:first|second|third|fourth|fifth|sixth|next|final|last|1st|2nd|3rd|4th)`, PART = String.raw`(?:part|instal?ment|payment)`;
/** A part of an agreed sum, or the premium; no other thing: not "the excess", "the loan" or "the rider premium". */
const A_PART = String.raw`(?:(?:your|the)\s+${ORDER}\s+(?:monthly\s+)?${PART}(?:\s+of\s+${SUM})?)`;
/** What a change to the policy adds: "the extra S$48.00", "an additional premium of S$48.00" (TE2 round 213 #1). */
const EXTRA = String.raw`(?:(?:the|your|this|an)\s+(?:extra|additional)\s+(?:${SUM}|(?:premium|amount|sum|payment)(?:\s+of\s+${SUM})?))`;
const PAYABLE = String.raw`(?:${A_PART}|${EXTRA}|${SUM}|(?:your|the)\s+(?:(?:overdue|unpaid|outstanding|missed|late|full|monthly|annual|yearly|quarterly)\s+)*(?:premium|payment|instal?ment)(?:\s+of\s+${SUM})?|(?:your|the)\s+(?:outstanding|overdue|unpaid)\s+(?:amount|balance|sum)(?:\s+of\s+${SUM})?)`;
const BY = String.raw`(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+(?:the\s+)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?`;
const KEEP = String.raw`to\s+(?:keep|continue|maintain)\s+(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)(?:\s+(?:in\s+force|going|active))?`;
/** "... or your policy will be cancelled." */
const ELSE = String.raw`(?:,?\s+(?:or(?:\s+else)?|otherwise),?\s+(?:(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)\s+(?:will|may)\s+(?:be\s+(?:cancelled|canceled|terminated|ended|stopped)|end|stop|lapse)|we\s+(?:will|may)\s+(?:cancel|end)\s+(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)))`;
const ASKS = [
  String.raw`(?:${KEEP},?\s+)?(?:please|kindly|you\s+(?:must|need\s+to|should))\s+(?:pay|make)\s+${PAYABLE}(?:\s+(?:to\s+us|in\s+full))?\s+(?<before>${BY})${PRINTED_DATE}(?:,?\s+${KEEP})?${ELSE}?`,
  String.raw`(?:${A_PART}|${EXTRA})\s+(?:is|will\s+be|falls)\s+(?:due|payable)\s+(?<before>on\s+(?:the\s+)?|${BY})${PRINTED_DATE}`,
  String.raw`(?:${A_PART}|${EXTRA})\s+(?:must|should|needs?\s+to)\s+(?:be\s+(?:paid|made|received)|reach\s+us)\s+(?<before>${BY})${PRINTED_DATE}`,
  String.raw`(?:we\s+(?:must|need\s+to)\s+receive|we\s+need)\s+(?:your|the)\s+(?:(?:overdue|unpaid|outstanding|full)\s+)*(?:premium|payment)(?:\s+of\s+${SUM})?\s+(?<before>${BY})${PRINTED_DATE}(?:,?\s+${KEEP})?${ELSE}?`,
  // The premium is named by the sentence, or by an earlier one: "We have not received your premium of S$45.00. Please pay by ..." (TE2 round 194).
  String.raw`(?:${KEEP},?\s+)?(?:please|kindly|you\s+(?:must|need\s+to|should))\s+(?<bare>pay|make\s+(?:the\s+)?payment)(?:\s+(?:to\s+us|in\s+full))?\s+(?<before>${BY})${PRINTED_DATE}(?:,?\s+${KEEP})?${ELSE}?`,
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
const TO_KEEP = new RegExp(String.raw`\b${KEEP}|${ELSE}[.!]?$`, "iu");
const NOT_IN_YET = /\bpremium\b/iu, NOT_PAID = /\b(?:not\s+(?:yet\s+)?(?:been\s+)?(?:received|paid|arrived)|(?<!\b(?:not|no\s+longer|nothing(?:\s+is)?)\s)(?:unpaid|overdue|outstanding))\b/iu;
/** What happens if they do not pay: "If you do not pay, we will cancel your policy.", "You cannot make a claim until we receive
 * it." Its "cancel" and "claim" are no other subject: that letter has the most at stake (TE2). */
const OR_ELSE = /^(?:(?:if|unless)\s+(?:you\s+(?:do\s+not\s+|don['\u2019]t\s+)?pay|we\s+(?:do\s+not\s+|don['\u2019]t\s+)?receive)\b|otherwise\b|you\s+(?:cannot|can['\u2019]t|will\s+not\s+be\s+able\s+to)\s+(?:make\s+a\s+)?claim\s+(?:until|unless)\s+(?:we\s+receive|you\s+pay)\b)/iu;
/** The same turned round: "We will cancel your policy if you do not pay.", "We cannot pay claims until you have paid." */
const ELSE_LAST = /^(?:we\s+(?:will|may)\s+(?:have\s+to\s+)?cancel\s+(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)|(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)\s+(?:will|may)\s+be\s+cancell?ed|we\s+(?:cannot|can['\u2019]t|will\s+not)\s+pay\s+(?:any\s+|your\s+)?claims?)\s+(?:if|unless|until)\s+(?:you\s+(?:do\s+not\s+|don['\u2019]t\s+|have\s+(?:not\s+)?)?pa(?:y|id)|we\s+(?:do\s+not\s+|don['\u2019]t\s+|have\s+(?:not\s+)?)?receive[d]?)\b/iu;
const ELSE_TAIL = new RegExp(`${ELSE}[.!]?$`, "iu");
/** What the insurer has done to the policy already: "As you asked, we have added Priya as a named rider from 5 January 2027."
 * Its "rider" is a person, or a part now in the policy, not one on offer (TE2 on round 213 #1). */
const ADDED = /^(?:(?:as\s+(?:you\s+asked|requested|agreed)|at\s+your\s+request),?\s+)?we\s+have\s+(?:now\s+)?(?:added|included|put|changed|updated)\b/iu;
const besides = (said: string) => { const s = ADDED.test(said) ? said.replace(/\b(?:riders?|add-?ons?)\b/giu, " ") : said; return (/\byou\s+(?:may|can)\s+cancel\b/iu.test(s) ? s : OR_ELSE.test(s) || ELSE_LAST.test(s) || ELSE_TAIL.test(s) ? s.replace(/\b(?:cancel\w*|claims?)\b/giu, " ") : s); };
/** Taken for them, their own choice, or not a letter about this. */
const NOT_THIS = /\b(?:giro|deduct\w*|debit\w*|auto[\s-]?pay|automatic\w*|charged?\s+to|collect\w*|optional|top[\s-]?ups?|riders?|add-?ons?|loan|claims?|excess|quot(?:e|ation)|offer\w*|propos\w*|illustrat\w*|example|specimen|if\s+you\s+(?:wish|want|would\s+like|choose|decide|agree|accept)|need\s+not|(?:do\s+not|don['’]t)\s+need\s+to|cancel\w*|surrender\w*|has\s+(?:lapsed|ended)|waive\w*)\b/iu;

/** "We will send you a receipt" sends no money. */
const NO_PAPER = String.raw`(?!\s+(?:you\s+)?(?:an?|the|your|another)\s+(?:[\p{L}-]+\s+)?(?:reminder|receipt|letter|notice|statement|copy|bill)\b)`;
/** The money goes the other way ("Your annuity has started. The first payment is due on ..."), somebody or something else
 * pays it, nothing has to be done, or it is a bill for treatment or for more cover (Critic). */
const NOT_THEIRS = new RegExp([
  String.raw`\bannuit(?:y|ies)\b|\bbonus(?:es)?\b|\bpay-?outs?\b|\bincome\b|\brefund\w*|\breimburs\w*|\bcash\s?back\b|\bcoupons?\b|\b(?:survival|cash|maturity|death|living|monthly)\s+(?:benefits?|money|proceeds|bonus)\b|\bpayable\s+to\s+you\b`,
  String.raw`\bwe\s+(?:(?:will|shall|can|have|are|now|must)\s+){0,2}(?:pay(?:ing)?|send(?:ing)?|transfer(?:ring)?|credit(?:ing)?|tak(?:e|ing))\b${NO_PAPER}|\byou\s+(?:(?:will|shall|can|now)\s+){0,2}(?:receive|get)\b${NO_PAPER}|\b(?:paid|sent|transferred|credited)\s+(?:in)?to\s+you\b`,
  String.raw`\bmedisave\b|\bcpf\b|\bstanding\s+order\b|\bemployers?\b|\b(?:your|the)\s+company\s+(?:will\s+)?pays?\b|\bfrom\s+your\s+(?:[\p{L}-]+\s+){0,2}(?:account|card)\b|\b(?:on\s+your\s+behalf|for\s+you)\b`,
  String.raw`\b(?:do\s+not|don['\u2019]t|will\s+not|won['\u2019]t)\s+(?:need|have\s+to)\b|\bno\s+need\s+to\b|\bnothing\s+(?:(?:more|further|else)\s+)?(?:to|is)\b|\bno\s+(?:(?:further|other)\s+)?(?:action|payment)\b`,
  String.raw`\bco-?pay\w*|\bco-?insurance\b|\bdeductible\b|\bclinic\b|\binvoice\b|\btoo\s+much\b|\boverpa\w*|\b(?:raise|increase|upgrade|extend|reinstate|top\s+up)\s+(?:your|the|this)\s+(?:policy|plan|cover\w*|sum|limit)\b|\bcan\s+be\s+reinstated\b`,
].join("|"), "iu");
/** The day itself was moved, in this letter or a later one: which day stands is not worked out here. */
export const DAY_MOVED = /\b(?:have|has|had)\s+until\b|\bmore\s+time\b|\b(?:new|revised|later)\s+(?:due\s+|payment\s+)?(?:date|day)\b|\b(?:extend\w*|postpon\w*|moved?|chang\w*|defer\w*)\s+(?:[\p{L}-]+\s+){0,4}(?:date|day|deadline|time)\b|\b(?:date|day|deadline)\s+(?:[\p{L}-]+\s+){0,3}(?:extended|postponed|moved|changed|deferred)\b/iu;
/** What a later letter about the policy may say that ends the ask, though no payment is spoken of. */
const ENDS_IT = /\b(?:cancel\w*|surrender\w*|lapsed|ended|terminat\w*|waive\w*|in\s+error|by\s+mistake|disregard|ignore|no\s+longer)\b/iu;

/** "The next payment is due on ..." alone does not say who pays: the letter must also say that the household does. "Your
 * first instalment" says so itself. */
const DUE_ONLY = /\b(?:part|payment)\b[^.]*\b(?:due|payable)\b/iu, THEY_PAY = /\b(?:you\s+(?:have\s+)?(?:agreed|asked|chosen|must|need|should|still\s+need|have)\s+to\s+pay|you\s+(?:must|should|can|may|will)\s+pay|please\s+pay|(?:if|while|once|when)\s+you\s+(?:do\s+not\s+)?pay|your\s+(?:[\p{L}-]+\s+)?premiums?|you\s+owe)\b/iu;

/** The insurer will try for the missed premium again: "We will try again on 5 January 2027." (TE2 round 208 #1). */
const TRY_AGAIN = new RegExp(String.raw`^(?:we\s+(?:will|shall)\s+(?:(?:try|attempt)\s+(?:to\s+(?:collect|deduct|take|debit)\s+(?:it|this|the\s+(?:premium|payment|amount|sum)|your\s+premium)\s+)?again|(?:collect|deduct|take|debit)\s+(?:it|(?:the|your|this)\s+premium)\s+again)(?:\s+from\s+your\s+(?:[\p{L}-]+\s+){0,2}(?:account|card))?|(?:our|the)\s+(?:next|second|last|final)\s+(?:attempt|try)(?:\s+to\s+(?:collect|deduct|take|debit)\s+(?:it|this|(?:the|your)\s+(?:premium|payment|amount|sum)))?\s+(?:will\s+be|is))\s+on\s+(?:the\s+)?${PRINTED_DATE}[.!]?$`, "iu");
const ENOUGH = /^please\s+(?:keep|have|make\s+sure\s+(?:that\s+)?(?:there\s+is|you\s+have)|ensure\s+(?:that\s+)?(?:there\s+is|you\s+have))\s+(?:enough|sufficient)\s+(?:money|funds|balance)(?:\s+in\s+your\s+(?:[\p{L}-]+\s+){0,2}account)?(?:\s+(?:by|on|before)\s+(?:then|that\s+(?:day|date)))?[.!]?$/iu;
/** Nothing is left to try for. */
const SETTLED = /\b(?:sorted\s+out|put\s+right|resolved|settled)\b|\b(?:policy|plan|cover(?:age)?)\s+(?:(?:has|was)\s+(?:now\s+|already\s+)?)?(?:ended|lapsed)\b|\b(?:premium|payment|contribution)s?\s+(?:(?:has|have)\s+(?:(?:now|since|already)\s+)?been|(?:is|are|was|were)\s+(?:now|since|already))\s+(?:paid|received|collected|taken|deducted|cleared)\b/iu;
export type PayAsk = { day: number; before: boolean; /** The insurer tries for it again on that day. */ again?: true; /** It asks for enough money in the account. */ enough?: true };

/** An extra sum is owed only for a change the letter says was made. The same ask follows an offer: "You can add flood cover for S$48.00." */
const EXTRA_ASK = new RegExp(String.raw`^(?:(?:please|kindly|you\s+(?:must|need\s+to|should))\s+(?:pay|make)\s+)?${EXTRA}(?=\s|[.!]|$)`, "iu");
const CHANGE_MADE = /^(?:(?:(?:as\s+you\s+asked|at\s+your\s+request|thank\s+you)[,.]?\s+)?we\s+(?:have\s+|['\u2019]ve\s+)?(?:now\s+)?(?:added|changed|updated|increased|raised|amended)\b|(?:your|the|this)\s+(?:new\s+|annual\s+|yearly\s+|monthly\s+)?premium\s+(?:(?:now\s+)?(?:goes|rises|increases)|(?:has|will)\s+(?:now\s+)?(?:gone?|go|risen|rise|increased?|been\s+increased|be\s+increased)|went|rose|increased|is\s+now)\b|(?:your|the|this)\s+(?:[\p{L}-]+\s+){0,3}(?:policy|plan|cover(?:age)?)\s+(?:has\s+(?:now\s+)?been|was|is\s+now)\s+(?:changed|updated|increased|amended))/iu;
const STILL_A_CHOICE = /\?\s*$|\b(?:(?:you|we)\s+(?:can|could|may|might)\s+(?:also\s+)?(?:add|cover|include|upgrade|increase|raise|extend|change|choose)|would\s+(?:you\s+)?like|estimate\w*|asked\s+(?:us\s+)?(?:about|for)|interested|available|choice|upgrad\w*)\b/iu;
/** The next day a letter asks for a payment by, still ahead, or null. Read from a letter short enough to be read whole, and
 * only where nothing in it speaks of another way it is paid, of a choice, or of the money having come. Pure. */
export function payAskOf(pages: { page: number; text: string }[], today: number): PayAsk | null {
  const body = letterBody(pages, 10), missed = (pages.some((p) => /\b(?:premium|contribution)s?\b/iu.test(p.text)) ? body?.findIndex((s) => NOT_COLLECTED.test(s)) : -1) ?? -1;
  const itsOwn = (s: string) => missed >= 0 && (NOT_COLLECTED.test(s) || TRY_AGAIN.test(s) || ENOUGH.test(s));
  if (!body?.length || body.filter((s) => !itsOwn(s)).some((s) => NOT_THIS.test(besides(s)) || NOT_THEIRS.test(besides(s)) || DAY_MOVED.test(s) || WRONG_LETTER.test(s)) || moneyCame(pages)) return null;
  const theyPay = body.some((s) => THEY_PAY.test(s)), changed = body.some((s) => CHANGE_MADE.test(s) && !/\b(?:if|once|when|unless|until|before)\b/iu.test(s)) && !body.some((s) => STILL_A_CHOICE.test(s));
  const days = body.flatMap((s, i): PayAsk[] => {
    const again = missed >= 0 && missed < i ? dayOf(TRY_AGAIN.exec(s)?.[1]) : null;
    if (again != null) return again >= today && !body.some((x) => SETTLED.test(x.replace(/\b(?:if|once|when|unless|until)\b.*$/iu, ""))) ? [{ day: again, before: false, again: true, ...(body.some((x) => ENOUGH.test(x)) ? { enough: true as const } : {}) }] : [];
    if ((DUE_ONLY.test(s) && !theyPay) || (EXTRA_ASK.test(s) && !changed)) return [];
    const m = ASKS.map((re) => re.exec(s)).find(Boolean), day = m ? dayOf(m.slice(1).find((x) => x && x !== m.groups?.before && x !== m.groups?.bare)) : null, before = !!m && /^before\b/i.test(m.groups?.before ?? "");
    if (m?.groups?.bare && !TO_KEEP.test(s) && !(missed >= 0 && missed < i) && !body.slice(0, i).some((x) => NOT_IN_YET.test(x) && NOT_PAID.test(x) && !/\b(?:if|unless|when|once)\b/iu.test(x))) return [];
    return day != null && day >= today + (before ? 1 : 0) ? [{ day, before }] : [];
  });
  return days.sort((a, b) => a.day - b.day)[0] ?? null;
}
const moneyCame = (pages: { text: string }[]) => settled(pages.map((p) => p.text.replace(/\s+/g, " ")).join(" ")) || letterSentences(pages.map((p) => p.text).join("\n\n")).some((s) => CAME_IN.test(s.replace(/\b(?:if|once|when|unless|until)\b.*$/iu, "")));

/** A later letter that may take the ask back or move its day. */
const mayEndIt = (pages: { text: string }[]) => letterSentences(pages.map((p) => p.text).join("\n\n")).some((s) => ENDS_IT.test(s) || DAY_MOVED.test(s));

export type PayAskDoc = { id: string; insurer: string | null; policy_number: string | null; line: string };
/** Home's and Premiums' line. The policy, the day, nothing worked out. Pure. */
export const payAskLine = (title: string | null, letterDay: number | null, ask: PayAsk) => ask.again
  ? `The insurer’s letter${letterDay == null ? "" : ` of ${dayText(letterDay)}`}${title ? ` about ${title}` : ""} says a premium could not be collected. It will try again on ${dayText(ask.day)}.${ask.enough ? " It asks you to keep enough money in your account." : ""}`
  : `The insurer’s letter${letterDay == null ? "" : ` of ${dayText(letterDay)}`}${title ? ` about ${title}` : ""} asks for a payment ${ask.before ? "before" : "by"} ${dayText(ask.day)}.`;

/** The person's letters that ask for a payment by a day still ahead: the newest for each policy, until a payment of that
 * policy or a later letter that says the money came. One that a lapse warning already says is left
 * to it, but for the day the insurer tries again, which that warning does not give. */
export async function payAsksFor(accountId: string, person: { id: string; name: string }, today: number): Promise<PayAskDoc[]> {
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other"], "\\m(pay|payment|premium|instal+ment|due|until|time|date|day|deadline|cancel[a-z]*|surrender[a-z]*|lapsed|ended|terminat[a-z]*|waive[a-z]*|error|mistake|disregard|ignore|longer)\\M", 40)).filter((d) => !printsAnotherInsured(d.pages, person.name));
  const asks = letters.flatMap((d) => { const ask = payAskOf(d.pages, today); return ask && (ask.again || !lapseWarningOf(d.pages)) ? [{ d, ask }] : []; });
  if (!asks.length) return [];
  const paid = (await query<{ policy_number: string | null; payment_date: string }>(
    "SELECT policy_number,payment_date::text AS payment_date FROM premium_records WHERE account_id=$1 AND payment_date IS NOT NULL AND policy_number IS NOT NULL", [accountId])).rows;
  const number = (n: string | null) => normalizedIdentifier(n), same = (a: NoticeAbout, b: NoticeAbout) => !!number(a.policy_number) && number(a.policy_number) === number(b.policy_number) && maybeSameInsurer(a.insurer, b.insurer);
  const out = new Map<string, PayAskDoc>();
  for (const { d, ask } of asks) {
    const since = d.day ?? ask.day - 92;
    if (letters.some((o) => o.id !== d.id && same(o, d) && (o.day ?? Infinity) > (d.day ?? -1) && (moneyCame(o.pages) || mayEndIt(o.pages) || payAskOf(o.pages, today)))) continue;
    if (number(d.policy_number) && paid.some((r) => { const on = dayOf(r.payment_date); return number(r.policy_number) === number(d.policy_number) && on != null && on >= since && on <= today; })) continue;
    // The same letter uploaded twice is one line.
    const line = payAskLine(lapseWarningTitle(d), d.day, ask), key = `${number(d.policy_number)}|${line}`;
    if (!out.has(key)) out.set(key, { id: d.id, insurer: d.insurer, policy_number: d.policy_number, line });
  }
  return [...out.values()];
}
