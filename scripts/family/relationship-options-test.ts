// The Family page's relationship choices must be read by the chat's memberRelation as what the household picked:
// an in-law never becomes a parent, child or sibling-in-law of the wrong kind, and no choice becomes "self".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { memberRelation } from "../../lib/claims/person";

const page = readFileSync("app/family/page.tsx", "utf8");
const list = page.match(/const RELATIONSHIPS = (\[[^\]]*\]);/);
assert.ok(list, "RELATIONSHIPS list found");
const options: string[] = JSON.parse(list![1]);
const want: Record<string, string> = {
  self: "self", spouse: "spouse", parent: "parent", child: "child", sibling: "sibling", grandparent: "grandparent",
  "parent-in-law": "parent_in_law", "son-in-law": "child_in_law", "daughter-in-law": "child_in_law", helper: "helper", dependant: "dependant", other: "other",
};
let n = 0;
for (const r of options) {
  const { relation, gender } = memberRelation(r, null);
  if (r === "grandchild") assert.ok(!["self", "spouse", "parent", "child", "sibling"].includes(relation), `grandchild read as ${relation}`);
  else { assert.ok(r in want, `no expectation for ${r}`); assert.equal(relation, want[r], `${r} read as ${relation}`); }
  if (r === "son-in-law") assert.equal(gender, "m");
  if (r === "daughter-in-law") assert.equal(gender, "f");
  n++;
}
for (const r of ["helper", "grandchild", "parent-in-law", "son-in-law", "daughter-in-law"]) assert.ok(options.includes(r), `${r} offered`);
assert.match(page, /r === "helper" \? "Domestic helper"/);
// Labels: first letter capitalised, so "Daughter-in-law"; never the raw "other" for a grandchild.
assert.match(page, /r\.charAt\(0\)\.toUpperCase\(\) \+ r\.slice\(1\)/);
console.log(`relationship options: ${n} checked`);
