/** A takaful certificate prints its person as "Person Covered:" / "Covered Person:" and its holder as "Participant:":
 * it is a personal certificate, not a document of no one (TE2 round 53 #1). Generic takaful wording, which says
 * "the Participant shall ..." throughout, is still never read as one person's particulars.
 *   node --import tsx scripts/documents/takaful-labels-test.ts */
import assert from "node:assert/strict";
import { plausibleRole, factCheckExtraction } from "../../lib/documents/fact-check";
import { PolicyExtractionSchema } from "../../lib/ai/extract-policy";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

const certificate = (labels: string) => `Kenari Takaful Berhad
Family Takaful Certificate
Certificate No.: KT-4471-0921
${labels}
Plan: Kenari Life Shield
Takaful Benefit: Death and Total and Permanent Disability RM500,000
Contribution: RM210.00 monthly
Coverage Period: 1 March 2026 to 28 February 2054`;

test("'Person Covered:' and 'Participant:' labels make it a certificate", () => {
  assert.equal(plausibleRole("certificate", certificate("Participant: Rania Haddad\nPerson Covered: Rania Haddad")), "certificate");
});
test("'Covered Person:' alone", () => {
  assert.equal(plausibleRole("certificate", certificate("Covered Person: Rania Haddad")), "certificate");
});
test("'Name of Person Covered' without a colon", () => {
  assert.equal(plausibleRole("certificate", certificate("Name of Person Covered   Rania Haddad")), "certificate");
});
test("a personal schedule with the same labels keeps its role", () => {
  assert.equal(plausibleRole("personal_schedule", certificate("Participant: Rania Haddad\nPerson Covered: Rania Haddad").replace("Family Takaful Certificate", "Certificate Schedule")), "personal_schedule");
});
test("generic takaful wording is still not particulars", () => {
  const wording = `Kenari Takaful Berhad
Family Takaful Policy Wording - Terms and Conditions
1. The Participant shall pay the Contribution when due. The Person Covered must be resident in Malaysia.
2. The Certificate No. is shown on the certificate issued to the Participant.
3. We will pay the Takaful Benefit on the death of the Person Covered.`;
  assert.equal(plausibleRole("policy_wording", wording), "policy_wording");
  assert.equal(plausibleRole("certificate", wording), null);
});
test("the old labels still work", () => {
  assert.equal(plausibleRole("certificate", certificate("Life Assured: Rania Haddad")), "certificate");
});
// Critic on PR 1057: the same labels are glossary entries and form blanks; a reference document keeps its role.
test("a takaful glossary keeps its wording role", () => {
  const glossary = `Family Takaful Policy Wording\nDefinitions\nParticipant: means the person who contributes under this Certificate.\nCovered Person: the person named in the Certificate No. shown in the schedule.`;
  assert.equal(plausibleRole("policy_wording", glossary), "policy_wording");
  assert.equal(plausibleRole("certificate", glossary), null);
});
test("a claim form's blank field keeps its role", () => {
  const form = `Takaful Claim Form\nName of Participant: ____________\nCertificate No.: ____________\nPerson Covered: ..........`;
  assert.equal(plausibleRole("claim_form", form), "claim_form");
  assert.equal(plausibleRole("certificate", form), null);
});
test("'Participant: any person aged 18 to 60' keeps the summary's role", () => {
  const summary = `Product Summary\nParticipant: any person aged 18 to 60.\nSee your Certificate Number on the certificate.`;
  assert.equal(plausibleRole("product_summary", summary), "product_summary");
});
test("a brochure's sample certificate keeps its role unless it names the document's own insured person", () => {
  const brochure = `Kenari Life Shield brochure\nSample certificate\nParticipant: Mei Tan\nCertificate No. 12345`;
  assert.equal(plausibleRole("brochure", brochure), "brochure");
  assert.equal(plausibleRole("brochure", brochure, undefined, [], ["Rania Haddad"]), "brochure");
  assert.equal(plausibleRole("brochure", brochure, undefined, [], ["Mei Tan"]), null);
});
test("an upper-case certificate value counts", () => {
  assert.equal(plausibleRole("certificate", certificate("PARTICIPANT: RANIA HADDAD")), "certificate");
});
test("a takaful contribution receipt keeps its payment role", () => {
  assert.equal(plausibleRole("premium_receipt", `Kenari Takaful Berhad\nTax Invoice\nContribution: RM210.00\nCertificate No.: KT-4471-0921`), "premium_receipt");
});
// TE2 on PR 1057: a takaful plan's premium is its "contribution"; it was dropped as "not printed in this document".
const withPremium = (frequency: string) => PolicyExtractionSchema.parse({
  documentType: "Certificate", documentRole: "certificate", documentNotes: [], insurer: "Kenari Takaful Berhad", productName: "Kenari Life Shield", productsMentioned: [],
  policyNumber: "KT-4471-0921", groupPolicyNumber: null, policyType: "Life", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: "Rania Haddad", relationshipHint: "self", coverages: [] }],
  referenceCoverages: [], premium: { amount: 210, currency: "MYR", frequency }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const premiumKept = (text: string, frequency = "monthly") => factCheckExtraction(withPremium(frequency), [{ pageNumber: 1, text }]).extraction.premium;
test("a contribution line is the premium", () => {
  const p = premiumKept(certificate("Participant: Rania Haddad").replace("Contribution: RM210.00 monthly", "Monthly contribution: RM210.00"));
  assert.equal(p.amount, 210); assert.equal(p.frequency, "monthly");
});
test("a contribution table's heading is a premium heading", () => {
  assert.equal(premiumKept(certificate("Participant: Rania Haddad").replace("Contribution: RM210.00 monthly", "Contribution table (monthly):\nKenari Life Shield RM210.00")).amount, 210);
});
test("a contribution line's printed frequency is checked", () => {
  assert.equal(premiumKept(certificate("Participant: Rania Haddad").replace("Contribution: RM210.00 monthly", "Monthly contribution: RM210.00"), "yearly").frequency, null);
});
test("control: a benefit amount is still not a premium", () => {
  assert.equal(premiumKept(certificate("Participant: Rania Haddad").replace("Contribution: RM210.00 monthly", "Funeral benefit: RM210.00")).amount, null);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`takaful labels: ${passed} passed`);
