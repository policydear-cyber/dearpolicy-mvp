/** A takaful certificate prints its person as "Person Covered:" / "Covered Person:" and its holder as "Participant:":
 * it is a personal certificate, not a document of no one (TE2 round 53 #1). Generic takaful wording, which says
 * "the Participant shall ..." throughout, is still never read as one person's particulars.
 *   node --import tsx scripts/documents/takaful-labels-test.ts */
import assert from "node:assert/strict";
import { plausibleRole } from "../../lib/documents/fact-check";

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
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`takaful labels: ${passed} passed`);
