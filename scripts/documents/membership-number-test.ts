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
test("a member's filled-in claim form is particulars, not a reference document", () => {
  assert.equal(plausibleRole("claim_form", "Albion Health Claim Form\nPolicyholder: Olivia Hart\nMembership number: AHP-4471902"), null);
  assert.equal(plausibleRole("claim_form", "Albion Health Claim Form\nPolicyholder: ____________\nMembership number: ____________"), "claim_form");
});

test("a group certificate printing only its scheme or plan number beside the member keeps its kind (TE2 round 58 #1)", () => {
  const only = "Northgate Group Life Scheme\nCertificate of Membership\nScheme no. GLS-2207\nMember: James Hart\nBenefit: 4 x salary";
  assert.equal(plausibleRole("certificate", only, undefined, [], ["James Hart"]), "certificate");
  assert.equal(plausibleRole("certificate", only.replace("Member: James Hart", "Employee name: James Hart")), "certificate");
  assert.equal(plausibleRole("certificate", only.replace("Scheme no.", "Plan No:").replace("Member: James Hart", "Policyholder: James Hart")), "certificate");
  // Still needs the number and a person.
  assert.equal(plausibleRole("certificate", only.replace("Scheme no. GLS-2207", "Scheme no. ____________"), undefined, [], ["James Hart"]), null, "blank scheme number");
  assert.equal(plausibleRole("certificate", only, undefined, [], []), null, "member label with no known insured");
  assert.equal(plausibleRole("certificate", only.replace("Scheme no. GLS-2207", "Quote your scheme number when you call"), undefined, [], ["James Hart"]), null, "mention only");
});
test("a group or HMO certificate numbered by its contract or card keeps its kind (TE2 round 61 #1)", () => {
  const hmo = "Bayanihan Health\nCertificate of Coverage\nGroup contract no. VHP-G-20931\nMember: Ana Reyes\nIn-patient P150,000\nOut-patient P20,000";
  assert.equal(plausibleRole("certificate", hmo, undefined, [], ["Ana Reyes"]), "certificate");
  assert.equal(plausibleRole("certificate", hmo.replace("Group contract no.", "Contract No:"), undefined, [], ["Ana Reyes"]), "certificate");
  assert.equal(plausibleRole("certificate", hmo.replace("Group contract no. VHP-G-20931", "Card no. 8812-0041"), undefined, [], ["Ana Reyes"]), "certificate");
  assert.equal(plausibleRole("certificate", hmo.replace("Group contract no. VHP-G-20931", "Contract no. ____________"), undefined, [], ["Ana Reyes"]), null, "blank contract number");
  assert.equal(plausibleRole("certificate", hmo.replace("Group contract no. VHP-G-20931", "Show your card number at the hospital"), undefined, [], ["Ana Reyes"]), null, "mention only");
  assert.equal(plausibleRole("benefit_guide", "Bayanihan Benefit Guide\nContract no. VHP-G-20931\nCard no. 8812-0041\nEmployee name: Jane Example (sample)\nWhat the plan pays"), "benefit_guide", "never takes a reference kind away");
});

test("a scheme or plan number never takes a reference document's kind away", () => {
  assert.equal(plausibleRole("policy_illustration", "Benefit Illustration\nLife Assured: James Hart\nPlan no. 77-1203\nProjected values at 4% a year"), "policy_illustration");
  assert.equal(plausibleRole("benefit_guide", "Northgate Benefit Guide\nScheme no. GLS-2207\nEmployee name: Jane Example (sample)\nWhat the scheme pays"), "benefit_guide");
});

console.log(`membership number: ${passed} passed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
