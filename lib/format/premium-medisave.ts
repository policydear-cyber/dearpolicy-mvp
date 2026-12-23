import { formatMoney } from "@/lib/format/currency";

/** Premiums: the part of a counted premium paid from MediSave, said under its row, so a household budgeting from the page
 * does not read the whole figure as cash (TE2 round 81 #1 follow-up). Only a split the server read from the document
 * (lib/policies/premium-summary.ts premiumSplit), in a stated currency, and only for a recurring premium. Pure. */
export function medisaveLine(item: { medisaveAnnual?: number | null; currency: string; currencyStated?: boolean | null }): string | null {
  const m = item.medisaveAnnual;
  if (m == null || !(m > 0) || item.currencyStated === false) return null;
  return `${formatMoney(m, item.currency)} a year of this is paid from MediSave.`;
}
