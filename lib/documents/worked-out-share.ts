/**
 * A cover line whose amount the reading worked out from a share the line prints ("Early stage major illness  20% of the
 * sum assured", stored with 24,000), not a figure the page prints. Such an amount can never be "checked word for word
 * against the page": it is not on the page. It stays unconfirmed and is never shown as a confirmed figure, but it does not
 * make the document "read in part", and the household is not told that amounts could not be checked, when the benefit
 * table works the same share out from the printed sum (fresh review, 12 Dec: a clean digital schedule with three
 * percentage rows was badged "Some amounts not used" while Coverage showed every amount).
 *
 * True only when the line prints a percentage, does not print the stored amount, and either prints no other number
 * ("20% of the sum assured") or the stored amount is one of its printed percentages of one of its other printed numbers
 * ("20% of the sum assured S$120,000" stored as 24,000). A line that prints another number the amount does not follow from
 * ("Co-insurance 10% up to S$25,500" stored as 25,000) may be a mis-read figure, so it is counted as before (Critic on
 * #686). So is a line that prints its amount or prints no percentage. Pure.
 */
export function isWorkedOutShare(c: { amount?: number | null; evidenceText?: string | null }): boolean {
  const text = String(c.evidenceText ?? "");
  if (c.amount == null) return false;
  const percents = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(?:%|per\s*cent\b)/gi)].map((m) => Number(m[1].replace(/,/g, "")));
  if (!percents.length) return false;
  const others = (text.replace(/\d[\d,]*(?:\.\d+)?\s*(?:%|per\s*cent\b)/gi, " ").match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, "")));
  if (others.some((n) => Math.abs(n - c.amount!) < 0.005)) return false;
  return others.length === 0 || percents.some((p) => others.some((n) => Math.abs((p / 100) * n - c.amount!) < 0.01));
}
