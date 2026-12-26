/** Income cover pays nothing for the first weeks off work, and Home said only "Covered" for a plan that prints "Payments start
 * after you have been unable to work for 60 days." (TE2 round 202 #3). The tile repeats the document's own words. It never
 * works out a day, and says nothing where two different waits are printed or the words are not a whole line of a known shape. */

/** PostgreSQL pattern (~*) on policy_pages.text. */
export const INCOME_STARTS_SQL = String.raw`\m(deferred|deferment|elimination)[[:space:]]+period|\m(work|working|disabled|disability)\M`;

const TIME = String.raw`(?:\d{1,3}|two|three|six|twelve)\s*(?:-\s*)?(?:(?:consecutive|continuous|calendar|working)\s+)?(?:days?|weeks?|months?)(?:\s+in\s+a\s+row)?`;
const PAYS = String.raw`(?:(?:the|your|this|any|these|all)\s+)?(?:(?:monthly|weekly|income|disability|salary|regular)\s+){0,3}(?:payments?|payouts?|benefits?|income|cover)\s+(?:(?:will\s+)?(?:only\s+)?(?:starts?|begins?)(?:\s+to\s+be\s+paid)?|(?:is|are|will\s+be)\s+(?:only\s+)?(?:paid|payable))|we\s+(?:will\s+)?(?:only\s+)?(?:start|begin)\s+(?:paying|to\s+pay)(?:\s+(?:you|(?:the|your)\s+(?:monthly\s+|income\s+)*(?:benefit|income|payments?)))?|we\s+(?:will\s+)?(?:only\s+)?pay(?:\s+(?:you|(?:the|your)\s+(?:monthly\s+|income\s+)*(?:benefit|income)))?`;
const WHO = String.raw`(?:you|the\s+(?:life\s+)?(?:insured|assured)(?:\s+person)?|the\s+member)`;
const OFF = String.raw`(?:unable\s+to\s+work|off\s+work|not\s+(?:able\s+to\s+)?work(?:ed|ing)?|disabled|away\s+from\s+work)`;
const SENTENCE = new RegExp(String.raw`^(?:${PAYS})\s+(?:only\s+)?(?:after|once|when|from\s+when)\s+${WHO}\s+(?:have|has|are|is)\s+(?:been\s+)?(?:(?:totally|completely|continuously)\s+)?${OFF}\s+(?:for\s+)?(?:(?:more\s+than|at\s+least|over)\s+)?${TIME}\b[^.!?]{0,120}[.!]?$`, "i");
/** "Payments start on the 61st day you cannot work." */
const FROM_DAY = new RegExp(String.raw`^(?:${PAYS})\s+(?:only\s+)?(?:on|from)\s+(?:the\s+)?\d{1,3}(?:st|nd|rd|th)\s+(?:day|week|month)\b[^.!?]{0,60}\b(?:work|disabled|disability)\b[^.!?]{0,60}[.!]?$`, "i");
const LABEL = new RegExp(String.raw`^(?:deferred|deferment|elimination)\s+period\s*(?:[:\-–]|of|is)?\s*${TIME}(?:\s+(?:of|from)\s+[a-z ]{3,50})?\.?$`, "i");
/** Another word of the same wait, in a shape that is not read. */
const OTHER = /\b(?:deferred|deferment|elimination)\s+period\b.*\d/i;
const JOINS = /^(?:if|however|unless|except|but|this|these|it|in\s+that\s+case|for\s+(?:accidents?|hospital))\b/i;

export function incomeStarts(text: string, /** The document's one kind of cover is income: words that name no kind are then about it. */ single: boolean): string | null {
  const parts = text.replace(/(?<!\n)\n(?=[ \t]*[a-z(])/g, " ").split(/\n|(?<=[.!?])\s+(?=[A-Z])/).map((x) => x.replace(/^[\s•*\-–]+/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const said = new Map<string, string>();
  for (let i = 0; i < parts.length; i++) {
    const line = parts[i], next = parts[i + 1] ?? "";
    const label = LABEL.test(line), sentence = !label && line.length <= 260 && (SENTENCE.test(line) || FROM_DAY.test(line));
    if (!label && !sentence) { if (OTHER.test(line)) return null; continue; }
    if (!single && (label || !/\b(?:work\w*|income|salary)\b/i.test(line))) continue;
    let quote = line.replace(/[.!]$/, "");
    // What changes it, said next, is quoted with it, or neither is.
    if (sentence && JOINS.test(next)) { if (next.length > 180 || !/[.!]$/.test(next)) return null; quote = `${quote}. ${next.replace(/[.!]$/, "")}`; }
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
