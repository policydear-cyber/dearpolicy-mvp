import { query } from "@/lib/db/client";
import { activePredicate } from "@/lib/lifecycle/scopes";
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { sentencesOf } from "@/lib/policies/age-limit-rules";
import { lapseWarningTitle, noticesAbout } from "@/lib/policies/lapse-warning";
import { letterGreets } from "@/lib/policies/letter-asks";
import { dayOf } from "@/lib/policies/policy-dates";

/**
 * Money an insurer says it pays this person month by month, and the day it stops: "We are paying Poppy Hale S$900.00 a month
 * after the death of her mother, Clara Hale." with "The payments stop on 9 September 2034, when Poppy Hale turns 18." (TE2 round
 * 209 #3: both were on no page). The letter's own sentences are quoted on Life stages; nothing is added up or worked out, and
 * a claim not yet accepted, an offer or a payment with a condition is not said.
 */
const SUM = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\d[\d,]*(?:\.\d{1,2})?`;
const NAME = String.raw`(?:\p{Lu}[\p{L}'’-]*(?:\s+\p{Lu}[\p{L}'’-]*){0,4})`;
const EVERY = String.raw`(?:(?:a|each|every|per)\s+(?:week|month|quarter|year)|weekly|monthly|quarterly|yearly)`;
const PAYING = new RegExp(String.raw`^We\s+(?:are\s+(?:now\s+)?paying|now\s+pay|pay|have\s+(?:started|begun)\s+(?:to\s+pay|paying))\s+(?<who>you|${NAME})\s+(?:(?:a|an|your|the)\s+[^.\d]{0,50}?of\s+)?${SUM}\s+${EVERY}\b[^;]*[.!]?$`, "u");
const STOPS = new RegExp(String.raw`^(?:the|these|this|your|our)\s+(?:(?:monthly|weekly|yearly|regular|income|benefit)\s+){0,2}(?:payments?|income|benefit)\s+(?:will\s+)?(?:stops?|ends?|(?:is|are|will\s+be)\s+paid\s+until|continues?\s+until)\s+(?:on\s+)?(?:the\s+)?(${PRINTED_DATE})[^;]*[.!]?$`, "iu");
/** The sentence holds only sometimes, or is not about this household. */
const MAYBE = /\b(?:if|unless|once|when\s+you|while|as\s+long\s+as|provided|subject\s+to|up\s+to|may|might|could|can|not|example|sample|specimen|illustrat\w*|estimat\w*)\b/iu;
/** The money changes or is over, or was wrong: which figure stands is not known. */
const CHANGES = /\b(?:payments?|income|benefits?|claim|amount)\b[^.]{0,80}\b(?:stop(?:s|ped)?|end(?:s|ed)?|chang\w*|reduc\w*|increas\w*|suspend\w*|paus\w*|clos\w*|declin\w*|ceas\w*|overpaid|wrong|incorrect|(?:goes|go|went)\s+(?:up|down))\b|\b(?:stop(?:ped)?|end(?:ed)?|chang\w*|reduc\w*|increas\w*|suspend\w*|paus\w*|clos\w*|declin\w*)\b[^.]{0,60}\b(?:payments?|income|benefits?|claim)\b|\b(?:overpaid|no\s+longer)\b/iu;
/** What a missing paper would do is the request's own (letter-asks.ts), never a change. */
const REQUEST = /^(?:please|kindly|if\s+(?:we|you)\s+(?:do\s+not|don['’]t)|otherwise)\b/iu;

export type PaidNow = { sentence: string; /** The person the sentence names; null for "you". */ who: string | null };
/** The sentence that says the money is paid, with the one that says when it stops; null when either is in doubt. Pure. */
export function paidNowOf(pages: readonly { text: string }[], today: number): PaidNow | null {
  const every = pages.flatMap((p) => sentencesOf(p.text)), paying = every.filter((s) => s.length <= 200 && PAYING.test(s));
  if (paying.length !== 1 || MAYBE.test(paying[0])) return null;
  const stops = every.filter((s) => s.length <= 200 && STOPS.test(s) && !MAYBE.test(s)), day = stops.length === 1 ? dayOf(STOPS.exec(stops[0])?.[1]) : null;
  if (stops.length > 1 || (stops.length && (day == null || day < today))) return null;
  if (every.some((s) => s !== paying[0] && s !== stops[0] && !REQUEST.test(s) && CHANGES.test(s))) return null;
  const who = PAYING.exec(paying[0])!.groups!.who;
  return { sentence: [paying[0], ...stops].join(" "), who: who === "you" ? null : who };
}
/** A later letter that says something of the money or the claim: the earlier figure is no longer the newest word. */
export const speaksOfMoney = (pages: readonly { text: string }[]) => pages.flatMap((p) => sentencesOf(p.text)).some((s) => PAYING.test(s) || CHANGES.test(s));

export type PaidNowDoc = { documentId: string; title: string | null; sentence: string };
/** This person's letters that say so, the newest word of each policy. A letter that pays another person of the family by name, or
 * that greets another and pays "you", is that person's. */
export async function paidNowFor(accountId: string, member: { id: string; name: string }, today: number): Promise<PaidNowDoc[]> {
  const letters = await noticesAbout(accountId, member.id, ["insurer_letter", "claim_decision"], "(payment|paying|pays?|income|benefit|claim)");
  const found = letters.flatMap((l) => { const said = paidNowOf(l.pages, today); return said ? [{ l, said }] : []; });
  if (!found.length) return [];
  const family = (await query<{ id: string; display_name: string }>(`SELECT f.id::text AS id,f.display_name FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows;
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}]+/gu, " ").trim(), number = (l: (typeof letters)[number]) => normalizedIdentifier(l.policy_number) ?? "", seen = new Set<string>();
  return found.flatMap(({ l, said }) => {
    if (said.who ? plain(said.who) !== plain(member.name) : letterGreets(l.pages, member.id, family)) return [];
    // Another letter of the policy, as new or with no day, that speaks of the money: which one stands is not known.
    if (letters.some((o) => o !== l && number(o) === number(l) && speaksOfMoney(o.pages) && !(paidNowOf(o.pages, today)?.sentence === said.sentence) && (l.day == null || o.day == null || o.day >= l.day))) return [];
    const key = `${number(l)}|${said.sentence.toLowerCase()}`;
    return seen.has(key) ? [] : (seen.add(key), [{ documentId: l.id, title: lapseWarningTitle(l), sentence: said.sentence }]);
  });
}
