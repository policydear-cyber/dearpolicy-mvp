// A premium shared by two insured people on one certificate is counted once, under one of them. The other is told the
// cover shares that premium (never "another family member's policy"), and the total it is counted in says it also
// covers them (TE2 new-household round 21, 15 Dec). Run: npm run policies:shared-premium-lines-test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ownedForOthersLines, sharedElsewhereHeadline, sharedWith, sharedWithLine } from "../../lib/policies/shared-premium-lines";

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

// The policy owner or payer of someone else's policy is told where its premium is counted (TE2 round 147 #2).
const withItems = (id: string, display_name: string, items: { product_name?: string | null; paidBy?: string | null }[] = [], oneOff: { product_name?: string | null; paidBy?: string | null }[] = []) => ({ id, display_name, premiums: { items, oneOff } });
ok("the printed policy owner of a parent's policy is told whose total counts it", () => {
  const mum = withItems("2", "Lata Rao", [{ product_name: "Whole Life Guardian", paidBy: "Policy owner: Mira Rao" }, { product_name: "Hospital plan", paidBy: null }]);
  const mira = withItems("1", "Mira Rao");
  assert.deepEqual(ownedForOthersLines(mira, [mira, mum]), ["Whole Life Guardian: its policy owner is Mira Rao, and its premium is listed under Lata Rao."]);
  assert.deepEqual(ownedForOthersLines(mum, [mira, mum]), [], "the insured person gets no such line");
});
ok("a printed payer reads 'paid by'; a premium paid once counts too; an unnamed policy is 'A policy'", () => {
  const kid = withItems("2", "Ben Rao", [{ product_name: "Education plan", paidBy: "Paid by Mira Rao" }], [{ product_name: null, paidBy: "Policy owner: Mira Rao" }]);
  const mira = withItems("1", "Mira Rao");
  assert.deepEqual(ownedForOthersLines(mira, [mira, kid]), ["Education plan: paid by Mira Rao, and its premium is listed under Ben Rao.", "A policy: its policy owner is Mira Rao, and its premium is listed under Ben Rao."]);
});
ok("never 'counted in a total': a one-off or unstated-currency row is listed, not added up (Critic on #1365)", () => {
  const mira = withItems("1", "Mira Rao");
  const mum = withItems("2", "Lata Rao", [{ product_name: "Plan A", paidBy: "Policy owner: Mira Rao" }], [{ product_name: "Trip cover", paidBy: "Paid by Mira Rao" }]);
  const lines = ownedForOthersLines(mira, [mira, mum]);
  assert.equal(lines.length, 2);
  for (const line of lines) { assert.doesNotMatch(line, /counted in|total/); assert.match(line, /its premium is listed under Lata Rao\.$/); }
});
ok("never a guess: another name, a longer name, or two people with the same name give no line; a repeat is said once", () => {
  const mira = withItems("1", "Mira Rao"), twin = withItems("3", "Mira Rao");
  const mum = withItems("2", "Lata Rao", [{ product_name: "Plan A", paidBy: "Policy owner: Mira Rao" }, { product_name: "Plan A", paidBy: "Policy owner: Mira Rao" }, { product_name: "Plan B", paidBy: "Policy owner: Mira Rao Kumar" }, { product_name: "Plan C", paidBy: "Policy owner: Dev Rao" }]);
  assert.deepEqual(ownedForOthersLines(mira, [mira, mum]), ["Plan A: its policy owner is Mira Rao, and its premium is listed under Lata Rao."]);
  assert.deepEqual(ownedForOthersLines(mira, [mira, twin, mum]), []);
});
ok("Premiums says it only for a person with nothing of their own on file, in place of the upload ask", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.match(page, /const owned=mayBeLockedUnowned\(person\)&&!lockedUnowned&&!p\.reading&&!person\.applications\?ownedForOthersLines\(person,people\):\[\];\n  if\(owned\.length\) return <section/);
  assert.match(page, /owned\.map\(line=><p className="note premium-cost-line" data-testid="premium-owned-for-others" key=\{line\}>\{line\}<\/p>\)/);
});
