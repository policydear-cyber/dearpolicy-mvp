/**
 * An insurer's letter that gives a policy's new premium from a printed day ("From 01/02/2027 your premium will be S$98.00
 * per month."). Nothing said it anywhere: Premiums kept the schedule's S$84 (TE2 round 164 #1). It is said on that policy's
 * row in the letter's own words. No total changes: the letter is quoted, never counted.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { letterBody } from "@/lib/policies/letter-body";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { renewalAsk, settled } from "@/lib/policies/renewal-pay-by";
import { replacesCounted } from "@/lib/policies/upcoming-replaces";

const DATE = PRINTED_DATE.replace(/^\(/, "(?<date>"), MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)(?<sum>\d[\d,]*(?:\.\d{1,2})?)`, OLD = MONEY.replace("?<sum>", "?:");
const EVERY = String.raw`(?:\s*(?:/|per|a|each|every)\s*(?:month|mth|quarter|half[\s-]year|year|annum)|,?\s+(?:monthly|quarterly|half-yearly|yearly|annually))?`;
// What the figure is said with, never a condition: anything else on the sentence leaves it unread.
const TAIL = String.raw`(?:\s*[,(]?\s*(?:including|inclusive\s+of|before|excluding|exclusive\s+of|plus)\s+(?:(?:prevailing|any)\s+)?(?:GST|tax(?:es)?|VAT|levy|levies)\)?)?(?:,?\s+(?:up|down)\s+from\s+${OLD}${EVERY})?(?:\s+instead)?`;
const FROM = String.raw`(?:from|with\s+effect\s+from|starting(?:\s+(?:from|on))?|effective(?:\s+from)?|beginning(?:\s+(?:from|on))?|as\s+(?:from|of)|on)`;
/** Why it changes, in plain words after the day: "because of your age" (TE2 round 201 #2). Never a condition. */
const WHY = String.raw`(?:,?\s+(?:because\s+of|due\s+to|as\s+a\s+result\s+of|in\s+line\s+with)\s+(?![^.]*\b(?:if|unless|until|when|once|only|should|riders?|claims?)\b)[\p{L}][\p{L}\s'\u2019-]{2,60})?`;
const SUBJECT = String.raw`(?:your|the)\s+(?:new\s+|renewal\s+|revised\s+|total\s+)?(?:(?:monthly|quarterly|half-yearly|yearly|annual)\s+)?premiums?(?:\s+payable)?(?:\s+(?:for|of|on)\s+(?:this|your|the)\s+(?:policy|plan))?(?:\s+of\s+${OLD}${EVERY})?`;
const BECOMES = String.raw`(?:(?:will|shall)\s+(?:be|become|(?:increase|decrease|change|rise|go\s+(?:up|down)|be\s+(?:increased|decreased|reduced|revised|adjusted|changed))(?:\s+from\s+${OLD}${EVERY})?\s+to)|(?:is|are)\s+(?:being\s+)?(?:increased|decreased|reduced|revised|adjusted|changed|changing|increasing|going\s+up|going\s+down)(?:\s+from\s+${OLD}${EVERY})?\s+to|(?:goes|rises|increases|changes|drops|falls)\s+(?:(?:up|down)\s+)?(?:from\s+${OLD}${EVERY}\s+)?to|is|becomes)`;
const TODAY = String.raw`(?:please\s+note\s+that\s+|we\s+(?:are\s+writing|write)\s+to\s+(?:tell|inform)\s+you\s+that\s+)?`;
const SHAPES = [
  String.raw`${TODAY}${FROM}\s+(?:the\s+)?${DATE},?\s+${SUBJECT}\s+${BECOMES}\s+${MONEY}${EVERY}${TAIL}`,
  String.raw`${TODAY}${SUBJECT}\s+${BECOMES}\s+${MONEY}${EVERY}${TAIL},?\s+(?:payable\s+)?${FROM}\s+(?:the\s+)?${DATE}`,
  String.raw`(?:your\s+)?new\s+(?:(?:monthly|quarterly|yearly|annual)\s+)?premium\s+${FROM}\s+(?:the\s+)?${DATE}\s*:\s*${MONEY}${EVERY}${TAIL}`,
  String.raw`${TODAY}${SUBJECT}\s+(?:will|shall)\s+(?:change|increase|decrease)\s+${FROM}\s+(?:the\s+)?${DATE}\s+to\s+${MONEY}${EVERY}${TAIL}`,
  String.raw`${TODAY}${SUBJECT},?\s+${FROM}\s+(?:the\s+)?${DATE},?\s+${BECOMES}\s+${MONEY}${EVERY}${TAIL}`,
  String.raw`${TODAY}(?:your|the)\s+new\s+(?:(?:monthly|yearly|annual)\s+)?premium\s+of\s+${MONEY}${EVERY}${TAIL}\s+(?:will\s+)?(?:takes?\s+effect|appl(?:y|ies)|starts?|begins?)\s+(?:${FROM}\s+)?${DATE}`,
].map((s) => new RegExp(`^${s}${WHY}[.!]?$`, "iu"));
/** The letter says who or when its new premium is for, or that it may not come: it is not a plain fact for this policy. */
const LIMITS_IT = /\b(?:(?<!\bcover(?:age)?\s)appl(?:y|ies)\s+only|only\s+(?:appl(?:y|ies)|if|when|to|for)|draft|keep\s+your\s+(?:current|existing|present)|(?:may|can|could)\s+(?:choose|keep|avoid|decline)|not\s+(?:to\s+)?(?:go(?:ing)?\s+ahead|proceed(?:ing)?))\b/iu;
/** Lines that close most letters and set no condition on the premium. One with a figure of its own is no such line. */
const COURTESY = /^(?:if|should)\s+you\s+(?:have\s+(?:any\s+)?(?:questions?|queries|concerns?|doubts?)|need\s+(?:any\s+|more\s+|further\s+)?(?:help|assistance|information|clarification)|require\s+(?:any\s+|more\s+|further\s+)?(?:help|assistance|information|clarification)|(?:currently\s+)?pay\s+(?:your\s+premiums?\s+)?by\s+(?:GIRO|credit\s+card|card|direct\s+debit|bank\s+transfer|standing\s+order)|(?:would\s+like|wish)\s+to\s+(?:speak|talk|discuss|contact))\b/iu;
const isCourtesy = (s: string) => COURTESY.test(s) && !/\d[\d,]*\.\d{2}|\p{Sc}\s?\d|\d\s?%/u.test(s);
/** A later letter that only says a payment came in leaves an earlier letter's new premium standing. */
const PAID_IN = /^(?:thank\s+you\s+for\s+(?:your|the)\s+(?:premium\s+)?payment\b|(?:your|the)\s+premium(?:\s+payment)?\b[^.]{0,60}\b(?:has\s+been|was)\s+(?:received|paid)\b|we\s+have\s+received\s+your\s+(?:premium|payment)\b)/iu;
/** "Your premium has been received and your payments have started again" says more than that it came in. */
const STARTED_AGAIN = /\b(?:start(?:s|ed)?\s+again|restart\w*|resum\w*|cancel\w*|terminat\w*|laps\w*|ended)\b/iu;
const SPEAKS_OF_IT = /\b(?:premiums?|(?:payment|premium)\s+holiday|payments\s+(?:have|will)|increase|cancel\w*|terminat\w*|surrender\w*|laps\w*|matur\w*|withdraw\w*)\b/iu;
/** Whether a letter with no new premium that can be read puts an earlier letter's words in doubt. Pure. */
export function doubtsEarlier(pages: { page: number; text: string }[]): boolean {
  if ((pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return false;
  return sentencesOf(pages.map((p) => p.text).join("\n\n")).some((s) => SPEAKS_OF_IT.test(s) && !isCourtesy(s) && (!PAID_IN.test(s) || STARTED_AGAIN.test(s)));
}
/** A later letter that may end a pause or a waiver: a waiver has no last day of its own, so any word of paying, collecting,
 * the waiver, the claim or the policy's end leaves it unsaid (Critic on #1504). */
const MAY_END_IT = /\b(?:waiv\w*|paus\w*|holiday|pay\w*|paid|collect\w*|deduct\w*|premiums?|claims?|cover\w*|cancel\w*|terminat\w*|surrender\w*|laps\w*|matur\w*|end(?:s|ed|ing)?|stop\w*|start\w*|resum\w*)\b/iu;
const mayEndIt = (pages: { page: number; text: string }[]) => sentencesOf(pages.map((p) => p.text).join("\n\n")).some((s) => MAY_END_IT.test(s) && !isCourtesy(s));
/** The page takes a change back, or puts the figure to a choice. */
const NOT_CHANGING = /\b(?:will|shall)\s+not\s+(?:be\s+)?(?:increas\w*|chang\w*|rais\w*|revis\w*)\s+(?:your|the)\s+premium|\bpremiums?\b[^.]{0,60}\b(?:(?:will|shall|does|do|is|are)\s+(?:not|no\s+longer)\s+(?:be\s+)?(?:chang|increas|decreas|revis|adjust|going)|(?:will\s+)?(?:stays?|remains?)\s+(?:the\s+same|unchanged|at))|\b(?:disregard|ignore|withdrawn?|cancel(?:s|led)?)\b[^.]{0,60}\b(?:letter|notice|increase|change)\b|\b(?:sent|issued)\s+in\s+error\b/iu;
const A_CHOICE = /\b(?:subject\s+to|acceptance|to\s+accept|(?:until|when|once|after)\s+you\s+(?:accept|agree|confirm|reply|sign))\b|\b(?:if|unless|should|once|provided|subject\s+to|option|quotation|quote|illustrat\w*|example|proposed|estimated|indicative)\b[^.\n]{0,120}\b(?:premium|S?\$|accept|agree|choose|upgrade|switch|increase)\b/iu;
/** Another part's or person's premium, named in the letter's heading. */
const PART_HEADING = /\b(?:riders?|supplementary|add-?ons?|quotation|proposal|illustration)\b/iu;

/** The renewal's price, printed only with its day: "To renew, please pay S$1,520.00 by 10 January 2027." (TE2 round 202 #1). About
 * renewing or keeping the policy, before or after the sum; a bill for anything else is not a new premium. */
const KEEPS = String.raw`to\s+(?:renew|keep|continue)(?:\s+(?:it|(?:your|the|this)\s+(?<what>(?:[\p{L}-]+\s+){0,3}?)(?:policy|plan|cover(?:age)?|insurance)))?`;
const TO_PAY = String.raw`(?:please\s+|you\s+(?:must|need\s+to|should)\s+)?pay\s+(?:us\s+)?(?:(?:your|the|a)\s+(?:renewal\s+)?premium\s+of\s+)?${MONEY}${EVERY}${TAIL}\s+(?:by|before|on\s+or\s+before|(?:no|not)\s+later\s+than)\s+(?:the\s+)?${DATE}`;
const RENEW_ASKS = [`${KEEPS},?\\s+${TO_PAY}`, `${TO_PAY},?\\s+${KEEPS}`, TO_PAY.replace(String.raw`)?${MONEY}`, String.raw`)${MONEY}`).replace(String.raw`(?:renewal\s+)?premium`, String.raw`renewal\s+premium`)].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** The sum asked for is not the renewal's whole price: missed premiums, an instalment of it, or more to add. */
const NOT_THE_PRICE = /\b(?:miss(?:ed|ing)|overdue|arrears|outstanding|unpaid|owe[ds]?|owing|deposit|part[\s-]payments?|instal(?:l)?ments?|first\s+of\s+\w+\s+payments?|(?:last|previous|earlier)\s+(?:bill|premium|year)|the\s+rest|balance|remind(?:er|ing))\b|\b(?:add|plus)\s+(?:another\s+)?(?:[A-Z]{0,3}\p{Sc}|RM)\s?\d/iu;
/** Printed at the foot of most notices, and takes nothing back: "Please ignore this notice if you have already paid." */
const IGNORE_IF_PAID = /(?:\bplease\s+)?\b(?:ignore|disregard)\s+this\s+(?:notice|letter|reminder)\s+if\s+(?:you\s+have\s+(?:already\s+)?(?:paid|made\s+(?:the\s+|your\s+)?payment)|payment\s+has\s+(?:already\s+)?been\s+made)\s*[.!]|\bif\s+you\s+have\s+already\s+(?:paid|made\s+(?:the\s+|your\s+)?payment),?\s+(?:please\s+)?(?:ignore|disregard)\s+this\s+(?:notice|letter|reminder)\s*[.!]/gi;
/** The price in one sentence and the day in another: "The renewal premium is S$1,520.00. Please pay by 10 January 2027." */
const RENEWAL_IS = new RegExp(String.raw`^(?:your|the)\s+(?:(?:new|annual|yearly|total)\s+)*renewal\s+premium\s+(?:is|will\s+be)\s+${MONEY}${EVERY}${TAIL}[.!]?$`, "iu");
/** The price in one sentence and the day the plan ends in another: "Your home plan ends on 17 January 2027. The premium for the next
 * year is S$348.00." (TE2 round 208 #2). */
const NEXT_YEAR_IS = new RegExp(String.raw`^(?:your|the)\s+(?:(?:new|annual|yearly|total)\s+)*premium\s+for\s+(?:the|your)\s+(?:next|coming|new)\s+(?:policy\s+|insurance\s+)?(?:year|period|12\s+months)\s+(?:is|will\s+be)\s+${MONEY}${EVERY}${TAIL}[.!]?$`, "iu");
const PLAN_ENDS = new RegExp(String.raw`^your\s+(?<what>(?:[\p{L}-]+\s+){0,3}?)(?:policy|plan|cover(?:age)?|insurance)\s+(?:(?<renews>renews|is\s+due\s+for\s+renewal)|ends|expires|(?:will|is\s+due\s+to)\s+(?:end|expire))\s+on\s+(?:the\s+)?${DATE}[.!]?$`, "iu");
/** "To renew your windscreen cover" is a part's price unless the notice's own title says so. */
const WHOLE = /^(?:annual|yearly|current|existing|own|insurance|motor|car|vehicle|van|home|health|life)$/i;
const ofAPart = (what: string | undefined, title: string) => (what ?? "").trim().split(/\s+/).filter(Boolean).some((w) => !WHOLE.test(w) && !title.includes(w.toLowerCase()));
const PAID_ALREADY = /\balready\s+(?:been\s+)?(?:paid|renewed)\b|\bhave\s+paid\b|\bno\s+(?:further\s+)?payment\b/i;
/** The price in one sentence and the day in another are one ask only while no other sum is asked for or changes it ("With the
 * discount you pay S$1,400.00", "GST of S$136.80 will be added"), and the price stands under no part's own heading. */
const ANOTHER_PRICE = /\b(?:pay(?:able|ment)?|premiums?|price|cost|charged?|discount|rebate|gst|vat|tax(?:es)?|levy|fees?|total|added|collected|deducted)\b/i;
/** A line of its own that limits the price or says there will be no renewal: the price quoted alone would drop it ("GST is not
 * included.", "This price is an estimate.", "This is for the buildings part only.", "We will not renew your plan."). */
const LIMITS_THE_PRICE = /\b(?:gst|vat|tax(?:es)?|levy|fees?)\b[^.]*\b(?:not\s+included|excluded|extra)\b|\b(?:does\s+not|doesn['\u2019]t|not)\s+includ\w*\b[^.]*\b(?:gst|vat|tax(?:es)?|levy|fees?)\b|\b(?:before|excluding|plus)\s+(?:gst|vat|tax)\b|\b(?:price|premium|this|it)\b[^.]*\b(?:an?\s+estimate|may\s+(?:still\s+)?change)\b|\b(?:this|it|price|premium)\b[^.]*\b(?:part|section)\s+only\b|\bwe\s+(?:will\s+not|cannot|can['\u2019]t|are\s+(?:not\s+able|unable)\s+to)\s+(?:renew|offer)\b(?![^.]*\b(?:unless|until|if)\b)|\bmoved\s+you\s+to\b/iu;
function priceStandsAlone(price: string, said: string[], text: string, title: string): boolean {
  const sums = (s: string) => [...s.matchAll(new RegExp(MONEY.replace("?<sum>", ""), "gu"))].map((m) => Number(m[1].replace(/,/g, "")));
  const own = sums(price)[0];
  if (said.some((s) => s !== price && ((ANOTHER_PRICE.test(s) && sums(s).some((n) => n !== own)) || /\b(?:collected|deducted|debited)\b/i.test(s)))) return false;
  if (said.some((s) => LIMITS_THE_PRICE.test(s))) return false;
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean), at = lines.findIndex((l) => l.includes(price.slice(0, 30))), above = lines[at - 1] ?? "";
  const part = /^([^.:\d]{2,50}?)\s+(?:cover(?:age)?|benefits?|section|option|rider|add-?on|extension)$/i.exec(above);
  return !(part && ofAPart(part[1], title.replace(above.toLowerCase(), " ")));
}
/** So long after its day, the price asked for is no news. */
const ASK_STANDS = 60;

export type PremiumLetter = { sentence: string; /** The price a renewal asks for, by that day. */ renewal?: true; /** The day the new premium starts. */ from: number; amount: number };

const sentencesOf = (text: string) => text.replace(/(?<!\n)\n(?=[ \t]*(?:[a-z]|\p{Sc}|[A-Z]{1,3}\p{Sc}\d|\d))/gu, " ").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The one new premium a letter states with its day, or null: two different ones, a choice or a change taken back say nothing. Pure. */
export function premiumLetterOf(pages: { page: number; text: string }[]): PremiumLetter | null {
  const text = pages.map((p) => p.text).join("\n\n").replace(IGNORE_IF_PAID, " ");
  if (!/\bpremium|\b(?:renew|keep|continue)\b/i.test(text) || NOT_CHANGING.test(text.replace(/\s+/g, " ")) || (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return null;
  const said = sentencesOf(text).filter((s) => !isCourtesy(s)), found = new Map<string, PremiumLetter>();
  if (said.some((s) => A_CHOICE.test(s) || LIMITS_IT.test(s))) return null;
  const flat = text.replace(/\s+/g, " "), asks = NOT_THE_PRICE.test(text) || settled(flat) || said.some((s) => PAID_ALREADY.test(s) && !/^(?:please\s+ignore|if|should)\b/i.test(s)) ? [] : RENEW_ASKS;
  const title = (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).join(" ").toLowerCase();
  for (const sentence of said) for (const re of [...SHAPES, ...asks]) {
    const g = re.exec(sentence)?.groups, from = dayOf(g?.date?.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(",", "")), amount = Number(g?.sum?.replace(/,/g, ""));
    if (g && ofAPart(g.what, title)) return null;
    if (g && from != null && amount > 0) found.set(`${from}|${amount}`, { sentence, from, amount, ...(RENEW_ASKS.includes(re) ? { renewal: true as const } : {}) });
  }
  const price = found.size || !asks.length ? [] : said.filter((s) => RENEWAL_IS.test(s)), by = price.length === 1 ? renewalAsk(pages)?.day : null;
  if (by != null && priceStandsAlone(price[0], said, text, title)) return { sentence: price[0], from: by, amount: Number(RENEWAL_IS.exec(price[0])!.groups!.sum.replace(/,/g, "")), renewal: true };
  const next = found.size || !asks.length ? [] : said.filter((s) => NEXT_YEAR_IS.test(s)), ends = said.flatMap((s) => { const g = PLAN_ENDS.exec(s)?.groups, day = dayOf(g?.date); return g && day != null && !ofAPart(g.what, title) ? [g.renews ? day : day + 1] : []; });
  if (next.length === 1 && ends.length === 1 && priceStandsAlone(next[0], said, text, title)) return { sentence: next[0], from: ends[0], amount: Number(NEXT_YEAR_IS.exec(next[0])!.groups!.sum.replace(/,/g, "")), renewal: true };
  return found.size === 1 ? [...found.values()][0] : null;
}

const D1 = DATE.replace("<date>", "<from>"), D2 = DATE.replace("<date>", "<until>");
const ASKED = String.raw`(?:(?:as\s+you\s+(?:asked|requested)|at\s+your\s+request|as\s+agreed|as\s+requested),?\s+)?`;
/** The household need not pay for a stated time, as a fact: "As you asked, your premiums are paused from 01/11/2026 to 30/04/2027." */
const PAUSED = [
  String.raw`${ASKED}(?:your|the)\s+premiums?(?:\s+payments?)?(?:\s+(?:for|of|on)\s+(?:this|your|the)\s+(?:policy|plan))?\s+(?:is|are|will\s+be|has\s+been|have\s+been)\s+(?:paused|suspended|on\s+hold)\s+from\s+${D1}\s+(?:to|until|till)\s+${D2}`,
  String.raw`${ASKED}(?:we\s+have\s+(?:approved|granted|agreed\s+to)\s+(?:your|a)|your)\s+premium\s+holiday\s+(?:is\s+|runs\s+|will\s+run\s+)?from\s+${D1}\s+(?:to|until|till)\s+${D2}`,
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));

const AFTER_WHAT = String.raw`(?:,?\s+(?:after|because\s+of|following|due\s+to|as\s+a\s+result\s+of|under)\s+your\s+(?:\w+\s+){0,3}(?:claim|illness|disability|diagnosis|accident|rider|benefit))?`;
/** Premiums the insurer has waived, as a fact with its first day: "We have waived your premiums from 01/09/2026 after your
 * claim." (TE2 round 167 #1). It lasts until a later letter speaks of the premium. */
const WAIVED = [
  String.raw`${TODAY}we\s+(?:have\s+waived|are\s+waiving|will\s+waive|waived)\s+(?:all\s+)?(?:your|the)\s+(?:future\s+|remaining\s+)?premiums?(?:\s+(?:for|of|on)\s+(?:this|your|the)\s+(?:policy|plan))?${AFTER_WHAT}\s+${FROM}\s+${D1}${AFTER_WHAT}`,
  String.raw`${TODAY}(?:all\s+)?(?:your|the)\s+(?:future\s+|remaining\s+)?premiums?(?:\s+(?:for|of|on)\s+(?:this|your|the)\s+(?:policy|plan))?\s+(?:is|are|will\s+be|has\s+been|have\s+been)\s+waived${AFTER_WHAT}\s+${FROM}\s+${D1}${AFTER_WHAT}`,
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** What ends a pause or waiver that has begun: it sets no condition on its start, and is quoted with it. */
const ENDS_IT = /^(?:if|when|once|should)\s+you\s+(?:recover|get\s+better|return\s+to\s+work|are\s+(?:well|able\s+to\s+work)|no\s+longer\s+(?:qualify|meet))\b|^(?:the|your|this)\s+(?:waiver|pause|holiday)\s+(?:ends|stops|will\s+(?:end|stop)|lasts)\b/iu;
/** Sent by mistake, or no longer so. */
const TAKEN_BACK = /\bin\s+error\b|\bby\s+mistake\b|\b(?:disregard|ignore|withdrawn|cancel(?:s|led)?|not\s+(?:been\s+|be\s+)?(?:waived|approved|paused|agreed))\b/iu;
/** The whole letter with `found` in it, or null where it is too long to be read on a row (Critic on #1504). */
const withTerms = (pages: { text: string }[], found: string): string | null => { const body = letterBody(pages); return body?.some((s) => s === found) ? body.join(" ") : null; };

/** The one waiver of premiums a letter states, or null. Pure. */
export function premiumWaiverOf(pages: { page: number; text: string }[]): { sentence: string; until: number } | null {
  const said = sentencesOf(pages.map((p) => p.text).join("\n\n")).filter((s) => !isCourtesy(s));
  if (said.some((s) => TAKEN_BACK.test(s) || (!ENDS_IT.test(s) && (A_CHOICE.test(s) || LIMITS_IT.test(s)))) || (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return null;
  const approved = said.some((s) => CLAIM_APPROVED.test(s) || PAYS_NOW.test(s));
  const found = said.filter((sentence) => WAIVED.some((re) => dayOf(re.exec(sentence)?.groups?.from) != null) || (approved && NOT_DUE.some((re) => re.test(sentence))));
  const sentence = new Set(found.map((s) => s.toLowerCase())).size === 1 ? withTerms(pages, found[0]) : null;
  // "We are paying you S$4,000.00 each month until 01/11/2026.": the line is over with the payments.
  const last = Math.min(...said.filter((s) => PAYS_NOW.test(s)).map((s) => dayOf(new RegExp(String.raw`\b(?:until|to)\s+${D2}`, "iu").exec(s)?.groups?.until) ?? Infinity));
  return sentence ? { sentence, until: last } : null;
}

/** "You do not need to pay premiums while we are paying you." (TE2 round 171), in a letter that says the claim is approved. */
const WHILE_PAID = String.raw`(?:while|as\s+long\s+as|for\s+as\s+long\s+as)\s+(?:we\s+(?:are\s+paying|pay)\s+(?:you|your\s+claim)|(?:your|this|the)\s+(?:claim|benefit|monthly\s+benefit)\s+is\s+being\s+paid|you\s+(?:are\s+receiving|receive)\s+(?:this|the|your)\s+(?:\w+\s+){0,2}(?:benefit|payments?|claim))(?:\s+(?:this|the|your)\s+(?:\w+\s+){0,2}(?:benefit|claim))?`;
const NOT_DUE = [
  String.raw`(?:you\s+(?:do\s+not|don['\u2019]t|will\s+not)\s+(?:need|have)\s+to\s+pay\s+(?:any\s+|your\s+|the\s+)?premiums?)(?:\s+(?:for|on)\s+(?:this|your|the)\s+(?:policy|plan))?\s+${WHILE_PAID}`,
  String.raw`(?:no\s+premiums?\s+(?:is|are|will\s+be)\s+(?:payable|due|needed|collected)|your\s+premiums?\s+(?:is|are|will\s+be)\s+waived)(?:\s+(?:for|on)\s+(?:this|your|the)\s+(?:policy|plan))?\s+${WHILE_PAID}`,
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
/** Or says it is being paid: "We are paying you S$4,000.00 each month." (TE2 round 178). */
const PAYS_NOW = /^we\s+(?:are\s+(?:now\s+)?paying|(?:have\s+)?started\s+paying)\s+you\s+(?:(?:a|your)\s+(?:\w+\s+){0,2}benefit\s+of\s+)?(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?)\d[\d,]*(?:\.\d{1,2})?\s*(?:(?:each|every|a|per)\s+month|monthly)(?:\s+(?:from|since|until|to)\s+[\d\p{L} /,-]{4,50})?[.!]?$/iu;
const CLAIM_APPROVED = /^(?:we\s+(?:have\s+(?:approved|accepted)|are\s+pleased\s+to\s+(?:approve|accept))\s+your\s+(?:\w+\s+){0,3}claim|your\s+(?:\w+\s+){0,3}claim\s+(?:has\s+been|is|was)\s+(?:approved|accepted))\b/iu;

/** The one pause in premiums a letter states, with its two days, or null. Pure. */
export function premiumPauseOf(pages: { page: number; text: string }[]): { sentence: string; until: number } | null {
  const said = sentencesOf(pages.map((p) => p.text).join("\n\n")).filter((s) => !isCourtesy(s));
  if (said.some((s) => TAKEN_BACK.test(s) || (!ENDS_IT.test(s) && (A_CHOICE.test(s) || LIMITS_IT.test(s)))) || (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return null;
  const found = said.flatMap((sentence) => PAUSED.flatMap((re) => { const g = re.exec(sentence)?.groups, from = dayOf(g?.from), until = dayOf(g?.until); return from != null && until != null && until > from ? [{ sentence, until }] : []; }));
  const sentence = new Set(found.map((f) => f.sentence.toLowerCase())).size === 1 ? withTerms(pages, found[0].sentence) : null;
  return sentence ? { sentence, until: found[0].until } : null;
}

type Item = { id: string; product_name?: string | null; policy_number?: string | null; insurer?: string | null; currency: string; amount: number; total: number; document_start?: string | null; period_start?: string | null; premiumLetter?: string };
type Holder = { id: string; display_name: string; premiums: { items: Item[]; upcoming?: Pick<Item, "policy_number" | "product_name" | "total" | "period_start" | "document_start">[] } };

/** Each counted premium with what a letter about that policy says of its new premium. Of several letters the latest printed
 * stands, and one that takes it back or ends the policy clears it. Not said where the row already has that figure or comes from a paper starting on or after that day, or where two
 * people each count a premium of that number: whose it is is not known. */
export async function withPremiumLetters<P extends Holder>(accountId: string, people: P[], today: number): Promise<P[]> {
  const holds = (i: Item, d: { policy_number: string | null; product_name: string | null; insurer: string | null }, all: Item[]) => {
    const number = normalizedIdentifier(d.policy_number), own = normalizedIdentifier(i.policy_number);
    if (!maybeSameInsurer(i.insurer, d.insurer)) return false;
    return number ? number.length >= 5 && own === number : replacesCounted({ product_name: d.product_name, currency: i.currency }, all) && replacesCounted({ product_name: d.product_name, currency: i.currency }, [i]);
  };
  return Promise.all(people.map(async (person) => {
    if (!person.premiums.items.length) return person;
    const items = person.premiums.items, said = new Map<string, { line: string; pause: string }>();
    // A renewal notice speaks here only where it states a new premium that can be read: "Your renewal premium is S$348.00 per
    // year from 10/01/2027." was on no page when nothing was stored from the notice (TE2 round 178 #1).
    const renewals = (await noticesAbout(accountId, person.id, ["renewal_statement"], "premium|pay")).filter((d) => premiumLetterOf(d.pages)), isRenewal = new Set(renewals.map((d) => d.id));
    const letters = [...await noticesAbout(accountId, person.id, ["insurer_letter", "other"], "premium|holiday|pay|paid|collect|deduct|claim|cover|paus|waive|increase|cancel|terminat|surrender|laps|matur|withdraw"), ...renewals]
      .filter((d) => !printsAnotherInsured(d.pages, person.display_name)).map((d) => ({ d, change: premiumLetterOf(d.pages), pause: premiumPauseOf(d.pages) ?? premiumWaiverOf(d.pages) })).map((x) => ({ ...x, doubts: doubtsEarlier(x.d.pages) })).filter((x) => x.change || x.pause || x.doubts || mayEndIt(x.d.pages));
    // Oldest first, so the latest one's words are left. One with no day counts as the oldest where it gives a new premium,
    // and as the latest where it puts one in doubt.
    const order = (x: (typeof letters)[number]) => x.d.day ?? (x.change || x.pause ? -1 : Infinity);
    for (const { d, change, pause, doubts } of letters.sort((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b)))) {
      // A later letter about this policy that speaks of its premium or its end, and gives no new premium that can be read,
      // leaves the earlier letter's words out of date (Critic on #1499).
      const own = items.filter((i) => holds(i, d, items));
      // The plan and its rider under one number: which one the letter means is not known.
      if (own.length !== 1 || people.some((o) => o.id !== person.id && o.premiums.items.some((i) => holds(i, d, o.premiums.items)))) continue;
      const item = own[0], before = said.get(item.id);
      const start = Math.max(...[item.document_start, item.period_start].map((x) => dayOf(x?.slice(0, 10)) ?? -1));
      const known = !change || start >= change.from || (change.renewal && change.from + ASK_STANDS < today) || Math.abs(item.total - change.amount) < 0.005 || person.premiums.upcoming?.some((u) => replacesCounted({ ...u, currency: item.currency }, [item]) && Math.abs(u.total - change.amount) < 0.005);
      const says = (sentence: string) => `The insurer’s ${isRenewal.has(d.id) ? "renewal notice" : "letter"}${d.day == null ? "" : ` of ${dayText(d.day)}`} says: “${sentence}”`;
      // A pause that has ended is over; a pause and a new premium each leave the other's words standing.
      const line = change ? (known ? "" : says(change.sentence)) : pause || !doubts ? before?.line ?? "" : "", paused = pause ? (pause.until < today ? "" : says(pause.sentence)) : change ? before?.pause ?? "" : "";
      said.set(item.id, { line, pause: paused });
    }
    const line = (i: Item) => [said.get(i.id)?.pause, said.get(i.id)?.line].filter(Boolean).join(" ");
    return items.some(line) ? { ...person, premiums: { ...person.premiums, items: items.map((i) => (line(i) ? { ...i, premiumLetter: line(i) } : i)) } } : person;
  }));
}
