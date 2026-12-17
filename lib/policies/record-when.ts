import { sgDate } from "@/components/format-date";
import { shownFrequency } from "@/lib/policies/shown-frequency";

/** Payment records: the small line under a record's amount. How often it is paid, else when it was paid or its period
 * starts. A premium whose printed period starts after today (a renewal notice's or an endorsement's next premium) says
 * from when, so it never reads as today's premium beside the one in force (TE2 round 52 #2: "US$58.50 · Monthly" above
 * "US$45.00 · Monthly" with nothing saying which applies now). `today` is the Singapore day as "YYYY-MM-DD". */
export function recordWhen(r: { frequency: string | null; payment_date: string | null; period_start: string | null; starts_on?: string | null }, today: string): string {
  const printed = r.starts_on ?? r.period_start;
  const start = /^\d{4}-\d{2}-\d{2}/.test(printed ?? "") ? printed!.slice(0, 10) : null;
  const often = shownFrequency(r.frequency);
  if (start && start > today) return (often ? often + " from " : "From ") + sgDate(start);
  // A receipt's printed paid date is said as a date beside how often (TE2 round 54 #3: the receipt's 28 Mar 2026 was not shown).
  const paidOn = /^\d{4}-\d{2}-\d{2}/.test(r.payment_date ?? "") ? sgDate(r.payment_date!.slice(0, 10)) : null;
  if (paidOn) return often ? `${often} · paid ${paidOn}` : `Paid ${paidOn}`;
  return often ?? r.payment_date ?? r.period_start ?? "payment record";
}

/** Today's Singapore day as "YYYY-MM-DD". */
export function singaporeToday(now = Date.now()): string {
  return new Date(now + 8 * 3600_000).toISOString().slice(0, 10);
}
