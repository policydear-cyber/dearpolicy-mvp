/**
 * What a benefit's own printed line says beside its amount, when the reading brought back the amount without it. "Monthly
 * benefit: S$4,000 or 75% of salary, whichever is lower" showed as "S$4,000", and "Medical expenses overseas: S$500,000
 * (S$150,000 if aged 70 or over)" as "S$500,000". The reading is asked for a row's conditions, but nothing noticed when it
 * left one out. The words are shown under the amount as printed; no amount is changed or worked out, and Ask and the claim figures
 * go on reading the line themselves. Pure.
 *   Test: scripts/benefit-table/line-qualifier-test.ts
 */
import { anyMoneyFigures } from "@/lib/format/currency";
import { scaleOf } from "@/lib/format/printed-number";
import { printedDay, singaporeDay } from "./dates";

const NUMBER = String.raw`(?:\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|twelve)`;
/** Words that limit an amount, beside it on its own line. A closed list: "a year" or "per visit" is the figure's own unit. */
const LIMITS = new RegExp([
  String.raw`\bwhichever\b`, String.raw`\b(?:only\s+)?if\b(?!\s+you\s+(?:need|have|wish|want|would)\b)`, String.raw`\b(?:unless|until|provided|except|excluding|subject\s+to|less|minus|after|when|only|once)\b`,
  String.raw`\b(?:for|up\s+to|max(?:imum)?(?:\s+of)?|limited\s+to)\s+${NUMBER}\s+\p{L}+`, String.raw`\b(?:limited\s+to|max(?:imum)?(?:\s+of)?|up\s+to)\s+(?:\p{Sc}|[A-Z]{1,3}\p{Sc})`,
  String.raw`\b${NUMBER}\s+(?:visits?|times?|claims?|items?|days?)\s+(?:a|per|each|every)\b`, String.raw`\b(?:from|after)\s+the\s+\d{1,3}(?:st|nd|rd|th)\b`, String.raw`\bfrom\s+(?:day|age)\s+\d`,
  String.raw`\b(?:aged?|below|above|under|over)\s+\d{1,3}\b`, String.raw`\b\d+(?:\.\d+)?\s?%`, String.raw`\b(?:co-?insurance|co-?payment|deductible|excess)\b`, String.raw`\bfor\s+(?:each|every)\s+(?:full\s+)?\d`,
  String.raw`\bnot\s+(?:payable|covered|applicable|available)\b`, String.raw`\bwaiting\s+period\b`,
  // What the household pays of it, and an amount that is halved: "S$1,000 a year, you pay S$50 each claim", "S$100 per day, half in a day ward".
  String.raw`\byou\s+(?:(?:must|will|only|have\s+to)\s+)?pay\s+(?:only\s+)?(?:the\s+first\s+)?(?=\p{Sc}|[A-Z]{1,3}\s?\p{Sc}?\s?\d|\d)`, String.raw`\bhalf\b(?=\s+(?:in|for|if|when|after|from|of\s+(?:this|that|it))\b|\s*(?:$|[),.;]))`,
  String.raw`\b(?:twice|while)\b`, String.raw`\bevery\s+\d+\s+(?:months?|years?)\b`, String.raw`\bat\s+(?:replacement|market)\s+(?:cost|value)\b`,
].join("|"), "giu");
/** How the amount is paid out, falls, repeats or is shared with another benefit (wording probe, 26 Dec). Read only where the
 * words are about the amount itself (aboutAmount), and never to join the line below. */
