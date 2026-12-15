// Wording for a premium that covers more than one person but is counted once, under one of them (a shared certificate
// or family plan with one premium). The amount stays where the premium summary counts it; these lines only say that
// it is shared, so no one reads it as one person's own cost or as "another family member's policy" (TE2 round 21).

const FALLBACK = "another family member";

const andList = (xs: string[]) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);

/** The headline for a person whose only premium is counted under someone else. Both ways the summary finds that are one
 * premium for a policy this person is on: a premium filed under another member for the same document or policy, or one
 * filed under no one on a policy they share, counted under its holder or first-linked member (never a printed payer, so
 * never "paid by"). An unknown owner is "another family member", never a made-up name, and is said beside named ones. */
export function sharedElsewhereHeadline(name: string, elsewhere: { name: string; owner: string }[]): string {
  const owners = [...new Set(elsewhere.map((c) => c.owner).filter((o) => o && o !== name))];
  const known = owners.filter((o) => o !== FALLBACK), unknown = owners.length > known.length || !owners.length;
  const one = new Set(elsewhere.map((c) => c.name)).size <= 1;
  const who = andList(unknown ? [...known, FALLBACK] : known);
  const where = !known.length ? "their total" : andList([...known.map((o) => o + "’s"), ...(unknown ? [FALLBACK + "’s"] : [])]) + (known.length + (unknown ? 1 : 0) === 1 ? " total" : " totals");
  return "No separate premium: " + name + "’s cover shares " + (one ? "a premium" : "premiums") + " with " + who + ". " + (one ? "It is" : "They are") + " counted once, in " + where + " (see “Not counted in the total” below).";
}

type PersonLike = { id: string; display_name: string; premiums: { countedElsewhere?: { name: string; owner: string; paid?: true }[] } };

/** The other people whose premium is counted in this person's total. */
export function sharedWith(person: PersonLike, people: PersonLike[]): string[] {
  return [...new Set(people.filter((p) => p.id !== person.id && p.display_name !== person.display_name
    && (p.premiums.countedElsewhere ?? []).some((c) => c.owner === person.display_name)).map((p) => p.display_name))];
}

/** The line under a total that includes a premium shared with other people. */
export function sharedWithLine(names: string[]): string | null {
  if (!names.length) return null;
  return "This total includes a premium that also covers " + andList(names) + ". It is counted once, here, not again under " + (names.length === 1 ? "their name" : "their names") + ".";
}
