/**
 * TE2 on #1199: the full value of an English scaled figure was never confirmed. "Sum insured: S$1 million",
 * "Annual limit: S$2.5 million", "up to S$5m" and "S$50 thousand" were all dropped, so a Shield plan's annual limit or a
 * motor cover was hidden. A documented benefit hidden is as bad as a wrong amount. A currency mark, a figure and a scale
 * word now confirm figure × scale, and only that: the bare figure, another multiple, or a scale word with no currency mark
 * never does, and "M.N." is still the Mexican currency.
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";

const kept: [string, number][] = [
  ["Sum insured: S$1 million", 1e6], ["Annual limit: S$2.5 million", 2.5e6], ["Third party: up to S$5m", 5e6], ["Sum assured S$50 thousand", 5e4],
  ["Hospital cash S$500k aggregate", 5e5], ["Cover S$1.5 mill.", 1.5e6], ["Sum insured ₹10 lakh", 1e6], ["Liability US$2 bn", 2e9], ["Limit SGD 1.2 million", 1.2e6],
];
for (const [text, value] of kept) assert.equal(moneyPrinted(text, value), true, `${text} → ${value}`);
const refused: [string, number][] = [
  ["Sum insured: S$1 million", 1], ["Sum insured: S$5 million", 5e7], ["Plan 5 million members", 5e6], ["$5 M.N.", 5e6], ["S$5 monthly", 5e6], ["S$5 Mill Road", 5e6], ["₹2 Cr 50 Lakh", 2e7], ["S$1 million and 500 thousand", 1e6],
  ["Cobertura: R$ 500 mil", 5e8], ["Suma asegurada: € 5 mil", 5e6], ["Suma asegurada $50 mil", 5e7], ["Deductible R$ 5 mil por evento", 5e6],
];
for (const [text, value] of refused) assert.equal(moneyPrinted(text, value), false, `${text} → ${value}`);
console.log(`scaled-full-value-test: ${kept.length + refused.length} passed`);
