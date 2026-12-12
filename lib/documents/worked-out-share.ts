/**
 * A cover line whose amount the reading worked out from a share the line prints ("Early stage major illness  20% of the
 * sum assured", stored with 24,000), not a figure the page prints. Such an amount can never be "checked word for word
 * against the page": it is not on the page. It stays unconfirmed and is never shown as a confirmed figure, but it does not
 * make the document "read in part", and the household is not told that amounts could not be checked, when the benefit
 * table works the same share out from the printed sum (fresh review, 12 Dec: a clean digital schedule with three
 * percentage rows was badged "Some amounts not used" while Coverage showed every amount).
 *
 * True only when the line prints a percentage and does not print the stored amount. A line that prints the amount, or
 * prints no percentage, is counted as before. Pure.
 */
export function isWorkedOutShare(c: { amount?: number | null; evidenceText?: string | null }): boolean {
  const text = String(c.evidenceText ?? "");
  if (c.amount == null || !/\d\s*%|\d\s*per\s*cent\b/i.test(text)) return false;
  const printed = (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, "")));
  return !printed.some((n) => Math.abs(n - c.amount!) < 0.005);
}
