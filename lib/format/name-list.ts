/**
 * A list of document names in a sentence: "A, B and C". Two documents with the same title are named once with how many
 * there are ("Policy wording (2 documents)"), so a sentence never reads "Policy wording and Policy wording"
 * (Live tester, 14 Dec, Life stages).
 */
export function listOfNames(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  const shown = [...counts].map(([n, k]) => (k > 1 ? `${n} (${k} documents)` : n));
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}
