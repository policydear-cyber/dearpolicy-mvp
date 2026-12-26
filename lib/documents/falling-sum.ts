/** Cover whose sum falls over the policy's life (a decreasing term plan, a mortgage-reducing plan): the sum its schedule
 * prints is a starting figure, not what is paid today. "Death benefit at the start: S$400,000 ... The death benefit falls
 * each year as shown below." stood as S$400,000 on Home and Coverage in policy year 10, when the schedule gives S$240,000
 * (TE2 round 157). Such a sum is never a cover amount, a total or a share; the cover stays, and its printed sum is shown
 * with the words that say it falls.
 *
 * Closed shapes only, because a match withholds an amount: the figure's own line says it is the start ("at the
 * start", "initial"), and a whole sentence on its page says the death benefit, sum insured or cover itself falls each year or month, over the
 * term, or with the loan. A sentence tied to a case, a claim, an age or a later date ("falls each year from age 65",
 * "is reduced by any claim paid", "reduces if you withdraw") is not one: until then the printed sum is the sum. Nor is a
 * name alone ("Decreasing Term Assurance"): its yearly schedule may print the sum it pays this year. */
const SUBJECT = String.raw`(?:(?:the|your|this|its)\s+)?(?:(?:amount\s+of\s+)?(?:life\s+)?cover(?:age)?(?:\s+amount)?|(?:basic\s+)?sum\s+(?:insured|assured)|(?<death>(?:amount\s+of\s+)?(?:the\s+)?death\s+(?:benefit|cover)(?:\s+amount)?)|benefit\s+amount)(?:\s+(?:under|of)\s+(?:this|the|your)\s+(?:policy|plan|basic\s+plan))?`;
const FALLS = String.raw`(?:(?:will|shall)\s+)?(?:gradually\s+)?(?:falls?|reduces?|decreases?|declines?|goes?\s+down|steps?\s+down|(?:is|be)\s+(?:reduced|decreasing|reducing))`;
const BY = String.raw`(?:\s+by\s+(?:an?\s+equal\s+amount|equal\s+amounts|(?:[A-Z]{0,3}\p{Sc}|[A-Z]{2,3}\s)?\s?\d[\d,.]*\s?%?)(?:\s+of\s+the\s+(?:original|initial|starting)\s+(?:sum\s+(?:insured|assured)|amount))?)?`;
const WHEN = String.raw`(?:(?:(?:on|at)\s+)?(?:each|every)\s+(?:policy\s+)?(?:year|month|anniversary)|per\s+(?:year|annum|month)|yearly|annually|monthly|over\s+(?:the|its|your)\s+(?:(?:policy|loan|mortgage|cover(?:age)?)\s+)?term|over\s+time|(?:in\s+line\s+)?with\s+(?:the|your)\s+(?:outstanding\s+)?(?:home\s+)?(?:loan|mortgage)(?:\s+balance)?)`;
const TAIL = String.raw`(?:\s+(?:${WHEN}|as\s+(?:shown|set\s+out|listed|stated)(?:\s+(?:below|above|overleaf|in\s+the\s+(?:table|schedule)(?:\s+(?:below|above|overleaf))?))?|(?:over|during|throughout|until\s+the\s+end\s+of)\s+(?:the|its|your)\s+(?:(?:policy|loan|cover(?:age)?)\s+)?term|as\s+you\s+(?:pay\s+off|repay|pay\s+down)\s+(?:the|your)\s+(?:home\s+)?(?:loan|mortgage)|(?:down\s+)?to\s+(?:zero|nil)(?:\s+(?:at|by)\s+the\s+end\s+of\s+(?:the|its|your)\s+(?:(?:policy|loan)\s+)?term)?))*`;
const SENTENCE = new RegExp(String.raw`(?<=^|[.;:]\s+|\n[ \t]*)${SUBJECT}\s+${FALLS}${BY}\s+${WHEN}${TAIL}(?=\s*(?:[.;]|$)|[ \t]*\n(?!\s*\())`.replace(/\\s\+/g, String.raw`\s+`), "giu");
/** The line before runs on into the sentence ("If you claim early,", "The rider's"): the match is then only part of one. */
const RUNS_ON = /(?:,|\b(?:if|when|where|unless|until|once|after|before|and|or|the|of|that|which|to|for|with|rider(?:['’]s)?|not))\s*$/iu;
/** The next line goes on with this one: in lower case, or with a word that limits it. */
const GOES_ON = /^[ \t]*\n\s*(?!If\b[^.,;\n]+,\s*(?:please\s+)?(?:call|phone|contact|tell|email|write\s+to|speak\s+to|let\s+us\s+know)\b[^.\n]*\.[ \t]*(?:\n|$))(?:\p{Ll}|(?:From|If|After|Until|Unless|When|Where|Only|Once|Subject|Starting|Beginning|Provided|Except|But)\b|(?:FROM|IF|AFTER|UNTIL|UNLESS|WHEN|ONLY|EXCEPT)\b)/u;
/** The figure's own line says it is the starting sum: "Death benefit at the start: S$400,000", "Initial sum assured". A
 * plain "Sum insured: S$240,000" may be this year's own, as a schedule issued each year prints it (Critic on #1469). */
const AT_START = /\b(?:at\s+(?:the\s+)?(?:start|outset|beginning|inception|commencement|policy\s+start)|(?:policy\s+)?year\s+(?:1|one)|(?:in|during|for)\s+(?:(?:the|your|its)\s+)?first\s+(?:policy\s+)?year|(?:initial|original|starting|opening|first[\s-]year)\s+(?:death\s+benefit|(?:basic\s+)?sum|cover(?:age)?|benefit|amount|loan\s+cover))\b/iu;
/** "At the start of policy year 10", "at the beginning of the 10th policy year", "of each year": that year's own sum, not the
 * policy's first one. Year 1 is the start, "year 1 to 10" a sum that stays level for ten years (Critic on #1541). */
const LATER_YEAR = /\b(?:years?\s*(?:no\.?\s*)?(?!0*1\b)\d+|year\s+(?:1|one)\s*(?:to|until|through|and|&|[-\u2013\u2014])\s*(?:year\s+)?(?:\d+|two|three|four|five|ten)\b|(?!0*1st\b)\d+(?:st|nd|rd|th)\s+(?:policy\s+)?(?:year|anniversary)|(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|each|every|any|that|next|last|final|relevant)\s+(?:policy\s+)?(?:year|anniversary))\b/iu;
/** The figure's own line says it falls: "Death benefit in year 1: S$400,000, falling each year with your loan" (TE2 round 181). The
 * fall comes straight after the sum, the line's only figure but "year 1", the step and the floor, and runs to the end of the
 * line: "S$400,000, premium S$40 falling each year" is the premium's (Critic on #1541). */
const FALLS_AS = String.raw`(?:${FALLS}|falling|reducing|decreasing|declining|going\s+down)${BY}(?:\s+(?:down\s+)?to\s+(?:zero|nil))?\s+${WHEN}`;
const FLOOR = String.raw`(?:,?\s+but\s+(?:never|not)\s+(?:to\s+)?below\s+(?:[A-Z]{0,3}\p{Sc}|[A-Z]{2,3}\s)?\s?\d[\d,.]*)`;
const LINE_FALLS = new RegExp(String.raw`^(?:\byear\s+1\b|\b1st\b|[^\d])*?\d[\d,.]*(?<=\d)(?:\s+(?:(?:in|during)\s+(?:the\s+)?(?:(?:policy\s+)?year\s+(?:1|one)|first\s+(?:policy\s+)?year)|at\s+the\s+start))?\s*[,;(\u2013\u2014-]?\s*(?:(?:and|then|which|it)\s+){0,2}${FALLS_AS}${TAIL}${FLOOR}?\s*\)?\s*\.?\s*$`, "iu");
/** The steps and the floor a line names: no second sum, and "each year" no later year's own figure. */
const FALLS_BY = new RegExp(String.raw`${FALLS_AS}${TAIL}${FLOOR}?`, "giu");
/** The line below runs on from the figure's own ("from age 65", "(from age 65)"), so what limits the fall is not in the line. */
function runsOnBelow(own: string, page: string): boolean {
  const at = new RegExp(own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"), "gu");
  const found = [...page.matchAll(at)];
  return !found.length || found.some((m) => { const after = page.slice(m.index + m[0].length); return GOES_ON.test(after) || /^[ \t]*\n\s*\(/u.test(after); });
}
/** Two different sums on one line ("Original S$400,000, reduced S$240,000"): which one was read can't be told, so none is
 * called the start. */
const twoSums = (line: string) => new Set([...line.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{4,}(?:\.\d+)?(?![/-])/gu)].map((m) => Number(m[0].replace(/,/g, ""))).filter((n) => !(n >= 1900 && n <= 2100))).size > 1;
export const saysStartingSum = (line: string | null | undefined) => { const l = (line ?? "").replace(FALLS_BY, " "); return AT_START.test(l) && !AS_OF_NOW.test(l) && !LATER_YEAR.test(l) && !twoSums(l); };
const AS_OF_NOW = /\b(?:current(?:ly)?|now|today|as\s+at|as\s+of|this\s+(?:policy\s+)?year|remaining|outstanding|present)\b/iu;
/** A cover of another kind ("Critical illness", "Personal accident"): a sentence about the death benefit is not about it. */
const NOT_DEATH = /\b(?:critical|illness|disease|cancer|accident\w*|disab\w*|tpd|hospital\w*|medical|income|waiver)\b/iu;

/** The sentence on the page that says the sum falls, as printed, or null. */
function fallingSentence(page: string): { words: string; death: boolean } | null {
  for (const m of page.matchAll(SENTENCE)) {
    const before = page.slice(0, m.index).replace(/\s+$/u, "").split("\n").at(-1) ?? "";
    // The sentence goes on in lower case on the next line. Tested apart: under the "i" flag \p{Ll} takes capitals too, so any
    // next line hid a sentence printed with no full stop (TE2 round 166 #1).
    if (RUNS_ON.test(before) || GOES_ON.test(page.slice(m.index + m[0].length))) continue;
    return { words: m[0].replace(/\s+/gu, " ").trim() + ".", death: !!m.groups?.death };
  }
  return null;
}

/** The page's sentence, beside a line that says its own figure is the starting sum, that says this cover's printed sum falls over time, or null. It is about the basic plan, never a
 * rider. */
export function fallingSum(cover: { names: (string | null | undefined)[]; line: string | null | undefined; rider?: boolean }, page: string | null | undefined): string | null {
  if (!saysStartingSum(cover.line)) return null;
  const own = (cover.line ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  const text = String(page ?? "").normalize("NFKC");
  const sentence = cover.rider ? null : LINE_FALLS.test(own) && !runsOnBelow(own, text) ? { words: own.replace(/\.?$/u, "."), death: /\bdeath\b/iu.test(own) } : fallingSentence(text);
  const names = cover.names.filter((n): n is string => !!n);
  return sentence && !(sentence.death && names.some((n) => NOT_DEATH.test(n)) && !names.some((n) => /\bdeath\b/iu.test(n))) ? sentence.words : null;
}
/** Beside a printed starting sum on Benefits, with the document's own words (TE2 round 181). */
export const fallingRowWords = (words: string) => `The document says “${words}” This is the sum at the start, not today's.`;
export const FALLING_SUM_NOTE = "The document says this cover falls over time, so its printed sum is not shown as today's amount.";
