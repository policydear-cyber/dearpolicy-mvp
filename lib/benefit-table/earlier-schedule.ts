/** The line a Coverage card shows for a renewed policy: its earlier schedules are on file, replaced by the one shown, and
 * not counted (lib/benefit-table/assemble.ts coversOf; new-household score round 27). Browser-safe: no server imports. */
export function earlierScheduleLine(earlier: { from: string | null; to: string | null }[], day: (d: string) => string): string {
  const when = (e: { from: string | null; to: string | null }) => e.from && e.to ? `${day(e.from)} to ${day(e.to)}` : e.to ? `to ${day(e.to)}` : e.from ? `from ${day(e.from)}` : null;
  if (earlier.length === 1) {
    const w = when(earlier[0]);
    return `An earlier schedule of this policy${w ? ` (${w})` : ""} is also on file. This card shows the latest one, and the earlier one is not counted as another cover.`;
  }
  return `${earlier.length} earlier schedules of this policy are also on file. This card shows the latest one, and the earlier ones are not counted as other covers.`;
}
