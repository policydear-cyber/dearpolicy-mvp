/**
 * "Is my wife covered?" with no topic asks for the person's policies on file (TE2 round 19, lowest chat item: the owner
 * got "I'm not sure what to look up... tell me the benefit" although the spouse's certificate was on file).
 * Scripted: asksBareCover on its own, plus a source pin of its wiring in the old chat path (the path needs the DB).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asksBareCover } from "../../lib/chat/workflow";

const family = [
  { display_name: "Tan Ah Kow", preferred_name: "Ah Kow" },
  { display_name: "Lim Wei Ming", preferred_name: null },
];
let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("ok - " + name); } catch (e) { fail++; console.log("FAIL - " + name + "\n" + (e as Error).message); } };

t("a person, no topic: overview", () => {
  for (const q of ["Is my wife covered?", "is my husband covered", "Am I covered?", "Are we insured?", "Are the kids covered?", "Is Ah Kow covered?",
    "Is Tan Ah Kow covered at all?", "Is Lim Wei Ming insured?", "And is my mum covered?", "Is my son still covered?", "Is my father-in-law covered?", "Are my parents covered by anything?"])
    assert.equal(asksBareCover(q, family), true, q);
});
t("a topic, an event or a thing: not the overview", () => {
  for (const q of ["Is my wife covered for cancer?", "Is dental covered?", "Is it covered?", "Is this covered?", "Is surgery covered?", "Am I covered if I break my arm?",
    "Is my wife covered overseas?", "Is my car covered?", "Is the hospital bill covered?", "Is Bob covered?", "Is my wife covered under the AIA plan?", "Is she covered?", "Are they covered?",
    "What is my wife covered for?", "Is my wife covered for dengue at all?"])
    assert.equal(asksBareCover(q, family), false, q);
});
t("wiring (source-pinned): portfolio only with no topic, no pending question, and no earlier topic in the chat", () => {
  const src = readFileSync("lib/chat/workflow.ts", "utf8");
  assert.match(src, /else if\(!pendingBefore&&!reportsSomething&&!\(before\.activeQuery&&before\.intent!=="portfolio"\)&&asksBareCover\(sentNow,context\.family\)&&!topicsNow\.length&&!coverageTopics\(sentNow\)\.length\)\{state\.intent="portfolio";state\.activeQuery=sentNow;\}/);
});
console.log(`bare-cover: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
