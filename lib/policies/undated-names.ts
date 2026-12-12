/** The names of the policies printing no end date, for Home's one folded line: each name once, in list order, with how many
 * documents share it when more than one does ("Policy wording (2 documents)"), so the same line is never repeated.
 * Imports nothing, so the browser component can use it (policy-dates.ts reaches server-only code). */
export function undatedNames(list: { name: string; state: string }[]): string[] {
  const counts = new Map<string, number>();
  for (const p of list) if (p.state === "no_date") counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${name} (${n} documents)` : name));
}