const HOW_PAID = new RegExp([
  String.raw`\b(?:decreas|reduc|fall)(?:es|s|ing)\b(?=\s*(?:$|[),.;]|(?:each|every|yearly|annually|monthly|over|by|to|with|in)\b))`, String.raw`\b(?:in|over)\s+${NUMBER}\s+(?:equal\s+)?(?:(?:yearly|annual|monthly|quarterly|half-yearly)\s+)?(?:instal?lments?|payments?|payouts?|months?|years?)\b`,
  String.raw`\b(?:shared\s+(?:with|by|among)|combined\s+(?:with|limit)|included\s+in\s+(?:the\s+|your\s+)?(?:death|basic|main|life|overall|above|sum)|accelerat(?:ed|es|ing))\b`, String.raw`\b(?:every\s+(?:other|second|alternate)|once\s+every|biennial)\b`,
  // Paid in place of another benefit, out of it, or on top of it: two amounts of one sum read as two (TE2 round 205).
  String.raw`\b(?:not\s+)?(?:instead\s+of|in\s+(?:place|lieu|advance)\s+of|in\s+addition\s+to|on\s+top\s+of|as\s+(?:an?\s+)?(?:advance|early|part)(?:\s+payment)?\s+(?:of|on)|(?:taken|deducted)\s+(?:from|off)|(?:out|part)\s+of\s+(?:\p{L}+\s+){0,4}(?:benefit|amount|sum|limit|cover))\b`,
  String.raw`(?<!\p{L})[x\u00d7]\s*${NUMBER}\s+\p{L}+`, String.raw`[,(;]\s*${NUMBER}\s+(?:sessions?|visits?|trips?|nights?|days?|weeks?|months?|years?|times?|claims?|occasions?)\b`,
  // A cover to be chosen, a day the amount starts from, a time it is held to, a number of visits, or a share of another limit.
  String.raw`\boptional\b(?=\s*(?:(?:cover|benefit|rider|extra)\b)?\s*(?:$|[).,;:\u2013\u2014-]))`, String.raw`\b(?:(?:with\s+effect|effective)\s+)?from\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+\p{L}{3,9}\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})(?!\s*(?:to|-|\u2013)\s*\d)`, String.raw`\bwithin\s+(?:the\s+)?(?:first\s+)?${NUMBER}\s+(?:hours?|days?|weeks?|months?|years?)\b`, String.raw`\b(?:in|during|for)\s+the\s+(?:first|last)\b`,
  String.raw`\b${NUMBER}\s+(?:sessions?|visits?|trips?|nights?|days?|times?|claims?)\s+(?:at|of|[x\u00d7])(?=\s)`, String.raw`(?<!\p{L})[x\u00d7]\s*\p{Lu}\p{L}+`, String.raw`\bdepend(?:s|ing)\s+on\b`, String.raw`\bper\s+calendar\s+\p{L}+`, String.raw`\bper\s+(?:insured\s+)?(?:person|visit|claim|accident|illness|disability|trip|item)\s+per\s+\p{L}+`,
  String.raw`\bnot\s+guaranteed\b`, String.raw`\b(?:double|triple)d?\b`, String.raw`\bfirst[\s-]loss\b`, String.raw`\blifetime\s+(?:limit|max(?:imum)?)\b`, String.raw`\bin\s+(?:the\s+)?aggregate\b`,
  String.raw`\b(?:higher|greater|lower|lesser)\s+of\b`, String.raw`\bplus\s+(?:any|the|your|accrued|account|bonus(?:es)?)\b`, String.raw`\bper\s+(?:full\s+)?\d+\s+hours?\b`,
].join("|"), "giu");
/** Where it must be used, or what it must come with: "S$40 per visit elsewhere", "S$100 per visit at panel clinics", "with GP
 * referral" (Ask thread's probe, 26 Dec). Read where HOW_PAID is, and only about the amount. */
