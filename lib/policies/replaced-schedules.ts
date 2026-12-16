/** Documents that are only an earlier schedule of a renewal the benefit table folded into a later one (#921): the
 * Documents page says so on their card, so two cards with the same title, insurer and number can be told apart (TE2
 * new-household round 30). A document that still carries a cover of its own for anyone is never said to be replaced. */
type Cover = { source: { documentId: string }; copyDocuments?: { documentId: string }[]; earlierSchedules?: { documentId: string }[] };
export function replacedSchedules(people: { covers: Cover[] }[]): Set<string> {
  const covers = people.flatMap((p) => p.covers);
  const kept = new Set(covers.flatMap((c) => [c.source.documentId, ...(c.copyDocuments ?? []).map((x) => x.documentId)]));
  return new Set(covers.flatMap((c) => (c.earlierSchedules ?? []).map((e) => e.documentId)).filter((id) => !kept.has(id)));
}
