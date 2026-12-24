/** A savings or investment plan (an endowment, an annuity, an investment-linked plan; lib/coverage/table-figures.ts
 * personKinds) pays out money at a date or as income: it is not cover against an event, so Home and Coverage say it is on
 * file, never "Covered" (TE2 round 95 #4: an income annuity; round 98 #1: an endowment for a child's education). */
export function planNotCover(category: string | null | undefined): boolean {
  // A kind Home has no tile for keeps its printed name ("Annuity", "Retirement Income"): an income or pension plan is on file too.
  return category === "Savings" || category === "Investment" || /\b(?:annuit(?:y|ies)|pensions?|retirement|endowment|maturity)\b/i.test(category ?? "");
}
