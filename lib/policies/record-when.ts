import { isoDateWords } from "@/lib/format/detail-date";
import { shownFrequency } from "@/lib/policies/shown-frequency";

/** Payment records: the small line under a record's amount. How often it is paid, else when it was paid or its period
 * starts. A premium whose printed period starts after today (a renewal notice's or an endorsement's next premium) says
 * from when, so it never reads as today's premium beside the one in force (TE2 round 52 #2: "US$58.50 · Monthly" above
 * "US$45.00 · Monthly" with nothing saying which applies now). `today` is the Singapore day as "YYYY-MM-DD". */
/** A date in the words the premiums above it use ("28 August 2026"), so one page never says "28 Aug" and "28 August"
 * (TE2 round 143 #4). Only called with an ISO date. */
const dateWords = (iso: string) => isoDateWords(iso) ?? iso;

export function recordWhen(r: { frequency: string | null; payment_date: string | null; period_start: string | null; starts_on?: string | null }, today: string, withStart = false): string {
  const printed = r.starts_on ?? r.period_start;
  const start = /^\d{4}-\d{2}-\d{2}/.test(printed ?? "") ? printed!.slice(0, 10) : null;
  const often = shownFrequency(r.frequency);
  // The same "· from" as an earlier year's row below, so two rows of one policy never read "Annual from" and "Annual · from"
  // (TE2 round 133 #3).
  if (start && start > today) return (often ? often + " · from " : "From ") + dateWords(start);
  // A receipt's printed paid date is said as a date beside how often (TE2 round 54 #3: the receipt's 28 Mar 2026 was not shown).
  const paidOn = /^\d{4}-\d{2}-\d{2}/.test(r.payment_date ?? "") ? dateWords(r.payment_date!.slice(0, 10)) : null;
  if (paidOn) return often ? `${often} · paid ${paidOn}` : `Paid ${paidOn}`;
  // One of several records of the same policy (last year's schedule and this year's): its printed start tells them apart,
  // so an earlier year never reads as a current payment (TE2 round 113 #1).
  if (withStart && start) return (often ? often + " · from " : "From ") + dateWords(start);
  return often ?? r.payment_date ?? r.period_start ?? "payment record";
}

/** The ids of payment records that share their policy (by policy number, else product name) with another record printing
 * a different start: those rows say their start, the rest stay as they were. Pure. */
export function recordsNeedingStart(records: readonly { id: string; policy_number: string | null; product_name: string | null; period_start: string | null; starts_on?: string | null }[]): Set<string> {
  const keyOf = (r: (typeof records)[number]) => (r.policy_number ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase() || (r.product_name ? "name:" + r.product_name.trim().toLowerCase() : "");
  const startOf = (r: (typeof records)[number]) => { const s = r.starts_on ?? r.period_start; return /^\d{4}-\d{2}-\d{2}/.test(s ?? "") ? s!.slice(0, 10) : null; };
  const starts = new Map<string, Set<string>>();
  for (const r of records) { const k = keyOf(r), s = startOf(r); if (k && s) starts.set(k, (starts.get(k) ?? new Set()).add(s)); }
  return new Set(records.filter((r) => { const k = keyOf(r); return !!k && !!startOf(r) && (starts.get(k)?.size ?? 0) > 1; }).map((r) => r.id));
}

/** Today's Singapore day as "YYYY-MM-DD". */
export function singaporeToday(now = Date.now()): string {
  return new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
}
