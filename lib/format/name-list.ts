/**
 * A list of document names in a sentence: "A, B and C". Two documents with the same title are named once with how many
 * there are ("Policy wording (2 documents)"), so a sentence never reads "Policy wording and Policy wording"
 * (Live tester, 14 Dec, Life stages).
 */
export function listOfNames(names: string[]): string {
  // Titles that look the same are the same: spaces around or inside are tidied, and a blank title reads "a document with
  // no title" rather than leaving a gap in the sentence.
  const counts = new Map<string, number>();
  for (const raw of names) { const n = raw.replace(/\s+/g, " ").trim().normalize("NFC"); counts.set(n, (counts.get(n) ?? 0) + 1); }
  const shown = [...counts].map(([n, k]) => (n ? (k > 1 ? `${n} (${k} documents)` : n) : k > 1 ? `${k} documents with no title` : "a document with no title"));
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}
