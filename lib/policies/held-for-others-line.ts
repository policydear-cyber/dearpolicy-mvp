/** What Premiums and Life stages say of a policy a family member holds for someone outside the family
 * (lib/policies/held-for-others.ts). Safe in the browser. */
export type HeldPremium = { name: string; holder: string; premium: string; open: boolean };
export function heldPremiumLine(h: HeldPremium): string {
  return `The premium for ${h.name} is not counted here, because the policy is not linked to anyone in the family. It names ${h.holder} as the one who holds it, and prints “${h.premium}”.`;
}
export type HeldEnd = { name: string; endsText: string; ended: boolean; open: boolean };
export function heldEndLine(h: HeldEnd, holder: string): string {
  // Until the owner answers whose it is, its insured may be one of the family under another spelling.
  if (h.open) return `${h.name} names ${holder} as the one who holds it, and is not linked to anyone in the family yet. It ${h.ended ? "ended" : "ends"} on ${h.endsText}.`;
  return `${holder} also holds ${h.name}, for someone who is not linked to the family. It ${h.ended ? "ended" : "ends"} on ${h.endsText}.`;
}