const WHERE_OR_WITH = new RegExp([
  String.raw`\belsewhere\b`, String.raw`\b(?:at|in|with|from|by)\s+(?:(?:an?|any|our|the|your)\s+)?(?:non-?\s?)?(?:panel|network|government|restructured|public|private|community|appointed|approved|participating)\s+(?!company|assets?|transport)\p{L}+`,
  String.raw`\b(?:outside|within)\s+(?:of\s+)?(?:Singapore|Malaysia|(?:the|your)\s+(?:panel|network|country|home\s+country))\b`, String.raw`\bin\s+(?:Singapore|Malaysia)\b(?!\s+dollars?\b)`, String.raw`(?<=\s)overseas\b`,
  String.raw`\b(?:with(?:out)?|on|upon|by)\s+(?:(?:an?|our|the|your|prior|written)\s+){0,2}(?:(?:GP|doctor|specialist|panel)(?:['\u2019]s)?\s+)?(?:referral|pre-?\s?approval|approval|pre-?\s?authori[sz]ation|prescription|referral\s+letter)\b`, String.raw`\breferred\s+by\b`,
  String.raw`\b(?:referral|referral\s+letter|letter|pre-?\s?approval|approval|pre-?\s?authori[sz]ation|prescription)\s+(?:is\s+)?(?:needed|required)\b`,
  // How often, from when, how many and at what value (wording probe, second round).
  String.raw`\b(?:every|per)\s+(?:${NUMBER}|\d{2,3})\s+(?:months?|years?)\b`, String.raw`(?<=\s)/\s*\d{1,3}\s*(?:hrs?|hours?|days?|months?)\b`, String.raw`\bdefer(?:red|ment|ral)\b(?:\s+period)?(?:\s+(?:of|for|by))?\s*:?\s*\d{1,3}\s+(?:days?|weeks?|months?)\b`,
  String.raw`\bfrom\s+(?:(?:the\s+)?(?:second|third|fourth|fifth|\d(?:nd|rd|th))\s+(?:policy\s+)?year|(?:policy\s+)?year\s+\d{1,2})\b`, String.raw`(?<!\p{L})[x\u00d7]\s*\d{1,3}\b(?!\s*(?:\p{L}|[,.]?\d))`, String.raw`\(\s*\d{1,3}\s+max(?:imum)?\s*\)`, String.raw`(?:,\s|[(;]\s*)\s*${NUMBER}\s+(?:per|a|each|every)\s+(?:policy\s+)?(?:year|month|visit|trip|claim|event)\b`,
  String.raw`\bfollowing\s+(?:an?\s+|the\s+|your\s+)?(?:hospital|surgery|accident|discharge|operation|admission)\b`, String.raw`\bas\s+an?\s+(?:in|out|day)-?patient\b`, String.raw`\bfor\s+(?:day\s+surgery|(?:in|out)patients?|sports?|emergenc(?:y|ies))\b`, String.raw`\b(?:pending|to\s+be\s+confirmed|not\s+yet\s+(?:in\s+force|active|started)|provisional(?:ly)?|proposed)\b`, String.raw`\b(?:cancell?ed|suspended|lapsed|terminated|withdrawn)\b`,
  String.raw`\bincreas(?:es|ing)\s+(?:by\s+)?\d`, String.raw`\b(?:till|to|until)\s+(?:age\s+)?\d{2}\b(?![,./]?\d|\s*%)`, String.raw`\bfirst\s+death\b`, String.raw`\b(?:by|due\s+to|from)\s+(?:an?\s+)?accident\b`, String.raw`\b(?:natural|accidental)\s+causes?\b`,
  String.raw`^(?:(?:a\s+)?minimum(?:\s+of)?|at\s+least|not\s+less\s+than|about|approximately|around|from)\s+(?=\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?\d)`, String.raw`\b(?:depreciat(?:ed|ion)|wear\s+and\s+tear)\b`,
].join("|"), "giu");
/** Two figures of one benefit, each with whom or what it is for: "S$5,000 (adult) / S$2,000 (child)". Shown alone, an adult could take the
 * child's as theirs. The whole statement must be this shape, and the two must be different people. */
