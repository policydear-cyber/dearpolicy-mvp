/**
 * Whose words stand beside an amount. A schedule for two people prints "Hospital cash: S$200 per day, double in ICU" for one and
 * "Hospital cash: S$200 per day" for the other. The second quote is found inside the first line, so the second person's S$200 carried
 * the first one's "double in ICU" (Critic on #1612). A line that is the whole quote is the row's own; where only longer lines hold it
 * and they differ, nothing is quoted. Pure.
 */
const flat = (t: string) => t.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}%.]+/gu, " ").replace(/\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();

/** Nothing when one line, or lines that print the same, hold the quote: the row's own text stands. */
export function ownWords(page: string, quote: string, benefit: string): { ownWords?: { line: string | null; next: string | null } } {
  const said = flat(quote), name = flat(benefit), lines = page.split("\n");
  if (!said || quote.trim().includes("\n")) return {};
  let held = lines.map((line, i) => ({ line, words: flat(line), next: lines[i + 1] ?? null })).filter((l) => ` ${l.words} `.includes(` ${said} `));
  // A quote of the figure alone is on other benefits' lines too.
  if (held.some((l) => ` ${l.words} `.includes(` ${name} `))) held = held.filter((l) => ` ${l.words} `.includes(` ${name} `));
  if (held.length < 2) return {};
  const exact = held.filter((l) => l.words === said), own = exact.length ? exact : held;
  const next = new Set(own.map((l) => flat(l.next ?? ""))).size === 1 ? own[0].next : null;
  if (new Set(held.map((l) => l.words)).size === 1) return next == null ? { ownWords: { line: own[0].line, next } } : {};
  return { ownWords: { line: exact.length ? exact[0].line : null, next: exact.length ? next : null } };
}
