/** A person's totals in more than one currency list the household's own currency first, then the rest as counted (largest
 * yearly figure first): "S$38.40 / US$540.00", never the other way round because the US$ figure is larger (TE2 round 142
 * #2). Only the order changes; no figure is converted or added across currencies. */
export function homeCurrencyFirst<T extends { currency: string }>(totals: T[], home: string | null | undefined): T[] {
  if (!home || totals.length < 2) return totals;
  const own = totals.filter((t) => t.currency === home);
  return own.length ? [...own, ...totals.filter((t) => t.currency !== home)] : totals;
}
