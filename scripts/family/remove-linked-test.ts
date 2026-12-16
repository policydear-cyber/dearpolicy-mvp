// Removing someone still on a document: the warning names it, links to its card, and says the step that is really there
// (TE2 new-household round 23). Run: npm run family:remove-linked-test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { removeLinkedWarning } from "../../lib/family/remove-linked";

const ok = (name: string, fn: () => void) => { fn(); console.log("ok -", name); };
const doc = (id: string, name: string) => ({ id, name });

ok("one document: named, opened directly", () => {
  const w = removeLinkedWarning("Bee", 1, [doc("a-1", "Critical Illness Certificate")]);
  assert.equal(w.lead, "Bee is still on Critical Illness Certificate.");
  assert.match(w.step, /^To remove them, open it on Documents and take them off: tap Change beside their name and choose who that name is, or tap their name under who it covers to take them off\. Then remove them here\./);
  assert.equal(w.href, "/policies#doc-a-1");
  assert.equal(w.action, "Open Critical Illness Certificate");
});
ok("two or three documents: all named, the link opens the first", () => {
  const w = removeLinkedWarning("Bee", 2, [doc("a", "Shield"), doc("b", "Term Life")]);
  assert.equal(w.lead, "Bee is still on Shield and Term Life.");
  assert.match(w.step, /open each one on Documents/);
  assert.equal(w.href, "/policies#doc-a");
  assert.equal(w.action, "Go to Documents");
});
ok("names missing, or more than three: counted, never a partial list", () => {
  assert.equal(removeLinkedWarning("Bee", 2, [doc("a", "Shield")]).lead, "Bee is still on 2 documents.");
  assert.equal(removeLinkedWarning("Bee", 1, []).lead, "Bee is still on a document.");
  assert.equal(removeLinkedWarning("Bee", 1, []).href, "/policies");
  assert.equal(removeLinkedWarning("Bee", 4, ["a", "b", "c", "d"].map((x) => doc(x, x))).lead, "Bee is still on 4 documents.");
});
ok("the only person on a document: it can't be taken off them, so choose who it is for or delete it (TE2 PR 910 D1)", () => {
  const w = removeLinkedWarning("Wei", 1, [{ id: "a", name: "Shield", only: true }]);
  assert.equal(w.lead, "Wei is the only person on Shield.");
  assert.match(w.step, /^If it isn’t theirs, open it on Documents and choose who it is for instead, or delete it if it isn’t your family’s\. Then remove them here\./);
  assert.doesNotMatch(w.step, /Change beside|take them off/);
  const two = removeLinkedWarning("Wei", 2, [{ id: "a", name: "Shield", only: true }, { id: "b", name: "Term", only: true }]);
  assert.match(two.step, /^If they aren’t theirs, open each one on Documents/);
});
ok("a mix: both steps, each said for its kind of document", () => {
  const w = removeLinkedWarning("Wei", 2, [{ id: "a", name: "Shield", only: true }, { id: "b", name: "Family Plan" }]);
  assert.equal(w.lead, "Wei is still on Shield and Family Plan.");
  assert.equal(w.step, "To remove them, open each one on Documents. On Family Plan, others are on it too: tap Change beside their name and choose who that name is, or tap their name under who it covers to take them off. On Shield, they are the only person: choose who it is for instead, or delete it if it isn’t your family’s. Then remove them here. Saved answers that used their cover are then marked out of date when reopened.");
  const three = removeLinkedWarning("Wei", 3, [{ id: "a", name: "Shield", only: true }, { id: "b", name: "Family Plan" }, { id: "c", name: "Group Term" }]);
  assert.match(three.step, /On Family Plan and Group Term, others are on them too: .* On Shield, they are the only person: /);
  // More than 3 documents are not named, so the step stays general.
  const four = removeLinkedWarning("Wei", 4, [{ id: "a", name: "A", only: true }, { id: "b", name: "B" }, { id: "c", name: "C" }, { id: "d", name: "D" }]);
  assert.match(four.step, /Where others are on it too, tap Change beside their name.*Where they are the only person on it, choose who it is for instead, or delete it/);
});
ok("documents not known: the mixed wording, never a guess either way", () => {
  assert.match(removeLinkedWarning("Wei", 1, []).step, /Where others are on it too.*Where they are the only person on it/);
});
ok("an id is never left raw in the link", () => {
  assert.equal(removeLinkedWarning("Bee", 1, [doc("a b#c", "X")]).href, "/policies#doc-a%20b%23c");
});
ok("wired: the API sends each person's documents by their Documents name; the page uses the warning for text and link", () => {
  const route = readFileSync("app/api/family/route.ts", "utf8");
  assert.match(route, /documents: documentsOf\(m\.id\)/);
  assert.match(route, /only: d\.people <= 1/);
  assert.match(route, /count\(DISTINCT x\.family_member_id\) FROM policy_members x JOIN family_members fx ON fx\.id=x\.family_member_id AND fx\.account_id=x\.account_id AND \$\{activePredicate\("fx"\)\}/);
  assert.match(route, /JOIN policies p ON p\.id=pm\.policy_id AND p\.account_id=pm\.account_id AND p\.superseded_at IS NULL AND \$\{activePredicate\("p"\)\}/);
  const page = readFileSync("app/family/page.tsx", "utf8");
  assert.equal(page.split("removeLinkedWarning(").length - 1, 2);
  assert.doesNotMatch(page, /Untick them on/);
});
