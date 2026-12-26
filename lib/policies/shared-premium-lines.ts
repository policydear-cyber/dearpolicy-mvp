// Wording for a premium that covers more than one person but is counted once, under one of them (a shared certificate
// or family plan with one premium). The amount stays where the premium summary counts it; these lines only say that
// it is shared, so no one reads it as one person's own cost or as "another family member's policy" (TE2 round 21).

const FALLBACK = "another family member";

const andList = (xs: string[]) => xs.length <= 1 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs.at(-1);

/** The headline for a person whose only premium is counted under someone else. Both ways the summary finds that are one
 * premium for a policy this person is on: a premium filed under another member for the same document or policy, or one
 * filed under no one on a policy they share, counted under its holder or first-linked member (never a printed payer, so
 * never "paid by"). An unknown owner is "another family member", never a made-up name, and is said beside named ones. */
export function sharedElsewhereHeadline(name: string, elsewhere: { name: string; owner: string }[], ownMissing = false): string {
  const owners = [...new Set(elsewhere.map((c) => c.owner).filter((o) => o && o !== name))];
  const known = owners.filter((o) => o !== FALLBACK), unknown = owners.length > known.length || !owners.length;
  const one = new Set(elsewhere.map((c) => c.name)).size <= 1;
  const whose = [...known, ...(unknown ? [FALLBACK] : [])];
  // Short (DC 16 Dec: no over-explaining): that it is shared, and whose total counts it.
  // A person who also has a policy of their own with no premium printed, or a premium of their own paid once, is not told
  // "No separate premium": that policy is theirs, and the line or row below names it (TE2 round 51 #1, round 53 #3).
  return (ownMissing ? "" : "No separate premium. ") + "Shares " + (one ? "a premium" : "premiums") + " counted in " + andList(whose.map((o) => o + "’s")) + (whose.length === 1 ? " total." : " totals.");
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
  return "Includes a premium that also covers " + andList(names) + ".";
}

/** Under a total that counts the premium of a policy somebody outside the family holds, such as a child's plan held by the other
 * parent: it may not be this household's to pay (TE2 round 205 #2). */
export function heldOutsideLine(items: readonly { product_name?: string | null; heldOutside?: string }[]): string | null {
  const held = items.filter((i) => i.heldOutside);
  if (!held.length) return null;
  // Each with its own holder: two plans of two people are never said to be both of both's.
  const by = new Map<string, string[]>();
  for (const i of held) { const plans = by.get(i.heldOutside!) ?? [], plan = i.product_name?.trim() || "a policy"; if (!plans.includes(plan)) by.set(i.heldOutside!, [...plans, plan]); }
  return `Includes ${[...by].map(([who, plans]) => `${andList(plans)}, ${who}, who isn’t in your family`).join("; and ")}.`;
}

type OwnerLike = { id: string; display_name: string; premiums: { items: { product_name?: string | null; paidBy?: string | null }[]; oneOff: { product_name?: string | null; paidBy?: string | null }[] } };

/** For a person with no premium of their own on file: the premiums listed under other people whose document prints this
 * person as the policy owner or payer (the row's own "Policy owner: X" or "Paid by X", premium-owner.ts). Said in their
 * block, so the one who owns or pays for a parent's policy is never told "No premium found yet. Upload…" (TE2 round 147
 * #2). Only that printed line, matched whole, and only when one person in the family has that name: never a guess.
 * "Listed under", never "counted in X's total": a premium paid once, or one whose currency is not stated, is listed but
 * not added up, and the page says so beside it (Critic on #1365). */
export function ownedForOthersLines(person: OwnerLike, people: OwnerLike[]): string[] {
  if (people.filter((p) => p.display_name === person.display_name).length !== 1) return [];
  const lines: string[] = [];
  for (const other of people) {
    if (other.id === person.id) continue;
    for (const item of [...other.premiums.items, ...other.premiums.oneOff]) {
      const payer = item.paidBy === `Paid by ${person.display_name}`;
      if (!payer && item.paidBy !== `Policy owner: ${person.display_name}`) continue;
      const line = `${item.product_name ?? "A policy"}: ${payer ? "paid by" : "its policy owner is"} ${person.display_name}, and its premium is listed under ${other.display_name}.`;
      if (!lines.includes(line)) lines.push(line);
    }
  }
  return lines;
}
