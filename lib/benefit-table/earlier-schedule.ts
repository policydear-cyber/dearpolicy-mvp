/** The line a Coverage card shows for a renewed policy: its earlier schedules are on file, replaced by the one shown, and
 * not counted (lib/benefit-table/assemble.ts coversOf; new-household score round 27). Browser-safe: no server imports. */
export function earlierScheduleLine(all: { from: string | null; to: string | null; sumInsured?: number | null; currency?: string | null; amended?: boolean }[], day: (d: string) => string,
  money?: (n: number, currency: string | null) => string): string {
  const when = (e: { from: string | null; to: string | null }) => e.from && e.to ? `${day(e.from)} to ${day(e.to)}` : e.to ? `to ${day(e.to)}` : e.from ? `from ${day(e.from)}` : null;
  // A schedule whose sum an endorsement set anew still applies: only its sum changed (round 43).
  const amended = all.filter((e) => e.amended), earlier = all.filter((e) => !e.amended);
  const changed = amended.map((e) => {
    const was = money && e.sumInsured != null ? ` from ${money(e.sumInsured, e.currency ?? null)}` : "";
    const w = when(e);
    return `Changes the sum insured${was} on the schedule${w ? ` ${w}` : ""}.`;
  });
  if (!earlier.length) return changed.join(" ");
  let line: string;
  if (earlier.length === 1) {
    // Its sum as printed, so a household can see what the earlier paper said (Critic #921: a wrong fold is visible).
    const e = earlier[0], sum = money && e.sumInsured != null ? `sum insured ${money(e.sumInsured, e.currency ?? null)}` : null;
    const w = [when(e), sum].filter(Boolean).join(", ");
    line = `Replaces an earlier schedule${w ? ` (${w})` : ""}, which isn’t counted.`;
  } else line = `Replaces ${earlier.length} earlier schedules, which aren’t counted.`;
  return [...changed, line].join(" ");
}
