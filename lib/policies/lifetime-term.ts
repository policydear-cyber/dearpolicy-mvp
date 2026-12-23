/** A cover term a policy prints in words instead of an end date: "Cover: whole life", "Policy term: Whole of life",
 * "Coverage period: lifetime" (TE2 round 74 #3: a whole-life plan was told "End date not printed … a schedule or renewal
 * notice that prints the date would show it here", though no such date exists). Only a labelled term on its own line is
 * read; a product name or wording that merely mentions whole life is never one. Pure; imports nothing, so pages can use it. */
const LABEL = String.raw`(?:cover(?:age)?|policy|insurance)\s*(?:term|period|duration)|cover(?:age)?|term`;
const LIFE = String.raw`whole[\s-]+(?:of[\s-]+)?life|lifetime|for\s+life`;
const TERM_LINE = new RegExp(String.raw`^\s*(?:${LABEL})\s*[:\-–]\s*(?:${LIFE})\s*\.?\s*$`, "im");

/** "Whole life" when a page prints the policy's term as whole life (or lifetime), else null. */
export function printedLifetimeTerm(texts: string[]): "Whole life" | null {
  return texts.some((t) => TERM_LINE.test(String(t ?? ""))) ? "Whole life" : null;
}

/** A yearly renewal day printed without a year: "renews yearly on 1 August", "Renewal date: 1 August each year", "renewable
 * annually on the 1st of August" (TE2 round 84 #2: a critical illness schedule was told "End date not printed" and sent to
 * find a paper that prints the date). Said as printed ("Renews each year on 1 Aug"), never turned into a year's end date.
 * A day with a year after it is a date, read elsewhere; two different days on the policy's pages say nothing. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = String.raw`(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const DAY = String.raw`(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}\.?(?!\s*,?\s*\d{2,4})(?![a-z])`;
const EVERY_YEAR = String.raw`(?:yearly|annually|each\s+year|every\s+year|every\s+12\s+months)`;
const RENEWS = String.raw`(?:renew(?:s|ed|able)?|renewal(?:\s+date)?)`;
/** What renews must be the policy: a "Renewal date:" label, a sentence starting with the renew word, or one whose subject
 * is the policy, plan or cover. A limit, deductible, discount, wallet, dependant's cover or rider renewing yearly is not the
 * policy renewing (Critic #1213: "Your annual limit renews each year on 1 January" was shown as the policy's renewal). */
const NOT_THE_POLICY = /\b(?:limits?|sub-?limits?|deductibles?|excess(?:es)?|discounts?|ncd|bonus(?:es)?|balances?|allowances?|wallets?|benefits?|premiums?|rates?|dependa\w*|riders?|claims?|points?|credits?|entitlements?)\b/i;
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const YEARLY_BEFORE = new RegExp(String.raw`\b${RENEWS}\b[^.\n]{0,25}?\b${EVERY_YEAR}\b[^.\n\d]{0,12}?\bon\s+${DAY}`, "gi");
const YEARLY_AFTER = new RegExp(String.raw`\b${RENEWS}\b(?:\s+on|\s*[:\-–])\s*${DAY}[^.\n\d]{0,12}?\b${EVERY_YEAR}\b`, "gi");
export function printedYearlyRenewal(texts: string[]): string | null {
  const days = new Set<string>();
  for (const t of texts) for (const re of [YEARLY_BEFORE, YEARLY_AFTER]) for (const m of String(t ?? "").matchAll(re)) {
    const text = String(t ?? "");
    const start = Math.max(text.lastIndexOf(".", m.index!) , text.lastIndexOf("\n", m.index!)) + 1;
    const before = text.slice(start, m.index!).trim();
    const sentence = text.slice(start, m.index! + m[0].length);
    if (NOT_THE_POLICY.test(sentence)) continue;
    if (before && !/\b(?:policy|plan|cover|coverage|insurance|contract|certificate|this|it)\b/i.test(before)) continue;
    const d = Number(m[1]), mon = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mon >= 0 && d >= 1 && d <= DAYS_IN[mon]) days.add(`${d} ${m[2].slice(0, 1).toUpperCase()}${MONTHS[mon].slice(1)}`);
  }
  return days.size === 1 ? `Renews each year on ${[...days][0]}` : null;
}
