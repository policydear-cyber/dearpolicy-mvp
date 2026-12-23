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
  // An amount times a count keeps the amount, never the count (TE2 on #1183).
  [89.5, "BRL", "Prêmio: R$ 89,50 x 12", true],
  [12, "BRL", "Prêmio: R$ 89,50 x 12", false],
  [450, "SGD", "Premium: 450 × 12", true],
  [12, "SGD", "Premium: 450 × 12", false],
  [450, "SGD", "Monthly premium 450 x 12 months = 5,400", true],
  [241.8, "BRL", "Prêmio 241,80 x 12", true],
  // A count printed with decimals is still a count (Critic on #1183).
  [12, "SGD", "Premium 12.00 months", false],
  [10, "BRL", "em 10,00x de R$ 241,80", false],
  [500, "SGD", "Premium: 500.00 months", false],
  // A word ending in x is not a multiplier.
  [150, "SGD", "Tax 150", true],
  // Unchanged: a bare figure on a Singapore-dollar schedule is its premium.
  [1936.5, "SGD", "Annual premium  1,936.50", true],
  [150, "SGD", "Annual premium 150", true],
];
for (const [amount, currency, text, printed] of cases) assert.equal(premiumPrinted(amount, currency, text), printed, `${text} → ${amount}`);
console.log(`premium-not-a-count-test: ${cases.length} passed`);
