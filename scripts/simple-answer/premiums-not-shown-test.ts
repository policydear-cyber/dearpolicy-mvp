/** A person's printed premiums the answer shows no card for, beside the ones it shows, are named in one note (live 17 Dec,
 * recheck-17dec-1047: two Prudential premiums silently missing from a premium answer). Scripted test, no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ChatRow } from "@/lib/benefit-table/chat";
import { premiumsNotShown, premiumsNotShownNote } from "@/lib/simple-chat/premiums-not-shown";
import { NOT_STARTED } from "@/lib/simple-chat/current-premium";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } }

const printed = { kind: "printed", amount: 100, currency: "SGD" };
const row = (id: string, personId: string, person: string, product: string, extra: Partial<ChatRow> = {}) =>
  ({ id, personId, person, product, cover: product, benefit: "Premium", premium: true, figure: printed, ...extra }) as unknown as ChatRow;
const rows = [
  row("R1", "p1", "Ann Lim (you)", "Harbour Secure", { benefit: "Premium, Monthly" }),
  row("R2", "p1", "Ann Lim (you)", "Orion Saver 20 (PW9)"),
  row("R3", "p1", "Ann Lim (you)", "Orion Saver 20 (PW9)", { benefit: "First year premium" }),
  row("R4", "p1", "Ann Lim (you)", "Kestrel Flexi"),
  row("R5", "p2", "Ben Lim", "Kestrel Flexi"),
  row("R6", "p1", "Ann Lim (you)", "Old Term", { notInForce: "Lapsed" }),
  row("R7", "p1", "Ann Lim (you)", "Short Trip", { coverEnded: "04/10/2026" }),
  row("R8", "p1", "Ann Lim (you)", "Harbour Next", { benefit: `Premium, Monthly from 01/01/2027 (${NOT_STARTED})` }),
  { ...row("R9", "p1", "Ann Lim (you)", "Benefit Only"), premium: undefined } as unknown as ChatRow,
  row("R10", "p1", "Ann Lim (you)", "Unread Plan", { figure: { kind: "not_read" } } as never),
];

test("plans of a carded person with a printed premium and no card are named; numbers never shown", () => {
  const out = premiumsNotShown(rows, ["R1"]);
  assert.deepEqual(out, [{ plan: "Orion Saver (PW9)", person: "Ann Lim" }, { plan: "Kestrel Flexi", person: "Ann Lim" }]);
  const note = premiumsNotShownNote(out)!;
  assert.equal(note, "Premiums also printed in your documents, not shown in this answer: Orion Saver (PW9) and Kestrel Flexi (Ann Lim). Ask about each by name to see the amount.");
  assert.doesNotMatch(note, /(?<![A-Z])\d/);
});
test("a plan with any carded premium row, a lapsed or ended cover, a next premium, a non-premium row or an unread figure is not named", () => {
  assert.deepEqual(premiumsNotShown(rows, ["R1", "R3", "R4"]), []);
});
test("a person with no premium card is not named (the answer is not about them)", () => {
  assert.deepEqual(premiumsNotShown(rows, ["R1", "R2", "R4"]).map((x) => x.person), []);
  assert.deepEqual(premiumsNotShown(rows, ["R5"]), []);
});
test("two people: one sentence part each", () => {
  const out = premiumsNotShown([...rows, row("R11", "p2", "Ben Lim", "Ben Shield")], ["R1", "R2", "R4", "R5"]);
  assert.equal(premiumsNotShownNote(out), "Premiums also printed in your documents, not shown in this answer: Ben Shield (Ben Lim). Ask about it by name to see the amount.");
  const two = premiumsNotShown([...rows, row("R11", "p2", "Ben Lim", "Ben Shield")], ["R1", "R5"]);
  assert.match(premiumsNotShownNote(two)!, /Orion Saver \(PW9\) and Kestrel Flexi \(Ann Lim\); Ben Shield \(Ben Lim\)\./);
});
test("no cards at all: nothing", () => { assert.deepEqual(premiumsNotShown(rows, []), []); assert.equal(premiumsNotShownNote([]), null); });
test("the chat wires it after the row notes, only for cards still shown, never for a one-plan question", () => {
  const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
  assert.match(hook, /premiumAboutOnePlan\(message\) \|\| namesOneProduct\(message, household\) \? null : premiumsNotShownNote\(premiumsNotShown\(rows!, Object\.entries\(fromRows\.report\.cards \?\? \{\}\)\.filter\(\(\[, c\]\) => answer\.statements!\.some\(\(st\) => st\.amount && st\.text === c\.text\)\)/);
});
console.log(`premiums not shown: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
