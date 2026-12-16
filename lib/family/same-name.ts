// A name printed on a document that is exactly the name of someone already in the family (spacing and case aside).
const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

export function sameNameInFamily(name: string, family: string[]): boolean {
  const k = key(name);
  return !!k && family.some((f) => key(f) === k);
}
