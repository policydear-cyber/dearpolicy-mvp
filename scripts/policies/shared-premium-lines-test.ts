// A premium shared by two insured people on one certificate is counted once, under one of them. The other is told the
// cover shares that premium (never "another family member's policy"), and the total it is counted in says it also
// covers them (TE2 new-household round 21, 15 Dec). Run: npm run policies:shared-premium-lines-test
import assert from "node:assert/strict";
import { sharedElsewhereHeadline, sharedWith, sharedWithLine } from "../../lib/policies/shared-premium-lines";

const ok = (name: string, fn: () => void) => { fn(); console.log("ok -", name); };
const at = (...owners: string[]) => owners.map((owner) => ({ name: "CI plan", owner }));
const person = (id: string, display_name: string, owners: string[] = []) => ({ id, display_name, premiums: { countedElsewhere: owners.map((owner) => ({ name: "CI plan", owner })) } });

ok("one owner: shares one premium, counted once in their total", () => {
  assert.equal(sharedElsewhereHeadline("Bea", at("Al", "Al")), "No separate premium: Bea’s cover shares a premium with Al. It is counted once, in Al’s total (see “Not counted in the total” below).");
});
ok("two owners: both named, both totals", () => {
  assert.equal(sharedElsewhereHeadline("Bea", at("Al", "Cy")), "No separate premium: Bea’s cover shares a premium with Al and Cy. It is counted once, in Al’s and Cy’s totals (see “Not counted in the total” below).");
});
ok("unknown owner: never a made-up name, never 'another family member's policy'", () => {
  const h = sharedElsewhereHeadline("Bea", at("another family member"));
  assert.match(h, /shares a premium with another family member\. It is counted once, in their total/);
  assert.doesNotMatch(h, /policy/);
  assert.equal(sharedElsewhereHeadline("Bea", []), h);
});
ok("two shared policies: premiums, they are", () => {
  assert.equal(sharedElsewhereHeadline("Bea", [{ name: "CI plan", owner: "Al" }, { name: "Life plan", owner: "Al" }]), "No separate premium: Bea’s cover shares premiums with Al. They are counted once, in Al’s total (see “Not counted in the total” below).");
});
ok("a named owner and an unknown one: both said (Critic LOW 2)", () => {
  assert.equal(sharedElsewhereHeadline("Bea", [{ name: "CI plan", owner: "Al" }, { name: "Life plan", owner: "another family member" }]), "No separate premium: Bea’s cover shares premiums with Al and another family member. They are counted once, in Al’s and another family member’s totals (see “Not counted in the total” below).");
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
  assert.equal(sharedWithLine(["Bea"]), "This total includes a premium that also covers Bea. It is counted once, here, not again under their name.");
  assert.equal(sharedWithLine(["Bea", "Cy"]), "This total includes a premium that also covers Bea and Cy. It is counted once, here, not again under their names.");
});
