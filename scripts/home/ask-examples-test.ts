/** Home's example questions are worded for the person shown (new-household score round 20). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { askExamples } from "@/lib/home/ask-examples";

test("first person only for the viewer's own Home, or with no person", () => {
  assert.deepEqual(askExamples("Lee Wei Ming", true), ["What can I claim for a broken arm?", "Am I covered if I'm hospitalised overseas?", "What do I do after a car accident?"]);
  assert.deepEqual(askExamples(null, false), askExamples("Lee Wei Ming", true));
  assert.deepEqual(askExamples("  ", false), askExamples("Lee Wei Ming", true));
});

test("anyone else by name, with no 'I'", () => {
  const q = askExamples("Tan Ah Kow", false);
  assert.deepEqual(q, ["What can Tan Ah Kow claim for a broken arm?", "Is Tan Ah Kow covered if hospitalised overseas?", "What should Tan Ah Kow do after a car accident?"]);
  for (const x of q) assert.doesNotMatch(x, /\bI\b|\bI'm\b|\bme\b|\bmy\b/i);
});

test("Home passes who is asking: the owner on their own (self) person only", () => {
  const page = readFileSync("app/page.tsx", "utf8");
  assert.match(page, /<HomeAsk memberId=\{active\?\.id\} name=\{name\} viewerIsPerson=\{role==="owner"&&active\?\.relationship==="self"\}\/>/);
  assert.match(readFileSync("components/home-attention.tsx", "utf8"), /const examples = askExamples\(name, viewerIsPerson\);/);
});
