/**
 * An insurer's letter that gives a policy's new premium from a printed day ("From 01/02/2027 your premium will be S$98.00
 * per month."). Nothing said it anywhere: Premiums kept the schedule's S$84 (TE2 round 164 #1). It is said on that policy's
 * row in the letter's own words. No total changes: the letter is quoted, never counted.
 */
import { PRINTED_DATE } from "@/lib/documents/letter-date";
import { normalizedIdentifier } from "@/lib/policies/document-name";
import { maybeSameInsurer, noticesAbout } from "@/lib/policies/lapse-warning";
import { printsAnotherInsured } from "@/lib/policies/letter-person";
import { dayOf, dayText } from "@/lib/policies/policy-dates";
import { replacesCounted } from "@/lib/policies/upcoming-replaces";

const DATE = PRINTED_DATE.replace(/^\(/, "(?<date>"), MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)(?<sum>\d[\d,]*(?:\.\d{1,2})?)`, OLD = MONEY.replace("?<sum>", "?:");
const EVERY = String.raw`(?:\s*(?:/|per|a|each|every)\s*(?:month|mth|quarter|half[\s-]year|year|annum)|,?\s+(?:monthly|quarterly|half-yearly|yearly|annually))?`;
// What the figure is said with, never a condition: anything else on the sentence leaves it unread.
const TAIL = String.raw`(?:\s*[,(]?\s*(?:including|inclusive\s+of|before|excluding|exclusive\s+of|plus)\s+(?:(?:prevailing|any)\s+)?(?:GST|tax(?:es)?|VAT|levy|levies)\)?)?(?:,?\s+(?:up|down)\s+from\s+${OLD}${EVERY})?(?:\s+instead)?`;
const FROM = String.raw`(?:from|with\s+effect\s+from|starting(?:\s+(?:from|on))?|effective(?:\s+from)?|beginning(?:\s+(?:from|on))?|as\s+(?:from|of)|on)`;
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
].map((s) => new RegExp(`^${s}[.!]?$`, "iu"));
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
/** The page takes a change back, or puts the figure to a choice. */
const NOT_CHANGING = /\b(?:will|shall)\s+not\s+(?:be\s+)?(?:increas\w*|chang\w*|rais\w*|revis\w*)\s+(?:your|the)\s+premium|\bpremiums?\b[^.]{0,60}\b(?:(?:will|shall|does|do|is|are)\s+(?:not|no\s+longer)\s+(?:be\s+)?(?:chang|increas|decreas|revis|adjust|going)|(?:will\s+)?(?:stays?|remains?)\s+(?:the\s+same|unchanged|at))|\b(?:disregard|ignore|withdrawn?|cancel(?:s|led)?)\b[^.]{0,60}\b(?:letter|notice|increase|change)\b|\b(?:sent|issued)\s+in\s+error\b/iu;
const A_CHOICE = /\b(?:subject\s+to|acceptance|to\s+accept|(?:until|when|once|after)\s+you\s+(?:accept|agree|confirm|reply|sign))\b|\b(?:if|unless|should|once|provided|subject\s+to|option|quotation|quote|illustrat\w*|example|proposed|estimated|indicative)\b[^.\n]{0,120}\b(?:premium|S?\$|accept|agree|choose|upgrade|switch|increase)\b/iu;
/** Another part's or person's premium, named in the letter's heading. */
const PART_HEADING = /\b(?:riders?|supplementary|add-?ons?|quotation|proposal|illustration)\b/iu;

export type PremiumLetter = { sentence: string; /** The day the new premium starts. */ from: number; amount: number };

const sentencesOf = (text: string) => text.replace(/(?<!\n)\n(?=[ \t]*(?:[a-z]|\p{Sc}|[A-Z]{1,3}\p{Sc}\d|\d))/gu, " ").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The one new premium a letter states with its day, or null: two different ones, a choice or a change taken back say nothing. Pure. */
export function premiumLetterOf(pages: { page: number; text: string }[]): PremiumLetter | null {
  const text = pages.map((p) => p.text).join("\n\n");
  if (!/\bpremium/i.test(text) || NOT_CHANGING.test(text.replace(/\s+/g, " ")) || (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return null;
  const said = sentencesOf(text).filter((s) => !isCourtesy(s)), found = new Map<string, PremiumLetter>();
  if (said.some((s) => A_CHOICE.test(s) || LIMITS_IT.test(s))) return null;
  for (const sentence of said) for (const re of SHAPES) {
    const g = re.exec(sentence)?.groups, from = dayOf(g?.date?.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(",", "")), amount = Number(g?.sum?.replace(/,/g, ""));
    if (g && from != null && amount > 0) found.set(`${from}|${amount}`, { sentence, from, amount });
  }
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
/** What a pause or waiver costs, or when it stops: "You will not be covered during this time.", "You must repay the missed
 * premiums by 31/05/2027." It is quoted with the sentence it belongs to, never dropped (Critic on #1504). */
const GOES_WITH = /\b(?:cover(?:ed|age)?|protect(?:ed|ion)|insured|premiums?|(?:re)?pay(?:s|ing|able|ments?)?|paus\w*|suspend\w*|waive\w*|holiday|claims?|ends?|early|interest|laps\w*|missed|owed?|charges?|during\s+th(?:is|e|at)|value|benefits?)\b/iu;
/** A labelled row ("Premium: S$84.00 per month"), but not a sentence that opens with "Note:". */
const LABEL_ROW = /^(?!(?:please\s+)?(?:note|important|remember|warning)\b)[^:.]{2,40}:/iu;
/** `found` with every sentence of the letter that goes with it, in the letter's order, or null where there are too many to be read there. */
function withTerms(said: string[], found: string): string | null {
  const greeting = said.findIndex((s) => /^dear\b/i.test(s)), body = said.slice(greeting + 1);
  const words = body.filter((s) => s === found || (GOES_WITH.test(s) && !LABEL_ROW.test(s) && (/[.!]$/.test(s) || s.split(" ").length > 3)));
  return words.length > 5 || words.join(" ").length > 600 ? null : words.join(" ");
}

/** The one waiver of premiums a letter states, or null. Pure. */
export function premiumWaiverOf(pages: { page: number; text: string }[]): { sentence: string; until: number } | null {
  const said = sentencesOf(pages.map((p) => p.text).join("\n\n")).filter((s) => !isCourtesy(s));
  if (said.some((s) => TAKEN_BACK.test(s) || (!ENDS_IT.test(s) && (A_CHOICE.test(s) || LIMITS_IT.test(s)))) || (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return null;
  const found = said.filter((sentence) => WAIVED.some((re) => dayOf(re.exec(sentence)?.groups?.from) != null));
  const sentence = new Set(found.map((s) => s.toLowerCase())).size === 1 ? withTerms(said, found[0]) : null;
  return sentence ? { sentence, until: Infinity } : null;
}

/** The one pause in premiums a letter states, with its two days, or null. Pure. */
export function premiumPauseOf(pages: { page: number; text: string }[]): { sentence: string; until: number } | null {
  const said = sentencesOf(pages.map((p) => p.text).join("\n\n")).filter((s) => !isCourtesy(s));
  if (said.some((s) => TAKEN_BACK.test(s) || (!ENDS_IT.test(s) && (A_CHOICE.test(s) || LIMITS_IT.test(s)))) || (pages[0]?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).some((l) => PART_HEADING.test(l))) return null;
  const found = said.flatMap((sentence) => PAUSED.flatMap((re) => { const g = re.exec(sentence)?.groups, from = dayOf(g?.from), until = dayOf(g?.until); return from != null && until != null && until > from ? [{ sentence, until }] : []; }));
  const sentence = new Set(found.map((f) => f.sentence.toLowerCase())).size === 1 ? withTerms(said, found[0].sentence) : null;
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
    const letters = (await noticesAbout(accountId, person.id, ["insurer_letter", "other"], "premium|holiday|payments|waive|increase|cancel|terminat|surrender|laps|matur|withdraw"))
      .filter((d) => !printsAnotherInsured(d.pages, person.display_name)).map((d) => ({ d, change: premiumLetterOf(d.pages), pause: premiumPauseOf(d.pages) ?? premiumWaiverOf(d.pages) })).filter((x) => x.change || x.pause || doubtsEarlier(x.d.pages));
    // Oldest first, so the latest one's words are left. One with no day counts as the oldest where it gives a new premium,
    // and as the latest where it puts one in doubt.
    const order = (x: (typeof letters)[number]) => x.d.day ?? (x.change || x.pause ? -1 : Infinity);
    for (const { d, change, pause } of letters.sort((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b)))) {
      // A later letter about this policy that speaks of its premium or its end, and gives no new premium that can be read,
      // leaves the earlier letter's words out of date (Critic on #1499).
      const own = items.filter((i) => holds(i, d, items));
      // The plan and its rider under one number: which one the letter means is not known.
      if (own.length !== 1 || people.some((o) => o.id !== person.id && o.premiums.items.some((i) => holds(i, d, o.premiums.items)))) continue;
      const item = own[0], before = said.get(item.id);
      const start = Math.max(...[item.document_start, item.period_start].map((x) => dayOf(x?.slice(0, 10)) ?? -1));
      const known = !change || start >= change.from || Math.abs(item.total - change.amount) < 0.005 || person.premiums.upcoming?.some((u) => replacesCounted({ ...u, currency: item.currency }, [item]) && Math.abs(u.total - change.amount) < 0.005);
      const says = (sentence: string) => `The insurer’s letter${d.day == null ? "" : ` of ${dayText(d.day)}`} says: “${sentence}”`;
      // A pause that has ended is over; a pause and a new premium each leave the other's words standing.
      const line = change ? (known ? "" : says(change.sentence)) : pause ? before?.line ?? "" : "", paused = pause ? (pause.until < today ? "" : says(pause.sentence)) : change ? before?.pause ?? "" : "";
      said.set(item.id, { line, pause: paused });
    }
    const line = (i: Item) => [said.get(i.id)?.pause, said.get(i.id)?.line].filter(Boolean).join(" ");
    return items.some(line) ? { ...person, premiums: { ...person.premiums, items: items.map((i) => (line(i) ? { ...i, premiumLetter: line(i) } : i)) } } : person;
  }));
}
