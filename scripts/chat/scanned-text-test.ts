/** A clean, digital line that prints money in any currency, or a tax with its rate, is never taken for scanner noise, and a
 * scan's line keeps every currency mark (lib/chat/scanned-text.ts; TE2 on PR 1152: "Premium: ₹24,500 per annum (inclusive
 * of GST @18%)" was called a scan and shown as "Premium: per annum (inclusive of"; "RM 1,200" lost its RM, a bare amount).
 * Made-up lines; no model call.
 *   node --import tsx scripts/chat/scanned-text-test.ts */
import assert from "node:assert/strict";
import { cleanScannedLine, looksScanned } from "@/lib/chat/scanned-text";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const DIGITAL = [
  "Premium: ₹24,500 per annum (inclusive of GST @18%)",
  "Premium: RM 1,200 per annum (inclusive of SST @8%)",
  "Premium: Rs. 18,250 yearly",
  "Premium: INR 12,345.00 per annum",
  "Sum insured: ₹10,00,000 (Rupees Ten Lakh)",
  "Annual premium €640 (VAT @20% included)",
  "Monthly premium: NZ$42.15 incl. GST",
  "Premium £30.00 a month",
];
for (const l of DIGITAL) test(`a printed line is not a scan, and nothing is cut from it: ${l}`, () => {
  assert.equal(looksScanned(l), false, l);
});
test("even when cleaned, a line keeps its currency mark and its figure", () => {
  assert.match(cleanScannedLine("Premium: RM 1,200 per annum (inclusive of SST @8%)") ?? "", /RM 1,200/);
  assert.match(cleanScannedLine("Premium: ₹24,500 per annum (inclusive of GST @18%)") ?? "", /₹24,500/);
  assert.match(cleanScannedLine("Premium: Rs. 18,250 yearly | eee") ?? "", /Rs\. 18,250/);
});
test("a lone currency mark or '@' away from a figure is still noise (Critic on PR 1152)", () => {
  assert.equal(looksScanned("Waiting period 30 days $ $ @"), true);
  assert.equal(cleanScannedLine("Waiting period 30 days $ $ @"), "Waiting period 30 days");
});
test("on a scan, a currency mark standing before its figure stays with it, never a bare amount (Critic on PR 1152)", () => {
  assert.match(cleanScannedLine("Sum insured ₹ 5,00,000 | eee") ?? "", /Sum insured ₹5,00,000/);
  assert.match(cleanScannedLine("Room and board $ 300 a day | eee") ?? "", /\$300 a day/);
});
test("real scanner noise is still caught and cleaned", () => {
  assert.equal(looksScanned("PE Ps eee ee | $$50,000 wsx trtl"), true);
  assert.equal(cleanScannedLine("PE Ps eee ee | wsx trtl"), null);
  assert.equal(cleanScannedLine("Sum insured $$50,000 || ‘ eee"), "Sum insured S$50,000");
});

console.log(`scanned text: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
process.exit(failures.length ? 1 : 0);
