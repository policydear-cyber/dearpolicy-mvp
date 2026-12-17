/** A takaful certificate names its person "Person Covered:" / "Covered Person:" and its holder "Participant:" (TE2 round
 * 53 #1): those labels are particulars, so the certificate keeps its personal role. Wording that only speaks of "the
 * Person Covered" never does. Scripted test. */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } }

const cert = (label: string) => `FAMILY TAKAFUL CERTIFICATE\nCertificate No.: FT-204417\n${label} Aisha Rahman\nNRIC: 880101-14-5522\nDeath: RM500,000\nMonthly Contribution: RM210.00`;

test("takaful particulars labels keep the personal role", () => {
  for (const label of ["Person Covered:", "Covered Person:", "Participant:", "Name of Person Covered:", "PERSON COVERED :"]) {
    assert.equal(plausibleRole("certificate", cert(label)), "certificate", label);
    assert.equal(plausibleRole("personal_schedule", cert(label).replace("FAMILY TAKAFUL CERTIFICATE", "FAMILY TAKAFUL SCHEDULE")), "personal_schedule", label);
  }
});
test("without such a label, as before: no particulars, no personal role", () => {
  assert.equal(plausibleRole("certificate", cert("Name")), null);
  assert.equal(plausibleRole("certificate", cert("Life Assured:")), "certificate");
});
test("a takaful wording that only speaks of the Person Covered and the Participant stays reference", () => {
  const wording = "FAMILY TAKAFUL POLICY WORDING\nDefinitions\nThe Person Covered means the person named in the Certificate. The Participant shall pay the Contribution. Certificate No. is printed on your certificate.";
  assert.equal(plausibleRole("policy_wording", wording), "policy_wording");
  assert.equal(plausibleRole("certificate", wording), null);
});
console.log(`takaful particulars: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
