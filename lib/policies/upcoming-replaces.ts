/** Whether a premium that starts after today is the next premium of a policy already counted in the same person's total
 * (a renewal notice raising it from a date), so Premiums says it replaces that one and is never read as an extra cost
 * (TE2 round 129 #2: "leaves out CareFirst Shield at S$2,120 a year from 1 April 2027" beside the S$1,850 counted). The
 * same product name, and the same policy number when both print one (letters and digits, at least 5). Pure. */
type Premium = { product_name?: string | null; policy_number?: string | null; currency?: string | null };

const name = (p: Premium) => (p.product_name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const number = (p: Premium) => (p.policy_number ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

export function replacesCounted(next: Premium, counted: readonly Premium[]): boolean {
  if (!name(next)) return false;
  const same = counted.filter((c) => name(c) === name(next) && (c.currency ?? "") === (next.currency ?? ""));
  // Two counted policies of that product: which one it replaces is not known.
  if (same.length !== 1) return false;
  const a = number(next), b = number(same[0]);
  // Both print a number: it must be the same policy's. One prints none: the product name decides.
  return a && b ? a.length >= 5 && a === b : true;
}

/** A premium counted in another person's total, with the policy numbers and the currency it stands for when known. */
type Elsewhere = { name: string; owner: string; numbers?: readonly string[]; currency?: string | null };

/** Premiums that start after today, each by what it is (TE2 round 148 #1 and #2): the next premium of a policy counted in
 * this person's total (`replacing`); the next premium of a policy whose premium is counted in one other person's total
 * (`forOthers`, with that person: it was never in this total); any other (`starting`). The other person's policy is held
 * to the same rule as this person's own: the same product name, the same currency when both state one, and the same
 * policy number when both print one; two such policies, or two people, and whose it replaces is not known, so it only
 * "starts after today" (Critic on #1405: two people each holding the same product is ordinary). Order kept. Pure. */
export function upcomingKinds<T extends Premium>(upcoming: readonly T[], counted: readonly Premium[], countedElsewhere: readonly Elsewhere[]): { replacing: T[]; forOthers: { item: T; owner: string }[]; starting: T[] } {
  const replacing = upcoming.filter((u) => replacesCounted(u, counted));
  const numbers = (c: Elsewhere) => [...new Set((c.numbers ?? []).map((n) => number({ policy_number: n })).filter((n) => n.length >= 5))];
  const ownerOf = (u: T) => {
    if (!name(u)) return null;
    const same = countedElsewhere.filter((c) => c.name.trim().toLowerCase().replace(/\s+/g, " ") === name(u) && (!c.currency || !u.currency || c.currency === u.currency));
    const a = number(u);
    // Both print a number: it must be this policy's. One prints none: the product name decides, when it names one policy.
    const hits = same.filter((c) => !a || !numbers(c).length || (a.length >= 5 && numbers(c).includes(a)));
    if (!hits.length || new Set(hits.map((c) => c.owner)).size !== 1) return null;
    if (new Set(hits.map((c) => numbers(c).sort().join("|")).filter(Boolean)).size > 1) return null;
    return hits[0].owner;
  };
  const rest = upcoming.filter((u) => !replacing.includes(u));
  const forOthers = rest.flatMap((item) => { const owner = ownerOf(item); return owner ? [{ item, owner }] : []; });
  return { replacing, forOthers, starting: rest.filter((u) => !forOthers.some((f) => f.item === u)) };
}
