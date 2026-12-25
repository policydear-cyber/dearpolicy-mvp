import { printedDay } from "@/lib/benefit-table/dates";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { statedCurrencyCode } from "@/lib/policies/benefit-rows";
import { DATE, sentencesOf } from "@/lib/policies/person-cover-end";
import { normalizedIdentifier } from "@/lib/policies/document-name";

/**
 * A claim that paid part of a cover's sum, as the insurer's letter prints it: "We have paid your early stage critical
 * illness claim of S$30,000.00. ... Your remaining sum assured is S$70,000." Coverage and Benefits still gave the
 * schedule's S$100,000 as the person's (TE2 round 162 #1).
 *
 * The schedule's sum is then not what the cover pays any more: it is shown as printed, with what the letter says is left,
 * never as the cover's amount, in a total or as the base of a share. The rest is never worked out here (100,000 less
 * 30,000): only a figure the letter prints as what remains counts, in a whole sentence of a closed shape, in a letter with
 * a printed date that also says a claim was paid. A letter that speaks of a rider, of the sum coming back, or of more than
 * one remaining sum says nothing. Pure.
 */
export type PaidPart = { /** The letter's own sentence. */ words: string; remaining: number; currency: string | null; /** The letter's date, as printed. */ on: string };
export type PartLetter = { id: string; number: string | null; role: string | null; pages: { text: string }[] };

const MONEY = String.raw`(?:[A-Z]{0,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\s?\d[\d,]*(?:\.\d{1,2})?`;
const KIND = String.raw`(?:(?:(?:early|intermediate|advanced|severe)[\s-]+(?:stage\s+)?)?critical\s+illness|total\s+(?:and\s+|&\s+)?permanent\s+disab(?:ility|lement)|tpd|terminal\s+illness|personal\s+accident|accident(?:al)?(?:\s+(?:injury|disablement))?|disability)`;
const SUM = String.raw`(?:(?:${KIND}\s+)?(?:(?:basic\s+)?sum\s+(?:assured|insured)|cover(?:age)?(?:\s+amount)?|benefit(?:\s+amount)?))`;
const UNDER = String.raw`(?:\s+(?:for|under|of|on)\s+(?:(?:this|the|your)\s+)?(?:(?:policy|plan|${KIND})(?:\s+(?:cover|benefit))?))?`;
const LEAD = String.raw`(?:(?:as\s+a\s+result|after\s+(?:this|the)\s+(?:payment|claim)|following\s+(?:this|the)\s+(?:payment|claim)|please\s+note\s+that),?\s+)?`;
const FROM = String.raw`(?:\s+(?:from|on|as\s+at|as\s+of|with\s+effect\s+from|after\s+(?:this|the)\s+(?:payment|claim))(?:\s+${DATE})?)?`;
const REMAINS = [
  String.raw`${LEAD}(?:the|your)\s+(?:remaining|reduced|new|balance)\s+${SUM}${UNDER}\s+(?:is|is\s+now|will\s+be|now\s+stands\s+at)\s+(?:now\s+)?(${MONEY})${FROM}`,
  String.raw`${LEAD}(?:the|your)\s+${SUM}${UNDER}\s+(?:remaining|left)\s+is\s+(?:now\s+)?(${MONEY})${FROM}`,
  String.raw`(?:remaining|balance|reduced)\s+${SUM}${UNDER}(?:\s+after\s+(?:this|the)\s+(?:payment|claim))?\s*:\s*(${MONEY})`,
  String.raw`${LEAD}(?:the|your)\s+${SUM}${UNDER}\s+(?:is|is\s+now|was|has\s+(?:now\s+)?been|will\s+be)\s+(?:now\s+)?reduced\s+(?:from\s+${MONEY}\s+)?to\s+(${MONEY})${FROM}`,
].map((b) => new RegExp(`^(?:${b})\\s*[.]?$`, "iu"));
/** A claim paid, as a fact: "We have paid your early stage critical illness claim of S$30,000.00." */
const PAID = [
  new RegExp(String.raw`^${LEAD}we\s+(?:have\s+)?paid\s+(?:you\s+)?(?:(?:${MONEY}\s+for|the|your|this|a)\s+)+(?:(${KIND})\s+)?(?:claim|benefit)\b(?!.*\b(?:if|unless|not)\b)`, "iu"),
  new RegExp(String.raw`^${LEAD}(?:the|your)\s+(?:(${KIND})\s+)?(?:claim|benefit)(?:\s+of\s+${MONEY})?\s+(?:was|has\s+been)\s+paid\b(?!.*\b(?:if|unless|not)\b)`, "iu"),
];
/** The sum may come back, or the letter may be about a part of the policy: nothing is said. */
const OTHERWISE = /\b(?:restor\w*|reinstat\w*|reset|refill\w*|replenish\w*|riders?|draft|proposed|estimat\w*|for\s+example|illustrat\w*|supplementary|optional|incorrect|(?:in|by)\s+(?:error|mistake)|disregard|revers\w*|overturn\w*)\b/iu;
const ONE_SUM = new Set(["Death", "Total Permanent Disability", "Critical Illness", "Personal Accident"]);
const LETTERS = new Set(["insurer_letter", "other"]);
const amountOf = (m: string) => Number(m.replace(/[^\d.]/g, ""));
const dateOn = (pages: { text: string }[]): string | null => {
  for (const l of sentencesOf(pages).slice(0, 12)) { const m = new RegExp(String.raw`^(?:(?:letter\s+)?date(?:\s+of\s+letter)?\s*[:.]\s*)?(${DATE})$`, "i").exec(l); if (m) return m[1]; }
  return null;
};

