/** An amount shown from the cover of a trip that is over says so (live check, 26 Dec): "5 days in hospital" showed S$100 and
 * S$200 a day from a travel policy and never said its trip ended on 4 October, though Home does. The note only adds a point
 * after those amounts; which trips are over is decided by Home's own rule (lib/policies/trips-over.ts). Pure. */
import type { EndedTrip } from "@/lib/coverage/trip-ended";
import { samePerson } from "./other-exclusions";

type Statement = { id: string; kind: string; text: string; amount?: unknown; personName?: string | null; charged?: boolean };
type Row = { id: string; personId: string; source: { documentId: string }; alsoPrintedIn?: readonly { documentId: string }[] };
export type TripCard = { statementId: string; personId: string; documentId: string };

/** The amounts shown, each with every document its row was read from: the same plan bought for two trips is one row, and only
 * one of them may be over (Test engineer, PR 1578). What the household pays is no benefit of the trip. */
export function amountCards(statements: readonly Statement[], cards: Record<string, { text: string; person: string | null }>, rows: readonly Row[]): TripCard[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return statements.flatMap((s) => {
    if (!s.amount || s.charged) return [];
    // Two rows behind one label ("Hospital cash" of two plans): only where every one of them is known, below.
    return Object.entries(cards).filter(([, c]) => c.text === s.text && (!c.person || !s.personName || samePerson(s.personName, c.person)))
      .flatMap(([id]) => { const r = byId.get(id); return r ? [r.source, ...(r.alsoPrintedIn ?? [])].map((d) => ({ statementId: s.id, personId: r.personId, documentId: d.documentId })) : []; });
  });
}

/** The answer's points, with one note after the last amount of each trip that is over. */
export function noteTripsOver<T extends Statement>(statements: T[], cards: readonly TripCard[], ended: ReadonlyMap<string, ReadonlyMap<string, EndedTrip>>, label: (documentId: string) => string, make: (id: string, text: string) => T): T[] {
  const last = new Map<string, number>();
  statements.forEach((s, i) => {
    const own = cards.filter((c) => c.statementId === s.id), trips = own.map((c) => ended.get(c.personId)?.get(c.documentId));
    // Two trips over on different days: no one date is the amount's (Test engineer, PR 1578).
    if (!own.length || trips.some((t) => !t || t.text !== trips[0]!.text)) return;
    last.set(`${label(own[0].documentId)} was for a trip that ended ${trips[0]!.text}. Its amounts here are only for that trip.`, i);
  });
  if (!last.size) return statements;
  const notes = [...last];
  return statements.flatMap((s, i) => [s, ...notes.flatMap(([text, at], n) => (at === i && !statements.some((o) => o.text === text) ? [make(`trip-over-${n + 1}`, text)] : []))]);
}
