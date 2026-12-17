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

type DatedTableCover = { source: { documentId: string; page?: number | null }; startDate?: string | null; endDate?: string | null; documentPeriodFrom?: string | null;
  earlierSchedules?: { documentId: string; page?: number | null; from: string | null; to: string | null; amended?: boolean }[] };
/** For policy dates only (Home's Policy dates, Life stages): a renewal folded into a schedule that has not started yet (a
 * renewal notice for next year's period) is not the cover in force today. Its dates are the schedule in force: the latest
 * earlier schedule that has started, whose printed end is when today's cover ends; the unstarted one is listed as that
 * schedule's earlier paper so its policy is not listed twice (TE2 round 52 #1: "Cover until 29 Feb 2028" from a renewal
 * starting 1 Mar 2027 while the schedule in force ends 28 Feb 2027). `today` is a day count (singaporeDay). With no started
 * earlier schedule, or the kept one already started, the cover is unchanged. Coverage and Premiums are not touched here. */
export function inForceForDates<C extends DatedTableCover>(covers: C[] | null | undefined, today: number, dayOf: (text: string | null | undefined) => number | null): C[] {
  return (covers ?? []).map((c) => {
    const own = dayOf(c.startDate ?? c.documentPeriodFrom ?? null);
    if (own == null || own <= today) return c;
    const started = (c.earlierSchedules ?? []).filter((e) => !e.amended && (dayOf(e.from) ?? Infinity) <= today);
    if (!started.length) return c;
    const now = started.reduce((a, b) => ((dayOf(b.from) ?? -Infinity) > (dayOf(a.from) ?? -Infinity) ? b : a));
    return { ...c, source: { ...c.source, documentId: now.documentId, page: now.page ?? null }, startDate: now.from, endDate: now.to, documentPeriodFrom: null,
      earlierSchedules: [{ documentId: c.source.documentId, page: c.source.page ?? null, from: c.startDate ?? c.documentPeriodFrom ?? null, to: c.endDate ?? null },
        ...(c.earlierSchedules ?? []).filter((e) => e !== now)] };
  });
}

/** Which document each cover was re-dated to by inForceForDates (`before` and `after` in the same order): the renewal's
 * document -> the schedule in force. Life stages places a cover's premium end, maturity and value rows by its document,
 * so it maps through this to the policy the dates list kept (Critic, PR 1053). */
export function inForceDocumentIds(before: readonly DatedTableCover[] | null | undefined, after: readonly DatedTableCover[]): Map<string, string> {
  const map = new Map<string, string>();
  (before ?? []).forEach((c, i) => { const to = after[i]?.source.documentId; if (to && to !== c.source.documentId) map.set(c.source.documentId, to); });
  return map;
}
