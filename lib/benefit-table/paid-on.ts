/**
 * The day a schedule line prints for its own payout: "Cash payout: S$5,000 on 01/09/2030", "Maturity benefit on 1 Sep 2034:
 * S$45,000". Coverage listed the amounts with no day, so they read as payable now (TE2 round 169). The day is shown beside the
 * amount, as printed; nothing is worked out. Only a whole line with one amount and one day, never a value, a premium or a
 * figure "as at" a day. Pure.
 */
import { printedDay } from "@/lib/benefit-table/dates";
import { isoDateWords } from "@/lib/format/detail-date";

const DATE = String.raw`(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})`;
const MONEY = String.raw`(?:\p{Sc}|[A-Z]{1,3}\p{Sc}|[A-Z]{3}\s?|RM\s?|Rp\.?\s?)(\d[\d,]*(?:\.\d{1,2})?)`, WORDS = String.raw`([^\d:|]{3,60}?)`;
const AFTER = new RegExp(String.raw`^${WORDS}\s*[:|]?\s*${MONEY},?\s+(?:(?:payable|paid|due|to\s+be\s+paid)\s+)?on\s+(?:the\s+)?${DATE}\.?$`, "iu");
const BEFORE = new RegExp(String.raw`^${WORDS}\s+(?:(?:payable|paid|due)\s+)?on\s+(?:the\s+)?${DATE}\s*[:|]?\s*${MONEY}\.?$`, "iu");
const NOT_A_PAYOUT = /\b(?:premiums?|values?|loans?|as\s+(?:at|of)|surrender|charges?|fees?|start\w*|balance|excess|deductible)\b/iu;

export function paidOnWords(row: { figure: { kind: string; amount?: number }; conditions?: readonly string[]; source?: { excerpt?: string } | null }): string | null {
  const line = (row.source?.excerpt ?? "").replace(/\s+/g, " ").trim();
  if (row.figure.kind !== "printed" || !line) return null;
  const a = AFTER.exec(line), b = a ? null : BEFORE.exec(line), label = (a ?? b)?.[1] ?? "", sum = a?.[2] ?? b?.[3], date = a?.[3] ?? b?.[2];
  if (!sum || !date || NOT_A_PAYOUT.test(label) || Math.abs(Number(sum.replace(/,/g, "")) - (row.figure.amount ?? NaN)) > 0.004) return null;
  const day = printedDay(date.replace(/(\d)(?:st|nd|rd|th)\b/i, "$1").replace(/[.,]/g, (x) => (/[A-Za-z]/.test(date) ? "" : x)));
  // Its own condition already says the day.
  return day == null || row.conditions?.some((c) => c.includes(date)) ? null : `on ${isoDateWords(new Date(day * 86_400_000).toISOString().slice(0, 10))}`;
}
