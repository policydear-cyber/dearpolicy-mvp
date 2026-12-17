/**
 * The prose gate's policy-kind check reads a person's name in place of "your": "Ann’s accident policy pays S$400,000"
 * about a figure the proof prints only for death cover is refused, as "Your accident policy pays…" already was (r7 chaos
 * seed 2, H3-S085: the sentence reached a detail line once a joint life cover counted as Death). Made-up text; no model.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { modelProseProblem } from "@/lib/chat/model-text";

const proof = "Death of the first life assured S$400,000. Hospital income S$150 per day.";
test("a named person's policy of the wrong kind is refused, like 'your'", () => {
  assert.equal(modelProseProblem("Your accident policy pays S$400,000 for this.", { proof }), "policy kind does not match the figure");
  assert.equal(modelProseProblem("Ann’s accident policy pays S$400,000 for this.", { proof }), "policy kind does not match the figure");
  assert.equal(modelProseProblem("Ann's travel policy pays S$400,000 for this.", { proof }), "policy kind does not match the figure");
});
test("the kind the proof ties to the figure stays", () => {
  assert.equal(modelProseProblem("Ann’s life policy pays S$400,000 on the first death.", { proof: proof + " Joint life policy." }), null);
});
