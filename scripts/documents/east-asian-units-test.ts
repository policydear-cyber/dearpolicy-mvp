/** A won or yen amount written with Korean or Japanese counting units is printed money for the amount it counts to (TE2
 * round 75 #3: "Death benefit: 1억원" was never confirmed, and Documents said the death benefit's amount was not used).
 * Never for the bare count, never with units out of order, never a unit in a table header. Pure; no database or model.
 *   npm run -s documents:east-asian-units-test */
import assert from "node:assert/strict";
import { moneyPrinted } from "../../lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("EU1 억, 만, 천만 and 万, 億 count to the amount", () => {
  for (const [text, value] of [["Death benefit: 1억원", 1e8], ["Sum assured: 5천만원", 5e7], ["Sum assured: 3,000만원", 3e7], ["사망보험금 1억 5,000만원", 1.5e8],
    ["Sum assured: 1.5억원", 1.5e8], ["Death benefit: 500万円", 5e6], ["死亡保険金 1億2,000万円", 1.2e8], ["Hospital cash: 1만원", 1e4]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
});
test("EU2 never the bare count, units out of order, or a unit in a header", () => {
  for (const [text, value] of [["Death benefit: 1억원", 1], ["Sum assured: 3,000만원", 3000], ["Death benefit: 500万円", 500], ["Plan 2 3,000만원", 2],
    ["5만 1억원", 1e8 + 5e4], ["1억 1억원", 2e8], ["금액(만원) 500", 500], ["금액(만원) 500", 5e6], ["Death benefit: 1억원", 1e7]] as const)
    assert.equal(moneyPrinted(text, value), false, `${text} ${value}`);
});

for (const f of failures) console.error("FAIL", f);
console.log(`east asian units: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
