/**
 * Whether two papers printed with one policy number insure the same people. A number is not a person: an employer's plan,
 * or a policy issued to two people, prints one number on each person's own certificate. Told apart by the number alone,
 * the certificate that ended first was filed as "an earlier schedule of the same policy" and that person's cover left
 * every page (TE2 round 194). Two names linked to family members are the same person exactly when the member is the same:
 * "Theodore Santos" and "Theo Santos" may be one, "Daniel Santos" and "Daniela Santos" two (Critic on #1570). Where a name has
 * no link, the names are compared as printed: word order, titles, accents left off, initials, "bin" and "bte", split words
 * and a digit a scan prints for a letter are set aside, never another, added or missing letter. A paper that names nobody can't be told
 * apart, and is treated as before. Pure but for the SQL text.
 */
import { nameAccentsConflict } from "@/lib/insurance";

export type Insured = { name: string; member: string | null };
/** SQL for the people a policy row (by alias) names as insured, each with the family member that name is linked to. The choice
 * made at upload is no link: two people's papers are often uploaded to one profile. */
export const insuredPeopleSql = (a: string): string => `(SELECT jsonb_agg(jsonb_build_object('name',x->>'name','member',(SELECT pd.matched_family_member_id FROM policy_detected_people pd
    WHERE pd.policy_id=${a}.id AND pd.account_id=${a}.account_id AND pd.detected_name=x->>'name'
    AND NOT EXISTS (SELECT 1 FROM policy_members pm WHERE pm.policy_id=pd.policy_id AND pm.family_member_id=pd.matched_family_member_id AND pm.source='upload_hint') LIMIT 1)))
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${a}.extracted_json->'insuredPeople')='array' THEN ${a}.extracted_json->'insuredPeople' ELSE '[]'::jsonb END) x)`;
/** What insuredPeopleSql gave, blank names left out. */
export const insuredOf = (people: unknown): Insured[] =>
  (Array.isArray(people) ? people : []).flatMap((p: { name?: unknown; member?: unknown } | null) => (typeof p?.name === "string" && p.name.trim() ? [{ name: p.name.trim(), member: typeof p.member === "string" ? p.member : null }] : []));

const TITLES = new Set(["mr", "mrs", "ms", "mdm", "madam", "miss", "mister", "dr", "prof", "master", "sir"]);
const JOINERS = new Set(["bin", "binte", "binti", "bte", "bt", "so", "do"]);
const MOHAMED = /^(?:mohd|muhd|moh[ao]m+[ae]d|muham+[ae]d)$/;
function wordsOf(name: string): string[] {
  const plain = name.normalize("NFKD").replace(/([\p{Script=Latin}])\p{M}+/gu, "$1").toLowerCase().replace(/\b([sd])\/o\b/g, " $1o ").replace(/['’]/g, "");
  const words = plain.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w && !TITLES.has(w));
  return words.filter((w, i) => !(i > 0 && i < words.length - 1 && (JOINERS.has(w) || w === "b"))).map((w) => (MOHAMED.test(w) ? "mohamed" : w));
}
/** The digits a scan prints for a letter. Two letters are never taken for each other: "Weiting" and "Weiling" are two names. */
const MISREAD = ["0o", "1l", "1i", "5s", "8b", "9g"];
/** One such digit in a word of six letters or more ("Sant0s" for "Santos"). */
function misread(a: string, b: string): boolean {
  if (a.length !== b.length || a.length < 6) return false;
  const wrong = [...a].flatMap((c, i) => (c === b[i] ? [] : [[c, b[i]]]));
  return wrong.length === 1 && MISREAD.some((pair) => wrong[0].every((c) => pair.includes(c)));
}
/** `a` with two neighbouring words joined where `b` prints them as one ("Anne Marie", "Annemarie"). */
const joinedAs = (a: string[], b: string[]): string[] => a.reduce<string[]>((out, w) => (out.length && b.includes(out.at(-1)! + w) ? [...out.slice(0, -1), out.at(-1)! + w] : [...out, w]), []);
/** Two printed names that may be one person's: every word of the shorter one is in the longer one. */
export function mayBeOnePerson(a: string, b: string): boolean {
  if (nameAccentsConflict(a, b)) return false;
  const wa = wordsOf(a), wb = wordsOf(b);
  const [short, long] = [joinedAs(wa, wb), joinedAs(wb, wa)].sort((x, y) => x.length - y.length);
  if (!short.length) return true;
  const left = [...long];
  // Whole words first, so an initial never takes the word another one needs.
  for (const same of [(x: string, y: string) => x === y, misread, (x: string, y: string) => (x.length === 1 || y.length === 1) && x[0] === y[0]])
    for (let i = short.length - 1; i >= 0; i--) { const at = left.findIndex((w) => same(short[i], w)); if (at >= 0) { left.splice(at, 1); short.splice(i, 1); } }
  return !short.length;
}
const samePerson = (a: Insured, b: Insured) => (a.member && b.member ? a.member === b.member : mayBeOnePerson(a.name, b.name));
/** The people `a` names that `b` doesn't. Empty when either names nobody: nothing can be told. */
export const namedOnlyIn = (a: readonly Insured[], b: readonly Insured[]): Insured[] => (b.length ? a.filter((x) => !b.some((y) => samePerson(x, y))) : []);
/** Both papers name people, and nobody is on both. */
export const differentPeople = (a: readonly Insured[], b: readonly Insured[]): boolean => a.length > 0 && b.length > 0 && namedOnlyIn(a, b).length === a.length;
