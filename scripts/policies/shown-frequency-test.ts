/** Payments prints how often a payment record is paid with one capital at the start, whatever case the document used, so
 * the same thing is not written two ways in one list (Live tester 12 Dec: "monthly" beside "Monthly"). The words are
 * never changed. Pure: no database.
 *   node --import tsx scripts/policies/shown-frequency-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shownFrequency } from "../../lib/policies/shown-frequency";
import { recordWhen, singaporeToday } from "../../lib/policies/record-when";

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
  assert.match(page, /<span data-testid="payment-frequency">\{recordWhen\(r,today\)\}<\/span>/);
  assert.doesNotMatch(page, /\{r\.frequency\?\?/);
  const when = readFileSync("lib/policies/record-when.ts", "utf8");
  assert.match(when, /const often = shownFrequency\(r\.frequency\);/);
  assert.match(when, /return often \?\? r\.payment_date \?\? r\.period_start \?\? "payment record";/);
});
test("a record whose period starts after today says from when (TE2 round 52 #2)", () => {
  const r = (frequency: string | null, period_start: string | null, payment_date: string | null = null) => ({ frequency, period_start, payment_date });
  assert.equal(recordWhen(r("MONTHLY", "2027-01-01"), "2026-12-17"), "Monthly from 1 Jan 2027");
  assert.equal(recordWhen(r(null, "2027-03-01"), "2026-12-17"), "From 1 Mar 2027");
  assert.equal(recordWhen(r("Monthly", "2026-01-01"), "2026-12-17"), "Monthly", "started: unchanged");
  assert.equal(recordWhen(r("Annual", "2026-12-17"), "2026-12-17"), "Annual", "starting today is in force");
  assert.equal(recordWhen(r(null, null, "2026-05-02"), "2026-12-17"), "Paid 2 May 2026", "a paid date is a date, not a raw ISO string");
  assert.equal(recordWhen(r("Annual", null, "2026-03-28"), "2026-12-17"), "Annual · paid 28 Mar 2026", "a receipt says when it was paid (TE2 round 54 #3)");
  assert.equal(recordWhen(r(null, null), "2026-12-17"), "payment record");
  assert.equal(recordWhen(r("Annual", "1 Mar 2027"), "2026-12-17"), "Annual", "an unparsed start is never compared");
  assert.equal(recordWhen({ ...r("Monthly", null), starts_on: "2027-01-01" }, "2026-12-17"), "Monthly from 1 Jan 2027", "the document's printed start, when the record prints no period");
  assert.equal(recordWhen({ ...r("Monthly", null), starts_on: "2026-01-01" }, "2026-12-17"), "Monthly");
  const sql = readFileSync("lib/policies/payment-records-sql.ts", "utf8");
  assert.ok(sql.includes("COALESCE(pr.period_start,(SELECT d.effective_date FROM policies d WHERE d.account_id=pr.account_id AND d.id=COALESCE(pr.source_document_id,pr.policy_id) AND ${activePredicate(\"d\")}))::text AS starts_on"));
  assert.equal(singaporeToday(Date.parse("2026-12-17T16:30:00Z")), "2026-12-18");
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`shown-frequency: ${passed} passed`);
