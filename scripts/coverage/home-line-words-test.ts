/** Home's amount keeps the words its own line prints beside it, or gives none (Critic on #1625: "S$3,000 a month" for a line
 * that says "only for accidents"). Pure: no database, model or network. */
import { strict as assert } from "node:assert";
import { categoryRows, tableDisplay, tileRows } from "@/lib/coverage/table-figures";
import type { SummaryRow } from "@/lib/benefit-table/headline";

type Row = SummaryRow & { coverKey: string };
const income = (more: Partial<Row> = {}): Row => ({ coverKey: "a", benefit: "Disability income", section: null, pays: "per_period", qualifier: null, fromDay: null, maxDays: null, conditions: [],
  figure: { kind: "printed", amount: 3000, currency: "SGD", unit: "per_period", period: "month" }, ...more } as Row);
const cash = (more: Partial<Row> = {}): Row => income({ benefit: "Hospital cash", pays: "per_day", figure: { kind: "printed", amount: 150, currency: "MYR", unit: "per_day" } as Row["figure"], ...more });
const home = (category: string, rows: Row[]) => tableDisplay(tileRows(categoryRows(category, rows)));
let passed = 0; const failures: string[] = [];
const test = (name: string, run: () => void) => { try { run(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("the line's own words stand with the amount", () => {
  for (const words of ["S$3,000 a month, only for accidents", "S$3,000 a month after 90 days off work", "S$3,000 a month or 75% of salary, whichever is lower"])
    assert.equal(home("Disability Income", [income({ besideAmount: words })]), words);
  assert.equal(home("Hospital Cash", [cash({ besideAmount: "RM 150 a day, double in ICU", conditions: ["max 6 claims"] })]), "RM 150 a day, double in ICU · max 6 claims");
});
test("words too long for a card, or that differ between documents, leave no amount", () => {
  assert.equal(home("Disability Income", [income({ besideAmount: "S$3,000 a month if you cannot do your own job for the first two years and any job after that" })]), null);
  assert.equal(home("Disability Income", [income({ besideAmount: "S$3,000 a month, only for accidents" }), income({ coverKey: "b" })]), null);
});
test("days the row already gives are not said twice", () => {
  const days = { fromDay: 4, maxDays: 180 };
  for (const besideAmount of ["RM 150 per day from day 4, up to 180 days", "RM 150 a day from the 4th day, for up to 180 days", undefined])
    assert.equal(home("Hospital Cash", [cash({ ...days, besideAmount })]), home("Hospital Cash", [cash(days)]), besideAmount);
  for (const besideAmount of ["RM 150 per day from day 4, up to 180 days, double in ICU", "RM 150 per day from day 8, up to 180 days", "RM 150 per day from day 4, up to 180 days (RM 75 at home)"])
    assert.equal(home("Hospital Cash", [cash({ ...days, besideAmount })]), besideAmount);
});
test("a plain amount is as before", () => { assert.match(home("Disability Income", [income()]) ?? "", /3,000 a month$/); });
if (failures.length) console.error(failures.join("\n"));
console.log(`home line words: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