type Printed = PaidPart & { day: number; kind: string | null };
/** What one letter prints: the claim's kind, if it names one, and what remains. */
export function printedPaidPart(pages: { text: string }[]): Printed | null {
  const lines = sentencesOf(pages), on = dateOn(pages), day = on ? printedDay(on) : null;
  if (day == null || lines.some((l) => OTHERWISE.test(l))) return null;
  const paid = lines.map((l) => PAID.map((re) => re.exec(l)).find(Boolean)).filter((m): m is RegExpExecArray => !!m);
  if (!paid.length) return null;
  const left = lines.flatMap((l) => { const m = REMAINS.map((re) => re.exec(l)).find(Boolean); return m ? [{ words: l, figure: m[1] }] : []; });
  const kinds = new Set(paid.map((m) => m[1]?.toLowerCase()).filter(Boolean).map((k) => normalizeCoverageCategory(k!.replace(/^(?:early|intermediate|advanced|severe)[\s-]+(?:stage\s+)?/i, ""))));
  if (!left.length || new Set(left.map((x) => amountOf(x.figure))).size !== 1 || kinds.size > 1) return null;
  const remaining = amountOf(left[0].figure);
  return remaining > 0 ? { words: left[0].words, remaining, currency: statedCurrencyCode(left[0].figure), on: on!, day, kind: [...kinds][0] ?? null } : null;
}

type PartCover = { person: string; cover: string; product?: string; policyNumber: string | null; sumInsured: number | null; currency: string | null; notInForce?: string | null };
/** The one cover of a policy whose sum a claim has paid part of, with what its letter says is left; null when it can't be told
 * which. `covers`: every cover the policy's own document prints; `from`: the day its period starts (a schedule issued after
 * the letter prints the sum as it stands). */
export function paidPartOf<T extends PartCover>(covers: readonly T[], from: number | null, letters: readonly PartLetter[]): { cover: T; part: PaidPart } | null {
  const numbers = new Set(covers.map((c) => normalizedIdentifier(c.policyNumber)).filter((n): n is string => !!n));
  const number = [...numbers][0];
  if (numbers.size !== 1 || number.length < 5 || new Set(covers.map((c) => c.person.trim().toLowerCase())).size !== 1) return null;
  const own = letters.filter((l) => LETTERS.has(l.role ?? "") && normalizedIdentifier(l.number) === number);
  const read = own.map((l) => ({ l, p: printedPaidPart(l.pages) }));
  const parts = read.map((x) => x.p).filter((p): p is Printed => !!p).sort((a, b) => b.day - a.day), last = parts[0];
  if (!last || (from != null && from > last.day) || parts.some((p) => p.day === last.day && p.remaining !== last.remaining)) return null;
  // Another letter of the policy, dated later or not at all, that says the sum came back or the letter was wrong.
  if (read.some((x) => !x.p && sentencesOf(x.l.pages).some((s) => OTHERWISE.test(s)) && (() => { const d = dateOn(x.l.pages), n = d ? printedDay(d) : null; return n == null || n >= last.day; })())) return null;
  const kindOf = (c: T) => normalizeCoverageCategory(c.cover).replace(/^Early /, "");
  // Only a cover that pays one sum: "your remaining benefit" of a hospital plan is this year's limit.
  const summed = covers.filter((c) => c.sumInsured != null && !c.notInForce && ONE_SUM.has(kindOf(c)));
  const named = last.kind ? summed.filter((c) => kindOf(c) === last.kind) : [];
  const cover = named.length ? (named.length === 1 ? named[0] : null) : summed.length === 1 ? summed[0] : null;
  if (!cover || cover.sumInsured! <= last.remaining || (last.currency && cover.currency && last.currency !== cover.currency)) return null;
  return { cover, part: { words: last.words, remaining: last.remaining, currency: last.currency ?? cover.currency, on: last.on } };
}
export const paidPartNote = (p: PaidPart) => `The insurer's letter of ${p.on} says: “${p.words}” So the schedule's sum is not shown as this person's amount.`;
