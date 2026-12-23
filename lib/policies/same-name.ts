/** Two of a household's policies named alike ("Larkspur Shield" for a personal accident plan and for a trip) read as one
 * policy twice on Home and Life stages: "Larkspur Shield · Ended?" right above "Larkspur Shield · Cover until 28 Feb 2027"
 * (TE2 round 102 #1). Each of them is then named with its own printed policy number, as printed: "Larkspur Shield, policy
 * LS-1001". Only when every one of the alike names has a number and the numbers differ; otherwise the names are left as
 * they are, never told apart by a guess. Pure. */
export type Named = { name: string; numbers: readonly (string | null | undefined)[] };
const keyOf = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const plain = (n: string | null | undefined) => (n ?? "").trim().replace(/\s+/g, " ");
const numberKey = (n: string) => n.replace(/[^0-9a-z]/gi, "").toUpperCase();

export function namesToldApart<T extends Named>(items: readonly T[]): string[] {
  const groups = new Map<string, number[]>();
  items.forEach((x, i) => { const k = keyOf(x.name); groups.set(k, [...(groups.get(k) ?? []), i]); });
  const out = items.map((x) => x.name);
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    // One number per policy: a policy printing two different numbers is not told apart by either.
    const numbers = idx.map((i) => { const own: string[] = []; for (const n of items[i].numbers.map(plain).filter(Boolean)) if (!own.some((o) => numberKey(o) === numberKey(n))) own.push(n); return own.length === 1 ? own[0] : null; });
    if (numbers.some((n) => !n) || new Set(numbers.map((n) => numberKey(n!))).size !== idx.length) continue;
    idx.forEach((i, j) => { out[i] = `${items[i].name}, policy ${numbers[j]}`; });
  }
  return out;
}
