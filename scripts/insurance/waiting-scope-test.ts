/** A waiting period on Benefits says what it is for, as its document prints it (TE2 round 159 #2: "Waiting period: 30 days
 * from the start date for any illness." read "pays nothing in the first 30 days of the cover", as if an accident weren't
 * covered either). Pure, made-up wording. No database, network or model.
 *   npm run insurance:waiting-scope-test */
import assert from "node:assert/strict";
import { describeCondition, waitingScope, type CoverCondition } from "@/lib/insurance/cover-conditions";
import { deterministicConditions } from "@/lib/policies/condition-catalog";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const say = (line: string, more: Partial<CoverCondition> = {}) => {
  const read = deterministicConditions({ page_number: 1, text: line }, "Sable Shield Gold").conditions.filter((c) => c.kind === "waiting_period");
  assert.equal(read.length, 1, `one waiting period read: ${line}`);
  return describeCondition({ ...read[0], ...more } as CoverCondition);
};
const FIRST = "Sable Shield Gold: pays nothing in the first 30 days of the cover";
for (const [line, what] of [["Waiting period: 30 days from the start date for any illness.", "any illness"], ["A 30-day waiting period applies to all illnesses.", "all illnesses"], ["Waiting period of 30 days for hospital stays from the policy start date", "hospital stays"], ["Waiting period: 30 days for cataract, hernia and tonsils", "cataract, hernia and tonsils"]] as const)
  test(`says what it is for: ${line}`, () => assert.equal(say(line), `${FIRST}, for ${what}`));
for (const line of ["Waiting period: 30 days", "Waiting period: 30 days from the start date.", "The waiting period is 30 days from the commencement date of the policy", "30 days waiting period"])
  test(`everything, when nothing narrower is printed: ${line}`, () => assert.equal(say(line), FIRST));
for (const line of ["Waiting period: 30 days, except for accidents", "Waiting period: 30 days for illness only if you are not switching plans", "Waiting period: 30 days (not applied to accidental injury)", "There is a waiting period of 30 days for illness but none for accidents"])
  test(`its own sentence, when it says more: ${line}`, () => { const s = say(line); assert.ok(s.startsWith("Sable Shield Gold: ") && s.includes(line), s); assert.doesNotMatch(s, /pays nothing/); });
test("an exception is never lost: the stored one, or the end of a long sentence", () => {
  assert.equal(say("Waiting period: 30 days applies per policy", { carveOut: "after an accident" }), "Sable Shield Gold: Waiting period: 30 days applies per policy \u2014 except: after an accident");
  assert.equal(say("Waiting period: 30 days, except after an accident", { carveOut: "except after an accident" }), "Sable Shield Gold: Waiting period: 30 days, except after an accident");
  const long = "We will not pay any claim for hospital treatment, surgery, day surgery, cancer treatment, dialysis, tests, scans or medicine within the first 30 days waiting period from the start date of the policy, except where the treatment is needed because of an accident.";
  const c = { kind: "waiting_period", productName: "Sable", conditionNames: [], days: 30, quote: long, carveOut: null } as unknown as CoverCondition;
  assert.ok(describeCondition(c).includes("except where the treatment is needed because of an accident."));
  const longer = `${"We will not pay for any treatment. ".repeat(12)}${long}`;
  assert.equal(describeCondition({ ...c, quote: longer, carveOut: "because of an accident" }), "Sable: pays nothing in the first 30 days of the cover \u2014 except: because of an accident");
});
for (const line of ["Waiting period: 7 days for each claim", "Waiting period: 7 days for each disability", "Waiting period: 90 days for critical illness, waived for accidents"]) test(`its own sentence: ${line}`, () => assert.equal(say(line), `Sable Shield Gold: ${line}`));
test("another number of days stored than printed: the sentence", () => assert.equal(say("Waiting period: 30 days for any illness", { days: 90 }), "Sable Shield Gold: Waiting period: 30 days for any illness"));
test("illnesses the reader named are said as before", () => assert.equal(say("Waiting period: 30 days for any illness", { conditionNames: ["Cataract"] }), `${FIRST}, for Cataract`));
test("no sentence stored: as before", () => assert.deepEqual(waitingScope(null), { all: true }));
test("a passage that is no waiting-period sentence: as before", () => assert.deepEqual(waitingScope("Hospital and surgical"), { all: true }));
console.log(`waiting scope: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(" - " + f);
process.exit(failures.length ? 1 : 0);
