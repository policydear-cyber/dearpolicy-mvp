/** An amount shown from the cover of a trip that is over says so (live check, 26 Dec): "5 days in hospital" showed S$100 and
 * S$200 a day from a travel policy and never said its trip ended on 4 October, though Home does. The note only adds a point
 * after those amounts; which trips are over is decided by Home's own rule (lib/policies/trips-over.ts). Pure. */
import { REFERENCE_DOCUMENT_ROLES } from "@/lib/coverage/table-figures";
import { travelPaper, type EndedTrip } from "@/lib/coverage/trip-ended";
import { samePerson } from "./other-exclusions";

type Statement = { id: string; kind: string; text: string; amount?: unknown; personName?: string | null; charged?: boolean };
type Row = { id: string; personId: string; coverKey?: string | null; source: { documentId: string }; alsoPrintedIn?: readonly { documentId: string }[] };
type Cover = { personId: string; coverKey: string; source?: { documentId: string } | null; copyDocuments?: readonly { documentId?: string | null }[] | null };
export type TripCard = { statementId: string; personId: string; documentId: string };

/** The documents of the cover a row belongs to, as the Coverage page takes them (app/api/coverage/route.ts): a trip's amounts are
 * often read from the plan's wording, which prints no trip and no end (live check, 26 Dec, PR 1591). Read from papers of that
 * cover, the row is those papers' own: two trips under one plan's name share a key, and only one of them may be over. */
export function coverPapers(r: Row, covers: readonly Cover[]): string[] {
  const printed = [r.source, ...(r.alsoPrintedIn ?? [])].map((d) => d.documentId);
  const of = covers.filter((c) => !!r.coverKey && c.personId === r.personId && c.coverKey === r.coverKey).flatMap((c) => [c.source, ...(c.copyDocuments ?? [])].flatMap((d) => (d?.documentId ? [d.documentId] : [])));
  const own = printed.filter((d) => of.includes(d));
  return [...new Set(!of.length ? printed : own.length ? own : of)];
}

/** The amounts shown, each with every document its row was read from: the same plan bought for two trips is one row, and only
 * one of them may be over (Test engineer, PR 1578). What the household pays is no benefit of the trip. */
export function amountCards(statements: readonly Statement[], cards: Record<string, { text: string; person: string | null }>, rows: readonly Row[], covers: readonly Cover[] = []): TripCard[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return statements.flatMap((s) => {
    if (!s.amount || s.charged) return [];
    // Two rows behind one label ("Hospital cash" of two plans): only where every one of them is known, below.
    return Object.entries(cards).filter(([, c]) => c.text === s.text && (!c.person || !s.personName || samePerson(s.personName, c.person)))
      .flatMap(([id]) => { const r = byId.get(id); return r ? coverPapers(r, covers).map((documentId) => ({ statementId: s.id, personId: r.personId, documentId })) : []; });
  });
}

/** The answer's points, with one note after the last amount of each trip that is over. */
export function noteTripsOver<T extends Statement>(statements: T[], cards: readonly TripCard[], ended: ReadonlyMap<string, ReadonlyMap<string, EndedTrip>>, label: (card: TripCard) => string, make: (id: string, text: string) => T): T[] {
  const last = new Map<string, number>();
  statements.forEach((s, i) => {
    const own = cards.filter((c) => c.statementId === s.id), trips = own.map((c) => ended.get(c.personId)?.get(c.documentId));
    // Two trips over on different days: no one date is the amount's (Test engineer, PR 1578).
    if (!own.length || trips.some((t) => !t || t.text !== trips[0]!.text)) return;
    last.set(`${label(own[0])} was for a trip that ended ${trips[0]!.text}. Its amounts here are only for that trip.`, i);
  });
  if (!last.size) return statements;
  const notes = [...last];
  return statements.flatMap((s, i) => [s, ...notes.flatMap(([text, at], n) => (at === i && !statements.some((o) => o.text === text) ? [make(`trip-over-${n + 1}`, text)] : []))]);
}

type Cited = Statement & { source?: { citationIds: readonly string[] } | null };
/** The points with no amount that quote a document, each with who it is about: named on the point, or the one person the
 * household has. A point about nobody known says nothing. */
export function quotedCards(statements: readonly Cited[], citations: readonly { chunkId: string; policyId: string }[], people: readonly { id: string; display_name: string }[], rows: readonly Row[] = [], covers: readonly Cover[] = []): TripCard[] {
  const documentOf = new Map(citations.map((c) => [c.chunkId, c.policyId]));
  return statements.flatMap((s) => {
    if (s.amount || s.charged) return [];
    const who = s.personName ? people.filter((p) => samePerson(p.display_name, s.personName!)) : people;
    if (who.length !== 1) return [];
    // A quoted wording stands for the covers whose benefits were read from it, as an amount's does.
    return [...new Set((s.source?.citationIds ?? []).flatMap((id) => {
      const quoted = documentOf.get(id), read = rows.filter((r) => r.personId === who[0].id && r.source.documentId === quoted);
      return !quoted ? [] : read.length ? read.flatMap((r) => coverPapers(r, covers)) : [quoted];
    }))].map((documentId) => ({ statementId: s.id, personId: who[0].id, documentId }));
  });
}

