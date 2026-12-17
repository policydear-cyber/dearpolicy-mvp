// TE round 43 #3: a held-back detail is named in plain words (what, and in which document), never by the checker's own
// reason, and only for a gap in the passage of the person's own document. Source-level and pure; no model or database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OWNERSHIP_GAP } from "../../lib/chat/policy-answer";

let checks = 0;
const src = readFileSync("lib/chat/assertions.ts", "utf8");
const body = src.slice(src.indexOf("export function verifyAssertion("), src.indexOf("export function verifyAssertions("));
const reasons = [...body.matchAll(/return "([^"]+)"/g)].map((m) => m[1]);
assert.ok(reasons.length >= 20, "found the checker's reasons"); checks++;
// Whose document it is, or which version: never named to the household.
const ownership = ["an indicative estimate", "the cited document is not one of", "the cited document belongs to another household", "the cited document has been deleted",
  "the cited document has been replaced", "the cited document has not been released", "the assertion is about someone", "the cited document does not belong to this person",
  "the wording names someone else", "the cited version of the document is not recorded", "the document's current version is unknown", "the cited version is not the document's current version", "conflict: "];
for (const r of reasons) {
  const own = ownership.some((o) => r.startsWith(o));
  assert.equal(OWNERSHIP_GAP.test(r), own, r); checks++;
}
assert.equal(OWNERSHIP_GAP.test("conflict: two figures"), true, "a conflict has its own line"); checks++;
// Critic LOW on #1001: a meaning problem (meaningProblem's reasons) is about the person's own passage: it gets the plain line.
for (const r of ["the wording adds a condition the passage does not state", "the passage is a heading, not a figure"]) { assert.equal(OWNERSHIP_GAP.test(r), false, r); checks++; }
const pa = readFileSync("lib/chat/policy-answer.ts", "utf8");
assert.doesNotMatch(pa, /Some details were left out because/, "the checker's reasons are never shown"); checks++;
assert.match(pa, /otherGaps\.filter\(\(r\) => !OWNERSHIP_GAP\.test\(r\.reason\)\)/); checks++;
console.log(`left-out-plain-test: ${checks} checks passed`);