const WHOM = String.raw`(?:adults?|child(?:ren)?|self|main\s+insured|insured|member|employee|spouse|husband|wife|parents?|dependants?|dependents?|seniors?|policyholder|normal(?:\s+delivery)?|c(?:a?e)?sarean(?:\s+(?:section|delivery))?|c-section|in-?patient|out-?patient|(?:non-?)?panel|first\s+child|twins?)`;
const SUM = String.raw`(?:(?:up\s+to|max(?:imum)?(?:\s+of)?)\s+)?(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3})\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|mil|k|m)\b)?(?:\s+(?:a|per|each|every)\s+(?:day|visit|trip|year|month|claim|week|night))?`;
const WHOM_AFTER = String.raw`\s*(?:\(\s*(?:(?:per|for|each)\s+(?:an?\s+|each\s+|the\s+|your\s+)?)?(?<w>${WHOM})\s*\)|(?:(?:per|for|each)\s+(?:an?\s+|each\s+|the\s+|your\s+)?)?(?<v>${WHOM}))`;
const WHOM_BEFORE = String.raw`(?<w>${WHOM})\s*[:\u2013-]?\s*`;
const part = (s: string, n: number) => s.replace("<w>", `<w${n}>`).replace("<v>", `<v${n}>`);
const SPLIT = String.raw`\s*(?:[/,;|&+]|and|[,;]\s*and)\s*`;
const BY_WHOM = [
  new RegExp(String.raw`^${SUM}${part(WHOM_AFTER, 1)}${SPLIT}${SUM}${part(WHOM_AFTER, 2)}\s*\.?$`, "iu"),
  new RegExp(String.raw`^${part(WHOM_BEFORE, 1)}${SUM}${SPLIT}${part(WHOM_BEFORE, 2)}${SUM}\s*\.?$`, "iu"),
];
const whom = (w: string) => w.toLowerCase().replace(/ren$/, "").replace(/s$/, "").replace(/[\s-]+/g, "");
export function byWhom(own: string): boolean {
  const g = BY_WHOM.map((re) => re.exec(own.trim())?.groups).find(Boolean);
  if (!g) return false;
  const one = whom(g.w1 ?? g.v1), two = whom(g.w2 ?? g.v2), figures = moneyIn(own);
  return one !== two && figures.length === 2 && figures[0].value !== figures[1].value;
}
/** The amount is the document's earlier one, and its line prints the new one: "was S$50,000, now S$100,000", "S$50,000 increased to S$100,000". */
const OLD_FIRST = [new RegExp(String.raw`^(?:was|previously|formerly)\s+${SUM}\s*[,;]?\s+(?:and\s+)?(?:is\s+)?now\s+${SUM}\s*\.?$`, "iu"), new RegExp(String.raw`^${SUM}\s*,?\s+(?:(?:has\s+been|was|is)\s+)?(?:now\s+)?(?:increased|raised|reduced|lowered|changed|revised)\s+to\s+${SUM}\s*\.?$`, "iu")];
const PLAIN = new Set("payable paid daily weekly monthly yearly annually per a an the and or on in is are session sessions occurrence basis each every day week month year visit trip event claim person tooth amount sum benefit also for up to".split(" "));
/** Only plain words stand between the figure before and these: "S$100,000 critical illness accelerated" and "premium payable in
 * 12 monthly instalments" are about something else (Critic on #1596). In a bracket of its own, only a premium or bonus is. */
function aboutAmount(own: string, at: number): boolean {
  const before = own.slice(0, at), from = Math.max(0, ...moneyIn(before).map((f) => f.index + f.length), (/^.*\bas\s+charged\b/i.exec(before)?.[0].length ?? 0), (/^.*\d\s?%/.exec(before)?.[0].length ?? 0)), gap = before.slice(from), open = gap.lastIndexOf("(");
  const inside = open > gap.lastIndexOf(")") ? gap.slice(open + 1) : "";
  return (gap.slice(0, inside || open > gap.lastIndexOf(")") ? open : undefined).toLowerCase().match(/\p{L}+/gu) ?? []).every((w) => PLAIN.has(w)) && !/\b(?:premiums?|bonus(?:es)?|dividends?|fees?|pay|claim(?!s?\b\s*(?:a|per)\b)|send|submit|tell)\b/i.test(inside);
}

const flat = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
/** `phrase` in `text` as whole words: "5% co-insurance" is not said by "25% co-insurance". */
const says = (text: string, phrase: string) => ` ${text} `.includes(` ${phrase} `);
const LONGEST = 240;
/** The money figures of a text, each without the comma or stop after it: "S$5,000, S$1,000 any one item" is two figures joined
 * by a comma, not two columns. */
