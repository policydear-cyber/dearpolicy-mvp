/**
 * Whether two papers printed with one policy number insure the same people. A number is not a person: an employer's plan,
 * or a policy issued to two people, prints one number on each person's own certificate. Told apart by the number alone,
 * the certificate that ended first was filed as "an earlier schedule of the same policy" and that person's cover left
 * every page (TE2 round 194). Names are compared as printed: word order, titles, accents left off, initials and a scan's
 * one wrong letter in a long word set aside. A paper that names nobody can't be told apart, and is treated as before. Pure.
 */
import { nameAccentsConflict, normalizePersonName } from "@/lib/insurance";

const TITLES = new Set(["mr", "mrs", "ms", "mdm", "madam", "miss", "mister", "dr", "prof", "master", "sir"]);
const wordsOf = (name: string) => normalizePersonName(name).split(" ").filter((w) => w && !TITLES.has(w));
/** One wrong, missing or added letter in a word of six letters or more ("Santcs" for "Santos"): "Ling" and "Lin" are two names. */
function nearly(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, wrong = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++wrong > 1) return false;
    if (a.length >= b.length) i++;
    if (b.length >= a.length) j++;
  }
  return wrong + (a.length - i) + (b.length - j) <= 1;
}
/** Two printed names that may be one person's: every word of the shorter one is in the longer one. */
export function mayBeOnePerson(a: string, b: string): boolean {
  if (nameAccentsConflict(a, b)) return false;
  const [short, long] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.length - y.length);
  if (!short.length) return true;
  const left = [...long];
  // Whole words first, so an initial never takes the word another one needs.
  for (const same of [(x: string, y: string) => x === y, (x: string, y: string) => nearly(x, y), (x: string, y: string) => (x.length === 1 || y.length === 1) && x[0] === y[0]])
    for (let i = short.length - 1; i >= 0; i--) { const at = left.findIndex((w) => same(short[i], w)); if (at >= 0) { left.splice(at, 1); short.splice(i, 1); } }
  return !short.length;
}
/** The people `a` names that `b` doesn't. Empty when either names nobody: nothing can be told. */
export const namedOnlyIn = (a: readonly string[], b: readonly string[]): string[] => (b.length ? a.filter((x) => !b.some((y) => mayBeOnePerson(x, y))) : []);
/** Both papers name people, and nobody is on both. */
export const differentPeople = (a: readonly string[], b: readonly string[]): boolean => a.length > 0 && b.length > 0 && namedOnlyIn(a, b).length === a.length;

/** The people a stored reading names as insured (extracted_json.insuredPeople). */
export const insuredNames = (people: unknown): string[] =>
  (Array.isArray(people) ? people : []).flatMap((p) => { const n = (p as { name?: unknown } | null)?.name; return typeof n === "string" && n.trim() ? [n.trim()] : []; });
