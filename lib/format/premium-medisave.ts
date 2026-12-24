import { formatMoney } from "@/lib/format/currency";

const whole = (v: number) => Math.round(v * 100) % 100 === 0;
/** Formats figures that are read together in one style (TE2 round 127 #1, round 132 #3, TE2 on #1321). formatMoney keeps
 * cents below 1,000 and drops them on a whole amount of 1,000 or more, so figures side by side could read "S$600.00" beside
 * "S$1,104" or "S$120.83" beside "S$1,450". Here: every figure whole, none shows ".00"; any figure with cents, every
 * figure shows two decimals ("S$1,450.00"). A currency with no minor unit is left as formatMoney prints it. */
export function oneStyle(figures: number[], currency: string | null | undefined) {
  const strip = figures.every(whole);
  const minorUnit = /\.\d{2}(?!\d)/.test(formatMoney(1.5, currency));
  return (v: number) => {
    const text = formatMoney(v, currency);
    if (!minorUnit) return text;
    if (strip) return text.replace(/\.00(?=\D*$)/, "");
    return /\.\d{2}(?=\D*$)/.test(text) ? text : text.replace(/(\d)(?=\D*$)/, "$1.00");
  };
}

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
  const shown = oneStyle([m, item.annual], item.currency);
  // MediSave pays all of it: said plainly, as on the person's line, not "S$1,850 of the S$1,850" (TE2 round 129 #3).
  if (Math.abs(m - item.annual) < 0.005) return `All of the ${shown(item.annual)} a year is paid from MediSave.`;
  return `MediSave pays ${shown(m)} of the ${shown(item.annual)} a year.`;
}

/** Beside a person's total: how much of it is paid from MediSave, so the total is not read as all cash (TE2 on #1206).
 * Only with one total, and only when every premium with a MediSave part is in that total's currency and stated; the
 * figure is the server's own sum of those parts. */
type PersonPremiums = { totals: readonly { currency: string; annual?: number }[]; medisaveAnnual?: number | null; complete?: boolean;
  items: readonly { medisaveAnnual?: number | null; annual?: number; currency: string; currencyStated?: boolean | null }[] };
export function personMedisaveLine(p: PersonPremiums): string | null {
  const m = p.medisaveAnnual;
  if (m == null || !(m > 0) || p.totals.length !== 1) return null;
  const currency = p.totals[0].currency;
  const split = p.items.filter((i) => (i.medisaveAnnual ?? 0) > 0);
  if (!split.length || split.some((i) => i.currency !== currency || i.currencyStated === false)) return null;
  // MediSave pays the whole total: said plainly, so the total is never read as a cash bill (TE2 round 108 #3). Only when
  // every premium is counted: a policy whose premium is missing, or in no stated currency, may be paid in cash (Critic #1286).
  if (allFromMedisave(p) && p.complete === true) return "All of it is paid from MediSave, so nothing is paid in cash.";
  // The same style as the MediSave lines under the rows it sums, so one S$600 never reads "S$600.00" here and "S$600" there.
  return `Includes ${oneStyle([m, ...split.flatMap((i) => [i.medisaveAnnual ?? 0, i.annual ?? 0])], currency)(m)} a year paid from MediSave.`;
}

/** Whether MediSave pays a person's whole total: one total, and the server's MediSave sum is that total to the cent. Its
 * figures are then labelled as paid from MediSave, never as a total to pay (TE2 round 108 #3: a Shield plan paid fully
 * from MediSave read "Total each month S$51.67"). */
export function allFromMedisave(p: PersonPremiums): boolean {
  const m = p.medisaveAnnual, t = p.totals.length === 1 ? p.totals[0].annual : undefined;
  return m != null && m > 0 && t != null && Math.abs(m - t) < 0.005;
}