export const moneyIn = (t: string) => anyMoneyFigures(t).map((f) => {
  const own = t.slice(f.index, f.index + f.length).replace(/[,.\s]+$/, ""), scale = /^\s?(million|mil|mn|m|bn|billion|k)(?![\p{L}\p{N}])/iu.exec(t.slice(f.index + own.length));
  // "S$1.5 million", "S$1.5 mil" ("mil" is a million beside S$ or RM only): the amount as the row holds it, or its condition is lost.
  const by = scale && (/^mil$/i.test(scale[1]) ? (/^(?:S\$|SGD|RM|MYR)/.test(own) ? 1e6 : null) : scaleOf(scale[1]));
  return scale && by ? { ...f, value: Math.round(f.value * by * 100) / 100, length: own.length + scale[0].length } : { ...f, length: own.length };
});

/** What the words stand beside: an amount, the share a row pays ("80%"), or "As charged". */
export type Beside = number | { percent: number } | "as_charged";
const AS_CHARGED = /\bas\s+charged\b/i;
const holds = (cell: string, what: Beside) => typeof what === "number" ? moneyIn(cell).some((f) => Math.abs(f.value - what) < 0.005)
  : what === "as_charged" ? AS_CHARGED.test(cell) : [...cell.matchAll(/(\d+(?:\.\d+)?)\s?%/g)].some((m) => Number(m[1]) === what.percent);
const JOINS = ["increases", "increasing", "rising", "reduces", "reducing", "falls", "falling", "decreases", "decreasing", "or", "and", "less", "minus", "plus", "with", "after", "up", "max", "maximum", "limited", "of", "subject", "otherwise", "then"];
/** Words that tie a second figure to the first one. A closed list: any other word before it names somebody or something else. */
const TIES = new Set([...JOINS, ..."a an the before to per each every in all for on by at if when only once after first next from any one full your aged age over under above below item items visit visits claim claims day days week weeks month months year years annum trip trips event person life family policy lifetime total overall aggregate co payment copayment insurance coinsurance deductible excess share bill cost costs salary rest balance remaining remainder whichever is lower higher greater less same hours hour night nights tooth pregnancy child children".split(" ")]);
const wordsOf = (t: string) => t.toLowerCase().match(/\p{L}+/gu) ?? [];
const UNIT = String.raw`(?:insured\s+|single\s+|policy\s+|calendar\s+)?(?:person|item|article|piece|visit|claim|day|night|week|month|year|annum|trip|event|accident|illness|disability|tooth|pregnancy|lifetime)`;
const SPAN = String.raw`(?:the\s+)?(?:first|last|next)?\s*(?:${NUMBER}\s+)?(?:days?|weeks?|months?|years?)`;
/** What may follow a second figure that only a comma or semicolon joins to a bare first one ("S$5,000, S$1,000 any one item"): its
 * unit, that it is a total, how often, or an age or time, and nothing else. "S$300,000 for Omar", "on critical illness" and "(Omar)"
 * say it is somebody's or something else's (Critic on #1585). */
const OWN_LIMIT = new RegExp(String.raw`^\s*(?:[,(]?\s*(?:(?:for\s+)?(?:per|each|every|an?|any\s+one|any)\s+${UNIT}|of\s+(?:each|every|any|the|your)\s+(?:hospital\s+|medical\s+)?(?:claims?|bills?|visits?|costs?|loss|charges|expenses)|(?:in\s+)?(?:total|all|aggregate)|overall|lifetime|limit|max(?:imum)?|(?:max(?:imum)?\s+(?:of\s+)?|up\s+to\s+|for\s+)?${NUMBER}\s+${UNIT}s?|(?:there)?after(?:wards)?|from\s+then\s+on`
  + String.raw`|(?:only\s+)?(?:(?:if|when|once|from|for|until|after|before)\s+)?(?:you\s+are\s+|the\s+)?(?:aged?|over|under|above|below)\s+(?:age\s+)?\d{1,3}(?:\s+(?:or|and)\s+(?:over|above|older|under|below|younger))?|(?:after|in|during|for|within)\s+${SPAN}|from\s+the\s+\d{1,3}(?:st|nd|rd|th)\s+${UNIT}|from\s+(?:day|year|month)\s+\d{1,3})\s*\)?)+[.,;]?\s*$`, "iu");