type Paper = { policyId: string; documentType: string | null; productName: string | null; documentRole: string | null; linkedPeople: readonly string[] };
/** Whether a quoted paper can stand for one trip that is over. Not a wording, which belongs to every plan it was printed for;
 * and not while the person holds, or may hold, travel cover that isn't over: "your Travel Easy ended" beside a second Travel
 * Easy in force reads as if that one had (Test engineer, PR 1616). A paper linked to nobody may be theirs. */
export function oneTripOnly(card: TripCard, papers: readonly Paper[], person: string | null, ended: ReadonlyMap<string, EndedTrip> | undefined): boolean {
  const reference = (p: Paper) => REFERENCE_DOCUMENT_ROLES.has(p.documentRole ?? "") || /\b(?:wording|terms\s+and\s+conditions|brochure)\b/i.test(p.productName ?? "");
  const name = (p: Paper) => (p.productName ?? "").trim().toLowerCase(), quoted = papers.find((p) => p.policyId === card.documentId);
  const travel = (p: Paper) => travelPaper({ policy_type: p.documentType, product_name: p.productName }) || /\b(?:travel|trips?)\b/i.test(p.productName ?? "") || !!name(p) && name(p) === name(quoted!);
  return !!quoted && !reference(quoted) && !papers.some((p) => !ended?.has(p.policyId) && !reference(p) && travel(p)
    && (!person || !p.linkedPeople.length || p.linkedPeople.some((n) => samePerson(n, person))));
}

/** An answer that names a trip's cover and gives none of its amounts still says the trip is over (live check, 26 Dec: "you
 * have hospital cash under the travel policy", with no word that its trip ended on 4 October). Once for each trip, after the
 * last point that quotes it; not where the answer already gives that day or an amount's own note does. */
export function noteQuotedTripsOver<T extends Statement>(statements: T[], quoted: readonly TripCard[], ended: ReadonlyMap<string, ReadonlyMap<string, EndedTrip>>, said: string, label: (card: TripCard) => string, make: (id: string, text: string) => T): T[] {
  const last = new Map<string, number>();
  statements.forEach((s, i) => {
    const own = quoted.filter((c) => c.statementId === s.id), trips = own.map((c) => ended.get(c.personId)?.get(c.documentId));
    if (!own.length || trips.some((t) => !t || t.text !== trips[0]!.text)) return;
    const note = `${label(own[0])} was for a trip that ended ${trips[0]!.text}.`;
    // Another trip's own note giving the same day says nothing of this one (Critic, PR 1616).
    if ([said, ...statements.filter((o) => !o.id.startsWith("trip-over-") || o.text.startsWith(note)).map((o) => o.text)].some((t) => t.includes(trips[0]!.text))) return;
    last.set(note, i);
  });
  const notes = [...last];
  return !notes.length ? statements : statements.flatMap((s, i) => [s, ...notes.flatMap(([text, at], n) => (at === i ? [make(`trip-over-quoted-${n + 1}`, text)] : []))]);
}

const PAYS_NOTHING = /-day stay ends before this daily benefit starts, so it pays nothing for that stay\.$/;
/** The point that a stay is too short for a daily benefit says whose benefit it is, once: two people under one group plan got
 * the same paragraph twice, with no name on either (live check, 26 Dec). Only in a household of two or more. */
export function nameShortStays<T extends Statement & { fullText?: string }>(statements: T[], severalPeople: boolean): T[] {
  if (!severalPeople) return statements;
  const about = (s: T) => !s.amount && !!s.personName && PAYS_NOTHING.test(s.text) && !s.text.includes(s.personName);
  // Points whose own conditions differ stay apart, each with its name: one of them would be lost (Critic, PR 1616).
  const same = (s: T) => JSON.stringify([s.text, (s as { conditions?: unknown }).conditions ?? []]);
  const names = new Map<string, string[]>();
  for (const s of statements) if (about(s) && !names.get(same(s))?.includes(s.personName!)) names.set(same(s), [...(names.get(same(s)) ?? []), s.personName!]);
  const done = new Set<string>();
  return statements.flatMap((s) => {
    if (!about(s)) return [s];
    if (done.has(same(s))) return [];
    done.add(same(s));
    const who = names.get(same(s))!, text = `For ${who.length > 1 ? `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}` : who[0]}: ${s.text}`;
    return [{ ...s, text, fullText: text, personName: who.length > 1 ? null : s.personName }];
  });
}
