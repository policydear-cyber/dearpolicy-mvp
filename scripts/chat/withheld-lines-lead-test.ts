/**
 * TE2 round 19 (found on #904): "Is <person> covered for hospital stays?" answered only "Here is what your documents say
 * that relates to this. Each line names the policy it comes from." with no line under it. The amount boundary
 * (enforceLiveChatMonetaryBoundary, claim context) had left out the only line, which stated an amount, and put its note
 * in the still-empty summary; the lead was then chosen from the observations it never touched, and the summary written
 * over the note. Now the lead needs a line still in the answer, and the note moves to the lines. Source-pinned: the
 * branch runs inside the database-backed workflow; the Test engineer checks the real route on a local stack.
 *   node --import tsx scripts/chat/withheld-lines-lead-test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { WITHHELD_FOUND_LEAD } from "@/lib/chat/monetary-boundary";

const workflow = readFileSync("lib/chat/workflow.ts", "utf8");
let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; void name; };
t("the related-lines lead is chosen only while one of those lines is still in the answer", () => {
  assert.match(workflow, /answer\.details\.some\(d=>observations\.includes\(d\)\)\?"Here is what your documents say that relates to this\. Each line names the policy it comes from\.":/);
  assert.doesNotMatch(workflow, /observations\.length\?"Here is what your documents say/);
});
t("the boundary's left-out note is kept as a line when the summary is written over it", () => {
  const at = workflow.indexOf("if(answer.summary===WITHHELD_SENTENCE_NOTE&&!answer.details.includes(WITHHELD_SENTENCE_NOTE))answer.details.push(WITHHELD_SENTENCE_NOTE);");
  const summary = workflow.indexOf("answer.summary=printedLines?printedLines.summary:");
  assert.ok(at > 0 && summary > at && summary - at < 800, "the note is moved just before the summary is written (only notIn between)");
  // The boundary runs before both (its call sits above them in the same branch).
  const boundary = workflow.lastIndexOf("enforceLiveChatMonetaryBoundary(answer,{claimContext:liveClaimContext(state.intent,answer,request.question)});", at);
  assert.ok(boundary > 0 && boundary < at);
});
t("a related line left out for its amount is never answered as not found (Critic #914 MED)", () => {
  const lead = workflow.indexOf('answer.details.some(d=>observations.includes(d))?"Here is what your documents say');
  const found = workflow.indexOf("observations.length&&answer.details.includes(WITHHELD_SENTENCE_NOTE)&&!(notIn&&NO_KIND_ON_FILE.test(notIn))?WITHHELD_FOUND_LEAD:");
  const notFound = workflow.indexOf("notIn?notIn:", found);
  const couldnt = workflow.indexOf("I couldn’t find a benefit in your documents that matches what you described", found);
  assert.ok(lead > 0 && found > lead && notFound > found && couldnt > found && found - lead < 600, "the withheld case is chosen before either not-found wording");
  assert.doesNotMatch(WITHHELD_FOUND_LEAD, /couldn[’']t find|doesn[’']t say|not (?:covered|found)|\$|\d/i);
});
t("no policy of the kind asked about on file: that true answer stands, never the found lead (TE2 #914 case A)", () => {
  // notIn is worked out before the summary, and its "no <kind> policy on file" wins over the found lead.
  const notIn = workflow.indexOf("const notIn=contracts.length&&state.intent!==\"claim\"?notInDocuments(");
  const summary = workflow.indexOf("answer.summary=printedLines?printedLines.summary:", notIn);
  assert.ok(notIn > 0 && summary > notIn && summary - notIn < 500);
  assert.match(workflow, /const NO_KIND_ON_FILE=\/\\bno \[\\w -\]\+ policy on file\\b\/;/);
  assert.ok(/\bno [\w -]+ policy on file\b/.test("Bee Lian has no hospital policy on file."));
});
console.log(`withheld lines lead: ${passed} passed, 0 failed`);
