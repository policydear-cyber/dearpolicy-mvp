/**
 * "Is my wife covered for critical illness?": "my wife" is who is asked about, never the thing looked for in the documents
 * (TE2 #901 HIGH: the owner got "didn't find anything about wife in Ah Kow's documents" although his CI S$70,000 is on file).
 * Scripted: withoutKin on its own, plus a source pin that both word searches in policy-answer.ts run on it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withoutKin } from "../../lib/chat/policy-answer";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("ok - " + name); } catch (e) { fail++; console.log("FAIL - " + name + "\n" + (e as Error).message); } };
const words = (s: string): string[] => [...(withoutKin(s).toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? [])];

t("a family word after my/our/his/her/their/your is dropped", () => {
  for (const [q, gone] of [["Is my wife covered for critical illness?", "wife"], ["Does our son's plan pay for dengue?", "son"], ["Is my mother-in-law covered for falls?", "mother-in-law"],
    ["Are my grandchildren covered?", "grandchildren"], ["Is her husband covered for stroke?", "husband"], ["Does my late father's policy pay out?", "father"], ["Is my helper covered for accidents?", "helper"]] as const) {
    assert.ok(!words(q).some((w) => w.startsWith(gone.split("-")[0])), q + " -> " + words(q).join(" "));
  }
  assert.deepEqual(words("Is my mother-in-law covered for falls?").filter((w) => /law|in-/.test(w)), [], "no stray -in-law left");
});
t("the thing asked keeps its words", () => {
  assert.ok(words("Is my wife covered for critical illness?").includes("critical"));
  assert.ok(words("Is there a child education benefit?").includes("child"), "child benefit is a thing");
  assert.ok(words("Does the plan pay a spouse benefit?").includes("spouse"), "spouse benefit is a thing");
  assert.ok(words("What is the family deductible?").includes("family"), "family deductible is a thing");
  assert.ok(words("Is my son covered for childbirth?").includes("childbirth"), "childbirth is not 'child'");
});
t("wiring (source-pinned): both word searches read the question without family words", () => {
  const src = readFileSync("lib/chat/policy-answer.ts", "utf8");
  assert.match(src, /const words = \[\.\.\.new Set\(\(withoutKin\(askedText\)\.toLowerCase\(\)/);
  assert.match(src, /let rest = withoutKin\(askedText\)\.toLowerCase\(\);/);
});
console.log(`kin-not-benefit: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
