/** Home's example questions are worded for the person shown (new-household score round 20). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { askExamples } from "@/lib/home/ask-examples";

test("first person only for the viewer's own Home; with no person, the three general ones", () => {
  assert.deepEqual(askExamples(null, false), ["What can I claim for a broken arm?", "Am I covered if I'm hospitalised overseas?", "What do I do after a car accident?"]);
  assert.deepEqual(askExamples("  ", false), askExamples(null, false));
  assert.deepEqual(askExamples("Lee Wei Ming", true), ["What does my cover pay for?"]);
});

test("anyone else by name, with no 'I'", () => {
  const q = [...askExamples("Tan Ah Kow", false), ...askExamples("Tan Ah Kow", false, ["Personal Accident", "Hospitalisation", "Motor"])];
  assert.deepEqual(q, ["What does Tan Ah Kow’s cover pay for?", "What can Tan Ah Kow claim for a broken arm?", "Is Tan Ah Kow covered if hospitalised overseas?", "What should Tan Ah Kow do after a car accident?"]);
  for (const x of q) assert.doesNotMatch(x, /\bI\b|\bI'm\b|\bme\b|\bmy\b/i);
});

test("a person shown with documents but no cover card yet: one question about their cover, never a car accident or a broken arm (TE2 round 69 #5: a 9-year-old on a family floater)", () => {
  assert.deepEqual(askExamples("Ishaan Mehta", false, []), ["What does Ishaan Mehta’s cover pay for?"]);
  assert.deepEqual(askExamples("Rohan Mehta", true, []), ["What does my cover pay for?"]);
});

test("Home passes who is asking: the owner on their own (self) person only", () => {
  const page = readFileSync("app/page.tsx", "utf8");
  assert.match(page, /<HomeAsk memberId=\{active\?\.id\} name=\{name\} viewerIsPerson=\{role==="owner"&&active\?\.relationship==="self"\} kinds=\{covered\.map\(c=>c\.category\)\} noDocuments=\{personEmpty\}\/>/);
  assert.match(readFileSync("components/home-attention.tsx", "utf8"), /const examples = noDocuments \? \[\] : askExamples\(name, viewerIsPerson, kinds\);/);
});

test("examples come from the kinds of cover held, never one the person doesn't have (value audit, 16 Dec)", () => {
  assert.deepEqual(askExamples("Nur", false, ["Critical Illness"]), ["What does Nur get if diagnosed with cancer?"]);
  assert.deepEqual(askExamples("Nur", true, ["Critical Illness", "Early Critical Illness", "Hospitalisation"]), ["What do I get if I'm diagnosed with cancer?", "What do I get for an early-stage cancer?", "Am I covered if I'm hospitalised overseas?"]);
  assert.deepEqual(askExamples("Nur", false, ["Early Critical Illness"]), ["What does Nur get for an early-stage cancer?"], "early-stage cover only: never a question about every stage (Critic #934)");
  assert.deepEqual(askExamples("Nur", false, ["Hospitalisation", "Hospitalisation"]), ["Is Nur covered if hospitalised overseas?"], "one question per kind");
  assert.equal(askExamples("Nur", false, ["Hospitalisation", "Travel", "Motor", "Death", "Outpatient"]).length, 3, "at most three");
  assert.deepEqual(askExamples("Nur", false, ["Death"]), ["What does Nur’s cover pay on death?"], "never 'life cover': death cover may come from an accident plan (TE2 #934)");
  // Travel asks what the cover pays, never a benefit the policy may not have (TE2 round 48 #8: a flight delay).
  assert.deepEqual(askExamples("Nur", false, ["Travel"]), ["What does Nur’s travel cover pay for?"]);
  assert.deepEqual(askExamples("Nur", true, ["Travel"]), ["What does my travel cover pay for?"]);
  assert.deepEqual(askExamples("Nur", false, ["Savings"]), ["What does Nur’s cover pay for?"], "no matching example: one general question about their cover");
  assert.deepEqual(askExamples("Nur", false, []), askExamples("Nur", false), "no cover known yet: the same as no kinds passed");
  for (const k of ["Personal Accident", "Hospitalisation", "Critical Illness", "Outpatient", "Travel", "Motor", "Death", "Total Permanent Disability"])
    for (const x of askExamples("Tan Ah Kow", false, [k])) assert.doesNotMatch(x, /\bI\b|\bI'm\b|\bme\b|\bmy\b/i, x);
});

test("a person with no document on file gets no example questions (TE2 round 49 #6)", () => {
  const c = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(c, /const examples = noDocuments \? \[\] : askExamples\(name, viewerIsPerson, kinds\);/);
  assert.match(c, /\{examples\.length > 0 && <ul className="home-ask-examples"/);
});
