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
  section?: string | null; column?: string | null; repeatedAt?: number[]; product?: string; cover?: string; source: Source;
};

const words = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

/** Everything a household reads about the row except where it is printed and its conditions. */
/** A benefit's name without the list letter or number one document prints before it ("C. Advance Payment Benefit"). */
const nameRead = (benefit: string) => words(benefit.replace(/^\s*(?:[A-Za-z]|\d{1,2})[.)]\s+/, ""));
/** A child note on a row whose person the cover proves is an adult changes nothing they are paid (assemble.ts childNote). */
const childNoteRead = (n: unknown) => (n && typeof n === "object" && (n as { adult?: unknown }).adult === true ? null : n ?? null);

const identity = (r: Rowish) => JSON.stringify([r.personId, r.coverKey, r.holding ?? null, nameRead(r.benefit), r.pays ?? null, figureRead(r.figure),
  r.fromDay ?? null, r.maxDays ?? null, words(r.qualifier), words(r.perUnit), r.percent ?? null, r.base ?? null, r.percentOf ?? null,
  r.notInForce ?? null, r.childLimit ?? null, childNoteRead(r.childNote), r.valueAt ?? null, r.combinedLimit ?? false, r.fromSettings ?? false]);

/** The figure as the household reads it: a worked amount's `how` also says where it was printed ("printed with it on p4"),
 * which two copies never share (live recheck 22 Dec: the fold did nothing), and its share and base are compared on their own. */
function figureRead(figure: unknown): unknown {
  if (!figure || typeof figure !== "object" || (figure as { kind?: unknown }).kind !== "worked_out") return figure;
  const f = figure as Record<string, unknown>;
  // Only the "(printed with it on p4)" / "(…, Benefit Summary p1)" place marks go; every other word of the working stays.
  return { ...f, how: String(f.how ?? "").replace(/\s*\([^()]*\bp\d+\)/g, "") };
}

/** Words of a section heading that place a row: not its cover's or product's own words, benefit numbering or stock words;
 * a letter or number after "Section", "Part", "Option" or "Plan" is kept with it ("section a"). */
const STOCK = new Set(["benefit", "benefits", "schedule", "summary", "table", "of", "the", "and", "insurance", "cover", "coverage", "continued"]);
const NAMES_A_PLACE = new Set(["section", "part", "option", "plan"]);
const placeWords = (r: Rowish) => {
  const own = new Set(words(`${r.product ?? ""} ${r.cover ?? ""} ${r.coverKey}`).split(" "));
  const ws = words(r.section).split(" ").filter(Boolean);
  const out = new Set<string>();
  ws.forEach((w, i) => {
    if (NAMES_A_PLACE.has(w)) { const next = ws[i + 1]; out.add(next && /^(?:\d+|[a-z])$/.test(next) ? `${w} ${next}` : w); return; }
    if (NAMES_A_PLACE.has(ws[i - 1] ?? "") && /^(?:\d+|[a-z])$/.test(w)) return;
    if (!own.has(w) && !STOCK.has(w) && !/^(?:\d+|[a-z])$/.test(w)) out.add(w);
  });
  return out;
};
/** Two copies stand in the same place when their headings place them alike: the same placing words, or none on either
 * ("BENEFIT 1: GROUP TERM LIFE" and "Group Term Life"). "due to Accident" and "due to Illness", "Accident" and "Infectious
 * Disease Extension", "Section A" and "Section B" are two places, so two benefits of one name (TE2 on #1112). A copy whose
 * reading kept no heading at all says nothing about its place. A plan column always counts. */
const samePlace = (a: Rowish, b: Rowish) => {
  if (a.column && b.column && words(a.column) !== words(b.column)) return false;
  if (!words(a.section) || !words(b.section)) return true;
  const x = placeWords(a), y = placeWords(b);
  return x.size === y.size && [...x].every((w) => y.has(w));
};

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
