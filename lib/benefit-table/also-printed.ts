/** The benefits a document prints for a cover without saying whose they are, named on each person's card for that cover: a
 * joint schedule's "Hospital cash" was on nobody's card, with no word that anything was left out (TE2 rounds 175, 177 and
 * 178). Names and the page only, never an amount: whose it is stays unsaid. Pure. */
type Src = { documentId: string; page: number };
export type NotTold = { benefit: string; section: string | null; column: string | null; coverKey?: string; source: Src };

const words = (s: string | null | undefined) => (s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const NOT_A_BENEFIT = /\b(?:premiums?|price|fees?\s+payable|tax|gst|levy|discount|rebate)\b/i;
const MOST = 3;

/** `shown`: the benefits already on the person's card from that document. `lives`: every name the document prints. */
export function alsoPrinted(rows: readonly NotTold[], cover: { coverKey: string; source: Src }, shown: readonly { benefit: string; source: Src }[], lives: readonly string[]): string | null {
  const on = new Set(shown.filter((r) => r.source.documentId === cover.source.documentId).map((r) => words(r.benefit)));
  const names = new Set(lives.flatMap((n) => words(n).split(" ")).filter((w) => w.length > 1));
  const found = new Map<string, string>(), pages = new Set<number>();
  for (const r of rows) {
    if (r.source.documentId !== cover.source.documentId || r.coverKey !== cover.coverKey) continue;
    const name = r.benefit.replace(/\s+/g, " ").trim().replace(/[\s:;,.–-]+$/u, ""), key = words(name);
    // A row that names a person does say whose it is; one with a figure in its name could be read as an amount.
    if (!key || name.length > 60 || /\d|\p{Sc}/u.test(name) || on.has(key) || NOT_A_BENEFIT.test(name) || words(`${r.benefit} ${r.section ?? ""} ${r.column ?? ""}`).split(" ").some((w) => names.has(w))) continue;
    if (!found.has(key)) found.set(key, name);
    pages.add(r.source.page);
  }
  const all = [...found.values()];
  if (!all.length) return null;
  const listed = all.length > MOST + 1 ? [...all.slice(0, MOST), `${all.length - MOST} more`] : all;
  const list = listed.length === 1 ? listed[0] : `${listed.slice(0, -1).join(", ")} and ${listed.at(-1)}`;
  const at = [...pages].sort((a, b) => a - b);
  return `This document also prints ${list}, but doesn’t say whose ${all.length === 1 ? "it is" : "they are"}. See ${at.length === 1 ? `page ${at[0]}` : at.length === 2 ? `pages ${at[0]} and ${at[1]}` : `pages ${at[0]} to ${at.at(-1)}`} of the document.`;
}
