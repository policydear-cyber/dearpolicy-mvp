/** A medical scheme's membership certificate keeps its kind when its member lines name the person, then the cover after a
 * separator, with the person's title (TE2 round 71 #2, South Africa: "Principal member: Mrs Thandi Nkosi - hospital cover:
 * unlimited…" and "Dependant: Lwazi Nkosi - …" lost the certificate's role, its hospital cards, its contribution and its
 * dates). The name must still be one of the document's own insured people. Made-up text.
 *   node --import tsx scripts/documents/scheme-member-role-test.ts */
import assert from "node:assert/strict";
import { plausibleRole } from "../../lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

const cert = (lines: string) => "Umoya Health Medical Scheme (fictitious)\nMembership Certificate\nMembership number: 88213407\nOption: Classic Saver\n" + lines + "\nMonthly contribution: R4 380.00";
const SA = cert("Principal member: Mrs Thandi Nkosi - hospital cover: unlimited at network hospitals\nDependant: Lwazi Nkosi - child dependant, hospital cover: unlimited");

test("the member lines with a title and a cover after a separator keep the certificate", () => {
  assert.equal(plausibleRole("certificate", SA, undefined, [], ["Thandi Nkosi", "Lwazi Nkosi"]), "certificate");
  assert.equal(plausibleRole("certificate", SA, undefined, [], ["Mrs Thandi Nkosi"]), "certificate", "the reader kept the title");
  assert.equal(plausibleRole("certificate", SA, undefined, [], ["Lwazi Nkosi"]), "certificate", "a dependant named on it");
  for (const sep of [" – hospital cover", ", hospital cover", " (principal)", "\tID 7501010000000", " | hospital cover"])
    assert.equal(plausibleRole("certificate", cert("Principal member: Mrs Thandi Nkosi" + sep), undefined, [], ["Thandi Nkosi"]), "certificate", sep);
  assert.equal(plausibleRole("certificate", cert("Main member: Dr. Thandi Nkosi - hospital cover: unlimited"), undefined, [], ["Thandi Nkosi"]), "certificate");
});
test("still never a person it doesn't name, or no person at all", () => {
  assert.equal(plausibleRole("certificate", SA, undefined, [], []), null, "no insured person read");
  assert.equal(plausibleRole("certificate", SA, undefined, [], ["Sipho Nkosi"]), null, "another person");
  assert.equal(plausibleRole("certificate", cert("Principal member: Mrs Thandi - hospital cover"), undefined, [], ["Thandi Nkosi"]), null, "only part of the name");
  assert.equal(plausibleRole("certificate", cert("Dependant: Child Dependant - hospital cover"), undefined, [], ["Lwazi Nkosi"]), null, "a class, not a person");
  assert.equal(plausibleRole("certificate", cert("Principal member: Mrs Thandi Nkosi - hospital cover").replace("Membership number: 88213407\n", ""), undefined, [], ["Thandi Nkosi"]), null, "no number");
});
test("a guide's sample member line never makes it a certificate, and a guide keeps its kind", () => {
  const guide = "Umoya Health Medical Scheme (fictitious)\nEMPLOYEE BENEFITS GUIDE\nGroup policy no. UH-1\nExample: Principal member: Mrs Thandi Nkosi - hospital cover: unlimited";
  assert.equal(plausibleRole("benefit_guide", guide, undefined, [], ["Thandi Nkosi"]), "benefit_guide");
});

console.log(`scheme member role: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
process.exit(failures.length ? 1 : 0);
