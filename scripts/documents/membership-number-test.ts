/** A membership-numbered certificate keeps its kind (TE2 round 58 #1): UK health plans and group schemes print
 * "Membership no." or "Member no." where others print a policy number, and the certificate role, its cover and its premium
 * were lost. A blank "Membership number: ____" on a form is still no one's particulars. Made-up text.
 *   node --import tsx scripts/documents/membership-number-test.ts */
import assert from "node:assert/strict";
import { plausibleRole } from "../../lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

const medical = "Albion Health\nMembership Certificate\nPolicyholder: Olivia Hart\nMembership no. AHP-4471902\nMembers covered: Olivia Hart, Leo Hart\nAnnual premium £1,284.60";
const scheme = "Northgate Group Life Scheme\nCertificate of Membership\nScheme no. GLS-2207\nMember: James Hart\nMember no. 008812\nBenefit: 4 x salary";

test("a membership certificate is a certificate", () => {
  assert.equal(plausibleRole("certificate", medical), "certificate");
  assert.equal(plausibleRole("personal_schedule", medical.replace("Membership Certificate", "Schedule")), "personal_schedule");
  assert.equal(plausibleRole("certificate", medical.replace("Membership no.", "Membership number:")), "certificate");
});
test("a scheme certificate naming its member by member number is a certificate", () => {
  assert.equal(plausibleRole("certificate", scheme, undefined, [], ["James Hart"]), "certificate");
});
test("without a number or a person it is still not one", () => {
  assert.equal(plausibleRole("certificate", medical.replace("Membership no. AHP-4471902\n", "")), null, "no number");
  assert.equal(plausibleRole("certificate", "Albion Health\nMembership Certificate\nMembership no. ______________\nPolicyholder: ______________"), null, "blank form");
  assert.equal(plausibleRole("certificate", scheme, undefined, [], []), null, "member label with no known insured");
});
test("a guide or wording that only mentions a membership number keeps its kind (Critic, PR 1085)", () => {
  assert.equal(plausibleRole("policy_wording", "Albion Health Policy Wording\nWhen you call, quote your member number.\nThe Insured Person is covered for eligible treatment."), "policy_wording");
  assert.equal(plausibleRole("brochure", "Albion Health brochure\nYour membership number arrives with your welcome pack.\nInsured person cover from day one. Apply today."), "brochure");
});
test("a super fund's annual member statement keeps its kind, and with it the cover it holds (TE2 round 59 #2)", () => {
  const sup = "Southern Cross Super\nAnnual Member Statement\nFor the year ended 30 June 2026\nMember: Daniel Nguyen\nMember number: 77120345\nYour insurance cover\nDeath cover AUD 450,000\nTPD cover AUD 450,000\nInsurance premiums deducted A$38.20 per month";
  assert.equal(plausibleRole("annual_statement", sup, undefined, [], ["Daniel Nguyen"]), "annual_statement");
  assert.equal(plausibleRole("annual_statement", sup.replace("Annual Member Statement", "Annual Benefit Statement"), undefined, [], ["Daniel Nguyen"]), "annual_statement");
  assert.equal(plausibleRole("personal_schedule", sup, undefined, [], ["Daniel Nguyen"]), "personal_schedule", "read as a schedule it keeps its cover too");
  assert.equal(plausibleRole("annual_statement", sup.replace("Annual Member Statement", "Member Guide"), undefined, [], ["Daniel Nguyen"]), null, "a guide is not a statement");
});
test("a member's filled-in claim form is particulars, not a reference document", () => {
  assert.equal(plausibleRole("claim_form", "Albion Health Claim Form\nPolicyholder: Olivia Hart\nMembership number: AHP-4471902"), null);
  assert.equal(plausibleRole("claim_form", "Albion Health Claim Form\nPolicyholder: ____________\nMembership number: ____________"), "claim_form");
});

console.log(`membership number: ${passed} passed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
