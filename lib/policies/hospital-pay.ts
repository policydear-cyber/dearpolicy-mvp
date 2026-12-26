/**
 * The day a claim letter asks the household to pay the hospital its share by: "You need to pay the hospital S$1,500.00
 * yourself. Please pay the hospital by 08/01/2027." It was on no page (TE2 round 186 #3): pay-asks.ts reads only money for the
 * insurer. Home gives the day and the policy, never the letter's amount.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout, WRONG_LETTER } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { letterBody, letterSentences } from "@/lib/policies/letter-body";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { DAY_MOVED } from "@/lib/policies/pay-asks";

const SUM = String.raw`(?:(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\d[\d,]*(?:\.\d{1,2})?)`;
/** What is paid: a sum, or the household's own part of the bill. */
const PART = String.raw`(?:(?:the|your|this)\s+(?:(?:remaining|outstanding|unpaid)\s+)?(?:share|part|portion|balance|amount|sum|rest|bill|co-?payment|deductible|excess)(?:\s+of\s+(?:${SUM}|the\s+bill))?|${SUM})`;
const WHO = String.raw`(?:the|your)\s+(?<payee>hospital|clinic)`, SELF = String.raw`(?:\s+(?:yourself|directly|in\s+full))?`;
const BY = String.raw`\s+(?<before>(?:by|before|on\s+or\s+before|no\s+later\s+than)\s+)(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\s+)?${PRINTED_DATE}`;
const START = String.raw`(?:(?:please|kindly)|you\s+(?:must|should|(?:will\s+)?need\s+to|(?:will\s+)?have\s+to))\s+(?:pay|settle)\s+`;
const ASKS = [`${START}${WHO}(?:\\s+${PART})?${SELF}${BY}`, `${START}${PART}${SELF}\\s+(?:to|with|at)\\s+${WHO}${SELF}${BY}`].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** Nothing to pay after all, somebody else pays it, or it is a condition or an example. */
const NOT_OWED = /\b(?:need\s+not|no\s+need\s+to|nothing\s+(?:(?:more|further|else)\s+)?to\s+pay|(?:do|does|will)\s+not\s+(?:need|have)\s+to|(?:don|won)['’]t\s+(?:need|have)\s+to|no\s+(?:(?:further|other)\s+)?payment|on\s+your\s+behalf|for\s+you\b|pay\s+you\s+back|reimburs\w*|example|specimen|quot(?:e|ation)|estimat\w*|if\s+you\s+(?:wish|want|choose|agree|prefer)|(?:your\s+)?(?:employer|company|medisave|rider)\s+(?:will\s+|has\s+)?(?:pay|paid|cover)\w*|(?:covered|paid)\s+by\s+(?:your|the)\s+(?:rider|employer|company|other\s+\w+))\b/iu;
/** A heading that holds the sentence under it to a case: "If your claim is declined:", "For stays without a letter of guarantee" (Critic). */
const CASE_ABOVE = /^(?:if|where|when|unless|for|in\s+case|should)\b.*[^.!?]$/iu;
const PAID = /\b(?:you|your)\b[^.]*\b(?:have\s+paid|has\s+been\s+paid|been\s+settled|have\s+settled|paid\s+in\s+full|fully\s+paid)\b/iu;

/** What the insurer has paid already leaves the household's own part to pay: "We have paid S$3,180.00 to the hospital on your
 * behalf.", "Your claim has been paid." (Critic). */
const INSURER_PAID = /^(?:we\s+(?:have\s+|['’]ve\s+)?(?:now\s+|already\s+)?paid\b.*?\b(?:on\s+your\s+behalf|for\s+you)|your\s+claim\s+has\s+(?:now\s+|already\s+)?been\s+paid)$/iu;
const WHOLE = /\b(?:all|whole|full|entire|rest|remaining|balance|share|your\s+part)\b/iu;

/** The next such day still ahead, or null. Read from a letter short enough to be read whole. Pure. */
export function hospitalAskOf(pages: { text: string }[], today: number): { day: number; before: boolean; payee: string } | null {
  const body = letterBody(pages, 10)?.filter((s) => !INSURER_PAID.test(s.replace(/[.!]$/, "")) || WHOLE.test(s));
  if (!body?.length || body.some((s) => NOT_OWED.test(s) || PAID.test(s) || DAY_MOVED.test(s) || WRONG_LETTER.test(s))) return null;
  const asks = body.flatMap((s, i) => {
    const m = ASKS.map((re) => re.exec(s)).find(Boolean);
    if (!m || CASE_ABOVE.test(body[i - 1] ?? "")) return [];
    const g = m.groups!, day = dayOf(m.slice(1).find((x) => x && x !== g.before && x !== g.payee)), before = /^before/i.test(g.before);
    return day != null && day >= today + (before ? 1 : 0) ? [{ day, before, payee: g.payee.toLowerCase() }] : [];
  });
  return asks.sort((a, b) => a.day - b.day)[0] ?? null;
}

/** Home's line. The policy and the day, nothing worked out. Pure. */
export const hospitalAskLine = (title: string | null, letterDay: number | null, ask: { day: number; before: boolean; payee: string }) =>
  `The insurer’s letter${letterDay == null ? "" : ` of ${dayText(letterDay)}`}${title ? ` about ${title}` : ""} asks for a payment to the ${ask.payee} ${ask.before ? "before" : "by"} ${dayText(ask.day)}.`;

/** The person's claim letters that ask for it by a day still ahead, until a later letter of that policy about the bill. */
export async function hospitalAsksFor(accountId: string, person: { id: string; name: string }, today: number): Promise<string[]> {
  const letters = (await noticesAbout(accountId, person.id, ["claim_decision", "claim_receipt", "insurer_letter", "other"], "\\m(hospital|clinic|bill|claim)\\M", 40)).filter((d) => !printsAnotherInsured(d.pages, person.name));
  const number = (n: string | null) => normalizedIdentifier(n), out = new Set<string>();
  for (const d of letters) {
    const ask = hospitalAskOf(d.pages, today);
    if (!ask) continue;
    // A later letter that speaks of the hospital's bill, or takes this one back: which one stands is not worked out here.
    if (letters.some((o) => o.id !== d.id && !!number(d.policy_number) && number(o.policy_number) === number(d.policy_number) && maybeSameInsurer(o.insurer, d.insurer) && (o.day ?? Infinity) > (d.day ?? -1)
      && letterSentences(o.pages.map((p) => p.text).join("\n\n")).some((s) => /\b(?:hospital|clinic|bill)\b/i.test(s) || WRONG_LETTER.test(s) || DAY_MOVED.test(s)))) continue;
    out.add(hospitalAskLine(lapseWarningTitle(d), d.day, ask));
  }
  return [...out];
}
