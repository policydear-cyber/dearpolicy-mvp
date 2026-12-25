/**
 * What an insurer's letter asks the household to send, by a printed date still ahead ("Please send us the death certificate
 * and your bank details by 31/01/2027."). The one date a family with a claim must act on was only inside the letter: Home
 * and Documents said nothing (TE2 round 158 #1). Said in the letter's own words, never as cover, and never a claim result.
 * A premium to pay by a date is the lapse warning's (lib/policies/lapse-warning.ts), not this.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { dayOf } from "@/lib/policies/policy-dates";
import { lapseWarningTitle, maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { normalizedIdentifier } from "@/lib/policies/document-name";

/** The sentence asks for something to be sent. */
const ASK = /^(?:[a-z]+,\s+)?(?:please|kindly)\s+(?:also\s+)?(?:send|submit|provide|return|give|upload|mail|e-?mail|forward|complete)\b|\bwe\s+(?:will\s+|still\s+|also\s+)*(?:need|require)\b|\bmust\s+(?:reach\s+us|be\s+(?:sent|received|submitted|returned))\b|\bshould\s+be\s+(?:sent|submitted|returned)\b/i;
/** What is asked for is a paper or details, not a payment. */
const PAPER = /\b(?:certificates?|documents?|papers|forms?|reports?|receipts?|bills|invoices?|bank\s+(?:account\s+)?details|cop(?:y|ies)|proof|evidence|statements?|questionnaires?|information|records|passport)\b/i;
/** An offer, a rule or a payment, not something this household was asked to send. */
const NOT_THIS = /\b(?:if|unless|in\s+case|should\s+you|whether|wish|would\s+like|want\s+to|prefer|optional|survey|feedback|premiums?|giro|example|e\.g\.|sample|specimen|illustrat\w*)\b/i;
const BY = new RegExp(String.raw`\b(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${PRINTED_DATE}`, "gi");
/** A later letter about the same policy shows the papers came or the claim was decided. */
const ANSWERED = /\bwe\s+(?:have\s+)?(?:now\s+)?received\s+(?:all\s+)?(?:your|the)\s+(?:claim\s+)?(?:documents|papers|death\s+certificate|forms?)\b|\bno\s+further\s+(?:documents|papers|action)\b|\b(?:claim|we)\s+(?:has\s+been|is|was|have)\s+(?:now\s+)?(?:approved|accepted|settled|paid|declined|rejected|assessed)\b|\bwe\s+(?:have\s+)?paid\b/i;

export type LetterAsk = { /** As printed. */ byText: string; sentence: string };

const sentencesOf = (pages: { text: string }[]) => pages.flatMap((p) => p.text.replace(/\n(?=[ \t]*[a-z])/g, " ").split(/\n|(?<=[.!?])\s+/))
  .map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The sentences of a letter that ask for papers by a printed date not yet passed, each once, soonest first. Pure. */
export function letterAsksOf(pages: { page: number; text: string }[], today: number): LetterAsk[] {
  const out = new Map<string, LetterAsk & { day: number }>();
  for (const sentence of sentencesOf(pages)) {
    if (sentence.length > 220 || !ASK.test(sentence) || !PAPER.test(sentence) || NOT_THIS.test(sentence)) continue;
    const dates = [...sentence.matchAll(BY)].flatMap((m) => { const day = dayOf(m[1]); return day == null ? [] : [{ day, byText: m[1] }]; });
    // Two different dates in one sentence: which one to act by is not known.
    if (!dates.length || new Set(dates.map((d) => d.day)).size > 1 || dates[0].day < today) continue;
    out.set(sentence.toLowerCase(), { sentence, ...dates[0] });
  }
  return [...out.values()].sort((a, b) => a.day - b.day).map(({ day: _day, ...a }) => a);
}

/** Whether a letter says the papers were received or the claim was decided. Pure. */
export function letterAnswersAsk(pages: { page: number; text: string }[]): boolean {
  return sentencesOf(pages).some((s) => ANSWERED.test(s) && !/\b(?:if|once|when|after|until|unless|before)\b/i.test(s));
}

export type LetterAskDoc = { documentId: string; title: string | null; sentence: string; byText: string };

/** The person's own letters (linked to them, or carrying the number of a policy of theirs) that ask for papers by a date
 * still ahead. One that another current letter of the same policy, printed on a later day, answers is left out. */
export async function letterAsksFor(accountId: string, familyMemberId: string, today: number): Promise<LetterAskDoc[]> {
  const letters = await noticesAbout(accountId, familyMemberId, ["insurer_letter", "claim_decision"], null);
  const seen = new Set<string>();
  return letters.flatMap((d) => {
    const asks = letterAsksOf(d.pages, today);
    if (!asks.length) return [];
    const number = normalizedIdentifier(d.policy_number);
    if (number && d.day != null && letters.some((o) => o.id !== d.id && normalizedIdentifier(o.policy_number) === number && maybeSameInsurer(o.insurer, d.insurer) && o.day != null && o.day > d.day! && letterAnswersAsk(o.pages))) return [];
    const title = lapseWarningTitle(d);
    // The same letter uploaded twice asks once.
    return asks.filter((a) => { const k = `${number}|${a.sentence.toLowerCase()}`; return !seen.has(k) && !!seen.add(k); }).map((a) => ({ documentId: d.id, title, ...a }));
  });
}
