// "Not in my family" can be taken back after its notice has gone: the document card lists the names with Undo, and
// Coverage sends a name that is already in the family to that card instead of asking to add them again (TE2
// new-household round 24). Run: npm run family:undo-not-family-test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sameNameInFamily } from "../../lib/family/same-name";

const ok = (name: string, fn: () => void) => { fn(); console.log("ok -", name); };

ok("same name: spacing and case aside, never a part of a name", () => {
  assert.equal(sameNameInFamily("Ong  Bee Lian ", ["Tan Ah Kow", "ong bee lian"]), true);
  assert.equal(sameNameInFamily("Bee Lian", ["Ong Bee Lian"]), false);
  assert.equal(sameNameInFamily("", ["Ong Bee Lian"]), false);
  assert.equal(sameNameInFamily("Someone Else", []), false);
});
ok("API: each document lists the dismissed names it still prints, and only when the table exists", () => {
  const route = readFileSync("app/api/policies/route.ts", "utf8");
  assert.match(route, /FROM policy_name_dismissals nd WHERE nd\.policy_id=p\.id AND nd\.account_id=p\.account_id/);
  assert.match(route, /EXISTS\(SELECT 1 FROM policy_detected_people pd WHERE pd\.policy_id=p\.id AND pd\.account_id=p\.account_id AND \$\{nameKeySql\("pd\.detected_name"\)\}=nd\.name_key\)/);
  assert.match(route, /: "'\[\]'::json"\} AS dismissed_names/);
});
ok("Documents: the line with Undo for the owner only; Undo takes the answer back through the same route", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  const line = page.slice(page.indexOf('data-testid="not-family-names"') - 80, page.indexOf("</p>}", page.indexOf('data-testid="not-family-names"')));
  assert.match(line, /canManage && <>/);
  assert.match(line, /putBackName\(policy\.id, name\)/);
  const put = page.slice(page.indexOf("async function putBackName"), page.indexOf("async function undoMarkNotFamily"));
  assert.match(put, /postNotFamily\(policyId, detectedName, false\)/);
  assert.match(put, /await refresh\(\)/);
});
ok("Coverage: a family name marked not in the family is sent to its document, not asked to be added again", () => {
  const card = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(card, /sameNameInFamily\(c\.person,data\.people\.map\(p=>p\.name\)\)/);
  assert.match(card, /`\/policies#doc-\$\{encodeURIComponent\(c\.source\.documentId\)\}`/);
  assert.match(card, /On this document, but not counted for anyone in your family\. \{canUpload\?/);
  assert.match(card, /The household owner can change who it covers on Documents\./);
});
