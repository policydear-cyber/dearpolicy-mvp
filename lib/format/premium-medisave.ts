import { formatMoney } from "@/lib/format/currency";

/** Premiums: the part of a counted premium paid from MediSave, said under its row, so a household budgeting from the page
 * does not read the whole figure as cash (TE2 round 81 #1 follow-up). Only a split the server read from the document
 * (lib/policies/premium-summary.ts premiumSplit), in a stated currency, and only for a recurring premium. Pure. */
export function medisaveLine(item: { medisaveAnnual?: number | null; annual: number; currency: string; currencyStated?: boolean | null }): string | null {
  const m = item.medisaveAnnual;
  if (m == null || !(m > 0) || item.currencyStated === false) return null;
  // Names the yearly figure it is part of, so it reads the same wherever the row puts it (TE2 on #1206: "of this" came
  // before the figure it meant).
  // Both figures in one style: two whole amounts drop the cents together, so a sentence never reads "S$600.00 of the
  // S$1,104" (TE2 round 127 #1). A real cent amount is always kept.
  const whole = (v: number) => Math.round(v * 100) % 100 === 0;
  const shown = (v: number) => whole(m) && whole(item.annual) ? formatMoney(v, item.currency).replace(/\.00$/, "") : formatMoney(v, item.currency);
  return `MediSave pays ${shown(m)} of the ${shown(item.annual)} a year.`;
}

/** Beside a person's total: how much of it is paid from MediSave, so the total is not read as all cash (TE2 on #1206).
 * Only with one total, and only when every premium with a MediSave part is in that total's currency and stated; the
 * figure is the server's own sum of those parts. */
type PersonPremiums = { totals: readonly { currency: string; annual?: number }[]; medisaveAnnual?: number | null; complete?: boolean;
  items: readonly { medisaveAnnual?: number | null; currency: string; currencyStated?: boolean | null }[] };
export function personMedisaveLine(p: PersonPremiums): string | null {
  const m = p.medisaveAnnual;
  if (m == null || !(m > 0) || p.totals.length !== 1) return null;
  const currency = p.totals[0].currency;
  const split = p.items.filter((i) => (i.medisaveAnnual ?? 0) > 0);
  if (!split.length || split.some((i) => i.currency !== currency || i.currencyStated === false)) return null;
  // MediSave pays the whole total: said plainly, so the total is never read as a cash bill (TE2 round 108 #3). Only when
  // every premium is counted: a policy whose premium is missing, or in no stated currency, may be paid in cash (Critic #1286).
  if (allFromMedisave(p) && p.complete === true) return "All of it is paid from MediSave, so nothing is paid in cash.";
  return `Includes ${formatMoney(m, currency)} a year paid from MediSave.`;
}

/** Whether MediSave pays a person's whole total: one total, and the server's MediSave sum is that total to the cent. Its
 * figures are then labelled as paid from MediSave, never as a total to pay (TE2 round 108 #3: a Shield plan paid fully
 * from MediSave read "Total each month S$51.67"). */
export function allFromMedisave(p: PersonPremiums): boolean {
  const m = p.medisaveAnnual, t = p.totals.length === 1 ? p.totals[0].annual : undefined;
  return m != null && m > 0 && t != null && Math.abs(m - t) < 0.005;
}
