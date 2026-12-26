/**
 * A sentence that ties two of a document's own amounts together: "An early stage payment is taken off the major stage amount."
 * Coverage and Schedule listed "Early stage critical illness: S$30,000" and "Major stage critical illness: S$120,000" with nothing
 * between them, so a household could expect S$150,000 (TE2 round 199). The sentence is quoted on both; nothing is worked out.
 *
 * Whole sentences of a closed shape only, and only on benefits whose own name holds every word the sentence calls them by. Pure.
 */
import { letterSentences } from "@/lib/policies/letter-body";

const PAID = String.raw`(?:\s+(?:that\s+)?(?:(?:we\s+(?:have\s+)?(?:pay|paid|make|made))|(?:has\s+been\s+|is\s+)?(?:already\s+)?(?:paid|made)(?:\s+out)?))?`;
const NAMED = String.raw`([\p{L}][\p{L}\s'\u2019/-]{2,70}?)`;
const OFF = String.raw`(?:taken\s+off|deducted\s+from|subtracted\s+from|taken\s+(?:out\s+of|from)|paid\s+(?:out\s+of|as\s+part\s+of)|part\s+of|an\s+advance\s+(?:payment\s+)?of)`;
const SHAPES = [
  // "An early stage payment is taken off the major stage amount."
  String.raw`^${NAMED}${PAID}\s+(?:is|are|will\s+be)\s+${OFF}\s+${NAMED}[.]?$`,
  // "Any early stage claim reduces the major stage benefit."
  String.raw`^${NAMED}${PAID}\s+(?:will\s+)?(?:reduces?|lowers?|accelerates?|comes?\s+(?:off|out\s+of))\s+${NAMED}[.]?$`,
  // "We will deduct any early stage payment from the major stage amount."
  String.raw`^we\s+(?:will\s+|shall\s+)?(?:deduct|subtract|take)\s+${NAMED}${PAID}\s+(?:from|off)\s+${NAMED}[.]?$`,
  // "If we pay the early stage benefit, the major stage benefit is reduced by that amount."
  String.raw`^(?:if|when|once)\s+we\s+(?:have\s+)?(?:pay|paid)\s+${NAMED},\s+${NAMED}\s+(?:is|will\s+be)\s+(?:reduced|lowered)\s+by\s+(?:that|the\s+same)\s+amount[.]?$`,
].map((s) => new RegExp(s, "iu"));
/** "The major stage amount is reduced by any early stage payment." */
const REVERSED = new RegExp(String.raw`^${NAMED}\s+(?:is|are|will\s+be)\s+(?:reduced|lowered)\s+by\s+${NAMED}${PAID}[.]?$`, "iu");
/** What is paid instead for a time: "In the first 2 years we return the premiums you paid instead of the funeral benefit." on a plan a
 * few months old, where Coverage said S$10,000 alone (TE2 round 201). Quoted on the benefit it names; a sentence that
 * names none may be about one cause of death, so it is left alone (Critic on #1614). Whether the time has passed is not worked out. */
