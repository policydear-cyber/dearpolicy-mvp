/** Payments prints how often a payment record is paid with one capital at the start, whatever case the document used, so
 * the same thing is not written two ways in one list (Live tester 12 Dec: "monthly" beside "Monthly"). The words are
 * never changed. Pure: no database.
 *   node --import tsx scripts/policies/shown-frequency-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shownFrequency } from "../../lib/policies/shown-frequency";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("any case reads the same", () => {
  for (const f of ["monthly", "Monthly", "MONTHLY", "  monthly  "]) assert.equal(shownFrequency(f), "Monthly", f);
  assert.equal(shownFrequency("one-time"), "One-time");
  assert.equal(shownFrequency("ANNUAL"), "Annual");
});
test("the words are kept: nothing is renamed, shortened or guessed", () => {
  assert.equal(shownFrequency("every 6 months"), "Every 6 months");
  assert.equal(shownFrequency("half-yearly  by GIRO"), "Half-yearly by GIRO");
  assert.equal(shownFrequency("Per Annum"), "Per Annum");
});
test("nothing printed stays nothing, so the page falls back to the date", () => {
  for (const f of [null, undefined, "", "   "]) assert.equal(shownFrequency(f), null);
});
test("Payments prints a record's frequency only through it", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.match(page, /<span data-testid="payment-frequency">\{shownFrequency\(r\.frequency\)\?\?r\.payment_date\?\?r\.period_start\?\?"payment record"\}<\/span>/);
  assert.doesNotMatch(page, /\{r\.frequency\?\?/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`shown-frequency: ${passed} passed`);
