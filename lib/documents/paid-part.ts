import { printedDay } from "@/lib/benefit-table/dates";
import { normalizeCoverageCategory } from "@/lib/insurance";
import { statedCurrencyCode } from "@/lib/policies/benefit-rows";
import { DATE, sentencesOf } from "@/lib/policies/person-cover-end";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { letterBody } from "@/lib/policies/letter-body";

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
export type PaidPart = { /** The whole letter, or the balance's own sentence where the letter is too long to quote (`cut`): what is around the
   * balance may limit it ("This is for early stage illnesses only."). */ words: string; cut?: true;
  /** The letter prints another amount too: what is left is for its own words to say, not ours. */ other?: true; remaining: number; currency: string | null; /** The letter's date, as printed. */ on: string };
export type PartLetter = { id: string; number: string | null; role: string | null; pages: { text: string }[] };

const MONEY = String.raw`(?:[A-Z]{0,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\s?\d[\d,]*(?:\.\d{1,2})?`;
const KIND = String.raw`(?:(?:(?:early|intermediate|advanced|severe)[\s-]+(?:stage\s+)?)?critical\s+illness|total\s+(?:and\s+|&\s+)?permanent\s+disab(?:ility|lement)|tpd|terminal\s+illness|personal\s+accident|accident(?:al)?(?:\s+(?:injury|disablement))?|disability)`;
/** Insurers often name the illness and not the cover: "your early stage illness claim", "your heart attack claim" (TE2 round
 * 179). Each is one a critical illness cover pays for, so it counts as that kind, and only that cover is ever touched. A bare
 * "illness claim" may be a hospital bill. */
const ILLNESS = String.raw`(?:(?:early|intermediate|advanced|severe|late)[\s-]+stage\s+(?:illness|cancer)|cancer|carcinoma(?:[\s-]+in[\s-]+situ)?|heart\s+attack|stroke|(?:kidney|renal|liver)\s+failure|(?:major\s+)?organ\s+transplant|(?:coronary\s+artery\s+|heart\s+)?bypass(?:\s+surgery)?|angioplasty)`;
const CLAIMED = String.raw`(?:${KIND}|${ILLNESS})`, IS_ILLNESS = new RegExp(`^${ILLNESS}$`, "iu");
/** What the letter calls the sum. "Benefit" and "cover" may be one bill's balance ("Your remaining benefit is S$1,500" after an
 * accident claim), so they count only with a kind of cover that pays one sum, named in full (Critic on #1496). */