const TIME = String.raw`(?:(?:in|during|within|for)\s+(?:the|your)\s+first\s+(?:(?:\d{1,2}|one|two|three|four|five|twelve|eighteen|twenty-four)\s+(?:policy\s+)?(?:years?|months?)|(?:policy\s+)?year)(?:\s+(?:of|after|from)\s+(?:the\s+|your\s+)?(?:policy|plan|cover|start(?:\s+date)?)(?:\s+start(?:s|\s+date)?)?)?)`;
const RETURN = String.raw`(?:only\s+)?(?:return|refund|repay|pay\s+back|give\s+back)\s+(?:only\s+)?(?:all\s+)?(?:the\s+|your\s+|any\s+)?premiums?(?:\s+(?:(?:that\s+)?you\s+(?:have\s+)?paid|(?:already\s+)?paid(?:\s+(?:so\s+far|to\s+date))?))?(?:,?\s+(?:with(?:out)?\s+interest|plus\s+\d{1,3}%(?:\s+interest)?))?`;
const DEATH = String.raw`if\s+(?:you|the\s+(?:life\s+(?:assured|insured)|insured(?:\s+person)?))\s+dies?`;
const UNLESS = String.raw`(?:,?\s+(?:unless|except|other\s+than)\b[^.;\d]{3,80})?`;
const INSTEAD = [
  String.raw`^${TIME},?\s+we\s+(?:will\s+)?${RETURN},?\s+(?:instead\s+of|(?:and\s+)?not|in\s+place\s+of)\s+(?:paying\s+)?${NAMED}${UNLESS}[.]?$`,
  String.raw`^we\s+(?:will\s+)?${RETURN},?\s+(?:instead\s+of|(?:and\s+)?not|in\s+place\s+of)\s+(?:paying\s+)?${NAMED}\s+${TIME}${UNLESS}[.]?$`,
  String.raw`^${DEATH}(?:\s+from\s+(?:an\s+)?illness)?\s+${TIME},?\s+we\s+(?:will\s+)?${RETURN},?\s+(?:instead\s+of|(?:and\s+)?not|in\s+place\s+of)\s+(?:paying\s+)?${NAMED}${UNLESS}[.]?$`,
].map((s) => new RegExp(s, "iu"));
/** How long a person is off work before income is paid: "Payments start after you have been unable to work for 60 days." stood on no page
 * beside "75% of your average monthly income" (TE2 round 202). Quoted on the income benefits only. */
const SPAN = String.raw`(?:the\s+first\s+)?(?:\d{1,3}|two|three|four|six|twelve)[\s-]+(?:consecutive\s+|continuous\s+|calendar\s+)?(?:days?|weeks?|months?)(?:\s+in\s+a\s+row)?`;
const OFF_WORK = String.raw`you\s+(?:have\s+been|are|were)\s+(?:(?:continuously|totally|completely)\s+)?(?:unable\s+to\s+work|off\s+work|disabled|too\s+(?:ill|sick)\s+to\s+work)`;
const PAYING = String.raw`(?:(?:your\s+|the\s+|monthly\s+|weekly\s+|income\s+){0,3}(?:payments?|benefits?)\s+(?:will\s+)?(?:only\s+)?(?:starts?|begins?)|we\s+(?:will\s+)?(?:only\s+)?(?:start(?:\s+to\s+pay|\s+paying)?|begin(?:\s+to\s+pay|\s+paying)?|pay)(?:\s+(?:you|the\s+(?:monthly\s+|income\s+)?benefit))?)`;
const WAITS = [
  String.raw`^${PAYING}\s+(?:only\s+)?(?:after|once|when)\s+${OFF_WORK}\s+for\s+(?:more\s+than\s+|at\s+least\s+)?${SPAN}[.]?$`,
  String.raw`^you\s+must\s+(?:be|have\s+been)\s+(?:unable\s+to\s+work|off\s+work|disabled)\s+for\s+(?:more\s+than\s+|at\s+least\s+)?${SPAN}\s+before\s+(?:we\s+(?:start\s+to\s+)?pay|(?:the\s+|any\s+)?(?:payments?|benefits?)\s+(?:starts?|begins?|is\s+paid|are\s+paid))[.]?$`,
  String.raw`^we\s+(?:do\s+not|don['\u2019]t|will\s+not)\s+pay\s+for\s+${SPAN}\s+(?:that\s+)?(?:you\s+are|of\s+being)\s+(?:unable\s+to\s+work|off\s+work|disabled)[.]?$`,
  String.raw`^(?:(?:deferred|deferment|elimination)\s+period|waiting\s+period\s+before\s+(?:payments?|benefits?)\s+(?:starts?|begins?))\s*:?\s*${SPAN}[.]?$`,
  String.raw`^(?:benefits?|payments?)\s+(?:is|are)\s+(?:payable|paid)\s+from\s+the\s+\d{1,3}(?:st|nd|rd|th)\s+day\s+of\s+(?:your\s+)?(?:disability|disablement)[.]?$`,
].map((s) => new RegExp(s, "iu"));
/** A benefit that pays income while a person can't work, never a hospital's daily cash or a lump sum for permanent disability. */
const INCOME = /\b(?:income|salary|earnings|disability|disablement|disabled|(?:unable\s+to|off)\s+work)\b/iu, NO_INCOME = /\b(?:hospital\w*|permanent|death|critical|family|retirement|maternity|premiums?|lump)\b/iu;
/** When one named benefit starts: "Maternity benefits start after 10 months of cover." stood on no page beside "Normal delivery: up to
 * S$8,000" (TE2 round 204). The first group is the benefit as the sentence calls it. */
