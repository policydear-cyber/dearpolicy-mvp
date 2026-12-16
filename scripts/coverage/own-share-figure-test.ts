/** A row that is the household's own share says what the household pays, never "Up to", which reads as a payout (TE2
 * round 36: "co-payment cap per policy year: Up to S$3,000"). A cap on the share: "You pay at most S$3,000"; a deductible
 * or excess: "You pay the first S$3,500". A row that pays (an excess waiver, deductible cover, a co-payment
 * reimbursement, a rider benefit) and every other row are unchanged. Pure.
 *   npm run -s coverage:own-share-figure-test */
import assert from "node:assert/strict";
import { ownShare, shortFigure } from "../../lib/benefit-table/headline";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const row = (benefit: string, unit: string, amount = 3000) => ({ benefit, section: null, pays: "up_to", figure: { kind: "printed", amount, currency: "SGD", unit, period: null },
  qualifier: null, fromDay: null, maxDays: null, conditions: [] }) as never;

test("P1 a cap on the household's share is the most it pays", () => {
  for (const b of ["co-payment cap per policy year", "Co-pay cap", "Maximum co-insurance per policy year", "Deductible limit"]) assert.equal(shortFigure(row(b, "up_to")).text, "You pay at most S$3,000", b);
  assert.equal(shortFigure(row("co-payment cap per policy year", "lump_sum")).text, "You pay at most S$3,000");
});
test("P2 a deductible or excess is paid first", () => {
  for (const b of ["Deductible per policy year", "Excess", "Deductible (Class B1 / A / private)"]) assert.equal(shortFigure(row(b, "lump_sum", 3500)).text, "You pay the first S$3,500", b);
});
test("C1 control: a row that pays keeps its figure as before", () => {
  for (const b of ["Excess waiver", "Deductible cover", "Co-payment reimbursement", "Co-insurance rider benefit", "Room and board", "Hospital and Surgical Benefit", "Maximum co-insurance payable by you"])
    assert.equal(shortFigure(row(b, "up_to")).text, "Up to S$3,000", b);
  assert.equal(ownShare("Co-insurance"), null, "a share with no cap or first-paid amount is left as printed");
});
test("C2 control: a share printed per day or per period is left as printed", () => {
  assert.equal(shortFigure(row("Excess", "per_day", 50)).text, "S$50 a day");
});
console.log(`own share figure: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
