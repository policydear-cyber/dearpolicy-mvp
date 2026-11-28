/** A person with many riders shows one control for the run instead of a card each (Live tester, 28 Nov: 18 of 25 Coverage cards
 * were riders, about 4,900px). Only a run of consecutive riders of MIN_RIDER_RUN or more is grouped; fewer stay as cards. Every
 * item is in exactly one segment, in its own order, so no cover is dropped or shown twice. Pure, so a test can run it. */
export const MIN_RIDER_RUN = 3;

export type Segment = { riders: boolean; indexes: number[] };

export function groupRiders<T>(items: T[], isRider: (item: T) => boolean, min: number = MIN_RIDER_RUN): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  while (i < items.length) {
    if (!isRider(items[i])) { out.push({ riders: false, indexes: [i] }); i++; continue; }
    let j = i;
    while (j < items.length && isRider(items[j])) j++;
    if (j - i >= min) out.push({ riders: true, indexes: Array.from({ length: j - i }, (_, k) => i + k) });
    else for (let k = i; k < j; k++) out.push({ riders: false, indexes: [k] });
    i = j;
  }
  return out;
}

/** What the one control says: how many riders and the first few by name, so a household sees what is inside without a tap
 * ("4 riders: Health Extra, Early CI, Waiver and 1 more"). Names are as the cards print them; blank and repeated names are skipped. */
export function ridersLabel(names: string[], count: number = names.length, shown: number = 3): string {
  const head = count === 1 ? "1 rider" : `${count} riders`;
  const seen = new Set<string>(), list: string[] = [];
  for (const n of names) { const t = n.trim(), k = t.toLowerCase(); if (t && !seen.has(k)) { seen.add(k); list.push(t); } }
  if (!list.length) return head;
  const first = list.slice(0, shown), more = list.length - first.length;
  return `${head}: ${first.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** A card behind the control must have nothing to ask or warn of: one that has no benefits yet, or only its schedule's own line, asks the
 * household for its wording and stays a card in view (Test engineer, #658). `rows` are the rows the card shows. */
export function askless(rows: { coverLine?: unknown }[], listedWith: unknown, notice: boolean = false): boolean {
  // A notice the household should see (a waiting period on a young cover, a figure not checked against the page) keeps the card in view.
  if (notice) return false;
  if (listedWith) return true;
  return rows.length > 0 && !rows.every((r) => !!r.coverLine);
}
