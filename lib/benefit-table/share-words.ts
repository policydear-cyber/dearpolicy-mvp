/** "You pay 5% of the bill, up to S$3,000 each policy year with a panel doctor", read as S$3,000 alone, showed "Up to S$3,000
 * a year": the share, and who it is for, were gone (TE2 round 176). Where the figure's own printed line gives a percentage
 * and then that figure as its cap, the row says the line as printed. Nothing is worked out. Pure; any insurer. */
import { anyMoneyFigures } from "@/lib/format/currency";

const CAP = /(?:up\s+to|to\s+a\s+maximum\s+of|(?:subject\s+to\s+)?(?:a\s+)?max(?:imum)?(?:\s+of)?|capped\s+at|limited\s+to|not\s+exceeding|but\s+not\s+more\s+than|no\s+more\s+than)\s*:?\s*$/iu;

export function shareBeforeCap(text: string | null | undefined, amount: number | null | undefined, said: readonly string[], next?: string | null): string | null {
  if (!text || amount == null) return null;
  const hits = anyMoneyFigures(text).filter((f) => f.value === amount);
  if (hits.length !== 1) return null;
  const at = hits[0].index, from = Math.max(...["\n", "\t", "|"].map((c) => text.lastIndexOf(c, at - 1))) + 1, ends = ["\n", "\t", "|"].map((c) => text.indexOf(c, at)).filter((i) => i >= 0);
  const cell = text.slice(from, ends.length ? Math.min(...ends) : undefined).replace(/\s+/g, " ").trim(), before = text.slice(from, at).replace(/\s+/g, " ");
  const shares = before.match(/\d{1,3}(?:\.\d+)?\s?%/g) ?? [];
  // One share, and this figure its cap: a second amount or share on the way would leave which is capped unknown.
  if (shares.length !== 1 || !CAP.test(before) || anyMoneyFigures(before).length) return null;
  const share = shares[0].replace(/\s/g, "");
  if (said.some((s) => s.replace(/\s/g, "").includes(share))) return null;
  // The line runs on below: it is quoted to its end or not cut short.
  const more = ends.length ? "" : (next ?? "").trim();
  const whole = /^[a-z(,;]/.test(more) ? `${cell} ${more.replace(/\s+/g, " ")}` : cell;
  return whole.length > 260 ? null : whole;
}