const KIND = String.raw`((?:\p{L}[\p{L}'\u2019-]*(?:\s+|\s*[,/&]\s*)){0,5}?\p{L}[\p{L}'\u2019-]*?)(?:\s+(?:benefits?|cover(?:age)?|claims?|treatment))?`;
const OF_COVER = String.raw`(?:\s+(?:of\s+(?:being\s+)?(?:continuous\s+)?(?:cover(?:age|ed)?|insurance|membership)|(?:from|after)\s+(?:the\s+|your\s+)?(?:policy\s+|cover\s+)?start(?:\s+date)?))`;
const MONTHS = String.raw`(?:\d{1,3}|two|three|four|six|twelve)[\s-]+(?:calendar\s+)?months?`;
const STARTS = [
  // Without "of cover", only in months: "Hospital cash is payable after 3 days" is a stay's own count.
  String.raw`^${KIND}\s+(?:(?:will\s+)?(?:only\s+)?(?:starts?|begins?)|(?:is|are)\s+(?:only\s+)?covered)\s+(?:only\s+)?after\s+(?:the\s+first\s+)?${MONTHS}[.]?$`,
  String.raw`^${KIND}\s*:\s*(?:a\s+)?${SPAN}\s+waiting\s+period[.]?$`,
  String.raw`^${KIND}\s+waiting\s+period\s*:\s*${SPAN}${OF_COVER}?[.]?$`,
  String.raw`^no\s+${KIND}\s+(?:is|are)\s+(?:payable|paid|covered|available)\s+(?:in|during|for|within)\s+(?:your\s+first\s+)?${SPAN}${OF_COVER}?[.]?$`,
  String.raw`^you\s+can\s+(?:only\s+)?claim\s+(?:for\s+)?(?:the\s+|your\s+)?${KIND}\s+(?:only\s+)?after\s+${SPAN}${OF_COVER}[.]?$`,
  String.raw`^${KIND}\s+(?:(?:will\s+)?(?:only\s+)?(?:starts?|begins?)|(?:is|are)\s+(?:only\s+)?(?:payable|paid|covered|available))\s+(?:only\s+)?(?:after\s+)?${SPAN}${OF_COVER}[.]?$`,
  String.raw`^${KIND}\s+(?:is|are)\s+not\s+(?:payable|paid|covered|available)\s+(?:in|during|for|within)\s+(?:your\s+first\s+)?${SPAN}${OF_COVER}?[.]?$`,
  String.raw`^(?:there\s+is\s+a\s+|a\s+)?waiting\s+period\s+of\s+${SPAN}\s+(?:applies\s+(?:to|for)|for)\s+(?:the\s+|your\s+|all\s+)?${KIND}[.]?$`,
  String.raw`^(?:there\s+is\s+)?a\s+${SPAN}\s+waiting\s+period\s+(?:applies\s+(?:to|for)|for)\s+(?:the\s+|your\s+|all\s+)?${KIND}[.]?$`,
  String.raw`^waiting\s+period\s+for\s+(?:the\s+|your\s+|all\s+)?${KIND}\s*:\s*${SPAN}${OF_COVER}?[.]?$`,
  String.raw`^we\s+(?:only\s+)?(?:pay|cover)\s+(?:for\s+)?(?:the\s+|your\s+|any\s+)?${KIND}\s+(?:only\s+)?after\s+${SPAN}${OF_COVER}[.]?$`,
  String.raw`^you\s+must\s+(?:be|have\s+been)\s+covered\s+for\s+(?:at\s+least\s+)?${SPAN}\s+before\s+(?:we\s+(?:pay|cover)|you\s+can\s+claim)\s+(?:for\s+)?(?:the\s+|your\s+|any\s+)?${KIND}[.]?$`,
].map((s) => new RegExp(s, "iu"));
/** What a schedule lists under a benefit's everyday name. */
const LISTED: [RegExp, RegExp][] = [
  [/^(?:maternity|pregnancy|childbirth|pregnancy\s+and\s+childbirth|maternity\s+and\s+childbirth)$/i, /\b(?:maternity|pregnancy|child\s?birth|(?:normal|natural|vaginal|ca?esare?an|multiple)\s+(?:delivery|birth|section)|(?:ante|pre|post)-?natal)\b/i],
  [/^(?:dental|dentist)$/i, /^dental\b(?!.*\b(?:accident|injur|emergenc))/i], [/^optical$/i, /^(?:optical|glasses|spectacles|(?:contact\s+)?lenses)\b/i],
];
/** The benefits a start names: "Dental and maternity" is both. */
const kindsOf = (starts: string) => [starts, ...starts.split(/\s*(?:[,/&]|\band\b)\s*/iu)];
/** Whether a listed benefit is the one a start names: the same words, but for a general one ("Critical illness benefit"), or as LISTED has
 * it. "Illness" is not "Critical illness". */
