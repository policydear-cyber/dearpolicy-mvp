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
  assert.match(w.step, /^To remove them, open it on Documents and take them off: tap Change beside their name and choose who that name is, or untick them under who it covers\. Then remove them here\./);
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
ok("an id is never left raw in the link", () => {
  assert.equal(removeLinkedWarning("Bee", 1, [doc("a b#c", "X")]).href, "/policies#doc-a%20b%23c");
});
ok("wired: the API sends each person's documents by their Documents name; the page uses the warning for text and link", () => {
  const route = readFileSync("app/api/family/route.ts", "utf8");
  assert.match(route, /documents: documentsOf\(m\.id\)/);
  assert.match(route, /JOIN policies p ON p\.id=pm\.policy_id AND p\.account_id=pm\.account_id AND p\.superseded_at IS NULL AND \$\{activePredicate\("p"\)\}/);
  const page = readFileSync("app/family/page.tsx", "utf8");
  assert.equal(page.split("removeLinkedWarning(").length - 1, 2);
  assert.doesNotMatch(page, /Untick them on/);
});
