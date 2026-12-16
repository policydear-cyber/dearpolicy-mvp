/**
 * Coverage's benefit-table view lists each person's covers, and a cover printed on a document that names several people
 * in the household (a group certificate, a family plan) carries the document's own benefit lines under every one of them.
 * A line printed once for the whole document, or for another person on it, then sits under this person's name. The card
 * says whom else the cover is shared with and this person's own sum, as Benefits does (lib/policies/shared-policy.ts), so
 * a figure printed for someone else is never read as theirs. It changes no figure. Any insurer, any market: names and sums
 * come from the household's own table. Pure: safe for client components.
 */
import { money, shortFigure, type SummaryRow } from "@/lib/benefit-table/headline";
import { sameName, sharedPolicyNote, sharedPolicyText } from "@/lib/policies/shared-policy";

/** A name as a run of plain words, for "names this person" checks: case, punctuation and spacing aside. */
const nameKey = (s: string) => s.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

type CoverLike = { coverKey: string; sumInsured: number | null; currency: string | null; source: { documentId: string } };
type PersonLike = { id: string; name: string; covers: CoverLike[] };

/** The sentence a cover card shows, or null: the document names no one else in the household, or every amount listed
 * under the cover is this person's own sum (nothing there can be read as someone else's). Shared means another person
 * has any cover on the same document, whatever it is called there: a group certificate can read the employee's cover and
 * the spouse's under different names (Critic L2, TE #354). An own sum with no currency on its page is said as the
 * table says it, never with a bare "$" (Critic R374 L1). A namesake is named as another household member, so the
 * sentence never seems to name the person themself. */
export function sharedCoverText(people: PersonLike[], person: { id: string; name: string }, cover: CoverLike, rows: SummaryRow[]): string | null {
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
  const ownRow = (r: SummaryRow) => { const q = ` ${nameKey(`${r.benefit} ${r.qualifier ?? ""}`)} `; return !!own && q.includes(` ${own} `) && !otherNames.some((n) => n !== own && q.includes(` ${n} `)); };
  // A row that shows only "See the page" (no amount, no share, no "As charged" or "Not covered" verdict) cannot be read
  // as someone else's figure, so it does not decide (TE2 round 38 #5: a family plan's "Annual premium for all insured
  // persons, no figure printed" kept the doubt beside a limit printed "for Wei Lim"). An "As charged" or "Not covered" row
  // still does: it says what is paid, and may say it for someone else.
  const amountRow = (r: SummaryRow) => r.figure.kind !== "none" || !!r.figure.share || r.pays === "as_charged" || r.pays === "not_covered";
  if (rows.filter(amountRow).every(ownRow)) return null;
  return sharedPolicyText(note, person.name, "an amount listed below");
}
