/** The Benefits page's "Jump to a policy" list: with several policies the page is long and its groups come in upload
 * order, so a household gets one link per group at the top (Live tester, 13 Dec). The names are the ones the groups
 * below already show; nothing here reads an amount. */
export const SCHEDULE_JUMP_FROM = 3;

export type JumpEntry = { id: string; insurer: string | null; heading: string };

/** The anchor of the page's nth group. By position, not name: two groups can share a heading. */
export const scheduleGroupId = (index: number) => `policy-group-${index + 1}`;

/** One entry per group, in page order; none when the page is short enough to see whole, or while a search narrows it
 * (the search already found the benefit). */
export function scheduleJumpEntries(groups: { insurer: string | null; heading: string }[], searching: boolean): JumpEntry[] {
  if (searching || groups.length < SCHEDULE_JUMP_FROM) return [];
  return groups.map((g, i) => ({ id: scheduleGroupId(i), insurer: g.insurer?.trim() || null, heading: g.heading }));
}
