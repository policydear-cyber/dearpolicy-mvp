/**
 * What a letter says between its greeting and its sign-off, sentence by sentence, without the courtesies. A line quoted from
 * a letter is quoted with all of it, or not at all: a list of words to look for always leaves out one that matters ("This
 * covers the critical illness rider only.", Critic on #1503 and #1504). Pure.
 */
const SIGN_OFF = /^(?:yours?\s+(?:sincerely|faithfully|truly)|(?:kind|best|warm)\s+regards|regards|sincerely|with\s+(?:kind\s+)?regards|for\s+and\s+on\s+behalf\s+of|this\s+is\s+a\s+computer[\s-]generated)\b/iu;
const THANKS = /^(?:thank\s+you(?:\s+for\s+(?:being\s+with\s+us|choosing\s+[^.\d]{2,40}|your\s+(?:continued\s+)?(?:support|trust)))?|(?:please\s+)?(?:call|contact|write\s+to|email)\s+us\b[^.]*\b(?:questions?|queries|help)|(?:if|should)\s+you\s+(?:have\s+any\s+(?:questions?|queries|concerns?)|need\s+(?:any\s+|more\s+|further\s+)?(?:help|assistance|information))\b[^.]*)[.!]?$/iu;
/** Rows that only say which letter it is. */
const REFERENCE = /^(?:(?:policy|plan|certificate|contract|reference|our\s+ref|your\s+ref|ref)(?:\s+(?:number|no|name|ref(?:erence)?))?\.?|date|insured(?:\s+person)?|life\s+(?:assured|insured)|policy\s*(?:holder|owner))\s*:[^.]*$/iu;
export const letterSentences = (text: string) => text.replace(/(?<!\n)\n(?=[ \t]*(?:\p{Ll}|\p{Sc}|[A-Z]{1,3}\p{Sc}\d|\d))/gu, " ").split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);

/** Every sentence of the letter itself, or null where it has no greeting to start from, or more than `most` sentences. */
export function letterBody(pages: { text: string }[], most = 5): string[] | null {
  const said = letterSentences(pages.map((p) => p.text).join("\n\n")), first = said.findIndex((s) => /^dear\b/iu.test(s));
  if (first < 0) return null;
  // Two greetings, one under the other ("Dear Rowan Tarrant,", "Dear Rowan Tarrant"): the second is no part of what is said.
  const from = /^dear(?:\s+(?:\p{Lu}[\p{L}\p{M}.'\u2019-]*|and|&|or|sirs?|madam|valued|customer|member|policy-?holder|bin|binte|van|de))+,?$/u.test((said[first + 1] ?? "").replace(/^dear\b/i, "dear")) ? first + 1 : first;
  const rest = said.slice(from + 1), end = rest.findIndex((s) => SIGN_OFF.test(s));
  const body = (end < 0 ? rest : rest.slice(0, end)).filter((s) => !THANKS.test(s) && !REFERENCE.test(s));
  return body.length > most || body.join(" ").length > 700 ? null : body;
}