const namesKind = (name: string, kind: string) => {
  const own = words(name), side = words(kind).filter((w) => !FILLER.has(w));
  return side.length > 0 && ((side.every((w) => own.includes(w)) && own.every((w) => side.includes(w) || FILLER.has(w) || /^(?:basic|main|lump)$/.test(w))) || LISTED.some(([k, rows]) => k.test(kind.trim()) && rows.test(name)));
};
/** What makes the named benefit one person's, one group's or a condition's: "For Anya Vance, maternity", "If you upgrade, maternity" (TE2). */
const NOT_KIND = /^(?:for|if|when|where|while|once|under|on|in|with|without|after|before|unless|until|only|new|no|not|any|some)\b/iu;
const startOf = (t: string) => (t.length > 160 ? null : STARTS.map((re) => re.exec(t)?.[1]).find((k) => k && !NOT_KIND.test(k)) ?? null);
/** The length a wait prints, so one wait said twice is one. */
const lengthOf = (t: string) => /\b\d{1,3}(?:st|nd|rd|th)?[\s-]+(?:consecutive\s+|continuous\s+|calendar\s+)?(?:day|week|month)|\b(?:two|three|four|six|twelve)[\s-]+(?:day|week|month)/iu.exec(t)?.[0].toLowerCase().replace(/[\s-]+/g, " ") ?? t.toLowerCase();
/** What may stand right above a wait for it to be the whole income benefit's: that benefit's own line, a plain field or amount, or an
 * ordinary sentence. A bare heading ("Accident", "If you are self-employed", "Example") makes it that heading's (Critic on #1617). */
const plainAbove = (t: string) => { const x = t.replace(/\b(?:critical|terminal)\s+illness\b/giu, " "); return !t || HEADING.test(t) || NOTES.test(t.replace(/:?$/, ":")) || (!CAUSE.test(x) && !EVENT.test(x) && ((INCOME.test(t) && !NO_INCOME.test(t)) || /\p{Sc}\s?\d/u.test(t) || /^[\p{L}\s]{3,40}:\s*\S/u.test(t) || /[.!]$/.test(t))); };
/** A heading over a whole schedule or over the wait itself. */
const HEADING = /^(?:(?:your\s+)?(?:policy\s+|benefits?\s+)?schedule|your\s+benefits|(?:waiting|deferred|deferment|elimination)\s+periods?|when\s+(?:we\s+pay|(?:your\s+)?(?:payments?|benefits?)\s+starts?)):?$/iu;
const EVENT = /\b(?:pregnan\w*|mental|surgery|hospital\w*|examples?|self-?\s?employed|if|spouse)\b/iu;
/** The line after a wait that changes it: "For accidents, 7 days.", "There is no wait for accidents.", "(illness only)". */
const changesWait = (t: string) => !/\p{Sc}\s?\d|\b(?:free[\s-]look|cooling[\s-]off|grace|notice)\b/iu.test(t) && /[\d.!()]|:/.test(t) && (CAUSE.test(t) || EVENT.test(t) || lengthOf(t) !== t.toLowerCase() || /\bwaiv\w*|\bwaits?\b|\b(?:previous|prior|served|counts?)\b/iu.test(t) || /\bday\s+(?:one|1)\b|\bno\s+(?:wait(?:ing)?|deferred|deferment)\b/iu.test(t));
/** The same after a benefit's own start: "Twins: 12 months", "Up to S$4,000 in the second year.". The next benefit's start, or another listed
 * benefit's line, is no part of it, and neither is a claim's paperwork. */
