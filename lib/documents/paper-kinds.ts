/**
 * Which read documents tell a household something on an empty page (TE2 round 78 #3, Critic on PR 1189). Plain lists, so
 * client pages can use them; scripts/policies/read-not-confirmed-test.ts pins them to the server's own lists
 * (lib/documents/messy.ts, lib/family/opening-person.ts NOT_A_POLICY_ROLES, the reference roles in fact-check.ts).
 */
/** Letters, claim decisions, bills, screenshots, notes and claim forms or receipts: never a policy, its dates or its premium. */
export const CORRESPONDENCE_ROLES: readonly string[] = ["insurer_letter", "claim_decision", "medical_bill", "app_screenshot", "personal_notes", "claim_form", "claim_receipt"];
/** Payment papers: they print a premium, never a policy's end or maturity dates. */
export const PAYMENT_PAPER_ROLES: readonly string[] = ["premium_receipt", "renewal_statement", "annual_statement"];
/** Wordings, summaries, guides, brochures, illustrations and welcome letters: the product's terms, never one person's
 * schedule, dates or premium. A person with only these still needs a schedule uploaded. */
export const REFERENCE_PAPER_ROLES: readonly string[] = ["policy_wording", "product_summary", "benefit_guide", "brochure", "policy_illustration", "claim_form", "welcome_letter"];

/** A read document that could print a person's policy dates: a schedule, certificate or a paper whose kind is not known. */
export function mayPrintPolicyDates(role: string | null | undefined): boolean {
  return !role || ![...CORRESPONDENCE_ROLES, ...PAYMENT_PAPER_ROLES, ...REFERENCE_PAPER_ROLES].includes(role);
}
/** A read document that could print a premium: those above, and payment papers. */
export function mayPrintPremium(role: string | null | undefined): boolean {
  return !role || ![...CORRESPONDENCE_ROLES, ...REFERENCE_PAPER_ROLES].includes(role);
}
/** The roles that can't print a person's policy dates, for SQL. */
export const NO_POLICY_DATES_ROLES: readonly string[] = [...new Set([...CORRESPONDENCE_ROLES, ...PAYMENT_PAPER_ROLES, ...REFERENCE_PAPER_ROLES])];
/** The roles that can't print a premium, for SQL. */
export const NO_PREMIUM_ROLES: readonly string[] = [...new Set([...CORRESPONDENCE_ROLES, ...REFERENCE_PAPER_ROLES])];
