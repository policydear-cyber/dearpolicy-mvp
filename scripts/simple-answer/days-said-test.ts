/** Scripted tests for the days a household names without a date (lib/simple-chat/hook.ts datesSaidNote): "two weeks ago" and
 * "last Tuesday" are counted by the server, so a claim's last day is never the model's own sum. No model, database or network.
 *   npm run simple:days-said-test */
import assert from "node:assert/strict";
import { datesSaidNote } from "@/lib/simple-chat/hook";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
// Friday 25 December 2026, 10:00 in Singapore.
const NOW = new Date("2026-12-25T02:00:00Z");
const note = (message: string, windows: number[] = []) => datesSaidNote(message, NOW, windows);

test("two weeks ago", () => assert.match(note("I broke my wrist two weeks ago"), /"two weeks ago" is about 11\/12\/2026, 14 days before today/));
test("a week ago", () => assert.match(note("A week ago I fell"), /about 18\/12\/2026, 7 days before today/));
test("3 weeks ago, with the claim's last day", () => assert.match(note("It happened 3 weeks ago, can I still claim?", [30]), /about 04\/12\/2026, 21 days before today \(30 days after it is 03\/01\/2027, 9 days after today\)/));
test("last Tuesday says both weeks", () => { const n = note("I was admitted last Tuesday"); assert.match(n, /is 22\/12\/2026, 3 days before today/); assert.match(n, /or 15\/12\/2026, 10 days before today, if they meant the week before/); });
test("last Friday, said on a Friday, is not today", () => assert.match(note("last Friday"), /is 18\/12\/2026, 7 days before today/));
test("this past Sunday is one day", () => { const n = note("this past Sunday"); assert.match(n, /is 20\/12\/2026, 5 days before today/); assert.doesNotMatch(n, /week before/); });
test("early on a Singapore morning the day is Singapore's", () => assert.match(datesSaidNote("a week ago", new Date("2026-12-24T17:00:00Z")), /about 18\/12\/2026/));
for (const message of ["How many weeks of cover do I have?", "She is 30 weeks pregnant", "The last day to claim", "Tuesday", "0 weeks ago", "99 weeks ago", "at last, Tuesday came"]) test(`nothing said for: ${message}`, () => assert.equal(note(message), ""));
for (const message of ["1.5 weeks ago", "more than 4 weeks ago", "over 4 weeks ago", "less than two weeks ago", "at least 3 weeks ago", "twenty-two weeks ago", "twenty two weeks ago", "two or three weeks ago", "2-3 weeks ago", "2 to 3 weeks ago", "twenty-two days ago", "the last Sunday of November", "last Friday in October", "last Tuesday week"]) test(`no wrong day is said for: ${message}`, () => assert.equal(note(message, [30]), ""));
for (const message of ["last Tuesday, 15 December", "last Tuesday (15 December)", "last Tuesday the 15th of December", "last Tuesday, December 15"]) test(`the date they gave stands alone: ${message}`, () => { const n = note(message); assert.match(n, /15\/12\/2026, 10 days before today/); assert.doesNotMatch(n, /22\/12|week before/); });
for (const message of ["I fell last Tuesday at 3pm", "I fell last Tuesday 3pm", "last Tuesday in the evening"]) test(`still read: ${message}`, () => assert.match(note(message), /is 22\/12\/2026/));
test("a week count says its day is not exact", () => assert.match(note("It was two weeks ago", [30]), /\(30 days after it is 10\/01\/2027, 16 days after today\), and the day itself may be a few days either side/));
test("the days already read are unchanged", () => { assert.match(note("yesterday"), /"yesterday" is 24\/12\/2026, 1 day before today/); assert.match(note("on 3 December 2026"), /03\/12\/2026, 22 days before today/); });

for (const f of failures) console.error("FAIL", f);
console.log(`days said: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
