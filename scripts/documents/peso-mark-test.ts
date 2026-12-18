/** A figure printed with the everyday Philippine peso mark, a capital "P" ("P150,000", "P 1,500.00"), is printed money,
 * so a certificate's cover is confirmed (TE2 on PR 1101: an HMO certificate's In-patient P150,000 and Out-patient P20,000
 * were stored unconfirmed and Home showed no card). Never a page, part or plan ("P1", "Plan P20"), never lower case,
 * never inside a word or a longer figure. Pure: no database, no network, no model. */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("a capital P before a grouped figure or centavos is printed money", () => {
  for (const [text, value] of [["In-patient P150,000", 150000], ["Out-patient P20,000", 20000], ["Limit P150,000.00", 150000],
    ["Limit P 150,000", 150000], ["Premium P4,250.50 monthly", 4250.5], ["Room and board P500.00 per day", 500]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
});
test("never a page, part, plan, lower case, a word or a longer figure", () => {
  for (const [text, value] of [["See P1 and P2", 1], ["Part P150000", 150000], ["Plan P20 rider", 20], ["UP150,000", 150000],
    ["p150,000", 150000], ["Code AP150,000", 150000], ["P150,000", 15000], ["P1,500,000", 500000], ["P150,000%", 150000], ["Page P1,000 of the schedule", 1000], ["Plan P1,000 rider", 1000], ["Part P 1,500.00", 1500],
    ["Section P 12.50 clause", 12.5], ["OPTION P2,000", 2000]] as const)
    assert.equal(moneyPrinted(text, value), false, text);
});
test("the peso sign and code still count as before", () => {
  assert.equal(moneyPrinted("₱150,000", 150000), true);
  assert.equal(moneyPrinted("PHP 150,000", 150000), true);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`peso mark: ${passed} passed, fetches 0`);
