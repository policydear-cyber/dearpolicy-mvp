/**
 * TE2 round 80 #2 and the coordinator: a scale word after a figure makes it millions, billions or thousands, so the bare
 * figure is never the amount. "Deckungssumme 100 Mio. EUR" confirmed EUR 100, which is a wrong amount. English gaps of
 * the same kind ("S$1.5 trillion", "S$1.5 tn", "S$1.5 mill.", "S$2 millions") are closed with them. "M.N." (Mexican pesos)
 * is still the currency, not "million".
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";

const refused: [string, number][] = [
  ["Sum insured S$1.5 million", 1.5], ["S$1.5m", 1.5], ["S$1.5 mil", 1.5], ["S$1.5 mn", 1.5], ["S$1.5 bn", 1.5], ["S$500k", 500],
  ["S$1.5 trillion", 1.5], ["S$1.5 tn", 1.5], ["S$1.5 mill.", 1.5], ["S$2 millions", 2], ["S$3 thousands", 3], ["S$1.5 MILLION", 1.5],
  ["Deckungssumme 100 Mio. EUR", 100], ["7,5 Mio. EUR", 7.5], ["2 Mrd. EUR", 2], ["1,5 mln EUR", 1.5], ["1,5 mld EUR", 1.5], ["10 Tsd. EUR", 10], ["5 млн RUB", 5],
];
for (const [text, value] of refused) assert.equal(moneyPrinted(text, value), false, `${text} → ${value}`);
const kept: [string, number][] = [
  ["Sum insured S$1,500,000", 1500000], ["Suma asegurada: $5,000,000.00 M.N.", 5000000], ["Deductible S$500 milestones apply", 500],
  ["Premium S$1,200 monthly", 1200], ["Excess S$100 kept by member", 100], ["Fee EUR 50 mittags", 50],
];
for (const [text, value] of kept) assert.equal(moneyPrinted(text, value), true, `${text} → ${value}`);
console.log(`scale-words-test: ${refused.length + kept.length} passed`);
