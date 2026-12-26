/** Income cover pays nothing for the first weeks off work, and Home said only "Covered" for a plan that prints "Payments start
 * after you have been unable to work for 60 days." (TE2 round 202 #3). The tile repeats the document's own words. It never
 * works out a day, and says nothing where two different waits are printed or the words are not a whole line of a known shape. */

/** PostgreSQL pattern (~*) on policy_pages.text. */
export const INCOME_STARTS_SQL = String.raw`\m(deferred|deferment|elimination)[[:space:]]+period|waiting[[:space:]]+period[[:space:]]+before|\m(work|working|disabled|disability)\M`;

const TIME = String.raw`(?:\d{1,3}|two|three|six|twelve)\s*(?:-\s*)?(?:(?:consecutive|continuous|calendar|working)\s+)?(?:days?|weeks?|months?)(?:\s+in\s+a\s+row)?`;
const PAYS = String.raw`(?:(?:the|your|this|any|these|all)\s+)?(?:(?:monthly|weekly|income|disability|salary|regular)\s+){0,3}(?:payments?|payouts?|benefits?|income|cover)\s+(?:(?:will\s+)?(?:only\s+)?(?:starts?|begins?)(?:\s+to\s+be\s+paid)?|(?:is|are|will\s+be)\s+(?:only\s+)?(?:paid|payable))|we\s+(?:will\s+)?(?:only\s+)?(?:start|begin)\s+(?:paying|to\s+pay)(?:\s+(?:you|(?:the|your)\s+(?:monthly\s+|income\s+)*(?:benefit|income|payments?)))?|we\s+(?:will\s+)?(?:only\s+)?pay(?:\s+(?:you|(?:the|your)\s+(?:monthly\s+|income\s+)*(?:benefit|income)))?`;
const WHO = String.raw`(?:you|the\s+(?:life\s+)?(?:insured|assured)(?:\s+person)?|the\s+member)`;
const OFF = String.raw`(?:unable\s+to\s+work|off\s+work|not\s+(?:able\s+to\s+)?work(?:ed|ing)?|disabled|away\s+from\s+work)`;
const SENTENCE = new RegExp(String.raw`^(?:${PAYS})\s+(?:only\s+)?(?:after|once|when|from\s+when)\s+${WHO}\s+(?:have|has|are|is)\s+(?:been\s+)?(?:(?:totally|completely|continuously)\s+)?${OFF}\s+(?:for\s+)?(?:(?:more\s+than|at\s+least|over)\s+)?${TIME}\b[^.!?]{0,120}[.!]?$`, "i");
/** "Payments start on the 61st day you cannot work." */
const FROM_DAY = new RegExp(String.raw`^(?:${PAYS})\s+(?:only\s+)?(?:on|from)\s+(?:the\s+)?\d{1,3}(?:st|nd|rd|th)\s+(?:day|week|month)\b[^.!?]{0,60}\b(?:work|disabled|disability)\b[^.!?]{0,60}[.!]?$`, "i");
/** "We do not pay for the first 60 days you are off work." */
const NOT_FIRST = new RegExp(String.raw`^(?:we\s+(?:do\s+not|don['’]t|will\s+not)\s+pay|(?:nothing|no\s+(?:benefit|income|payment))\s+is\s+(?:paid|payable))\s+(?:(?:you|anything|the\s+benefit|income)\s+)?(?:for|in|during)\s+(?:the\s+)?first\s+${TIME}\s+(?:that\s+)?(?:${WHO}\s+(?:are|is|cannot|can['’]t)\s+(?:${OFF}|work)|of\s+(?:your\s+)?(?:disability|absence\s+from\s+work|(?:being\s+)?off\s+work))[.!]?$`, "i");
const LABEL = new RegExp(String.raw`^(?:(?:deferred|deferment|elimination)\s+period|waiting\s+period\s+before\s+(?:the\s+|your\s+)?(?:monthly\s+|income\s+)*(?:payments?|benefits?)\s+(?:start|begin|is\s+paid|are\s+paid)s?)\s*(?:[:\-–]|of|is)?\s*${TIME}(?:\s+(?:of|from)\s+[a-z ]{3,50})?\.?$`, "i");
/** Another word of the same wait, in a shape that is not read. */
const OTHER = /\b(?:deferred|deferment|elimination)\s+period\b.*\d/i;
/** A second wait in other words: "For self-employed members, payments start after 90 days.", "Mental illness: 180 days", "from day 8".
 * How long payments last ("for up to 24 months") is none. */
