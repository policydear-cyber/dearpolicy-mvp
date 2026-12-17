/** A payment document that lists several policies, each with its own person ("Annual Policy Statement": LUM-1001 Mei
 * S$45 monthly, LUM-1002 Daniel S$1,020 yearly), prints no insured people of its own, so each payment's name is matched
 * here instead (TE2 round 40 #1: three printed premiums, no premium record, and chat said "no premium amounts are printed").
 * Only on a payment document, only a name the page itself prints, and only a name that is one household member: a name
 * that could be two members, or none, is left unlinked, never guessed. Any insurer; no database. */
import { normalizePersonName } from "@/lib/insurance";
import { findFamilyMatchWithKind } from "@/lib/policies/linking";

type FamilyCandidate = Parameters<typeof findFamilyMatchWithKind>[1][number];
type NamedPayment = { insuredPersonName?: string | null; amount?: number | null };

const words = (s: string) => s.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}'’]+/u).filter(Boolean);

/** Every word of the name is printed on the document. */
export function namePrinted(name: string, printedText: string): boolean {
  const printed = new Set(words(printedText));
  const own = words(name);
  return own.length > 0 && own.every((w) => printed.has(w));
}

/** Each payment of a payment document whose name is a household member and is not one of the document's own insured
 * people (those are linked with the person). Partial matches ("Daniel" for "Daniel Okafor") stand only when no other
 * payment's name lands on the same member by a different name. */
export function statementPaymentMembers<P extends NamedPayment, M extends FamilyCandidate>(args: {
  payments: P[]; insuredNames: string[]; family: M[]; printedText: string; /** name-dismissals nameKey form */ dismissed?: Set<string>;
}): { payment: P; member: M }[] {
  const own = new Set(args.insuredNames.map((n) => normalizePersonName(n)));
  const named = args.payments.filter((p) => p.amount != null && p.insuredPersonName && !own.has(normalizePersonName(p.insuredPersonName))
    && !args.dismissed?.has(p.insuredPersonName.trim().replace(/\s+/g, " ").toLowerCase()) && namePrinted(p.insuredPersonName, args.printedText));
  const found = named.map((p) => ({ payment: p, hit: findFamilyMatchWithKind(p.insuredPersonName!, args.family) }));
  const namesPerMember = new Map<string, Set<string>>();
  for (const f of found) if (f.hit) {
    const set = namesPerMember.get(f.hit.member.id) ?? new Set<string>();
    set.add(normalizePersonName(f.payment.insuredPersonName!)); namesPerMember.set(f.hit.member.id, set);
  }
  return found.filter((f) => f.hit && (f.hit.kind === "exact" || namesPerMember.get(f.hit.member.id)!.size === 1))
    .map((f) => ({ payment: f.payment, member: f.hit!.member }));
}
