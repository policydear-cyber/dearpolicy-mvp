/** Benefits page: the household's policy documents that hold cover on file (Coverage and Home show it) but give no row on
 * this page, so the page never leaves a policy out without saying so (live 23 Dec: a whole Prudential plan, with its
 * medical, crisis and TPD covers, was missing from Benefits while Coverage, Home and chat showed it).
 *
 * A document is left out of the list when a listed document carries the same policy number (5+ letters or digits,
 * spacing and punctuation aside): that contract's benefits are on the page already. Names only, never a figure. */
export type NotListedCandidate = { id: string; name: string; policyNumber: string | null };

const key = (n: string | null | undefined) => { const k = (n ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase(); return k.length >= 5 ? k : null; };

export function notListedDocuments(candidates: NotListedCandidate[], listed: { id: string; policyNumber: string | null }[]): { id: string; name: string }[] {
  const listedIds = new Set(listed.map((d) => d.id));
  const listedNumbers = new Set(listed.map((d) => key(d.policyNumber)).filter((k): k is string => k != null));
  const seen = new Set<string>(), out: { id: string; name: string }[] = [];
  for (const c of candidates) {
    if (listedIds.has(c.id)) continue;
    const k = key(c.policyNumber);
    if (k && listedNumbers.has(k)) continue;
    // One contract's certificate and schedule, both unlisted: named once.
    const once = k ?? c.id;
    if (seen.has(once) || !c.name.trim()) continue;
    seen.add(once); out.push({ id: c.id, name: c.name });
  }
  return out;
}

/** "A", "A and B", "A, B and C". */
export function namesInWords(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
