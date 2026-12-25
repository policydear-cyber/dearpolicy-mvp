import { formatMoney } from "@/lib/format/currency";
import { eachPaymentPeriod } from "@/lib/format/premium-each-payment";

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

/** One person's Premiums block in one money style (TE2 round 149 #2: "S$62/mo" and "S$744 / year" beside "S$123.33/mo" and
 * "S$1,480.00 / year", and "MediSave pays S$900 of the S$1,480 a year" under them). Every figure the block shows in one
 * currency is read together: the person's totals, each row's shown payment (its own period's figure when it has one, else
 * the monthly one) and yearly figure, a one-off premium, each MediSave part, and the premiums its note leaves out with their
 * figure (TE2 round 152 #2: "S$905.00 a year from 1 February 2027" under "S$780 / year"). Returns the formatter for a currency
 * (null: no stated currency, which keeps its own style). Formatting only: no figure is changed, added or dropped. */
type BlockPremiums = { totals: readonly { currency: string; monthly?: number; annual?: number }[]; medisaveAnnual?: number | null;
  items: readonly BlockItem[]; oneOff?: readonly { amount?: number | null; currency: string; currencyStated?: boolean | null }[];
  upcoming?: readonly NotedItem[]; shortPeriod?: readonly NotedItem[]; unclear?: readonly NotedItem[] };
type NotedItem = { amount: number; medisave?: number | null; total?: number | null; currency: string; currencyStated?: boolean | null };
type BlockItem = { monthly?: number; total?: number; annual?: number; medisaveAnnual?: number | null; currency: string; currencyStated?: boolean | null };
export type BlockMoney = (currency: string | null | undefined) => (v: number) => string;
export function blockMoney(p: BlockPremiums): BlockMoney {
  const figures = new Map<string, number[]>();
  const add = (currency: string | null, ...v: (number | null | undefined)[]) =>
    figures.set(currency ?? "", [...(figures.get(currency ?? "") ?? []), ...v.filter((x): x is number => typeof x === "number" && Number.isFinite(x))]);
  for (const t of p.totals) add(t.currency, t.monthly, t.annual);
  for (const i of p.items) {
    const each = i.total != null && i.annual != null && eachPaymentPeriod({ total: i.total, annual: i.annual }) ? i.total : i.monthly;
    add(i.currencyStated === false ? null : i.currency, each, i.annual, (i.medisaveAnnual ?? 0) > 0 ? i.medisaveAnnual : null);
  }
  for (const o of p.oneOff ?? []) add(o.currencyStated === false ? null : o.currency, o.amount);
  for (const n of [...(p.upcoming ?? []), ...(p.shortPeriod ?? []), ...(p.unclear ?? [])]) {
    const split = (n.medisave ?? 0) > 0;
    add(n.currencyStated === false ? null : n.currency, n.amount, split ? n.medisave : null, split ? n.total : null);
  }
  if (p.totals.length === 1 && (p.medisaveAnnual ?? 0) > 0) add(p.totals[0].currency, p.medisaveAnnual);
  return (currency) => oneStyle(figures.get(currency ?? "") ?? [], currency);
}

/** Payment records lists amounts one under another, so the amounts in one currency share a style ("S$1,450.00" over
 * "S$120.83", never "S$1,450" over "S$120.83"); a different currency keeps its own (Critic on #1321). Returns each
 * record's shown amount by id. Where a person's block above shows that currency with cents, so do the records: one premium
 * never reads "S$41.00/mo" there and "S$41" here (TE2 round 168 #5). */
export function recordAmountsShown(records: { id: string; amount: number | string; currency: string | null | undefined }[], blocks: readonly BlockPremiums[] = []): Map<string, string> {
  const byCurrency = new Map<string, number[]>();
  for (const r of records) byCurrency.set(r.currency ?? "", [...(byCurrency.get(r.currency ?? "") ?? []), Number(r.amount)]);
  const above = blocks.map((b) => blockMoney(b)), cents = (c: string | null | undefined) => above.some((money) => /\.\d{2}(?=\D*$)/.test(money(c)(1000)));
  return new Map(records.map((r) => [r.id, oneStyle([...byCurrency.get(r.currency ?? "")!, ...(cents(r.currency) ? [0.5] : [])], r.currency)(Number(r.amount))]));
}

/** Premiums: the part of a counted premium paid from MediSave, said under its row, so a household budgeting from the page
 * does not read the whole figure as cash (TE2 round 81 #1 follow-up). Only a split the server read from the document
 * (lib/policies/premium-summary.ts premiumSplit), in a stated currency, and only for a recurring premium. Pure. */
