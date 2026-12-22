/**
 * One benefit printed again in another document of the same cover (a scheme's Benefit Summary and its Product Summary
 * both print "Advance Payment Benefit … Up to S$400,000"): Coverage listed it twice, once with its conditions and once
 * without, so the bare copy read as the same benefit with no terms (live recheck 22 Dec, group term life). Such copies are
 * one row: the one that prints the most conditions is shown, and the documents of the copies it stands for are named in
 * `alsoPrintedIn`.
 *
 * Only an exact copy is folded, never a near one: same person, cover and held policy, the same benefit name, the same
 * figure in every part (kind, amount, currency, unit, period, the working of a share), the same share and base, waiting
 * days, day limit, qualifier and per-unit words, on another document, and every condition of the dropped copy printed on
 * the kept one. A cover's own schedule line is never folded. Any difference keeps both rows as read: hiding a benefit is
 * as bad as an unsupported amount. Pure; any insurer, any currency.
 */
import type { Source } from "./check";

type Rowish = {
  personId: string; coverKey: string; benefit: string; pays?: string | null; figure: unknown; conditions: string[];
  fromDay?: number | null; maxDays?: number | null; qualifier?: string | null; perUnit?: string; percent?: number | null;
  base?: number | null; percentOf?: string | null; holding?: string; coverLine?: boolean; notInForce?: string;
  childLimit?: unknown; childNote?: unknown; valueAt?: unknown; combinedLimit?: boolean; source: Source;
};

const words = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Everything a household reads about the row except where it is printed and its conditions. */
const identity = (r: Rowish) => JSON.stringify([r.personId, r.coverKey, r.holding ?? null, words(r.benefit), r.pays ?? null, r.figure,
  r.fromDay ?? null, r.maxDays ?? null, words(r.qualifier), words(r.perUnit), r.percent ?? null, r.base ?? null, r.percentOf ?? null,
  r.notInForce ?? null, r.childLimit ?? null, r.childNote ?? null, r.valueAt ?? null, r.combinedLimit ?? false]);

export function foldCopiedRows<R extends Rowish>(rows: R[]): (R & { alsoPrintedIn?: Source[] })[] {
  const out: (R & { alsoPrintedIn?: Source[] })[] = [];
  const dropped = new Set<number>();
  for (const [i, r] of rows.entries()) {
    if (dropped.has(i)) continue;
    if (r.coverLine) { out.push(r); continue; }
    const key = identity(r);
    // Copies on other documents whose conditions are all printed on this row, or on whose row this row's all are.
    const copies = rows.map((x, j) => ({ x, j })).filter(({ x, j }) => j !== i && !dropped.has(j) && !x.coverLine
      && x.source.documentId !== r.source.documentId && identity(x) === key);
    // Two copies on one document are that document's own two rows (a table per life, a plan per column): nothing is folded.
    if (!copies.length || new Set(copies.map((g) => g.x.source.documentId)).size !== copies.length) { out.push(r); continue; }
    const conds = (x: R) => new Set(x.conditions.map(words).filter(Boolean));
    const within = (a: R, b: R) => [...conds(a)].every((c) => conds(b).has(c));
    // The one that prints the most conditions, and only when every other copy's conditions are among its own; any copy
    // with a condition the others lack keeps every copy as read.
    const group = [{ x: r, j: i }, ...copies];
    const kept = group.reduce((best, g) => (conds(g.x).size > conds(best.x).size ? g : best));
    if (!group.every((g) => g === kept || within(g.x, kept.x))) { out.push(r); continue; }
    for (const g of group) if (g.j !== i) dropped.add(g.j);
    // The kept copy stands where the first of the group was listed.
    out.push({ ...kept.x, alsoPrintedIn: group.filter((g) => g !== kept).map((g) => g.x.source) });
  }
  return out;
}