const WHOLE_KIND = String.raw`(?:critical\s+illness|total\s+(?:and\s+|&\s+)?permanent\s+disab(?:ility|lement)|tpd)`;
const SUM = String.raw`(?:(?:(?<k1>${WHOLE_KIND})\s+)?(?:basic\s+)?sum\s+(?:assured|insured)|(?<k2>${WHOLE_KIND})\s+(?:cover(?:age)?|benefit)(?:\s+amount)?)`;
const UNDER = String.raw`(?:\s+(?:for|under|of|on)\s+(?:(?:this|the|your)\s+)?(?:policy|plan|(?<k3>${WHOLE_KIND})(?:\s+(?:cover|benefit))?))?`;
const LEAD = String.raw`(?:(?:as\s+a\s+result|after\s+(?:this|the)\s+(?:payment|claim)|following\s+(?:this|the)\s+(?:payment|claim)|please\s+note\s+that),?\s+)?`;
const FROM = String.raw`(?:\s+(?:from|on|as\s+at|as\s+of|with\s+effect\s+from|after\s+(?:this|the)\s+(?:payment|claim))(?:\s+${DATE})?)?`;
const REMAINS = [
  String.raw`${LEAD}(?:the|your)\s+(?:remaining|reduced|new|balance)\s+${SUM}${UNDER}\s+(?:is|is\s+now|will\s+be|now\s+stands\s+at)\s+(?:now\s+)?(${MONEY})${FROM}`,
  String.raw`${LEAD}(?:the|your)\s+${SUM}${UNDER}\s+(?:remaining|left)\s+is\s+(?:now\s+)?(${MONEY})${FROM}`,
  String.raw`(?:remaining|balance|reduced)\s+${SUM}${UNDER}(?:\s+after\s+(?:this|the)\s+(?:payment|claim))?\s*:\s*(${MONEY})`,
  String.raw`${LEAD}(?:the|your)\s+${SUM}${UNDER}\s+(?:is|is\s+now|was|has\s+(?:now\s+)?been|will\s+be)\s+(?:now\s+)?reduced\s+(?:from\s+${MONEY}\s+)?to\s+(${MONEY})${FROM}`,
  String.raw`${LEAD}(${MONEY})\s+of\s+(?:the|your)\s+${SUM}${UNDER}\s+(?:remains|is\s+(?:left|remaining))`,
  String.raw`${LEAD}(?:the|your)\s+(?:remaining|reduced|balance)\s+${SUM}${UNDER}\s+of\s+(${MONEY})\s+(?:stays|remains|continues|is)\s+in\s+force`,
  String.raw`${LEAD}(?:the|your)\s+${SUM}${UNDER}\s+(?:is\s+now|now\s+stands\s+at)\s+(${MONEY})${FROM}`,
  String.raw`${LEAD}(?:the|your)\s+(?:remaining\s+)?balance\s+(?:of|on)\s+(?:the|your)\s+${SUM}${UNDER}\s+is\s+(?:now\s+)?(${MONEY})${FROM}`,
  String.raw`${LEAD}you\s+(?:now\s+|still\s+)?have\s+(${MONEY})\s+of\s+(?:(?:the|your)\s+)?${SUM}${UNDER}\s+(?:left|remaining)`,
].map((b) => new RegExp(`^(?:${b})\\s*[.]?$`, "iu"));
/** Nothing else may follow: "We have paid your claim for <another person>." is not this person's (Critic on #1496). */
const AFTER_PAID = String.raw`(?:\s+(?:of\s+${MONEY}|on\s+${DATE}|(?:in)?to\s+(?:you|your\s+(?:\w+\s+){0,2}account)))*\s*\.?`;
/** A claim paid, as a fact: "We have paid your early stage critical illness claim of S$30,000.00." */
const PAID = [
  new RegExp(String.raw`^${LEAD}we\s+(?:have\s+)?paid\s+(?:you\s+)?(?:(?:${MONEY}\s+for|the|your|this|a)\s+)+(?:(${CLAIMED})\s+)?(?:claim|benefit)${AFTER_PAID}$`, "iu"),
  new RegExp(String.raw`^${LEAD}(?:the|your)\s+(?:(${CLAIMED})\s+)?(?:claim|benefit)(?:\s+of\s+${MONEY})?\s+(?:was|has\s+been)\s+paid${AFTER_PAID}$`, "iu"),
  new RegExp(String.raw`^${LEAD}(?:the|your)\s+(?:claim\s+for\s+(${CLAIMED})|(${CLAIMED})\s+claim)\s+(?:was|has\s+been)\s+(?:approved|accepted)\s+and\s+${MONEY}\s+(?:was|has\s+been)\s+paid${AFTER_PAID}$`, "iu"),
  new RegExp(String.raw`^${LEAD}(?:the|your)\s+claim\s+for\s+(${CLAIMED})(?:\s+of\s+${MONEY})?\s+(?:was|has\s+been)\s+paid${AFTER_PAID}$`, "iu"),
];
/** The sum may come back, or the letter may be about a part of the policy: nothing is said. */
const OTHERWISE = /\b(?:restor\w*|reinstat\w*|reset|refill\w*|replenish\w*|riders?|draft|proposed|estimat\w*|for\s+example|illustrat\w*|supplementary|optional|incorrect|(?:in|by)\s+(?:error|mistake)|disregard|ignore|revers\w*|overturn\w*|(?:do|does|did|is|are|was|has|have|will)\s+not\s+(?:be(?:en)?\s+)?reduc\w*|only\s+if|if\s+you\s+accept|subject\s+to)\b/iu;
/** The claim itself was another person's or another policy's. Said of the claim or its payment only: "If you have another policy
 * with us" is not (Critic on #1535). */
const WHOSE = String.raw`(?:(?:the|your)\s+(?:other|second)\s+(?:policy|plan)|another\s+(?:policy|plan|person)|(?:your\s+)?(?:\w+\s+)?(?:husband|wife|spouse|partner|son|daughter|child|mother|father|parent)(?:['\u2019]s)?)`;
const ANOTHERS = new RegExp(String.raw`^(?:please\s+note\s+that\s+)?(?:(?:the|this|that)\s+(?:claim|payment|benefit|amount|sum)?\s*(?:was|is|has\s+been)|we\s+(?:have\s+)?paid\s+(?:it|this|the\s+claim))\s+(?:paid\s+|made\s+)?(?:for|from|under|on|about)\s+${WHOSE}\b`, "iu");
/** Another amount in the letter that is not the claim's, the balance, what the sum was before, a premium or another cover's: this
 * cover may still pay it ("Your cover for advanced stages stays S$100,000."), so our own words don't say how much is left.
 * The letter is quoted all the same, and the schedule's sum is never given back as the plain amount. */
