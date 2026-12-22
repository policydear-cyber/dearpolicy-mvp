/** The chat checker reads a figure after the peso mark "P" as printed in pesos, and never a labelled "P" (peso-mark.ts). */
import assert from "node:assert/strict";
import { amountPrintedWith, printedFigures } from "@/lib/chat/assertions";

const cases: [string, number, "match" | "other" | "bare" | "absent"][] = [
  ["Sum insured P150,000", 150000, "match"],
  ["Sum assured: P 50,000.00", 50000, "match"],
  ["Hospital room P2,500 per day", 2500, "match"],
  ["Page P1,000", 1000, "absent"],
  ["Plan P 1,500.00", 1500, "bare"],
  ["P150", 150, "absent"],
];
for (const [text, value, want] of cases) assert.equal(amountPrintedWith(value, "PHP", text), want, text);
// A peso figure is never another currency's: an S$ household's figure printed only after "P" is "other".
assert.equal(amountPrintedWith(150000, "SGD", "Sum insured P150,000"), "other");
// Its period is read as for any figure.
assert.deepEqual(printedFigures("Hospital room P2,500 per day"), [{ value: 2500, currency: "PHP", period: "day" }]);
// A code that ends in P is not a peso mark ("RBP2,000" is one token).
assert.equal(amountPrintedWith(2000, "PHP", "Plan RBP2,000"), "absent");
console.log("peso-mark-chat-test: pass");
