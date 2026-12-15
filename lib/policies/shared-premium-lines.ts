// Wording for a premium that covers more than one person but is counted once, under one of them (a shared certificate
// or family plan with one premium). The amount stays where the premium summary counts it; these lines only say that
// it is shared, so no one reads it as one person's own cost or as "another family member's policy" (TE2 round 21).

const FALLBACK = "another family member";

const andList = (xs: string[]) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);

/** The headline for a person whose only premium is counted under someone else. */
export function sharedElsewhereHeadline(name: string, elsewhere: { name: string; owner: string }[]): string {
  const known = [...new Set(elsewhere.map((c) => c.owner).filter((o) => o && o !== FALLBACK && o !== name))];
  const one = new Set(elsewhere.map((c) => c.name)).size <= 1;
  const shares = name + "’s cover shares " + (one ? "a premium" : "premiums") + " with ", counted = ". " + (one ? "It is" : "They are") + " counted once, in ";
  if (!known.length) return "No separate premium: " + shares + "another family member" + counted + "their total (see “Not counted in the total” below).";
  const where = known.length === 1 ? known[0] + "’s total" : andList(known.map((o) => o + "’s")) + " totals";
  return "No separate premium: " + shares + andList(known) + counted + where + " (see “Not counted in the total” below).";
}

type PersonLike = { id: string; display_name: string; premiums: { countedElsewhere?: { name: string; owner: string }[] } };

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
