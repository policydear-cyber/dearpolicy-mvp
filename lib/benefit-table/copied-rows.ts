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
  childLimit?: unknown; childNote?: unknown; valueAt?: unknown; combinedLimit?: boolean; fromSettings?: boolean;
  section?: string | null; column?: string | null; repeatedAt?: number[]; source: Source;
};

const words = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Everything a household reads about the row except where it is printed and its conditions. */
const identity = (r: Rowish) => JSON.stringify([r.personId, r.coverKey, r.holding ?? null, words(r.benefit), r.pays ?? null, r.figure,
  r.fromDay ?? null, r.maxDays ?? null, words(r.qualifier), words(r.perUnit), r.percent ?? null, r.base ?? null, r.percentOf ?? null,
  r.notInForce ?? null, r.childLimit ?? null, r.childNote ?? null, r.valueAt ?? null, r.combinedLimit ?? false, r.fromSettings ?? false]);

/** Two printed headings that differ ("Inpatient" and "Accident") may be two benefits of one name: never one row. */
const samePlace = (a: Rowish, b: Rowish) => (['section', 'column'] as const).every((k) => !a[k] || !b[k] || words(a[k]) === words(b[k]));

export function foldCopiedRows<R extends Rowish>(rows: R[]): (R & { alsoPrintedIn?: Source[] })[] {
  // Each group of rows that read alike is decided once, over every row, whatever order they were read in.
  const groups = new Map<string, number[]>();
  rows.forEach((r, i) => { if (!r.coverLine) { const k = identity(r); groups.set(k, [...(groups.get(k) ?? []), i]); } });
  const conds = (x: R) => new Set(x.conditions.map(words).filter(Boolean));
  const within = (a: R, b: R) => [...conds(a)].every((c) => conds(b).has(c));
  const replace = new Map<number, R & { alsoPrintedIn?: Source[] }>();
  const dropped = new Set<number>();
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    const group = idx.map((j) => rows[j]);
    // Two copies on one document are that document's own two rows (a table per life, a plan per column): none is folded.
    if (new Set(group.map((g) => g.source.documentId)).size !== group.length) continue;
    if (!group.every((a) => group.every((b) => samePlace(a, b)))) continue;
    // The copy printing the most conditions, and only when every other copy's conditions are among its own; a copy with
    // a condition the others lack keeps every copy as read, so no condition is dropped or borrowed.
    const kept = group.reduce((best, g) => (conds(g).size > conds(best).size ? g : best));
    if (!group.every((g) => g === kept || within(g, kept))) continue;
    const others = group.filter((g) => g !== kept);
    const repeatedAt = [...new Set(group.flatMap((g) => g.repeatedAt ?? []))].sort((a, b) => a - b);
    // The kept copy stands where the first of the group was listed.
    replace.set(idx[0], { ...kept, ...(repeatedAt.length ? { repeatedAt } : {}), alsoPrintedIn: others.map((g) => g.source) });
    for (const j of idx.slice(1)) dropped.add(j);
  }
  return rows.flatMap((r, i) => (dropped.has(i) ? [] : [replace.get(i) ?? r]));
}
