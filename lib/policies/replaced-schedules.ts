/** Documents that are only an earlier schedule of a renewal the benefit table folded into a later one (#921): the
 * Documents page says so on their card, so two cards with the same title, insurer and number can be told apart (TE2
 * new-household round 30). A document that still carries anything of its own is never said to be replaced: a cover for
 * anyone, a copy, a cover found for a name not matched or a quotation, an ambiguous cover, or a part not placed under
 * anyone (Critic #938). A schedule whose sum an endorsement set anew is not replaced: its benefits still apply. */
type Src = { documentId: string };
type Cover = { source: Src; copyDocuments?: Src[]; earlierSchedules?: (Src & { amended?: boolean })[] };
type Table = {
  people: { covers: Cover[] }[];
  unmatchedCovers?: { source?: Src | null }[];
  illustrationCovers?: { source?: Src | null }[];
  ambiguousCovers?: { documentId: string; cover?: { source?: Src | null } }[];
  unlinkedSections?: { source?: Src | null }[];
};
export function replacedSchedules(table: Table): Set<string> {
  const covers = table.people.flatMap((p) => p.covers);
  const kept = new Set<string>([
    ...covers.flatMap((c) => [c.source.documentId, ...(c.copyDocuments ?? []).map((x) => x.documentId)]),
    ...[...(table.unmatchedCovers ?? []), ...(table.illustrationCovers ?? []), ...(table.unlinkedSections ?? [])].flatMap((x) => (x.source?.documentId ? [x.source.documentId] : [])),
    ...(table.ambiguousCovers ?? []).flatMap((a) => [a.documentId, ...(a.cover?.source?.documentId ? [a.cover.source.documentId] : [])]),
  ]);
  return new Set(covers.flatMap((c) => (c.earlierSchedules ?? []).filter((e) => !e.amended).map((e) => e.documentId)).filter((id) => !kept.has(id)));
}