/** The newborn's own cover, no part of a delivery's start; "If you are having more than one baby, the wait is 12 months." is (Critic). */
const NEWBORN = /^(?:(?:an?|your|the|every|each)\s+)?(?:newborns?|bab(?:y|ies))\s+(?:care\b|(?:is|are)\s+(?:covered|insured))|^you\s+(?:can|may|must|should)\s+add\b/iu;
const changesStart = (t: string, listed: ReadonlySet<string>) => !startOf(t) && !(NEWBORN.test(t) && !/\b(?:not|only|no)\b/iu.test(t)) && !listed.has(words(t.split(":")[0]).join(" ")) && !/\b(?:receipts?|claims?\s+must|must\s+be\s+(?:sent|submitted|made)|premiums?)\b/iu.test(t)
  && (changesWait(t) || /\b(?:first|second|third|1st|2nd|3rd)\s+(?:policy\s+)?(?:year|month)\b/iu.test(t));
/** A sentence or a field above that says whose what follows is: "This section is for foreign workers.", "Class: foreign workers",
 * "Plan B: S$500 a day" (Critic). The household's own particulars are not that: "Plan: Gold", "Group policy no: 123", "These benefits apply to
 * all insured persons.", "for up to 24 months". */
const EVERYONE = String.raw`(?!(?:all|each|every|any|both|you|your|this|(?:the\s+)?(?:whole|insured|policy\w*|member|person)|up\s+to|at\s+least|a\s+(?:maximum|period)|\d+)\b)`;
const GROUP = String.raw`(?:workers?|employees?|staff|members?|residents?|foreigners?|entrants?|joiners?|dependants?|dependents?|spouses?|children|visitors?|students?)`;
const FOR_SOME = new RegExp([String.raw`\b(?:is|are)\s+(?:only\s+)?for\s+${EVERYONE}\p{L}`, String.raw`\bappl(?:y|ies)\s+(?:only\s+)?to\s*:?\s*${EVERYONE}\p{L}`,
  String.raw`^(?:class|category|group)\s*:\s*(?!all\b)[^\d]*\b${GROUP}\b`, String.raw`^plan\s+\S{1,12}\s*:.*\p{Sc}\s?\d`].join("|"), "iu");
/** What may stand right above it: nothing, a heading over the schedule, a field, an amount, a sentence, another start, or a line naming the
 * benefit itself or one the document lists. "Foreign workers", "Out of network" make it theirs alone (Critic). */
const plainOverStart = (t: string, starts: string, listed: ReadonlySet<string>) => !t || HEADING.test(t) || NOTES.test(t.replace(/:?$/, ":")) || /\p{Sc}\s?\d/u.test(t) || /^[\p{L}\s]{3,40}:\s*\S/u.test(t) || (/[.!]$/.test(t) && !/^(?:if|for|when)\b/iu.test(t)) || !!startOf(t)
  || listed.has(words(t).join(" ")) || kindsOf(starts).some((k) => namesKind(t.replace(/:$/, ""), k));
