/**
 * TE2 round 76 LOW: a bare count on a premium line ("R$ 2.418,00 em 10x de R$ 241,80") vouched for a premium of 10. A bare
 * figure is never a count of instalments, times, months, years or days, or a percentage; the amounts beside their
 * currency still are printed.
 */
import assert from "node:assert/strict";
import { premiumPrinted } from "@/lib/rag/ingest";

const cases: [number, string, string, boolean][] = [
  [10, "BRL", "R$ 2.418,00 em 10x de R$ 241,80", false],
  [241.8, "BRL", "R$ 2.418,00 em 10x de R$ 241,80", true],
  [2418, "BRL", "R$ 2.418,00 em 10x de R$ 241,80", true],
  [12, "BRL", "Total R$ 1.200,00 em 12 parcelas", false],
  [6, "EUR", "Prima: 600,00 € en 6 cuotas", false],
  [12, "SGD", "Annual premium 1,936.50 payable in 12 months", false],
  [12, "SGD", "Premium: 12 instalments", false],
  [5, "SGD", "Premium loading 5%", false],
  // Unchanged: a bare figure on a Singapore-dollar schedule is its premium.
  [1936.5, "SGD", "Annual premium  1,936.50", true],
  [150, "SGD", "Annual premium 150", true],
];
for (const [amount, currency, text, printed] of cases) assert.equal(premiumPrinted(amount, currency, text), printed, `${text} → ${amount}`);
console.log(`premium-not-a-count-test: ${cases.length} passed`);
