/** Home's example questions are worded for the person shown (new-household score round 20). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { askExamples, askWhose } from "@/lib/home/ask-examples";

test("first person only for the viewer's own Home, or with no person", () => {
  assert.deepEqual(askExamples("Lee Wei Ming", true), ["What does my cover pay for?"]);
  assert.deepEqual(askExamples("Lee Wei Ming", true, ["Personal Accident"]), ["What does my accident cover pay for?"]);
  assert.deepEqual(askExamples(null, false), askExamples("Lee Wei Ming", true));
  assert.deepEqual(askExamples("  ", false), askExamples("Lee Wei Ming", true));
});

test("anyone else by name, with no 'I'", () => {
  const q = askExamples("Tan Ah Kow", false, ["Personal Accident", "Hospitalisation", "Motor"]);
  assert.deepEqual(q, ["What does Tan Ah Kow’s accident cover pay for?", "What does Tan Ah Kow’s hospital cover pay for?", "What should Tan Ah Kow do after a car accident?"]);
  for (const x of q) assert.doesNotMatch(x, /\bI\b|\bI'm\b|\bme\b|\bmy\b/i);
});

test("Home passes who is asking: the owner on their own (self) person only", () => {
  const page = readFileSync("app/page.tsx", "utf8");
  assert.match(page, /<HomeAsk memberId=\{active\?\.id\} name=\{name\} viewerIsPerson=\{role==="owner"&&active\?\.relationship==="self"\} kinds=\{covered\.map\(c=>c\.category\)\} under18=\{active\?\.under_18===true\} noDocuments=\{personEmpty\|\|\(!covered\.length&&active\?\.cover_count===0\)\} saidDied=\{data\?\.saidDied===true\}\/>/);
  assert.match(readFileSync("components/home-attention.tsx", "utf8"), /const examples = noDocuments \? \[\] : askExamples\(name, viewerIsPerson, kinds, under18\);/);
});

test("examples come from the kinds of cover held, never one the person doesn't have (value audit, 16 Dec)", () => {
  assert.deepEqual(askExamples("Nur", false, ["Critical Illness"]), ["What does Nur get if diagnosed with cancer?"]);
  assert.deepEqual(askExamples("Nur", true, ["Critical Illness", "Early Critical Illness", "Hospitalisation"]), ["What do I get if I'm diagnosed with cancer?", "What do I get for an early-stage cancer?", "What does my hospital cover pay for?"]);
  assert.deepEqual(askExamples("Nur", false, ["Early Critical Illness"]), ["What does Nur get for an early-stage cancer?"], "early-stage cover only: never a question about every stage (Critic #934)");
  assert.deepEqual(askExamples("Nur", false, ["Hospitalisation", "Hospitalisation"]), ["What does Nur’s hospital cover pay for?"], "one question per kind");
  assert.equal(askExamples("Nur", false, ["Hospitalisation", "Travel", "Motor", "Death", "Outpatient"]).length, 3, "at most three");
  assert.deepEqual(askExamples("Nur", false, ["Death"]), ["What does Nur’s cover pay on death?"], "never 'life cover': death cover may come from an accident plan (TE2 #934)");
  // Travel asks what the cover pays, never a benefit the policy may not have (TE2 round 48 #8: a flight delay).
  assert.deepEqual(askExamples("Nur", false, ["Travel"]), ["What does Nur’s travel cover pay for?"]);
  assert.deepEqual(askExamples("Nur", true, ["Travel"]), ["What does my travel cover pay for?"]);
  assert.deepEqual(askExamples("Nur", false, ["Savings"]), ["What does Nur’s cover pay for?"], "no matching example: one general question about their cover");
  // No cover known yet (a floater's dependant whose cover Home can't place): one question about their cover, never a
  // car accident or a broken arm they may hold no cover for (TE2 round 69 #5).
  assert.deepEqual(askExamples("Nur", false, []), ["What does Nur’s cover pay for?"]);
  assert.deepEqual(askExamples("Nur", false), ["What does Nur’s cover pay for?"]);
  for (const x of askExamples("Nur", false, [])) assert.doesNotMatch(x, /car accident|broken arm|hospitalised/);
  for (const k of ["Personal Accident", "Hospitalisation", "Critical Illness", "Outpatient", "Travel", "Motor", "Death", "Total Permanent Disability"])
    for (const x of askExamples("Tan Ah Kow", false, [k])) assert.doesNotMatch(x, /\bI\b|\bI'm\b|\bme\b|\bmy\b/i, x);
});

test("a person with no document on file gets no example questions (TE2 round 49 #6)", () => {
  const c = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(c, /const examples = noDocuments \? \[\] : askExamples\(name, viewerIsPerson, kinds, under18\);/);
  assert.match(c, /\{examples\.length > 0 && <ul className="home-ask-examples"/);
});

test("the ask box says \"your cover\" on the signed-in person's own Home (TE2 round 99 #3)", () => {
  assert.equal(askWhose("Lee Wei Ming", true), "your");
  assert.equal(askWhose("Lee Wei Ming", false), "Lee Wei Ming’s");
  assert.equal(askWhose(null, false), "your family’s");
  assert.match(readFileSync("components/home-attention.tsx", "utf8"), /<p>Questions about \{askWhose\(name, viewerIsPerson\)\} cover or claims<\/p>/);
});

test("the first steps don't assume a family (TE2 round 99 #1)", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /"Add the people your policies cover"\}<\/strong>\{!hasFamily&&<span>Yourself is enough to start\.<\/span>\}/);
  // One person added is no family (TE2 round 101 #4).
  assert.match(home, /people===1\?"1 person added":`\$\{people\} people added`/);
  assert.doesNotMatch(home, /"Family added"/);
  assert.doesNotMatch(home, /Is my son covered/);
  const signup = readFileSync("app/signup/SignupForm.tsx", "utf8");
  assert.doesNotMatch(signup, /Your family shares one household/);
  assert.match(signup, /or your own name\. You can change it later\./);
});

test("Home names the person shown by the name they go by (TE2 round 100 #4: \"Muthu Krishnan s/o Ramasamy's protection\" with \"Muthu\" set)", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /const name=active\?\(active\.preferred_name\?\.trim\(\)\|\|active\.display_name\):null;/);
  assert.match(readFileSync("lib/family/opening-person.ts", "utf8"), /SELECT f\.id,f\.display_name,f\.preferred_name,f\.relationship,/);
  assert.match(home, /<b>\{m\.display_name\}<\/b>/, "the person picker keeps the full name");
});

test("no death or disability example for someone under 18 by date of birth (TE2 round 132 #2)", () => {
  const kinds = ["Death", "Total Permanent Disability", "Personal Accident"];
  assert.deepEqual(askExamples("Noah", false, kinds, true), ["What does Noah’s accident cover pay for?"]);
  assert.deepEqual(askExamples("Noah", false, ["Death"], true), ["What does Noah’s cover pay for?"], "only death cover: the general question");
  assert.deepEqual(askExamples("Noah", false, kinds), ["What does Noah’s cover pay on death?", "What does Noah get if unable to work again?", "What does Noah’s accident cover pay for?"], "no date of birth: nothing held back");
  const sql = readFileSync("lib/family/opening-person.ts", "utf8");
  assert.match(sql, /\(f\.date_of_birth IS NOT NULL AND f\.date_of_birth > current_date - interval '18 years'\) AS under_18/);
  assert.match(readFileSync("app/page.tsx", "utf8"), /under18=\{active\?\.under_18===true\}/);
  assert.match(readFileSync("components/home-attention.tsx", "utf8"), /askExamples\(name, viewerIsPerson, kinds, under18\)/);
});

test("the hospital example never asks about overseas cover (TE2 rounds 133-135 #2: helper, baby, family member abroad)", () => {
  for (const [name, me] of [["Maria", false], ["Zara", false], [null, false], ["Ken", true]] as const)
    for (const q of askExamples(name, me, ["Hospitalisation"])) assert.doesNotMatch(q, /overseas|abroad/i, q);
  assert.deepEqual(askExamples("Maria", false, ["Hospitalisation"]), ["What does Maria’s hospital cover pay for?"]);
});
