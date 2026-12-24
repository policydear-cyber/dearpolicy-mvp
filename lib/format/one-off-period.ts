/** The period a premium paid once is for, said with it on Premiums (TE2 round 105 #2: a helper's "S$310.00 for 26 months"
 * read only "paid once"). Its own record's printed period when it has both ends; else, when it prints neither, its
 * document's cover period; never one end from each (the same rule as the premium summary's cover period). Dates as
 * printed and checked; nothing is worked out. Pure. */
import { isoDateWords } from "@/lib/format/detail-date";

type Row = { period_start?: string | null; period_end?: string | null; document_start?: string | null; document_end?: string | null; payment_date?: string | null };

export function oneOffPeriodWords(row: Row): string | null {
  const [from, to] = row.period_start && row.period_end ? [row.period_start, row.period_end]
    : !row.period_start && !row.period_end && row.document_start && row.document_end ? [row.document_start, row.document_end] : [null, null];
  const a = isoDateWords(from?.slice(0, 10)), b = isoDateWords(to?.slice(0, 10));
  if (a && b && from!.slice(0, 10) < to!.slice(0, 10)) return `for ${a} to ${b}`;
  // No period: the date it was paid, as its record prints it (TE2 round 129 #4: an annuity's "S$80,000 paid once" with no date).
  const paid = !row.period_start && !row.period_end ? isoDateWords(row.payment_date?.slice(0, 10)) : null;
  return paid ? `on ${paid}` : null;
}
