/**
 * Whose words stand beside an amount. A schedule for two people prints "Hospital cash: S$200 per day, double in ICU" for one and
 * "Hospital cash: S$200 per day" for the other. The second quote is found inside the first line, so the second person's S$200 carried
 * the first one's "double in ICU" (Critic on #1612). A line that is the whole quote is the row's own; where only longer lines hold it
 * and they differ, nothing is quoted. Pure.
 */
const flat = (t: string) => t.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();

/** Nothing when one line, or lines that print the same, hold the quote: the row's own text stands. Where another benefit's line holds it
 * too ("Medical: S$200 a visit" above "Hospital cash: S$200 per day", quoted as "S$200"), that text may be the other's, so the line that
 * names this benefit is given. */
export function ownWords(page: string, quote: string, benefit: string): { ownWords?: { line: string | null; next: string | null } } {
  const said = flat(quote), name = flat(benefit), lines = page.split("\n");
  if (!said || quote.trim().includes("\n")) return {};
  let held = lines.map((line, i) => ({ line, words: flat(line), next: lines[i + 1] ?? null })).filter((l) => ` ${l.words} `.includes(` ${said} `));
  // A quote of the figure alone is on other benefits' lines too.
  const all = held.length;
  if (held.some((l) => ` ${l.words} `.includes(` ${name} `))) held = held.filter((l) => ` ${l.words} `.includes(` ${name} `));
  const others = held.length < all;
  if (!others && held.length < 2) return {};
  const exact = held.filter((l) => l.words === said), own = exact.length ? exact : held;
  const next = new Set(own.map((l) => flat(l.next ?? ""))).size === 1 ? own[0].next : null;
  if (new Set(held.map((l) => l.words)).size === 1) return others || next == null ? { ownWords: { line: own[0].line, next } } : {};
  return { ownWords: { line: exact.length ? exact[0].line : null, next: exact.length ? next : null } };
}
/** A line that goes on from the one above: it opens in lower case or a bracket, or with the words of a cap. */
export const carriesOn = (line: string | undefined) => /^\s*(?:\p{Ll}|\(|(?:Up to|UP TO|Max|MAX|Subject to|SUBJECT TO|Capped|CAPPED|Limit|LIMIT|Not more|NOT MORE|Cap|CAP)\b|(?:Max|MAX)(?:imum|IMUM)\b|(?:Limit|LIMIT)(?:ed|ED)\b)/u.test(line ?? "");