/** Finds the pages that may print such a sentence. */
export const TAKEN_OFF_SQL = String.raw`\m(taken\s+(off|out|from)|deducted\s+from|subtracted\s+from|part\s+of|paid\s+out\s+of|advance|reduces?|reduced\s+by|lowers?|lowered\s+by|comes?\s+(off|out)|deduct|subtract|take|accelerates?|return|refund|repay|pay\s+back|give\s+back|unable\s+to\s+work|off\s+work|disabled|to\s+work\s+for|deferred\s+period|deferment\s+period|before\s+payments?\s+start|day\s+of\s+disab\w*|elimination\s+period|waiting\s+period|of\s+(being\s+|continuous\s+)*(cover|covered|coverage|insurance|membership)|the\s+first|your\s+first|start\s+date|must\s+(be|have\s+been)\s+covered)\M`;
const FILLER = new Set("a an any each every all the your this that and or for of on in payment payout benefit amount claim sum insured assured cover coverage limit paid made we have pay money total full earlier previous same policy plan under by us one".split(" "));
/** Words of a benefit's name that the sentence may leave out. */
const SAME = new Set("critical illness disease stage basic main lump total permanent".split(" "));
const STAGE = new Set("early intermediate major advanced late".split(" "));
/** A word that says the sentence is about something other than these two amounts. */
const OTHER = /\b(?:not|never|no|unless|except|only|if|premiums?|excess|deductible|loans?|tax|fees?|charges?|spouse|child(?:ren)?|dependants?|instead|bonus(?:es)?)\b/iu;
const words = (t: string) => (t.normalize("NFKC").toLowerCase().match(/\p{L}+/gu) ?? []).map((w) => (w.length > 3 && /[^s]s$/.test(w) && !/(?:is|us)$/.test(w) ? w.slice(0, -1) : w));

/** What a sentence about the first years may go on with: "Death by accident is paid from day one." */
const DEATHS = /\b(?:deaths?|died?|dies|dying|accident(?:s|al(?:ly)?)?|suicide)\b|\bnot\s+affected\b|\bfrom\s+(?:the\s+(?:start|first\s+day)|day\s+(?:one|1))\b/iu;
/** A next sentence that changes this one: "This applies to Plan B only.", "However, the first claim is not taken off." */
const GOES_ON = /^(?:(?:this|that)(?!\s+(?:plan|policy|certificate|document|schedule|letter|page|product|table|contract)\b)|these|those|it|they|however|but|except|unless|only|otherwise|provided)\b|\bnot\s+(?:be\s+)?(?:taken|deducted|subtracted|reduced|lowered|apply|applied)\b|^(?:if|where|when|for|with|under|on|before|after)\b.*\b(?:this|that)\b/iu;
/** One plan, rider, option or person among several: "Plan B", "the Restore rider", "your spouse". "This policy" and "your plan" are the whole paper. */
const ONE_PLAN = /\b[Pp]lans?\s+(?:\p{Lu}|\d)/u, ONE_OF = /\b(?:riders?|options?|optional|spouse|husband|wife|partner|son|daughter|child(?:ren)?|dependants?)\b/iu;
const without = (t: string, own: readonly string[]) => own.reduce((x, o) => (o.trim() ? x.split(o.trim()).join(" ") : x), t);
const one = (t: string, own: readonly string[]) => { const rest = without(t, own); return ONE_PLAN.test(rest) || ONE_OF.test(rest); };
/** A heading over ordinary notes: "Notes:", "Important notes:", "How your benefits work together:". */
const NOTES = /^(?!.*\bfor\b)(?:(?:important|general|other|additional)\s+)?(?:notes?|remarks?|information|terms|conditions|benefits?)\b[^:]{0,40}:$|^how\b[^:]*:$/iu;
/** A line above that points at what follows, or is for some members or one plan by its own name: "The following applies to Gold members only.",
 * "Basic plan", "The rule below ended on 1 January 2025." */
