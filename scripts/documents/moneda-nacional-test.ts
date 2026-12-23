/**
 * TE2 round 77 #2: "$5,000,000.00 M.N." (moneda nacional, Mexico's way of naming the peso) was refused as money, because
 * the M was read as "million", so both health sums and the deductible were "not used". M.N. after a figure is not a
 * multiplier; "5m", "5 M" and "5 mn" still are.
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";

const cases: [string, number, boolean][] = [
  ["Suma asegurada: $5,000,000.00 M.N.", 5e6, true],
  ["Deducible: $25,000.00 M.N.", 25000, true],
  ["Prima anual: $48,350.00 M. N.", 48350, true],
  ["Suma asegurada: $5,000,000.00 MXN", 5e6, true],
  ["Sum insured S$5m", 5, false],
  ["Sum insured S$5 M", 5, false],
  ["Sum insured S$5 mn", 5, false],
  ["Sum insured S$1.5 million", 1.5, false],
];
for (const [text, value, printed] of cases) assert.equal(moneyPrinted(text, value), printed, `${text} → ${value}`);
console.log(`moneda-nacional-test: ${cases.length} passed`);