const FIGURE = new RegExp(MONEY, "gu"), NOT_THIS_SUM = /\bpremiums?\b|\b(?:was|were|had|original(?:ly)?|previous(?:ly)?|before|reduced|schedule)\b|\b(?:claim\s+amount|amount\s+paid|payment|payout)\b|\b(?:death|life|hospital)\s+(?:benefit|cover(?:age)?|sum)\b|\b(?:excess|hotline|minute|fees?|buy|add)\b|^sum\s+(?:assured|insured)\s*:|%\s+of\b|\bfrom\s+your\b/iu;
/** A person a letter prints as the insured. */
const INSURED_ROW = /^(?:insured(?:\s+person)?|person\s+insured|life\s+(?:assured|insured)|name\s+of\s+(?:insured|life\s+(?:assured|insured)))\s*:\s*(.+?)\.?$/iu;
/** A later letter that prints the policy's sum: the earlier one's words are out of date. */
const PRINTS_SUM = new RegExp(String.raw`\bsum\s+(?:assured|insured)\b.*${MONEY}`, "iu");
const sameName = (a: string, b: string) => { const w = (n: string) => n.toLowerCase().split(/[^\p{L}]+/u).filter((x) => x && !/^(?:mr|mrs|ms|miss|mdm|madam|dr)$/.test(x)).sort().join(" "); return w(a) === w(b); };
const ONE_SUM = new Set(["Death", "Total Permanent Disability", "Critical Illness", "Personal Accident"]);
const LETTERS = new Set(["insurer_letter", "other"]);
const amountOf = (m: string) => Number(m.replace(/[^\d.]/g, ""));
const dateOn = (pages: { text: string }[]): string | null => {
  for (const l of sentencesOf(pages).slice(0, 12)) { const m = new RegExp(String.raw`^(?:(?:letter\s+)?date(?:\s+of\s+letter)?\s*[:.]\s*)?(${DATE})$`, "i").exec(l); if (m) return m[1]; }
  return null;
};

type Printed = PaidPart & { day: number; /** The claim's kind, if named. */ kind: string | null; /** The kind the sum's own sentence names. */ sumKind: string | null; /** Everyone the letter prints as insured. */ insured: string[] };
/** What one letter prints: the claim's kind, if it names one, and what remains. */
export function printedPaidPart(pages: { text: string }[]): Printed | null {
  const lines = sentencesOf(pages), on = dateOn(pages), day = on ? printedDay(on) : null;
  if (day == null || lines.some((l) => OTHERWISE.test(l) || ANOTHERS.test(l))) return null;
  const paid = lines.map((l) => PAID.map((re) => re.exec(l)).find(Boolean)).filter((m): m is RegExpExecArray => !!m);
  if (!paid.length) return null;
  const left = lines.flatMap((l) => { const m = REMAINS.map((re) => re.exec(l)).find(Boolean); return m ? [{ words: l, figure: m.slice(1).find((x) => /\d/.test(x ?? ""))!, kind: m.groups?.k1 ?? m.groups?.k2 ?? m.groups?.k3 ?? null }] : []; });
  const kinds = new Set(paid.map((m) => (m[1] ?? m[2])?.toLowerCase()).filter(Boolean).map((k) => IS_ILLNESS.test(k!) ? "Critical Illness" : normalizeCoverageCategory(k!.replace(/^(?:early|intermediate|advanced|severe)[\s-]+(?:stage\s+)?/i, ""))));
  if (!left.length || new Set(left.map((x) => amountOf(x.figure))).size !== 1 || kinds.size > 1) return null;
  const remaining = amountOf(left[0].figure);
  const told = new Set([...left.map((x) => x.words), ...lines.filter((l) => PAID.some((re) => re.test(l)))]), known = new Set([...told].flatMap((l) => (l.match(FIGURE) ?? []).map(amountOf)));
  const other = lines.some((l) => !told.has(l) && !NOT_THIS_SUM.test(l) && (l.match(FIGURE) ?? []).some((f) => amountOf(f) !== remaining && (!known.has(amountOf(f)) || /\b(?:stays?|remains?|still|back|again|if)\b/iu.test(l))));
  const body = letterBody(pages, 8), whole = body?.length ? body.join(" ") : null;
  return remaining > 0 ? { ...(whole?.includes(left[0].words) ? { words: whole } : { words: left[0].words, cut: true as const }), ...(other ? { other: true as const } : {}), remaining, currency: statedCurrencyCode(left[0].figure), on: on!, day, kind: [...kinds][0] ?? null, sumKind: left.map((x) => x.kind).find(Boolean) ?? null, insured: lines.flatMap((l) => INSURED_ROW.exec(l)?.[1] ?? []) } : null;
}

