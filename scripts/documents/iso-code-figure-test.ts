/**
 * A figure printed beside any ISO currency code, before or after it, is money the document prints: "CAD 42.15",
 * "42.15 CAD", "NZD 500,000", "CHF 1,200", "ZAR 3,500" (TE2 round 67 #1: a Canadian term plan's premium was never
 * confirmed, so Premiums said no premium was printed). Never a word that merely holds a code's letters, never a
 * percentage or a count. Made-up text only. Run: node --import tsx scripts/documents/iso-code-figure-test.ts
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("I1 a code before or after the figure confirms it", () => {
  for (const [text, value] of [
    ["Monthly premium: CAD 42.15.", 42.15], ["Face amount: CAD 500,000.", 500000], ["Monthly premium: 42.15 CAD", 42.15],
    ["Sum insured NZD 250,000", 250000], ["Annual premium CHF 1,200", 1200], ["Hospital cash ZAR 3,500 per claim", 3500],
    ["Premium: JPY 12,000 a month", 12000], ["Sum assured INR 1,000,000", 1000000], ["Premium ¥12,000", 12000], ["Cover ₹500,000", 500000],
  ] as const) assert.equal(moneyPrinted(text, value), true, text);
});
test("I2 never a percentage, a count, part of a longer figure, or letters inside a word", () => {
  for (const [text, value] of [
    ["Co-insurance CAD 20%", 20], ["Waiting period 30 days (CAD plan)", 30], ["Premium CAD 42.155", 42.15],
    ["Arcade 12", 12], ["Cadence 12 months", 12], ["Monthly premium: 42.15", 42.15],
  ] as const) assert.equal(moneyPrinted(text, value), false, text);
});

for (const f of failures) console.error("FAIL", f);
console.log(`iso code figure: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
