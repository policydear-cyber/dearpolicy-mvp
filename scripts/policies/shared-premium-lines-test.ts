// A premium shared by two insured people on one certificate is counted once, under one of them. The other is told the
// cover shares that premium (never "another family member's policy"), and the total it is counted in says it also
// covers them (TE2 new-household round 21, 15 Dec). Run: npm run policies:shared-premium-lines-test
import assert from "node:assert/strict";
import { sharedElsewhereHeadline, sharedWith, sharedWithLine } from "../../lib/policies/shared-premium-lines";

const ok = (name: string, fn: () => void) => { fn(); console.log("ok -", name); };
const at = (...owners: string[]) => owners.map((owner) => ({ name: "CI plan", owner }));
const person = (id: string, display_name: string, owners: string[] = []) => ({ id, display_name, premiums: { countedElsewhere: owners.map((owner) => ({ name: "CI plan", owner })) } });

ok("one owner: shares one premium, counted once in their total", () => {
  assert.equal(sharedElsewhereHeadline("Bea", at("Al", "Al")), "No separate premium. Shares a premium counted in Al’s total.");
});
ok("two owners: both named, both totals", () => {
  assert.equal(sharedElsewhereHeadline("Bea", at("Al", "Cy")), "No separate premium. Shares a premium counted in Al’s and Cy’s totals.");
});
ok("unknown owner: never a made-up name, never 'another family member's policy'", () => {
  const h = sharedElsewhereHeadline("Bea", at("another family member"));
  assert.equal(h, "No separate premium. Shares a premium counted in another family member’s total.");
  assert.doesNotMatch(h, /policy/);
  assert.equal(sharedElsewhereHeadline("Bea", []), h);
});
ok("two shared policies: premiums, they are", () => {
  assert.equal(sharedElsewhereHeadline("Bea", [{ name: "CI plan", owner: "Al" }, { name: "Life plan", owner: "Al" }]), "No separate premium. Shares premiums counted in Al’s total.");
});
ok("a named owner and an unknown one: both said (Critic LOW 2)", () => {
  assert.equal(sharedElsewhereHeadline("Bea", [{ name: "CI plan", owner: "Al" }, { name: "Life plan", owner: "another family member" }]), "No separate premium. Shares premiums counted in Al’s and another family member’s totals.");
});
ok("the payer's total names who else it covers, once each", () => {
  const al = person("1", "Al"), bea = person("2", "Bea", ["Al", "Al"]), cy = person("3", "Cy", ["Al"]), di = person("4", "Di", ["Ed"]);
  assert.deepEqual(sharedWith(al, [al, bea, cy, di]), ["Bea", "Cy"]);
  assert.deepEqual(sharedWith(bea, [al, bea, cy, di]), []);
  assert.deepEqual(sharedWith(al, [al]), []);
});
ok("a person is never said to share with themself", () => {
  const al = person("1", "Al", ["Al"]);
  assert.deepEqual(sharedWith(al, [al]), []);
});
ok("line under the total", () => {
  assert.equal(sharedWithLine([]), null);
  assert.equal(sharedWithLine(["Bea"]), "Includes a premium that also covers Bea.");
  assert.equal(sharedWithLine(["Bea", "Cy"]), "Includes a premium that also covers Bea and Cy.");
});
ok("also has a policy of their own with no premium printed: no 'No separate premium' (TE2 round 51 #1)", () => {
  assert.equal(sharedElsewhereHeadline("Tobi", [{ name: "Hospital plan", owner: "Ada" }], true), "Shares a premium counted in Ada’s total.");
  assert.equal(sharedElsewhereHeadline("Tobi", [{ name: "Hospital plan", owner: "Ada" }]), "No separate premium. Shares a premium counted in Ada’s total.");
});
