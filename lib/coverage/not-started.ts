/** A cover whose every document starts after today (TE2 round 67 #2: a visitor's medical plan printed "1 Jan 2027 to 30 Jun
 * 2027" showed "Covered" on Home on 22 Dec 2026). DC's rule that every policy stays in force (31 Oct) is about end dates;
 * a printed start that has not come yet is a fact of the document, so Home says "Starts <date>" in place of "Covered".
 *
 * Fails toward "Covered": a cover any of whose policies is not tied to a document, a document with no printed start, or a
 * document that has started (a current schedule beside next year's renewal notice), is not a cover that has yet to start. */
import { dayOf, dayText } from "@/lib/policies/policy-dates";

export type TileDocuments = { docs: Map<string, Set<string>>; untied: Set<string> };
export const tileDocuments = (): TileDocuments => ({ docs: new Map(), untied: new Set() });

/** Note a document behind a category's tile. A tile part with no document makes its category untied. */
export function noteTileDocument(t: TileDocuments, category: string, documentId: string | null | undefined): void {
  if (!documentId) { t.untied.add(category); return; }
  const set = t.docs.get(category) ?? new Set<string>();
  set.add(documentId);
  t.docs.set(category, set);
}

/** A category's tile is rebuilt from new parts: what was noted for it before is dropped. */
export function resetTileDocuments(t: TileDocuments, category: string): void {
  t.docs.delete(category);
  t.untied.delete(category);
}

/** The categories whose every document prints a start after today, each with the earliest of those starts as printed text.
 * `starts`: each document's printed start (policies.effective_date). `today`: a day count (singaporeDay). */
export function notStartedCategories(t: TileDocuments, starts: ReadonlyMap<string, string | null>, today: number): Map<string, string> {
  const out = new Map<string, string>();
  for (const [category, ids] of t.docs) {
    if (t.untied.has(category) || !ids.size) continue;
    const days = [...ids].map((id) => dayOf(starts.get(id) ?? null));
    if (days.some((d) => d == null || d <= today)) continue;
    out.set(category, dayText(Math.min(...(days as number[]))));
  }
  return out;
}
