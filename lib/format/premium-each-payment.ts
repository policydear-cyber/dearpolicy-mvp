/** How often a counted premium is paid, read from its own figures (annual = each payment x payments a year), for a premium
 * paid neither monthly nor yearly: "a fortnight", "a quarter". The card then shows the figure the document prints for each
 * payment, not only a monthly figure it never prints (TE2 round 65: "A$83.20/mo" for A$38.40 a fortnight). Null for a
 * monthly or yearly premium, or when the two figures do not divide into a known period. */
const EVERY: Record<number, string> = { 52: "a week", 26: "a fortnight", 6: "every two months", 4: "a quarter", 2: "every six months" };
export function eachPaymentPeriod(item: { total: number; annual: number }): string | null {
  if (!(item.total > 0) || !(item.annual > 0)) return null;
  const n = Math.round(item.annual / item.total);
  return EVERY[n] && Math.abs(item.annual - item.total * n) < 0.005 ? EVERY[n] : null;
}
