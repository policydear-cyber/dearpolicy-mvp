/** A policy whose every document is only an earlier schedule of a renewal the benefit table folded into its latest schedule
 * (lib/benefit-table/assemble.ts coversOf, #921) is the same policy as the renewed one: Life stages and Home's policy dates
 * show it once, under the latest schedule. A document that still carries a cover of its own is never dropped, nor a
 * schedule whose sum an endorsement set anew (its start is the policy's). */
type Cover = { source: { documentId: string }; earlierSchedules?: { documentId: string; amended?: boolean }[] };
export function withoutEarlierSchedules<P extends { documentIds: string[] }>(policies: P[], covers: Cover[] | null | undefined): P[] {
  const earlier = new Set((covers ?? []).flatMap((c) => (c.earlierSchedules ?? []).filter((e) => !e.amended).map((e) => e.documentId)));
  if (!earlier.size) return policies;
  const kept = new Set((covers ?? []).map((c) => c.source.documentId));
  return policies.filter((p) => !(p.documentIds.length && p.documentIds.every((id) => earlier.has(id) && !kept.has(id))));
}
