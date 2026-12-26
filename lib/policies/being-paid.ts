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
const PAYING = new RegExp(String.raw`^We\s+(?:are\s+(?:now\s+)?paying|now\s+pay|pay|will\s+pay|have\s+(?:started|begun)\s+(?:to\s+pay|paying))\s+(?<who>you|${NAME})\s+(?:(?:a|an|your|the)\s+[^.\d]{0,50}?of\s+)?${SUM}\s+${EVERY}\b[^;]*[.!]?$`, "u");
const STOPS = new RegExp(String.raw`^(?:the|these|this|your|our)\s+(?:(?:monthly|weekly|yearly|regular|income|benefit)\s+){0,2}(?:payments?|income|benefit)\s+(?:will\s+)?(?:stops?|ends?|(?:is|are|will\s+be)\s+paid\s+until|continues?\s+until)\s+(?:on\s+)?(?:the\s+)?(${PRINTED_DATE})[^;]*[.!]?$`, "iu");
/** The sentence holds only sometimes, or is not about this household. */
const MAYBE = /\b(?:in\s+the\s+event|(?:from|after|at|until)\s+(?:the\s+)?age|after\s+(?:the\s+first\s+)?\d{1,3}\s+(?:days?|weeks?|months?)|for\s+(?:each|every|up|\d{1,3}|one|two|three|five|ten)\b|during|shared?|if|unless|once|when\s+you|while|as\s+long\s+as|provided|subject\s+to|up\s+to|may|might|could|can|not|example|sample|specimen|illustrat\w*|estimat\w*)\b/iu;
/** "5 May 2034" is a day, not a doubt. */
const maybe = (s: string) => MAYBE.test(s.replace(/\bMay\b(?=,?\s+\d)|(?<=\d\s)May\b/gu, ""));
/** The money changes or is over, or was wrong: which figure stands is not known. */
const CHANGES = /\b(?:payments?|income|benefits?|claim|amount)\b[^.]{0,80}\b(?:stop(?:s|ped)?|end(?:s|ed)?|chang\w*|reduc\w*|increas\w*|suspend\w*|paus\w*|clos\w*|declin\w*|ceas\w*|overpaid|wrong|incorrect|(?:goes|go|went)\s+(?:up|down))\b|\b(?:stop(?:ped)?|end(?:ed)?|chang\w*|reduc\w*|increas\w*|suspend\w*|paus\w*|clos\w*|declin\w*)\b[^.]{0,60}\b(?:payments?|income|benefits?|claim)\b|\b(?:overpaid|no\s+longer)\b/iu;
/** The same without those words: the last payment, another amount, money asked back, a letter taken back. */
const NOT_SO = /\bpayments?\s+(?:are|will\s+be|lasts?|runs?)\s+(?:made\s+|paid\s+)?for\b|\b(?:stop(?:ped|ping)?|end(?:ed|ing)?)\s+paying\b|\b(?:last|final)\s+(?:payment|instal?ment)\b|\bpa(?:y|id)\b[^.]{0,40}\bback\b|\brepa(?:y|id)\b|\b(?:in\s+error|by\s+mistake|disregard|ignore)\b|\bnew\s+(?:amount|payment|benefit|income)\b|\btoo\s+(?:much|little)\b|\b(?:nothing|no)\s+(?:more|further)\b|\btake\b[^.]{0,30}\bback\b|\b(?:goes|go|going|went)\s+(?:up|down)\b|\b(?:our|your|the)\s+last\b/iu;
/** "Premiums stop while the claim is paid." is said beside such money, and is about the premiums (TE2). */
const OF_PREMIUMS = /^(?:(?:your|the|all|any|further|future)\s+){0,2}premiums?\b|^you\s+(?:do|will)\s+not\s+(?:need|have)\s+to\s+pay\b[^.]*\bpremiums?\b|^no\s+(?:(?:further|more)\s+)?premiums?\b/iu;
/** ... unless it also says that the money is over: "Your premiums start again because your claim has ended." */
const MONEY_OVER = /\b(?:payments?|income|benefits?|claim)\b[^.]{0,40}\b(?:stop|end|chang|clos|ceas|finish|reduc|over\b)|\b(?:stop|end|ceas|clos|reduc)\w*\s+(?:paying\s+you\b|(?:your|the)\s+(?:claim|payments?|income|benefits?)\b)/iu;
const ofPremiums = (s: string) => OF_PREMIUMS.test(s) && !MONEY_OVER.test(s);
const ANOTHER_SUM = new RegExp(String.raw`${SUM}\s+${EVERY}\b`, "u"), ANY_SUM = new RegExp(SUM, "u");
/** What a missing paper would do is the request's own (letter-asks.ts), never a change. "Please note that ..." asks for nothing. */
const REQUEST = /^(?:(?:please|kindly)\s+(?!note\b|be\s+(?:aware|informed)\b|take\s+note\b)|if\s+(?:we|you)\s+(?:do\s+not|don['’]t)\b|otherwise\b)/iu;
/** The insurer's own word that it is being paid. A bare "We pay you S$2,000.00 a month" is also how a new policy says what it
 * would pay, so it needs a printed stop or an approved claim. */
const BARE = /^We\s+pay\b/u, APPROVED = /\bclaim\b[^.]*\b(?:approved|accepted)\b|\b(?:approved|accepted)\b[^.]*\bclaim\b/iu;
/** A day inside the sentence that is over, or not yet come: "... a month until 1 March 2025", "... from 1 March 2027". */
const notNow = (s: string, today: number) => [...s.matchAll(new RegExp(String.raw`(\bfrom|\bstarting|\b(?:un)?till?|\bto)?\s*(?:on\s+)?(?:the\s+)?(${PRINTED_DATE})`, "giu"))].some((m) => { const day = dayOf(m[2]); return day == null || (/till?$|^to$/iu.test(m[1] ?? "") ? day < today : day > today); });
/** "We will pay you S$2,400.00 a month from 1 January 2027 until 31 March 2027." (TE2 round 213 #3). A new policy's promise reads the same,
 * so it needs a claim the letter says was accepted and both days printed. */
const WILL = /^We\s+will\s+pay\b/u, FROM_TO = new RegExp(String.raw`\bfrom\s+(?:the\s+)?(?<from>${PRINTED_DATE})\s+(?:until|till|to)\s+(?:the\s+)?(?<to>${PRINTED_DATE})\s*[.!]?$`, "iu");
/** The claim was accepted, as a whole sentence: "Your claim must be accepted before we pay." and "Has your claim been approved?" say no such thing. */
const ACCEPTED = new RegExp(String.raw`^(?:(?:good\s+news[,:.!]?|thank\s+you[,.]?)\s+)?(?:we\s+(?:have\s+|['\u2019]ve\s+)?(?:now\s+)?(?:accepted|approved)\s+(?:your|the)\s+(?:[\p{L}-]+\s+){0,3}claim|(?:your|the)\s+(?:[\p{L}-]+\s+){0,3}claim(?:\s+for\s+(?:[\p{L}-]+\s*){1,6}?)?\s+(?:has\s+(?:now\s+)?been|was|is)\s+(?:now\s+)?(?:accepted|approved))(?:\s+for\s+(?!you\b)(?:[\p{L}-]+\s*){1,6}?)?(?:\s+on\s+${PRINTED_DATE})?[.!]?$`, "iu");
/** Said beside money still to come: something must happen first. */
const WAITS = /\b(?:on\s+hold|once|until|unless|if|before|need|waiting|not\s+yet|provided|subject\s+to)\b/iu;
/** With no printed stop, a letter this old says nothing of today. */
const STILL_NEWS = 400;

export type PaidNow = { sentence: string; /** The day it stops, as printed. */ until: number | null; /** The person the sentence names; null for "you". */ who: string | null };
/** The sentence that says the money is paid, with the one that says when it stops; null when either is in doubt. Pure. */
export function paidNowOf(pages: readonly { text: string }[], today: number): PaidNow | null {
  const every = pages.flatMap((p) => sentencesOf(p.text)), paying = every.filter((s) => s.length <= 200 && PAYING.test(s));
  const will = paying.length === 1 && WILL.test(paying[0]), span = will ? FROM_TO.exec(paying[0]) : null, first = dayOf(span?.groups?.from), last = dayOf(span?.groups?.to);
  if (paying.length !== 1 || maybe(paying[0]) || (will ? first == null || last == null || last < today || first > last || !every.some((s) => ACCEPTED.test(s) && !maybe(s)) || every.some((s) => s !== paying[0] && !STOPS.test(s) && !REQUEST.test(s) && !ofPremiums(s) && WAITS.test(s)) : notNow(paying[0], today))) return null;
  const stops = every.filter((s) => s.length <= 200 && STOPS.test(s) && !maybe(s)), day = stops.length === 1 ? dayOf(STOPS.exec(stops[0])?.[1]) : null;
  if (stops.length > 1 || (stops.length && (day == null || day < today))) return null;
  if (every.some((s) => s !== paying[0] && s !== stops[0] && !REQUEST.test(s) && !ofPremiums(s) && (CHANGES.test(s) || NOT_SO.test(s) || ANY_SUM.test(s)))) return null;
  if (BARE.test(paying[0]) && !stops.length && !every.some((s) => APPROVED.test(s) && !maybe(s))) return null;
  const who = PAYING.exec(paying[0])!.groups!.who;
  return { sentence: [paying[0], ...stops].join(" "), until: day ?? last, who: who === "you" ? null : who };
}
/** A later letter that says something of the money or the claim: the earlier figure is no longer the newest word. */
export const speaksOfMoney = (pages: readonly { text: string }[]) => pages.flatMap((p) => sentencesOf(p.text)).some((s) => PAYING.test(s) || CHANGES.test(s) || NOT_SO.test(s) || ANOTHER_SUM.test(s));

export type PaidNowDoc = { documentId: string; title: string | null; sentence: string };
/** This person's letters that say so, the newest word of each policy. A letter that pays another person of the family by name, or
 * that greets another and pays "you", is that person's. */
export async function paidNowFor(accountId: string, member: { id: string; name: string }, today: number): Promise<PaidNowDoc[]> {
  const WORDS = "(payment|paying|pays?|paid|income|benefit|claim|amount|month|error|mistake|disregard|ignore)";
  const letters = await noticesAbout(accountId, member.id, ["insurer_letter", "claim_decision"], WORDS);
  const found = letters.flatMap((l) => { const said = paidNowOf(l.pages, today); return said && (said.until != null || (l.day != null && l.day >= today - STILL_NEWS)) ? [{ l, said }] : []; });
  if (!found.length) return [];
  const others = [...letters, ...await noticesAbout(accountId, member.id, ["other"], WORDS)];
  // "you" is the person greeted; with no such greeting, the one person the letter is linked to.
  const alone = new Set((await query<{ id: string }>("SELECT policy_id::text AS id FROM policy_members WHERE account_id=$1 AND policy_id::text=ANY($2::text[]) GROUP BY policy_id HAVING count(DISTINCT family_member_id)=1 AND min(family_member_id::text)=$3", [accountId, found.map((f) => f.l.id), member.id])).rows.map((r) => r.id));
  const family = (await query<{ id: string; display_name: string }>(`SELECT f.id::text AS id,f.display_name FROM family_members f WHERE f.account_id=$1 AND ${activePredicate("f")}`, [accountId])).rows;
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}]+/gu, " ").trim(), number = (l: (typeof letters)[number]) => normalizedIdentifier(l.policy_number) ?? "", seen = new Set<string>();
  return found.flatMap(({ l, said }) => {
    const greeted = letterGreets(l.pages, "", family);
    if (said.who ? plain(said.who) !== plain(member.name) : greeted ? plain(greeted) !== plain(member.name) : !alone.has(l.id)) return [];
    // Another letter of the policy, as new or with no day, that speaks of the money: which one stands is not known.
    if (others.some((o) => o !== l && number(o) === number(l) && speaksOfMoney(o.pages) && !(paidNowOf(o.pages, today)?.sentence === said.sentence) && (l.day == null || o.day == null || o.day >= l.day))) return [];
    const key = `${number(l)}|${said.sentence.toLowerCase()}`;
    return seen.has(key) ? [] : (seen.add(key), [{ documentId: l.id, title: lapseWarningTitle(l), sentence: said.sentence }]);
  });
}
