/**
 * A payment record (a premium receipt or a renewal or annual statement, lib/documents/messy.ts PAYMENT_ROLES) for a premium
 * the policy's own schedule already prints is that premium paid, not a second one (TE2 round 38 #1: a family plan's
 * S$2,140 a year was counted from its schedule and again from its receipt, so Payments said S$4,280).
 *
 * A receipt is the same premium only when all of these hold, else it is counted as before:
 * - the schedule's record is from a document that is not itself payment evidence, and is in a total (the caller passes only
 *   those: a stated currency and a recurring frequency);
 * - both print a real policy number (six or more letters and digits, one a digit) and the numbers are the same once spaces,
 *   dashes and leading zeros are set aside: never the looser samePolicyNumber, as "LMN-88402-R" may be a rider's own
 *   number (Critic #974 M2);
 * - no earlier receipt with the same payment date (or period start) was already taken as this schedule's: a second payment
 *   on one day is another premium, such as a rider's that costs the same (Critic #974 M2);
 * - the amounts are equal;
 * - the receipt states no currency, or the same one;
 * - when both name an insurer, one name holds the other.
 * Who each is filed under does not matter: one premium is counted once, under the schedule's own person.
 * Pure.
 */
import { PAYMENT_ROLES } from "@/lib/documents/messy";
import { statedCurrencyCode } from "@/lib/format/currency";
import { normalizedIdentifier } from "@/lib/policies/document-name";

export type ReceiptRecord = { id: string; policy_number: string | null; insurer: string | null; amount: string | number; currency: string | null; source_role?: string | null;
  payment_date?: string | null; period_start?: string | null };

const realNumber = (n: string | null | undefined) => { const k = normalizedIdentifier(n); return k && k.length >= 6 && /\d/.test(k) ? k : null; };
const numberKey = (n: string) => n.toUpperCase().replace(/[^A-Z0-9]+/g, "").replace(/(^|[A-Z])0+(?=\d)/g, "$1");
const insurerKey = (name: string | null | undefined) => String(name ?? "").toLowerCase().replace(/\b(?:ltd|limited|plc|pte|bhd|berhad|inc|co|company|insurance|assurance|the)\b/g, "").replace(/[^a-z0-9]+/g, "");

export const isPaymentRecord = (row: { source_role?: string | null }) => PAYMENT_ROLES.has(row.source_role ?? "");

/** Each payment record in `rows` that is a premium one of `schedules` already prints, by the receipt's id, with that
 * schedule record. */
export function receiptsOfSchedulePremiums<S extends ReceiptRecord>(rows: ReceiptRecord[], schedules: S[]): Map<string, S> {
  const out = new Map<string, S>(), taken = new Set<string>();
  for (const row of rows) {
    if (!isPaymentRecord(row) || !realNumber(row.policy_number)) continue;
    const amount = Number(row.amount), currency = statedCurrencyCode(row.currency);
    const match = schedules.find((s) => {
      if (String(s.id) === String(row.id) || !s.source_role || isPaymentRecord(s) || !realNumber(s.policy_number)) return false;
      if (numberKey(s.policy_number!) !== numberKey(row.policy_number!)) return false;
      if (taken.has(String(s.id) + "|" + (row.payment_date ?? row.period_start ?? ""))) return false;
      if (!(Math.abs(Number(s.amount) - amount) < 0.005) || !(amount > 0)) return false;
      if (currency && currency !== statedCurrencyCode(s.currency)) return false;
      const a = insurerKey(row.insurer), b = insurerKey(s.insurer);
      return !a || !b || a.includes(b) || b.includes(a);
    });
    if (match) { out.set(String(row.id), match); taken.add(String(match.id) + "|" + (row.payment_date ?? row.period_start ?? "")); }
  }
  return out;
}
