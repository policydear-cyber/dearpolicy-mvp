/** TE2 round 116 #1: an employer's "Group Dental Card" (a member's card of cover, with their name and card number) read as a
 * certificate lost that kind, because its title names no certificate, and with it the household's Dental tile. A cover's
 * card is the member's certificate; a credit, payment or loyalty card, and a card with no particulars, never are. Made-up
 * text; pure.
 *   node --import tsx scripts/documents/benefit-card-role-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

const reading = (role: "certificate" | "personal_schedule") => PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Harbourline Insurance (fictitious)", productName: null, productsMentioned: [],
  policyNumber: "GD-55120", groupPolicyNumber: null, policyType: "Dental", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const BODY = "\nInsured Person: Jason Lim\nPolicy No: GD-55120\nDental: up to S$500 a year at panel clinics";
const role = (title: string, body = BODY, read: "certificate" | "personal_schedule" = "certificate") =>
  factCheckExtraction(reading(read), [{ pageNumber: 1, text: "Harbourline Insurance (fictitious)\n" + title + body }], { roleFromReader: true }).extraction.documentRole;
let n = 0;
for (const title of ["Group Dental Card", "Medical Card", "Outpatient Panel Card", "Health Insurance Card", "Flexi Benefits Card", "GP Panel Card", "Hospitalisation Card"]) {
  assert.equal(role(title), "certificate", title); n++;
}
// Never a card that is not a cover's, and never a card with no person's particulars.
for (const title of ["Credit Card Statement", "Debit Card", "Gift Card Terms", "Loyalty Card"]) { assert.equal(role(title), null, title); n++; }
assert.equal(role("Group Dental Card", "\nDental: up to S$500 a year at panel clinics"), null, "no particulars"); n++;
// Critic, PR 1294: a schedule whose header mentions its card keeps its kind; a sentence about a card is no card's title.
for (const head of ["Policy Details\nYour medical card is enclosed", "Policy Summary\nYour insurance card will be sent separately", "Your Policy\nPlease carry your health card",
  "Welcome to Harbourline\nYour medical card and policy details", "Policy Details\nBenefits card: S$0 co-pay at panel clinics"]) {
  assert.equal(role(head, BODY, "personal_schedule"), "personal_schedule", head); n++;
}
assert.equal(role("Policy Details\nYour medical card is enclosed"), null, "a sentence about a card keeps no certificate"); n++;
// A schedule stays a schedule.
assert.equal(role("Policy Schedule", BODY, "personal_schedule"), "personal_schedule"); n++;
console.log(`benefit-card-role-test: ${n} passed`);
