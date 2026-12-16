/** The note on a premium record that a rider filed as its own document wrote for its own printed premium
 * (lib/rag/ingest.ts currentPremiumBasis "rider"). Such a record is that rider's premium only: it is never taken for the
 * base plan's premium because it prints the base policy's number (TE2 #954). */
export const RIDER_OWN_PREMIUM_NOTE = "Rider premium printed on its own rider document";

export const isRiderOwnPremium = (notes: string | null | undefined) => (notes ?? "").startsWith(RIDER_OWN_PREMIUM_NOTE);

const words = (s: string | null | undefined) => (s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
const RIDER_WORD = /\b(?:riders?|supplement(?:ary)?|add-?on)\b/i;
/** Whether two product names may be one rider: both say they are a rider ("rider", "supplementary", "add-on"), and every
 * word of the shorter is in the longer ("Co-pay Rider" in "ShieldCare Co-pay Rider"). A base plan's name inside the
 * rider's ("ShieldCare" in "ShieldCare Co-pay Rider") is never the rider (Critic #954). Names with no words are never one. */
export function sameRiderName(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = words(a), y = words(b);
  if (!x.length || !y.length || !RIDER_WORD.test(a ?? "") || !RIDER_WORD.test(b ?? "")) return false;
  const [short, long] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  return short.every((w) => long.has(w));
}
