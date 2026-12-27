/** Pure release mode classification. No settings, database, or session reads. */
export type GuidedEntryMode = "legacy" | "guided" | "unavailable";
export function classifyGuidedEntryMode(value: string | undefined): GuidedEntryMode {
  return value === undefined || value === "0" ? "legacy" : value === "1" ? "guided" : "unavailable";
}