const POINTS = /\b(?:the\s+following|below)\b|\bonly\s*[.:]?$|(?<!\b(?:your|this|the|our|a|each|every|same|whole))\s(?:plans?|members?)\b|^members?\b/iu;
/** A next sentence about both amounts, some members or an exception: "Gold members keep both amounts." */
const ALSO = /\b(?:both|each|exceptions?|reductions?|members?)\b/iu, NOT_ABOUT = /\b(?:premiums?|costs?)\b/iu;
/** A line right above that says when it holds: "Before 2024", "Previous terms". */
const WHEN = /^(?!.*[.!?]$)(?!.*\p{Sc}\s?\d).*(?:\b(?:before|after|until|from)\s.*\d|\b(?:only|previous|old|former)\b)/iu;
/** A cause of death: under "Suicide" the first years' sentence is about that cause alone (Critic on #1614). */
const CAUSE = /\b(?:suicid\w*|accident\w*|illness|disease|sickness|self[\s-]*(?:inflicted|injur\w*|harm)|injur(?:y|ies)|pre-?\s?existing|war|drugs?|alcohol)\b/iu;
export type TakenOff = { sentence: string; from: string[]; to: string[]; /** It is the wait before income is paid, and the line above it. */ wait?: string; /** A wait that is only counted, never quoted: its place on the page makes it a cause's, a plan's or a person's. */ other?: boolean; /** It is when this one benefit starts, named as the sentence names it. */ starts?: string };
/** The sentences of a document's pages that say one payment comes off another amount. */
export function takenOffSentences(pages: readonly { text: string }[], known: { product?: string | null; people?: readonly string[]; benefits?: readonly string[] } = {}): TakenOff[] {
  const listed = new Set((known.benefits ?? []).map((n) => words(n).join(" ")).filter(Boolean));
  const own = [known.product ?? ""], people = new Set((known.people ?? []).map((n) => words(n).join(" ")).filter(Boolean));
  const names = (t: string) => [...people].some((n) => ` ${words(t).join(" ")} `.includes(` ${n} `));
  return pages.flatMap((p) => letterSentences(p.text)).flatMap((sentence, i, all) => {
    const instead = sentence.length > 240 ? null : INSTEAD.map((re) => re.exec(sentence)).find(Boolean) ?? null, wait = sentence.length <= 160 && WAITS.some((re) => re.test(sentence)), starts = wait ? null : startOf(sentence);
    if (!instead && !wait && !starts && (sentence.length > 200 || /\d/.test(sentence) || OTHER.test(sentence.replace(/^(?:if|when|once)\s+we\b/i, "")))) return [];
    const m = SHAPES.map((re) => re.exec(sentence)).find(Boolean), r = m ? null : REVERSED.exec(sentence);
    if (!instead && !m && !r && !wait && !starts) return [];
    const said = (t: string) => words(t).filter((w) => !FILLER.has(w)), from = wait ? ["income"] : starts ? said(starts) : said(instead ? instead[1] : m ? m[1] : r![2]), to = instead || wait || starts ? [] : said(m ? m[2] : r![1]);
    if (!from.length || (!to.length && !instead && !wait && !starts)) return [];
    // Under a line that says whose, which or when, it is not said of the whole paper ("Plan B only:", "This section is for the Restore rider.").
    const above = all[i - 1] ?? "", silent = wait ? [{ sentence, from, to, wait: above, other: true }] : starts ? [{ sentence, from, to, starts, other: true }] : [];
    if (FOR_SOME.test(above) && (wait || starts)) return silent;
    if ((/:$/.test(above) && !NOTES.test(above) && !((wait || starts) && HEADING.test(above)) && !(starts && plainOverStart(above, starts, listed))) || WHEN.test(above) || (!/\p{Sc}\s?\d/u.test(above) && one(above, own)) || people.has(words(above).join(" ")) || POINTS.test(without(above, own)) || (instead && CAUSE.test(above) && !/\p{Sc}\s?\d/u.test(above))
      || (starts && !plainOverStart(above, starts, listed) && !(known.product && words(above).join(" ") === words(known.product).join(" ")))
      || (wait && !plainAbove(above) && !(known.product && words(above).join(" ") === words(known.product).join(" ")))
      || (names(above) && !/^[\p{L}\s]{4,30}:/u.test(above)) || (starts && (names(starts) || one(starts, own)))) return silent;
    // Quoted with the sentences that change it, or not at all (Critic on #1606).
    let end = i + 1;
    const changes = (t: string) => GOES_ON.test(t) || (wait && changesWait(t)) || (!!starts && changesStart(t, listed)) || (!!instead && /[.!]$/.test(t) && DEATHS.test(t)) || (/[.!]$/.test(t) && !NOT_ABOUT.test(t) && (one(t, own) || names(t) || ALSO.test(t) || /\bin\s+full\b|\bfull\s+(?:\p{L}+\s+){0,3}(?:amount|sum|benefit)\b/iu.test(t)));
    while (end < all.length && (changes(all[end]) || (end > i + 1 && /\bexceptions?\b/iu.test(all[end - 1])))) end++;
    const whole = all.slice(i, end).join(" ");
    return end - i > 3 || whole.length > 400 ? silent : [{ sentence: whole, from, to, ...(wait ? { wait: above } : starts ? { starts } : {}) }];
  });
}
/** The sentences that name this benefit, where the document's `names` hold both sides of each: "early stage" and "major stage".
 * A side that no benefit of the document is called by leaves the sentence unquoted, since what it changes is not listed. */
