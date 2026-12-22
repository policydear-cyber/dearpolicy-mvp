/** The page a document points to for its premium when that page is not on file (TE2 round 73 #2: a schedule's page 1 prints
 * "Premium and payment details: see page 3" and "Page 1 of 3", and only page 1 was uploaded). The household is then told
 * which page to bring, never only that no premium was found. Pure; no database or model. */

/** A premium line pointing to another page: "Premium …: see page 3", "premium details are on page 3", "premium (page 3)". */
const POINTS_TO = /\bpremium[^\n]{0,60}?(?:\bsee\s+page|\bon\s+page|\(\s*page)\s+(\d{1,3})\b(?!\s*(?:of\s+(?:the|your)\s+\w|in\s+the\b))/i;
/** The document's own count of its pages: "Page 1 of 3". */
const PAGE_OF = /\bpage\s+(\d{1,3})\s+of\s+(\d{1,3})\b/gi;

/** The page number the premium is printed on, when the stored pages point to it, it is not among them, and the document's
 * own "Page x of N" says it has that many pages. Null otherwise (one rule fails closed: no page count, no pointer, the page
 * is on file, or the pointer is into another document: "see page 3 of the Policy Wording"). A page is on file when a stored
 * page prints "Page N of M" for it; a stored page that prints no count stands for its upload position (Critic on #1166: a
 * file of pages 2 and 3 stores them as 1 and 2). `pages`: the document's stored pages. */
export function premiumOnMissingPage(pages: { page_number: number; text: string }[]): number | null {
  const counts = pages.map((p) => [...String(p.text ?? "").matchAll(PAGE_OF)].map((m) => [Number(m[1]), Number(m[2])] as const));
  const total = Math.max(0, ...counts.flat().map(([, of]) => of));
  const onFile = new Set(pages.flatMap((p, i) => counts[i].length ? counts[i].map(([n]) => n) : [p.page_number]));
  const pointed = [...new Set(pages.flatMap((p) => String(p.text ?? "").split("\n").map((line) => POINTS_TO.exec(line)).filter((m): m is RegExpExecArray => !!m).map((m) => Number(m[1]))))];
  if (pointed.length !== 1) return null;
  const page = pointed[0];
  return page >= 1 && page <= total && !onFile.has(page) && pages.length < total ? page : null;
}

/** "Home Plus: its premium is printed on page 3, which is not on file" (one), or each with its page (several). */
export function missingPageParts(named: { name: string; page: number }[]): string[] {
  return named.map((x) => `${x.name}: its premium is printed on page ${x.page}, which is not on file`);
}
