/** "You pay 5% of the bill, up to S$3,000 each policy year with a panel doctor", read as S$3,000 alone, showed "Up to S$3,000
 * a year": the share, and who it is for, were gone (TE2 round 176). Where the figure's own printed line gives a percentage
 * and then that figure as its cap, the row says the line as printed. Nothing is worked out. Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";

const CAP = /(?:up\s+to|to\s+a\s+maximum\s+of|(?:subject\s+to\s+)?(?:a\s+)?max(?:imum)?(?:\s+of)?|capped\s+at|limited\s+to|not\s+exceeding|but\s+not\s+more\s+than|no\s+more\s+than)\s*:?\s*$/iu;

export function shareBeforeCap(text: string | null | undefined, amount: number | null | undefined, said: readonly string[], next?: string | null): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  if (hits.length !== 1) return null;
  // The figure's own printed line, its cells, and what is printed below it (in the quote, or on the page).
  const at = hits[0].index, top = text.lastIndexOf("\n", at) + 1, bottom = text.indexOf("\n", at), line = text.slice(top, bottom < 0 ? undefined : bottom);
  const from = Math.max(line.lastIndexOf("\t", at - top - 1), line.lastIndexOf("|", at - top - 1)) + 1, [own, ...cells] = line.slice(from).split(/[\t|]/).map((c) => c.replace(/\s+/g, " ").trim());
  const before = line.slice(from, at - top).replace(/\s+/g, " "), after = cells.filter(Boolean), below = (bottom < 0 ? next ?? "" : text.slice(bottom + 1)).trim();
  const shares = before.match(/\d{1,3}(?:\.\d+)?\s?%/g) ?? [];
  // One share, and this figure its cap: a second amount or share on the way would leave which is capped unknown.
  if (shares.length !== 1 || !CAP.test(before) || anyMoneyFigures(before).length) return null;
  const share = shares[0].replace(/\s/g, "");
  if (said.some((s) => s.replace(/\s/g, "").includes(share))) return null;
  // The cells after it may say who or what it is for ("Panel only"); one with a figure is another column's.
  if (after.some((c) => /\d/.test(c))) return null;
  const words = [[own, ...after].join(" · ")];
  // Lines that carry the sentence on; the next row starts with a capital or a figure.
  for (const l of below.split("\n")) { if (!/^\s*[a-z(,;]/.test(l)) break; words.push(l.trim()); }
  const whole = words.join(" ").replace(/\s+/g, " ");
  return whole.length > 260 ? null : whole;
}
