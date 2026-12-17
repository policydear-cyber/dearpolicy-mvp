/** A figure printed the European way ("84,50 EUR", "1.500,00 EUR", "1 234,56 €") is printed in the document (TE2 round 55
 * #1: a EUR certificate's premium was dropped as "not printed" and Premiums said so). Never a smaller or larger figure
 * ("1.500,00" is not 1.5, "84,50" is not 8450), never beside S$/SGD/RM/US$ (a scan's slip), never in a document that
 * groups its own figures with commas. Made-up text.
 *   node --import tsx scripts/documents/comma-decimal-test.ts */
import assert from "node:assert/strict";
import { moneyPrinted } from "../../lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("European figures beside a comma-decimal currency are printed", () => {
  for (const [text, value] of [["Monthly premium: 84,50 EUR", 84.5], ["Monthly premium: EUR 84,50", 84.5], ["Premium € 84,50", 84.5], ["Limit 1.234,56 EUR", 1234.56],
    ["Excess EUR 1.200", 1200], ["Dental up to 1.500,00 EUR a year", 1500], ["Limit: 1 234,56 €", 1234.56], ["€ 1 234,56", 1234.56], ["Total (2 500,00 SEK)", 2500], ["Dental 1.500,- EUR", 1500], ["Death benefit 250.000 EUR", 250000], ["Rp 1.250.000,00", 1250000], ["Premiebelopp: 2 500,00 SEK", 2500]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
});
test("controls: the usual forms still work", () => {
  assert.equal(moneyPrinted("Premium 84.50 EUR", 84.5), true);
  assert.equal(moneyPrinted("Limit €1,234.56", 1234.56), true);
});
test("never a smaller or larger figure", () => {
  assert.equal(moneyPrinted("Dental up to 1.500,00 EUR a year", 1.5), false);
  assert.equal(moneyPrinted("Monthly premium: 84,50 EUR", 84), false);
  assert.equal(moneyPrinted("Monthly premium: 84,50 EUR", 50), false);
  assert.equal(moneyPrinted("Monthly premium: 84,50 EUR", 8450), false);
  assert.equal(moneyPrinted("Death benefit 250.000 EUR", 250), false);
  assert.equal(moneyPrinted("Limit 1.234,56 EUR", 1.23), false);
});
test("never beside S$, SGD, RM or US$, and never a three-decimal currency", () => {
  assert.equal(moneyPrinted("Room and board S$1.500", 1500), false, "a scan's slip stays unconfirmed");
  assert.equal(moneyPrinted("Premium SGD 84,50", 84.5), false);
  assert.equal(moneyPrinted("Excess KWD 1.500", 1500), false);
  // Critic on PR 1071: the comma-decimal currency must be beside the figure, not elsewhere on its line.
  assert.equal(moneyPrinted("Premium S$1.500 (EUR equivalent on request)", 1500), false);
  assert.equal(moneyPrinted("Premium SGD 84,50, about EUR 57", 84.5), false);
  assert.equal(moneyPrinted("Premium S$ 1.500 EUR", 1500), false);
  assert.equal(moneyPrinted("US$ 1.500 EUR 20", 1500), false);
  assert.equal(moneyPrinted("Premium SGD 84,50 EUR", 84.5), false);
});
test("never in a document that groups its figures with commas", () => {
  const page = "Sum insured EUR 1,000,000\nRoom EUR 2,500\nSurgery EUR 12,000\nOutpatient EUR 1,500\nCo-pay EUR 84,50";
  assert.equal(moneyPrinted(page, 84.5), false);
});
test("a space after a word or number is never read as a thousands separator (TE2 on PR 1071)", () => {
  // "Plan 3 500,00 EUR" may be plan 3 at 500 EUR: neither 3,500 nor 500 is confirmed.
  assert.equal(moneyPrinted("Plan 3 500,00 EUR", 3500), false);
  assert.equal(moneyPrinted("Plan 3 500,00 EUR", 500), false);
  assert.equal(moneyPrinted("Limit 1 234,56 €", 1234.56), false);
  assert.equal(moneyPrinted("Limit: 1 234,56 €", 234.56), false, "never the tail of a space-grouped figure");
  assert.equal(moneyPrinted("€ 1 234,56", 234.56), false);
  assert.equal(moneyPrinted("Plan 3: 500,00 EUR", 500), true);
});
test("never a percentage or a count", () => {
  assert.equal(moneyPrinted("Co-insurance 12,50 % of EUR costs", 12.5), false);
  assert.equal(moneyPrinted("EUR cover for 1.500 days", 1500), false);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`comma decimal: ${passed} passed`);
