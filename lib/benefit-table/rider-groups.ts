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
