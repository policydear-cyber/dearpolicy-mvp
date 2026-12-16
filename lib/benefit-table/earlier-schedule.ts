/** The line a Coverage card shows for a renewed policy: its earlier schedules are on file, replaced by the one shown, and
 * not counted (lib/benefit-table/assemble.ts coversOf; new-household score round 27). Browser-safe: no server imports. */
export function earlierScheduleLine(earlier: { from: string | null; to: string | null; sumInsured?: number | null; currency?: string | null }[], day: (d: string) => string,
  money?: (n: number, currency: string | null) => string): string {
  const when = (e: { from: string | null; to: string | null }) => e.from && e.to ? `${day(e.from)} to ${day(e.to)}` : e.to ? `to ${day(e.to)}` : e.from ? `from ${day(e.from)}` : null;
  if (earlier.length === 1) {
    // Its sum as printed, so a household can see what the earlier paper said (Critic #921: a wrong fold is visible).
    const e = earlier[0], sum = money && e.sumInsured != null ? `sum insured ${money(e.sumInsured, e.currency ?? null)}` : null;
    const w = [when(e), sum].filter(Boolean).join(", ");
    return `An earlier schedule of this policy${w ? ` (${w})` : ""} is also on file. This card shows the latest one, and the earlier one is not counted as another cover.`;
  }
  return `${earlier.length} earlier schedules of this policy are also on file. This card shows the latest one, and the earlier ones are not counted as other covers.`;
}