export function takenOffFor(name: string, names: readonly string[], sentences: readonly TakenOff[], row: { benefits?: readonly string[]; line?: string | null } = {}): string[] {
  // The name's other words may only say what kind of illness or sum it is: "Accidental death benefit" is not "the death benefit",
  // "Early critical illness" not "critical illness", "Hospital cash" not "the hospital limit" (TE2 on #1606).
  // Where the document lists the benefit only by stage, "critical illness" is each of its stages.
  const calls = (n: string, side: string[], stages: boolean) => { const own = words(n); return side.every((w) => own.includes(w)) && own.every((w) => side.includes(w) || FILLER.has(w) || SAME.has(w) || (stages && STAGE.has(w))); };
  const holds = (n: string, side: string[]) => calls(n, side, !names.some((x) => calls(x, side, false)));
  // Two different waits may be two plans' or two causes': neither is quoted, unless the other stands under another income benefit's own line.
  // A document with two income benefits has the wait only on the one its line above names.
  const called = (n: string) => words(n).join(" "), paysIncome = (n: string) => INCOME.test(n) && !NO_INCOME.test(n), income = [...new Set((row.benefits ?? names).filter(paysIncome).map(called))].sort((a, b) => b.length - a.length);
  // A wait kept back under another listed benefit's own line ("Total and permanent disability") is that benefit's (Critic on #1617).
  const listed = [...new Set((row.benefits ?? names).map(called))].sort((a, b) => b.length - a.length), on = (s: TakenOff, all: string[]) => all.find((n) => ` ${called(s.wait!)} `.includes(` ${n} `));
  const under = (s: TakenOff) => on(s, s.other ? listed : income), waiting = sentences.filter((s) => s.wait != null && [undefined, called(name)].includes(under(s)));
  const wait = new Set(waiting.map((s) => lengthOf(s.sentence))).size === 1 ? waiting.find((s) => !s.other && (income.length < 2 || under(s))) : undefined;
  // "Maternity" is each delivery a schedule lists; two different starts for one benefit may be two plans'.
  const begins = sentences.filter((s) => s.starts && kindsOf(s.starts).some((k) => namesKind(name, k))), start = new Set(begins.map((s) => lengthOf(s.sentence))).size === 1 ? begins.find((s) => !s.other) : undefined;
  return sentences.filter((s) => {
    if (s.starts) return s === start;
    if (s.wait != null) return s === wait && paysIncome(name) && !/\blump\s+sum\b/iu.test(row.line ?? "");
    if (!s.to.length) return holds(name, s.from);
    const from = names.filter((n) => holds(n, s.from)), to = names.filter((n) => holds(n, s.to) && !holds(n, s.from));
    return from.length > 0 && to.length > 0 && (from.includes(name) || to.includes(name));
  }).map((s) => s.sentence);
}
