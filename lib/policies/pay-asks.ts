/**
 * The day an insurer's letter asks for a payment by: "The first part is due on 05/01/2027.", "You must pay S$95.00 by
 * 05/01/2027 to keep your policy in force." It was on no page: no premium is said to be unpaid, so it is no lapse warning
 * (lapse-warning.ts), and it is no renewal notice (renewal-pay-by.ts) (TE2 round 180 #1). Home and Premiums give the day
 * and the policy, never the letter's amount.
 */
import { query } from "@/lib/db/client";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { CAME_IN, lapseWarningOf, lapseWarningTitle, maybeSameInsurer, noticesAbout, WRONG_LETTER, type NoticeAbout } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { letterBody, letterSentences } from "@/lib/policies/letter-body";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { settled } from "@/lib/policies/renewal-pay-by";

const SUM = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\d[\d,]*(?:\.\d{1,2})?)`;
const ORDER = String.raw`(?:first|second|third|fourth|fifth|sixth|next|final|last|1st|2nd|3rd|4th)`, PART = String.raw`(?:part|instal?ment|payment)`;
/** A part of an agreed sum, or the premium; no other thing: not "the excess", "the loan" or "the rider premium". */
const A_PART = String.raw`(?:(?:your|the)\s+${ORDER}\s+(?:monthly\s+)?${PART}(?:\s+of\s+${SUM})?)`;
const PAYABLE = String.raw`(?:${A_PART}|${SUM}|(?:your|the)\s+(?:(?:overdue|unpaid|outstanding|missed|late|full|monthly|annual|yearly|quarterly)\s+)*(?:premium|payment|instal?ment)(?:\s+of\s+${SUM})?)`;
const BY = String.raw`(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+(?:the\s+)?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?`;
const KEEP = String.raw`to\s+(?:keep|continue|maintain)\s+(?:your|the|this)\s+(?:policy|plan|cover(?:age)?)(?:\s+(?:in\s+force|going|active))?`;
const ASKS = [
  String.raw`(?:${KEEP},?\s+)?(?:please|kindly|you\s+(?:must|need\s+to|should))\s+(?:pay|make)\s+${PAYABLE}(?:\s+(?:to\s+us|in\s+full))?\s+(?<before>${BY})${PRINTED_DATE}(?:,?\s+${KEEP})?`,
  String.raw`${A_PART}\s+(?:is|will\s+be|falls)\s+(?:due|payable)\s+(?<before>on\s+(?:the\s+)?|${BY})${PRINTED_DATE}`,
  String.raw`${A_PART}\s+(?:must|should|needs?\s+to)\s+(?:be\s+(?:paid|made|received)|reach\s+us)\s+(?<before>${BY})${PRINTED_DATE}`,
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** Taken for them, their own choice, or not a letter about this. */
const NOT_THIS = /\b(?:giro|deduct\w*|debit\w*|auto[\s-]?pay|automatic\w*|charged?\s+to|collect\w*|optional|top[\s-]?ups?|riders?|add-?ons?|loan|claims?|excess|quot(?:e|ation)|offer\w*|propos\w*|illustrat\w*|example|specimen|if\s+you\s+(?:wish|want|would\s+like|choose|decide|agree|accept)|need\s+not|(?:do\s+not|don['’]t)\s+need\s+to|cancel\w*|surrender\w*|has\s+(?:lapsed|ended)|waive\w*)\b/iu;

/** The next day a letter asks for a payment by, still ahead, or null. Read from a letter short enough to be read whole, and
 * only where nothing in it speaks of another way it is paid, of a choice, or of the money having come. Pure. */
export function payAskOf(pages: { page: number; text: string }[], today: number): { day: number; before: boolean } | null {
  const body = letterBody(pages, 10);
  if (!body?.length || body.some((s) => NOT_THIS.test(s) || WRONG_LETTER.test(s)) || moneyCame(pages)) return null;
  const days = body.flatMap((s) => {
    const m = ASKS.map((re) => re.exec(s)).find(Boolean), day = m ? dayOf(m.slice(1).find((x) => x && x !== m.groups?.before)) : null, before = !!m && /^before\b/i.test(m.groups?.before ?? "");
    return day != null && day >= today + (before ? 1 : 0) ? [{ day, before }] : [];
  });
  return days.sort((a, b) => a.day - b.day)[0] ?? null;
}
const moneyCame = (pages: { text: string }[]) => settled(pages.map((p) => p.text.replace(/\s+/g, " ")).join(" ")) || letterSentences(pages.map((p) => p.text).join("\n\n")).some((s) => CAME_IN.test(s) && !/^(?:if|once|when|unless)\b/iu.test(s));

export type PayAskDoc = { id: string; insurer: string | null; policy_number: string | null; line: string };
/** Home's and Premiums' line. The policy, the day, nothing worked out. Pure. */
export const payAskLine = (title: string | null, letterDay: number | null, ask: { day: number; before: boolean }) =>
  `The insurer’s letter${letterDay == null ? "" : ` of ${dayText(letterDay)}`}${title ? ` about ${title}` : ""} asks for a payment ${ask.before ? "before" : "by"} ${dayText(ask.day)}.`;

/** The person's letters that ask for a payment by a day still ahead: the newest for each policy, until a payment of that
 * policy or a later letter that says the money came. One that a lapse warning already says is left to it. */
export async function payAsksFor(accountId: string, person: { id: string; name: string }, today: number): Promise<PayAskDoc[]> {
  const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other"], "\\m(pay|payment|premium|instal+ment|due)\\M", 40)).filter((d) => !printsAnotherInsured(d.pages, person.name));
  const asks = letters.flatMap((d) => { const ask = lapseWarningOf(d.pages) ? null : payAskOf(d.pages, today); return ask ? [{ d, ask }] : []; });
  if (!asks.length) return [];
  const paid = (await query<{ policy_number: string | null; payment_date: string }>(
    "SELECT policy_number,payment_date::text AS payment_date FROM premium_records WHERE account_id=$1 AND payment_date IS NOT NULL AND policy_number IS NOT NULL", [accountId])).rows;
  const number = (n: string | null) => normalizedIdentifier(n), same = (a: NoticeAbout, b: NoticeAbout) => !!number(a.policy_number) && number(a.policy_number) === number(b.policy_number) && maybeSameInsurer(a.insurer, b.insurer);
  const out = new Map<string, PayAskDoc>();
  for (const { d, ask } of asks) {
    const since = d.day ?? ask.day - 92;
    if (letters.some((o) => o.id !== d.id && same(o, d) && (o.day ?? Infinity) > (d.day ?? -1) && (moneyCame(o.pages) || payAskOf(o.pages, today)))) continue;
    if (number(d.policy_number) && paid.some((r) => { const on = dayOf(r.payment_date); return number(r.policy_number) === number(d.policy_number) && on != null && on >= since && on <= today; })) continue;
    // The same letter uploaded twice is one line.
    const line = payAskLine(lapseWarningTitle(d), d.day, ask), key = `${number(d.policy_number)}|${line}`;
    if (!out.has(key)) out.set(key, { id: d.id, insurer: d.insurer, policy_number: d.policy_number, line });
  }
  return [...out.values()];
}
