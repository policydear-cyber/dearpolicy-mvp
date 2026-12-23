/** An upload whose reading is under way (queued, extracting, indexing, the states /api/policies checks for a stall) and has
 * not stalled: an empty page says it is still being read, never "Upload a policy schedule" (TE2 round 109 #2). */
export function stillReadingUpload(p: { processing_status?: string; processing_stalled?: boolean }): boolean {
  return ["queued", "extracting", "indexing"].includes(p.processing_status ?? "") && !p.processing_stalled;
}

/** The empty Premiums page while uploads are still being read and none was read or left unread yet. */
export function stillReadingUploadsLine(count: number, member: boolean): string {
  const whose = member ? "the household’s" : "your";
  return (count === 1 ? (member ? "The household’s upload is" : "Your upload is") : `${count} of ${whose} uploads are`) + " still being read, so nothing shows here yet.";
}

/** Premiums for a person whose every policy is still being read (PremiumSummary.reading): said in place of the upload row. */
export function readingPremiumLine(name: string, count: number): string {
  return count === 1 ? `${name}’s policy is still being read, so its premium isn’t shown yet.`
    : `${name}’s ${count} policies are still being read, so their premiums aren’t shown yet.`;
}