export function medisaveLine(item: { medisaveAnnual?: number | null; annual: number; currency: string; currencyStated?: boolean | null }, block?: BlockMoney): string | null {
  const m = item.medisaveAnnual;
  if (m == null || !(m > 0) || item.currencyStated === false) return null;
  // Names the yearly figure it is part of, so it reads the same wherever the row puts it (TE2 on #1206: "of this" came
  // before the figure it meant).
  // Both figures in one style: two whole amounts drop the cents together, so a sentence never reads "S$600.00 of the
  // S$1,104" (TE2 round 127 #1). A real cent amount is always kept.
  // On Premiums the person's whole block shares the style (`block`), so this line never reads "S$900 of the S$1,480"
  // under a row that says "S$1,480.00 / year" (TE2 round 149 #2).
  const shown = block ? block(item.currency) : oneStyle([m, item.annual], item.currency);
  // MediSave pays all of it: said plainly, as on the person's line, not "S$1,850 of the S$1,850" (TE2 round 129 #3).
  if (Math.abs(m - item.annual) < 0.005) return `All of the ${shown(item.annual)} a year is paid from MediSave.`;
  return `MediSave pays ${shown(m)} of the ${shown(item.annual)} a year.`;
}

/** Beside a person's total: how much of it is paid from MediSave, so the total is not read as all cash (TE2 on #1206).
 * Only with one total, and only when every premium with a MediSave part is in that total's currency and stated; the
 * figure is the server's own sum of those parts. */
type PersonPremiums = { totals: readonly { currency: string; annual?: number }[]; medisaveAnnual?: number | null; complete?: boolean;
  items: readonly { medisaveAnnual?: number | null; annual?: number; currency: string; currencyStated?: boolean | null }[] };
export function personMedisaveLine(p: PersonPremiums, block?: BlockMoney): string | null {
  const m = p.medisaveAnnual;
  if (m == null || !(m > 0) || p.totals.length !== 1) return null;
  const currency = p.totals[0].currency;
  const split = p.items.filter((i) => (i.medisaveAnnual ?? 0) > 0);
  if (!split.length || split.some((i) => i.currency !== currency || i.currencyStated === false)) return null;
  // MediSave pays the whole total: said plainly, so the total is never read as a cash bill (TE2 round 108 #3). Only when
  // every premium is counted: a policy whose premium is missing, or in no stated currency, may be paid in cash (Critic #1286).
  if (allFromMedisave(p) && p.complete === true) return "All of it is paid from MediSave, so nothing is paid in cash.";
  // The same style as the MediSave lines under the rows it sums, so one S$600 never reads "S$600.00" here and "S$600" there.
  return `Includes ${(block ? block(currency) : oneStyle([m, ...split.flatMap((i) => [i.medisaveAnnual ?? 0, i.annual ?? 0])], currency))(m)} a year paid from MediSave.`;
}

/** Whether MediSave pays a person's whole total: one total, and the server's MediSave sum is that total to the cent. Its
 * figures are then labelled as paid from MediSave, never as a total to pay (TE2 round 108 #3: a Shield plan paid fully
 * from MediSave read "Total each month S$51.67"). */
export function allFromMedisave(p: PersonPremiums): boolean {
  const m = p.medisaveAnnual, t = p.totals.length === 1 ? p.totals[0].annual : undefined;
  return m != null && m > 0 && t != null && Math.abs(m - t) < 0.005;
}

/** A premium that has not started yet, as Premiums' "Not counted" line says it: its figure, and the MediSave part its notice
 * prints beside it, so the next year's figure is not read as all cash (TE2 round 143 #5: "S$2,206 a year from 1 March
 * 2027" lost "of which MediSave pays S$900"). Only a split the server read (premiumSplit), in a stated currency; both
 * figures in one style. The figure is `amount`: when it is the whole premium the part is "of which"; when it is the cash
 * after MediSave (total above it) the MediSave part is said as added to it. Pure. */
export function upcomingFigure(item: { amount: number; medisave?: number | null; total?: number | null; currency: string; currencyStated?: boolean | null }, block?: BlockMoney): { figure: string; split: string } {
  const m = item.medisave;
  if (item.currencyStated === false) return { figure: (block?.(null) ?? ((v: number) => formatMoney(v, null)))(item.amount), split: "" };
  if (m == null || !(m > 0)) return { figure: (block?.(item.currency) ?? ((v: number) => formatMoney(v, item.currency)))(item.amount), split: "" };
  const total = item.total ?? item.amount;
  const shown = block?.(item.currency) ?? oneStyle([m, item.amount, total], item.currency);
  const figure = shown(item.amount);
  if (Math.abs(total - item.amount) < 0.005) return { figure, split: Math.abs(m - item.amount) < 0.005 ? " (all of it from MediSave)" : ` (of which MediSave pays ${shown(m)})` };
  return { figure: `${figure} in cash`, split: ` (with ${shown(m)} more from MediSave)` };
}