const SHARE_OR = /^\)?\s*of\s+(?:the\s+|your\s+)?(?:basic\s+)?(?:sum\s+(?:insured|assured)|cover(?:age)?\s+amount)\s*,?\s*or\s+(?:up\s+to\s+)?$/i;
const RANGE = /^\s*to\s*$/i;
const NOT_TIED = /\b(?:previously|formerly|was|were|plan|option|tier|class)\b/i;
/** Whether every other figure of the statement is tied to `what` by its own words: in brackets after it, or joined to it by words
 * of the closed list ("S$5,000 total, S$500 per item"). Another person's, benefit's or plan's figure is not ("Nora Aziz
 * S$500,000, Omar Aziz S$300,000", "S$100,000 Annual premium S$900"; Critic on #1576). */
function oneStatement(own: string): boolean {
  const figures = [...moneyIn(own).map((f) => [f.index, f.index + f.length]), ...[...own.matchAll(/\d+(?:\.\d+)?\s?%/g)].map((m) => [m.index, m.index + m[0].length])].sort((x, y) => x[0] - y[0]);
  const asCharged = /^.*?\bas\s+charged\b/i.exec(own)?.[0].length ?? 0;
  for (let i = 1; i < figures.length; i++) {
    const gap = own.slice(figures[i - 1][1], figures[i][0]), open = gap.lastIndexOf("(");
    if (NOT_TIED.test(gap)) return false;
    if (open > gap.lastIndexOf(")")) continue;
    // "15% of the Sum Insured or S$50,000, whichever is lesser": the share's own base, or the most it pays.
    if (/%\s*$/.test(own.slice(0, figures[i - 1][1])) && SHARE_OR.test(gap)) continue;
    // "From S$200 to S$3,000", "between S$1,000 and S$10,000", "S$1,000 to S$8,000 depending on the operation": one range.
    // "S$1,000 a year, you pay S$50 each claim": the household's share of this very amount.
    if (/^[^.:]*[,;]\s*(?:but\s+)?you\s+(?:(?:must|will|only|have\s+to)\s+)?pay\s+(?:only\s+)?(?:the\s+first\s+)?$/i.test(gap)) {
      // "S$100,000, you pay S$38.00 a month": a premium, no share of a claim.
      if (/^\s*(?:(?:a|per|each|every)\s+(?:month|quarter)|monthly|quarterly|for\s+(?:this|the)\s+(?:cover|rider|plan|policy))\b/i.test(own.slice(figures[i][1]))) return false;
      continue;
    }
    if (RANGE.test(gap) || (/^\s*(?:and|-|\u2013)\s*$/i.test(gap) && /\b(?:between|from)\s*$/i.test(own.slice(0, figures[i - 1][0])))) continue;
    const plain = gap.replace(/\([^()]*\)?|^[^()]*\)/g, " ");
    if (/[.:](?:\s|$)|[|\u2013\u2014]/.test(plain)) return false;
    const last = plain.split(/[,;]/).pop()!, first = wordsOf(plain)[0];
    if (!/[,;]/.test(plain) && !wordsOf(plain).some((w) => JOINS.includes(w))) return false;
    if (wordsOf(last).some((w) => !TIES.has(w)) || (first && !TIES.has(first))) return false;
    // Joined by nothing but the comma or semicolon: read only with a limit's own words after it, or before it ("; lifetime S$300,000").
    if (plain.includes(";") || (/^[,;]/.test(gap) && !wordsOf(plain).some((w) => JOINS.includes(w)))) {
      const after = own.slice(figures[i][1], figures[i + 1]?.[0]);
      if (!OWN_LIMIT.test(after) && !(/^\s*[.,;]?\s*$/.test(after) && wordsOf(last).length)) return false;
    }
  }
  // Read after the figure's own unit ("S$500 per visit Not covered").
  const tail = own.slice(figures.at(-1)?.[1] ?? asCharged).replace(/^\s*(?:(?:per|each|every|an?)\s+(?:insured\s+)?\p{Ll}+|\/\s*\p{Ll}+|(?:dai|week|month|year)ly)(?=[^\p{L}]|$)/u, "");
  // "S$500 Not covered" is two plans' answers run together, never a condition of the first (Critic on #1576).
  if (/^[^\p{L}]*not\s+(?:payable|covered|applicable|available)[^\p{L}\p{N}]*$/iu.test(tail)) return false;
  // What follows the last figure goes on from it: "S$100,000 Critical illness after 90 days" starts another benefit.
  const next = /^\s*[-\u2013\u2014/]?\s*(\p{Lu}\p{L}*)/u.exec(tail)?.[1], sentence = /[.;]\s+(\p{L}+)/u.exec(tail)?.[1];
  return !(next && !TIES.has(next.toLowerCase()) && !/^(?:Not|Payable|Paid|Instead|Waiting|Unless|Except|Excluding|Provided)$/i.test(next))
    && !(sentence && !TIES.has(sentence.toLowerCase()) && !/^(?:not|no|payable|paid|instead|waiting|unless|except|excluding|provided|this|it|you|we)$/i.test(sentence));
}
/** A line cut before its end: "S$4,000 or 75% of salary,". */
const unfinished = (t: string) => /(?:[,(\u2013\u2014-]|\b(?:or|and|of|if|to|the|a|an|per|for|with|after|less|by|in|on|from|until|unless|is|whichever))\s*$/i.test(t) || t.split("(").length > t.split(")").length;
const GOES_ON = /^\s*(?:\p{Ll}|\()/u;

/** The line's words beside `what`, or null when it prints no limit or the row already says each one. `said`: the row's
 * name, conditions and what its figure already shows. A table line is read by the one cell that prints it: another
 * column's figure is another plan's. `next`: the line below, joined when it carries this one on; a statement whose end can't be
 * found is not shown cut. */
export function lineQualifier(line: string | null | undefined, benefit: string, what: Beside, said: readonly string[], next?: string | null): string | null {
  const all = (line ?? "").split("\t"), at = all.findIndex((c) => holds(c, what));
  // A line that leads into a list is never shown, cut or with the list's first item alone (Critic on #1596).
  if (/(?::|\bfollows)\s*$/i.test(all.at(-1) ?? "") && !(at < all.length - 1 && /^\s*(?:notes?|remarks?)\s*:\s*$/i.test(all.at(-1)!))) return null;
  if (at < 0 || all.some((c, i) => i !== at && holds(c, what))) return null;
  let text = all[at].replace(/\s+/g, " ").trim();
  // The line below goes on from this one when it ends open, or when that line opens with a word that ties or limits an amount:
  // "crowns not covered" is the next row.
  const below = (next ?? "").replace(/ +/g, " ").trim(), goesOn = GOES_ON.test(below) && !below.includes("\t") && at === all.length - 1;
  if (goesOn && (unfinished(text) || (all.length === 1 && (below.startsWith("(") || TIES.has(wordsOf(below)[0] ?? "") || below.search(LIMITS) === 0)))) text += ` ${below}`;
  if (unfinished(text)) return null;
  const cell = text, name = benefit.replace(/\s+/g, " ").trim();
  const own = name && cell.toLowerCase().startsWith(name.toLowerCase()) ? cell.slice(name.length).replace(/^\s*[:\-\u2013\u2014|]\s*/, "").trim() : cell;
  if (typeof what === "number" && OLD_FIRST.some((re) => re.test(own)) && moneyIn(own)[0]?.value === what) return own;
  if (typeof what === "number" && own.length <= LONGEST && byWhom(own) && !said.some((t) => says(flat(t), flat(own)))) return own;
  if (!own || own.length > LONGEST || !oneStatement(own)) return null;
  const known = said.map(flat).join(" | "), amount = typeof what === "number" ? what : NaN;
  const left = [...own.matchAll(LIMITS), ...[...own.matchAll(HOW_PAID), ...own.matchAll(WHERE_OR_WITH)].filter((m) => aboutAmount(own, m.index))].filter((m) => {
    const rest = own.slice(m.index);
    // "Up to S$600" straight before the row's own amount is the figure itself, and so is the row's own share.
    if (/^(?:up\s+to|max(?:imum)?(?:\s+of)?|limited\s+to)\s/i.test(m[0]) && Math.abs((moneyIn(rest)[0]?.value ?? NaN) - amount) < 0.005) return false;
    if (typeof what === "object" && /%$/.test(m[0]) && holds((own.slice(0, m.index).match(/[\d.]*$/)?.[0] ?? "") + m[0], what)) return false;
    // A day already past is when the cover began, no limit on what it pays now.
    const from = /\bfrom\s+(\d.*)$/i.exec(m[0])?.[1], day = from && /\d{4}$/.test(from) ? printedDay(from.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1")) : null;
    if (day != null && day <= singaporeDay(new Date())) return false;
    const near = rest.slice(0, m[0].length + 14).replace(/[\p{L}\p{N}]+$/u, (w, i: number) => (/^[\p{L}\p{N}]/u.test(rest.slice(m[0].length + 14)) && i >= m[0].length ? "" : w));
    return !says(known, flat(near).split(" ").slice(0, 4).join(" "));
  });
  // A second amount with its own words: "S$10,000 (S$5,000 for pre-existing conditions)", "S$5,000 total, S$500 per item".
  const figures = moneyIn(own), words = figures.reduceRight((t, f) => t.slice(0, f.index) + " " + t.slice(f.index + f.length), own);
  const second = what !== "as_charged" && /\p{L}{3,}/u.test(words) && figures.some((f) => !(Math.abs(f.value - amount) < 0.005) && !said.some((t) => moneyIn(t).some((x) => x.value === f.value)));
  // "S$500 to S$5,000" has no other word: the range itself is what one of its ends leaves out.
  const range = typeof what === "number" && figures.length === 2 && RANGE.test(own.slice(figures[0].index + figures[0].length, figures[1].index));
  return left.length || second || range ? own : null;
}

type Sum = { sumInsured: number | null; cover: string; fallingWords?: string | null; agedWords?: string | null; paidPart?: unknown; source: { documentId: string; page: number; excerpt: string } };
/** The same for a cover's own sum: "Death benefit: S$200,000 (S$100,000 in the first year)" showed as "S$200,000". Only words
 * that carry straight on from the sum in small letters, a comma or a bracket: a schedule's next column ("S$200,000 Age 65
 * S$1,234.00") is its term or premium. Null where a row under the card prints that line, or the card says it already. */
export function sumQualifier(cover: Sum, rows: readonly { source: { documentId: string; page: number; excerpt: string } }[]): string | null {
  const line = cover.source.excerpt, sum = cover.sumInsured;
  if (sum == null || !line || cover.fallingWords || cover.agedWords || cover.paidPart) return null;
  if (rows.some((r) => r.source.documentId === cover.source.documentId && r.source.page === cover.source.page && flat(r.source.excerpt) === flat(line))) return null;
  const cell = line.split("\t").find((c) => holds(c, sum)) ?? "", at = moneyIn(cell).find((f) => Math.abs(f.value - sum) < 0.005);
  if (!at || !/^\s*(?:[(,;]\s*\S|(?:less|or|if|until|after|only|subject|unless|provided|per|for|reducing|falling|with|on|when|except|excluding|in|and|payable|paid|shared|included|accelerated|decreasing|not\s+guaranteed|plus)\b)/.test(cell.slice(at.index + at.length))) return null;
  return lineQualifier(line, /^([^:\d]{2,60}):/.exec(cell.trim())?.[1] ?? "", sum, [cover.cover]);
}