type PartCover = { person: string; cover: string; product?: string; policyNumber: string | null; sumInsured: number | null; currency: string | null; notInForce?: string | null };
/** The one cover of a policy whose sum a claim has paid part of, with what its letter says is left; null when it can't be told
 * which. `covers`: every cover the policy's own document prints; `from`: the day its period starts (a schedule issued after
 * the letter prints the sum as it stands); `shared`: the number stands on more than one person's papers, so the letter
 * must print this person as the insured; `paysFrom`: the cover's own words say it is paid out of another cover's sum. */
export function paidPartOf<T extends PartCover>(covers: readonly T[], from: number | null, letters: readonly PartLetter[], o: { shared?: boolean; paysFrom?: (cover: T) => boolean } = {}): { covers: T[]; part: PaidPart } | null {
  const numbers = new Set(covers.map((c) => normalizedIdentifier(c.policyNumber)).filter((n): n is string => !!n));
  const number = [...numbers][0];
  if (numbers.size !== 1 || number.length < 5 || new Set(covers.map((c) => c.person.trim().toLowerCase())).size !== 1) return null;
  const own = letters.filter((l) => LETTERS.has(l.role ?? "") && normalizedIdentifier(l.number) === number);
  const read = own.map((l) => ({ l, p: printedPaidPart(l.pages) }));
  const parts = read.map((x) => x.p).filter((p): p is Printed => !!p).sort((a, b) => b.day - a.day), last = parts[0];
  if (!last || (from != null && from > last.day) || parts.some((p) => p.day === last.day && p.remaining !== last.remaining)) return null;
  // Another letter of the policy, dated later or not at all, that says the sum came back or the letter was wrong.
  if (read.some((x) => !x.p && sentencesOf(x.l.pages).some((s) => OTHERWISE.test(s) || PRINTS_SUM.test(s)) && (() => { const d = dateOn(x.l.pages), n = d ? printedDay(d) : null; return n == null || n >= last.day; })())) return null;
  const kindOf = (c: T) => normalizeCoverageCategory(c.cover).replace(/^Early /, "");
  // Only a cover that pays one sum: "your remaining benefit" of a hospital plan is this year's limit.
  const summed = covers.filter((c) => c.sumInsured != null && !c.notInForce && ONE_SUM.has(kindOf(c)));
  if (last.insured.some((n) => !sameName(n, covers[0].person)) || (o.shared && !last.insured.length)) return null;
  // A kind the letter names is that kind's cover or none: an accident claim never touches a critical illness sum.
  const named = last.kind ? summed.filter((c) => kindOf(c) === last.kind) : summed;
  const cover = named.length === 1 ? named[0] : null;
  if (cover && last.sumKind && normalizeCoverageCategory(last.sumKind) !== kindOf(cover)) return null;
  if (!cover || cover.sumInsured! <= last.remaining || (last.currency && cover.currency && last.currency !== cover.currency)) return null;
  // Paid out of an equal death sum: that sum is reduced with it.
  const same = o.paysFrom?.(cover) ? summed.filter((c) => c !== cover && c.sumInsured === cover.sumInsured && c.currency === cover.currency) : [];
  return { covers: [cover, ...same], part: { words: last.words, ...(last.cut ? { cut: true as const } : {}), ...(last.other ? { other: true as const } : {}), remaining: last.remaining, currency: last.currency ?? cover.currency, on: last.on } };
}
/** The letter's words alone, for a page that shows the figure as the schedule prints it. */
export const paidPartWords = (p: PaidPart) => `The insurer's letter of ${p.on} says: “${p.words}”${p.cut ? " Read the whole letter on the Documents page." : ""}`;
export const paidPartNote = (p: PaidPart) => `${paidPartWords(p)} So the schedule's sum is not shown as this person's amount.`;
