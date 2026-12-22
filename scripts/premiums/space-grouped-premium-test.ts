/** A premium whose thousands are grouped by spaces ("R1 245,80", "R 4 380.00", "1 245,80 EUR") is printed (lib/rag/ingest.ts
 * premiumPrinted; TE2 on #1157: such a premium was never stored). Never after a word or a number, never part of a longer
 * figure. Pure; no I/O. Run: node --import tsx scripts/premiums/space-grouped-premium-test.ts */
import assert from "node:assert/strict";
import { premiumPrinted } from "@/lib/rag/ingest";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("SG1 space-grouped premiums after a mark, a colon or at the start are printed", () => {
  for (const [text, amount, currency] of [["Monthly premium: R1 245,80", 1245.8, "ZAR"], ["Contribution R 4 380.00 per month", 4380, "ZAR"],
    ["Premium = 1 245,80 EUR", 1245.8, "EUR"], ["Premium: 1 245,80", 1245.8, "EUR"], ["Annual premium ZAR 12 500", 12500, "ZAR"], ["Premium (2 400.50)", 2400.5, "EUR"],
    ["Premium €1 200", 1200, "EUR"], ["Premium\u00a0R2\u00a0500\u00a0000", 2500000, "ZAR"]] as const)
    assert.equal(premiumPrinted(amount, currency, text), true, text);
});
test("SG2 never after a word or a number, never part of a longer figure, never another value", () => {
  for (const [text, amount, currency] of [["Plan 1 245,80", 1245.8, "EUR"], ["Prämie 1 245,80 EUR", 1245.8, "EUR"], ["Age 65 1 245", 1245, "EUR"], ["Premium: R1 245,80", 1245, "ZAR"],
    ["Cover R2 500 000", 2500, "ZAR"], ["Cover R2 500 000", 500000, "ZAR"], ["Premium: R1 245,80", 124580, "ZAR"], ["Policy 12 345 678", 345678, "ZAR"]] as const)
    assert.equal(premiumPrinted(amount, currency, text), false, text);
});

for (const f of failures) console.error("FAIL", f);
console.log(`space-grouped premium: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
