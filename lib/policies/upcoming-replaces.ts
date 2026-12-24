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
