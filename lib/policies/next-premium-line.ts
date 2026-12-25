import { eachPaymentPeriod } from "@/lib/format/premium-each-payment";
import { blockMoney, upcomingFigure, type BlockMoney } from "@/lib/format/premium-medisave";
import { noteWithoutNext } from "@/lib/format/premium-note";
import { replacesCounted } from "@/lib/policies/upcoming-replaces";

type Next = { product_name?: string | null; policy_number?: string | null; currency: string; currencyStated?: boolean | null; amount: number; total: number; annual: number; medisave?: number | null;
  frequency?: string | null; period_start?: string | null; document_start?: string | null };
type Counted = { product_name?: string | null; policy_number?: string | null; currency: string };

/** "15 January 2027". Its own copy: lib/chat/policy-status.ts reaches the database, and Premiums is a client page. */
const longDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const every = (i: Next) => { const n = i.total > 0 ? i.annual / i.total : 0, each = eachPaymentPeriod(i);
  return each ? ` ${each}` : Math.abs(n - 12) < 0.01 ? " a month" : Math.abs(n - 1) < 0.01 ? " a year" : i.frequency?.trim() ? ` ${i.frequency.trim().toLowerCase()}` : ""; };

/** The next premium of a counted policy, said on its own row: "From 15 January 2027: S$236 a year". It was only inside the
 * folded "Not counted in the total" (TE2 round 138 #3, round 159 #2). Null for a premium that replaces none of these, by the
 * same rule as the note (upcoming-replaces.ts), or whose start is not known. Pure. */
export function nextPremiumLine(next: Next, money: BlockMoney): string | null {
  const start = [next.period_start, next.document_start].find((x) => /^\d{4}-\d{2}-\d{2}/.test(x ?? ""));
  if (!start) return null;
  const f = upcomingFigure(next, money);
  return `From ${longDate(start)}: ${f.figure}${every(next)}${f.split}`;
}
/** Each counted premium's next ones, soonest first, by its place in `items`; and whether every one that replaces a counted
 * premium has its line, so the fold need not say them again. Pure. */
export function nextPremiumLines(items: readonly Counted[], upcoming: readonly Next[], money: BlockMoney): { lines: Map<number, string[]>; allSaid: boolean } {
  const lines = new Map<number, string[]>();
  let allSaid = true;
  const startOf = (n: Next) => n.period_start ?? n.document_start ?? "";
  for (const next of [...upcoming].sort((a, b) => startOf(a).localeCompare(startOf(b)))) {
    if (!replacesCounted(next, items)) continue;
    const at = items.findIndex((i) => replacesCounted(next, [i])), line = nextPremiumLine(next, money);
    if (at < 0 || !line) { allSaid = false; continue; }
    if (!lines.get(at)?.includes(line)) lines.set(at, [...(lines.get(at) ?? []), line]);
  }
  return { lines, allSaid };
}
/** One person's premiums with each next premium on the row it is for, and the note's sentence for them left out once every
 * one has its row. No figure is changed. Pure. */
export function nextOnRows<P extends Omit<Parameters<typeof blockMoney>[0], "items" | "upcoming"> & { items: Counted[]; upcoming?: Next[]; note: string | null; elsewhereNote?: string }>(p: P): Omit<P, "items"> & { items: (P["items"][number] & { next?: string[] })[] } {
  const { lines, allSaid } = nextPremiumLines(p.items, p.upcoming ?? [], blockMoney(p));
  if (!lines.size) return p;
  return { ...p, items: p.items.map((i, at) => lines.has(at) ? { ...i, next: lines.get(at) } : i), note: allSaid ? noteWithoutNext(p.note, p.elsewhereNote) : p.note };
}