const ANOTHER_WAIT = /\b(?:start\w*|begin\w*|pay(?:s|able|ments?)?|paid|waiting\s+period|absence|illness|injur\w*|accidents?|hospital\w*|self-employed)\b[^.!?]{0,80}?(?<!\bup\s+to\s)(?<!\bmaximum\s(?:of\s)?)(?<!\b(?:for|every|each|last|than)\s)\b\d{1,3}(?:st|nd|rd|th)?\s*(?:consecutive\s+)?(?:days?|weeks?|months?)\b|\b(?:from|on|after)\s+day\s+\d/i;
/** The heading over the words is another benefit's, another person's or an example's: the wait is not this cover's. */
const OTHER_HEAD = /\b(?:waiver|hospital\w*|mortgage|loan|spouse|partner|wife|husband|child(?:ren)?|dependants?|example|injur\w*|accident\w*|illness|permanent|riders?|optional|add-?\s?ons?|plan\s+[a-z\d]\b|option\s+[a-z\d]\b)/i;
const JOINS = /^(?:if|however|unless|except|but|this|these|it|in\s+that\s+case|for\s+(?:accidents?|hospital))\b/i;

export function incomeStarts(text: string, /** The document's one kind of cover is income: words that name no kind are then about it. */ single: boolean): string | null {
  const parts = text.replace(/(?<!\n)\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/).map((x) => x.replace(/^[\s•*\-–]+/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const said = new Map<string, string>();
  let quotedNext = -1;
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i], next = parts[i + 1] ?? "";
    const label = LABEL.test(line), sentence = !label && line.length <= 260 && (SENTENCE.test(line) || FROM_DAY.test(line) || NOT_FIRST.test(line));
    // What was quoted with the line before is no second wait.
    if (!label && !sentence) { if (i !== quotedNext && (OTHER.test(line) || ANOTHER_WAIT.test(line))) return null; continue; }
    const head = parts.slice(0, i).reverse().find((l) => !/[.!?]$/.test(l) && !/:\s*\S/.test(l)) ?? "";
    if (OTHER_HEAD.test(head)) return null;
    if (!single && (label || !/\b(?:work\w*|income|salary)\b/i.test(line))) continue;
    let quote = line.replace(/[.!]$/, "");
    // What changes it, said next, is quoted with it, or neither is.
    if (sentence && JOINS.test(next)) { if (next.length > 180 || !/[.!]$/.test(next)) return null; quote = `${quote}. ${next.replace(/[.!]$/, "")}`; quotedNext = i + 1; }
    said.set(quote.toLowerCase(), quote);
  }
  return said.size === 1 ? [...said.values()][0] : null;
}

export type IncomeDocument = { id: string; policy_number: string | null; income_text?: string | null };
/** The Disability Income tile's line: every paper behind it is of one policy, and those that print the wait print the same. */
export function incomeStartsNote(category: string, tileDocs: readonly IncomeDocument[], only: ReadonlySet<string>): string | null {
  if (category !== "Disability Income" || !tileDocs.length) return null;
  const key = (d: IncomeDocument) => (d.policy_number ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (tileDocs.length > 1 && (!key(tileDocs[0]) || tileDocs.some((d) => key(d) !== key(tileDocs[0])))) return null;
  const said = new Map(tileDocs.flatMap((d) => { const s = d.income_text ? incomeStarts(d.income_text, only.has(d.id)) : null; return s ? [[s.toLowerCase(), s] as const] : []; }));
  return said.size === 1 ? `Printed on this policy: ${[...said.values()][0]}` : null;
}
