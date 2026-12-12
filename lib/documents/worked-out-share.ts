/**
 * A cover line whose amount the reading worked out from a share the line prints ("Early stage major illness  20% of the
 * sum assured", stored with 24,000), not a figure the page prints. Such an amount can never be "checked word for word
 * against the page": it is not on the page. It stays unconfirmed and is never shown as a confirmed figure, but it does not
 * make the document "read in part", and the household is not told that amounts could not be checked, when the benefit
 * table works the same share out from the printed sum (fresh review, 12 Dec: a clean digital schedule with three
 * percentage rows was badged "Some amounts not used" while Coverage showed every amount).
 *
 * True only when the line prints a share OF A SUM ("20% of the sum assured", "50% of the accidental death sum", "200%
 * daripada jumlah perlindungan") and not of an amount claimed, payable, incurred, charged or lost or of a limit ("10% of
 * the amount claimed", "80% of the benefit limit": Test engineer on #686), names nothing a percentage is charged or returned on (GST, a refund, a loading,
 * co-insurance, an excess, a deductible, a discount, interest, a rebate, a premium, a bill), does not print the stored
 * amount, and either prints no other number or the stored amount is that printed percentage of one of its other printed
 * numbers ("20% of the sum assured S$120,000" stored as 24,000). Any other line with a percentage ("5% GST", "Co-insurance
 * 10% up to S$25,500", "Hospital cash S$100 per day (80% reimbursement)") may hold a mis-read figure, so it is counted as
 * before (Critic and Test engineer on #686). So is a line that prints its amount or prints no percentage. Pure.
 */
const PERCENT = String.raw`\d[\d,]*(?:\.\d+)?\s*(?:%|per\s*cent\b)`;
/** A percentage of a sum: "of" (Malay "daripada") and, within a few words, the sum, amount, benefit or cover it is a share
 * of, or a money figure straight after it ("50% of HK$300,000"). */
const SHARE_OF_SUM = new RegExp(String.raw`(\d[\d,]*(?:\.\d+)?)\s*(?:%|per\s*cent\b)\s*(?:of|daripada)\s+(?:(?!(?:premiums?|bill(?:ed)?|charges?|charged|expenses?|costs?|fees?|claim(?:s|ed)?|payable|incurred|paid|owed|due|loss(?:es)?|limits?)\b)[\p{L}'’]+\s+){0,4}?(?:sum|amount|benefit|cover(?:age)?|jumlah)\b(?!\s+(?:claimed|payable|incurred|charged|billed|paid|owed|due|limits?|of\s+(?:the\s+|any\s+)?(?:loss(?:es)?|claims?|bills?|charges?|expenses?|costs?|fees?|damages?))\b)|(\d[\d,]*(?:\.\d+)?)\s*(?:%|per\s*cent\b)\s*(?:of|daripada)\s+(?:[A-Z]{0,3}\$|RM|£|€|[A-Z]{3})\s?\d`, "giu");
const NOT_A_SHARE = /\b(?:gst|vat|sst|tax(?:es)?|refund(?:ed|s)?|loading|co-?insurance|co-?pay(?:ment)?|excess|deductible|discount|interest|rebate|premiums?|reimburse[sd]?|reimbursement|bill)\b/i;
/** The count of cover lines a household is told could not be checked: unverified lines that are not worked-out shares. */
export function unverifiedPrinted(rows: { amount?: number | string | null; evidenceText?: string | null; evidence_text?: string | null; evidenceVerified?: boolean | null; evidence_verified?: boolean | null }[]): number {
  return rows.filter((r) => !(r.evidenceVerified ?? r.evidence_verified) && !isWorkedOutShare({ amount: r.amount == null ? null : Number(r.amount), evidenceText: r.evidenceText ?? r.evidence_text })).length;
}
export function isWorkedOutShare(c: { amount?: number | null; evidenceText?: string | null }): boolean {
  const text = String(c.evidenceText ?? "");
  if (c.amount == null || !Number.isFinite(c.amount) || NOT_A_SHARE.test(text)) return false;
  const shares = [...text.matchAll(SHARE_OF_SUM)].map((m) => Number((m[1] ?? m[2]).replace(/,/g, "")));
  if (!shares.length) return false;
  const others = (text.replace(new RegExp(PERCENT, "gi"), " ").match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, "")));
  if (others.some((n) => Math.abs(n - c.amount!) < 0.005)) return false;
  return others.length === 0 || shares.some((p) => others.some((n) => Math.abs((p / 100) * n - c.amount!) < 0.01));
}
