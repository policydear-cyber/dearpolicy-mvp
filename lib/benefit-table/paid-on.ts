/**
 * The day a schedule line prints for its own payout: "Cash payout: S$5,000 on 01/09/2030", "Maturity benefit on 1 Sep 2034:
 * S$45,000". Coverage listed the amounts with no day, so they read as payable now (TE2 round 169). The day is shown beside the
 * amount, as printed; nothing is worked out. Only a whole line with one amount and one day, under a label that is itself a
 * dated payout: the day beside a death benefit, a sum or a cover is its end, its change or a snapshot, and never shown. Pure.
 */
import { printedDay } from "@/lib/benefit-table/dates";
import { isoDateWords } from "@/lib/format/detail-date";

const DATE = String.raw`(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)(\d[\d,]*(?:\.\d{1,2})?)`, 
  // The whole label: "Cash payout", "Maturity benefit", "Guaranteed survival benefit", "Second education payout".
  PAYOUT = String.raw`(?:your\s+|the\s+)?(?:(?:guaranteed|non-guaranteed|first|second|third|fourth|fifth|final|last|lump\s+sum|special|one-?time)\s+){0,2}(?:(?:cash|education|milestone|maturity|survival|anniversary|college|university|tuition|retirement|savings|endowment|study)\s+){1,2}(?:payouts?|payments?|benefit|coupon|proceeds|amount)`;
const AFTER = new RegExp(String.raw`^${PAYOUT}\s*[:|]?\s*${MONEY},?\s+(?:(?:payable|paid|due|to\s+be\s+paid)\s+)?on\s+(?:the\s+)?${DATE}\.?$`, "iu");
const BEFORE = new RegExp(String.raw`^${PAYOUT}\s+(?:(?:payable|paid|due)\s+)?on\s+(?:the\s+)?${DATE}\s*[:|]?\s*${MONEY}\.?$`, "iu");

export function paidOnWords(row: { figure: { kind: string; amount?: number }; conditions?: readonly string[]; source?: { excerpt?: string } | null }): string | null {
  const line = (row.source?.excerpt ?? "").replace(/\s+/g, " ").trim();
  if (row.figure.kind !== "printed" || !line) return null;
  const a = AFTER.exec(line), b = a ? null : BEFORE.exec(line), sum = a?.[1] ?? b?.[2], date = a?.[2] ?? b?.[1];
  if (!sum || !date || Math.abs(Number(sum.replace(/,/g, "")) - (row.figure.amount ?? NaN)) > 0.004) return null;
  const day = printedDay(date.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(/[.,]/g, (x) => (/[A-Za-z]/.test(date) ? "" : x)));
  // Its own condition already says the day.
  return day == null || row.conditions?.some((c) => c.includes(date)) ? null : `on ${isoDateWords(new Date(day * 86_400_000).toISOString().slice(0, 10))}`;
}
