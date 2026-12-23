import { formatMoney } from "@/lib/format/currency";

/** Premiums: the part of a counted premium paid from MediSave, said under its row, so a household budgeting from the page
 * does not read the whole figure as cash (TE2 round 81 #1 follow-up). Only a split the server read from the document
 * (lib/policies/premium-summary.ts premiumSplit), in a stated currency, and only for a recurring premium. Pure. */
export function medisaveLine(item: { medisaveAnnual?: number | null; annual: number; currency: string; currencyStated?: boolean | null }): string | null {
  const m = item.medisaveAnnual;
  if (m == null || !(m > 0) || item.currencyStated === false) return null;
  // Names the yearly figure it is part of, so it reads the same wherever the row puts it (TE2 on #1206: "of this" came
  // before the figure it meant).
  return `MediSave pays ${formatMoney(m, item.currency)} of the ${formatMoney(item.annual, item.currency)} a year.`;
}

/** Beside a person's total: how much of it is paid from MediSave, so the total is not read as all cash (TE2 on #1206).
 * Only with one total, and only when every premium with a MediSave part is in that total's currency and stated; the
 * figure is the server's own sum of those parts. */
export function personMedisaveLine(p: { totals: readonly { currency: string }[]; medisaveAnnual?: number | null;
  items: readonly { medisaveAnnual?: number | null; currency: string; currencyStated?: boolean | null }[] }): string | null {
  const m = p.medisaveAnnual;
  if (m == null || !(m > 0) || p.totals.length !== 1) return null;
  const currency = p.totals[0].currency;
  const split = p.items.filter((i) => (i.medisaveAnnual ?? 0) > 0);
  if (!split.length || split.some((i) => i.currency !== currency || i.currencyStated === false)) return null;
  return `Includes ${formatMoney(m, currency)} a year paid from MediSave.`;
}
