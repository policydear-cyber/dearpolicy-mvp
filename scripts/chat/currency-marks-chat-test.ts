/** The chat checker reads a figure beside ₹/Rs./INR, ฿/THB, ₩/KRW, NZ$/NZD, CNY, IDR and CHF in that currency, as the answer
 * checker reads the answer's own figure (answer-verification.ts FIGURE), and reads lakh/crore grouping as one figure. Before,
 * a page printing "Premium: ₹24,500 per annum" printed the figure "bare", so an S$ household's rupee premium was cut. */
import assert from "node:assert/strict";
import { amountPrintedWith, printedFigures } from "@/lib/chat/assertions";

const cases: [string, number, string, "match" | "other" | "bare" | "absent"][] = [
  ["Premium: ₹24,500 per annum (inclusive of GST @18%)", 24500, "INR", "match"],
  ["Premium: Rs. 24,500 per annum", 24500, "INR", "match"],
  ["Premium: Rs 24,500", 24500, "INR", "match"],
  ["Premium: INR 24,500", 24500, "INR", "match"],
  ["Premium 24,500 INR", 24500, "INR", "match"],
  ["Sum insured ₹5,00,000", 500000, "INR", "match"],
  ["Sum insured Rs. 12,34,567", 1234567, "INR", "match"],
  ["Premium ฿45,600", 45600, "THB", "match"],
  ["Premium 62,400.00 THB", 62400, "THB", "match"],
  ["Premium THB 62,400", 62400, "THB", "match"],
  ["Hospital cash ₩50,000 per day", 50000, "KRW", "match"],
  ["Premium NZ$1,200", 1200, "NZD", "match"],
  ["Premium CHF 300", 300, "CHF", "match"],
  // A rupee figure is never another currency's.
  ["Premium: ₹24,500 per annum", 24500, "SGD", "other"],
  ["Premium ฿45,600", 45600, "SGD", "other"],
  // A word ending in "rs" is not a rupee mark; an unmarked figure stays bare.
  ["Visiting hours 24 per day", 24, "INR", "bare"],
  ["Premium 24,500 per annum", 24500, "INR", "bare"],
  // The old readings stand.
  ["Sum insured S$150,000", 150000, "SGD", "match"],
  ["Premium RM 1,200", 1200, "MYR", "match"],
  ["Sum insured 1,000,000 SGD", 1000000, "SGD", "match"],
];
for (const [text, value, currency, want] of cases) assert.equal(amountPrintedWith(value, currency, text), want, text + " / " + currency);
// Its period is read as for any figure.
assert.deepEqual(printedFigures("Premium: ₹24,500 per annum"), [{ value: 24500, currency: "INR", period: "year" }]);
// A lakh-grouped figure is one figure, not "5" and "00" and "000".
assert.deepEqual(printedFigures("Sum insured ₹5,00,000").map((f) => f.value), [500000]);
console.log("currency-marks-chat-test: pass");
