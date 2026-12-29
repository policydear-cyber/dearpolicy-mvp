/**
 * Coverage's benefit-table view lists each person's covers, and a cover printed on a document that names several people
 * in the household (a group certificate, a family plan) carries the document's own benefit lines under every one of them.
 * A line printed once for the whole document, or for another person on it, then sits under this person's name. The card
 * says whom else the cover is shared with and this person's own sum, as Benefits does (lib/policies/shared-policy.ts), so
 * a figure printed for someone else is never read as theirs. It changes no figure. Any insurer, any market: names and sums
 * come from the household's own table. Pure: safe for client components.
 */
import { money, shortFigure, type SummaryRow } from "@/lib/benefit-table/headline";
import { lineNames } from "@/lib/policies/line-person";
import { thingWords } from "@/lib/benefit-table/thing-insured";
import { namesList, sameName, sharedPolicyNote, sharedPolicyText } from "@/lib/policies/shared-policy";

/** A name as a run of plain words, for "names this person" checks: case, punctuation and spacing aside. */
/** Words that print a figure for one kind of person on a shared document ("spouse", "child", "employee"). */
const ROLE = / (?:spouse|wife|husband|partner|child|children|son|daughter|dependants?|dependents?|employees?|insured person|life assured|members?|parents?|adults?|infants?) /;

const nameKey = (s: string) => s.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

type CoverLike = { coverKey: string; sumInsured: number | null; currency: string | null; source: { documentId: string } };
type PersonLike = { id: string; name: string; covers: CoverLike[] };

/** The sentence a cover card shows, or null: the document names no one else in the household, or every amount listed
 * under the cover is this person's own sum (nothing there can be read as someone else's). Shared means another person
 * has any cover on the same document, whatever it is called there: a group certificate can read the employee's cover and
 * the spouse's under different names (Critic L2, TE #354). An own sum with no currency on its page is said as the
 * table says it, never with a bare "$" (Critic R374 L1). A namesake is named as another household member, so the
 * sentence never seems to name the person themself. */
export function sharedCoverText(people: PersonLike[], person: { id: string; name: string }, cover: CoverLike, rows: (SummaryRow & { source?: { excerpt?: string | null } | null })[]): string | null {
  if (!rows.length) return null;
  const others = people.filter((p) => p.id !== person.id && p.covers.some((c) => c.source.documentId === cover.source.documentId))
    .map((p) => sameName(p.name, person.name) ? `another household member named ${p.name}` : p.name);
  if (!others.length) return null;
  const sum = cover.sumInsured;
  const ownSum = sum == null ? null : cover.currency ? money(sum, cover.currency)
    : `${sum.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(sum) ? 0 : 2, maximumFractionDigits: 2 })} (currency not stated)`;
  const note = sharedPolicyNote([person.name, ...others], person, [[{ ownerId: person.id, amount: ownSum }]]);
  if (!note) return null;
  // The row text says a figure the way shortFigure does ("$100,000 (currency not stated)" when its page states none).
  const asRows = sum == null ? null : money(sum, cover.currency) + (cover.currency ? "" : " (currency not stated)");
  if (asRows && rows.every((r) => shortFigure(r).text === asRows)) return null;
  // Every row names THIS person, and no one else ("for employee Daniel Tan" on Daniel's card): no amount can be read as
  // someone else's, so the doubt is not added (TE2 round 36 #3). A row naming no one, another person, or two, keeps the
  // sentence: a figure printed for someone else under this card is the case it exists for (Critic #955 MED 1).
  const own = nameKey(person.name), otherNames = people.filter((p) => p.id !== person.id).map((p) => nameKey(p.name)).filter(Boolean);
  // A row whose own line gives its figure to each insured person is this person's too (TE2 on #1481).
  const ownRow = (r: (typeof rows)[number]) => { if (r.eachPerson || (lineNames(r.source?.excerpt, people.map((p) => p.name)) === person.name.normalize("NFKC").trim() && !people.some((p) => p.id !== person.id && sameName(p.name, person.name)))) return true; const q = ` ${nameKey(`${r.benefit} ${r.qualifier ?? ""}`)} `; return !!own && q.includes(` ${own} `) && !otherNames.some((n) => n !== own && q.includes(` ${n} `)); };
  // A row that shows only "See the page" (no amount, no share, no "As charged" or "Not covered" verdict) cannot be read
  // as someone else's figure, so it does not decide (TE2 round 38 #5: a family plan's "Annual premium for all insured
  // persons, no figure printed" kept the doubt beside a limit printed "for Wei Lim"). An "As charged" or "Not covered" row
  // still does: it says what is paid, and may say it for someone else.
  const amountRow = (r: SummaryRow) => r.figure.kind !== "none" || !!r.figure.share || r.pays === "as_charged" || r.pays === "not_covered";
  if (rows.filter(amountRow).every(ownRow)) return null;
  // A home's, a car's or a pet's amounts are no one person's.
  const things = new Set(rows.filter(amountRow).map((r) => r.thing));
  if (things.size === 1 && [...things][0]) return `Shared with ${namesList(note.others)}. ${thingWords[[...things][0]!]}`;
  // Everyone on the document holds one cover on it with this same sum, and no amount row names a person or a role: the
  // sum is printed alike for all of them, so "may be for X rather than Y" says nothing (TE2 round 45 #5: a joint home
  // policy's S$80,000 under both names). Whether it is one limit or one each is not said: the table does not tell.
  const onDoc = people.map((p) => p.covers.filter((c) => c.source.documentId === cover.source.documentId)).filter((cs) => cs.length);
  const sameSum = sum != null && onDoc.every((cs) => cs.length === 1 && cs[0].sumInsured === sum && cs[0].currency === cover.currency);
  const names = people.map((p) => nameKey(p.name)).filter(Boolean);
  const namesSomeone = (r: SummaryRow) => { const q = ` ${nameKey(`${r.benefit} ${r.qualifier ?? ""}`)} `; return names.some((n) => q.includes(` ${n} `)) || ROLE.test(q); };
  if (sameSum && note.ownSum && !rows.filter(amountRow).some(namesSomeone))
    return `Shared with ${namesList(note.others)}. The ${note.ownSum} sum insured is printed for ${onDoc.length > 2 ? "each of them" : "both"}.`;
  return sharedPolicyText(note, person.name, "an amount listed below");
}
