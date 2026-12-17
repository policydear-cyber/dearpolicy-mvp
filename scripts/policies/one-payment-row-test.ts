/** Payment records: a schedule's stated premium and the receipt for it are one payment, listed once, with the receipt's
 * paid date and the schedule's person (TE2 round 54 #3). Two paid rows, different people, a next premium not started,
 * or a row with no policy number are never folded.
 *   node --import tsx scripts/policies/one-payment-row-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldStatedPremiums, type PaymentRow } from "../../lib/policies/one-payment-row";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };
const TODAY = "2026-12-17";
const row = (id: string, o: Partial<PaymentRow>): PaymentRow => ({ id, family_member_id: null, family_member_name: null, policy_number: "PA-38812", amount: "268.00", currency: "SGD", frequency: "Annual", payment_date: null, period_start: null, starts_on: null, ...o });

test("schedule plus receipt for the same premium: one row, the receipt's, with the person", () => {
  const out = foldStatedPremiums([row("receipt", { payment_date: "2026-03-28", frequency: null }), row("schedule", { family_member_id: "m1", family_member_name: "Aiko Tanaka", starts_on: "2026-03-01" })], TODAY);
  assert.deepEqual(out.map((r) => r.id), ["receipt"]);
  assert.equal(out[0].family_member_name, "Aiko Tanaka");
  assert.equal(out[0].family_member_id, "m1");
  assert.equal(out[0].payment_date, "2026-03-28");
});
test("the policy number matches by letters and digits only", () => {
  assert.equal(foldStatedPremiums([row("receipt", { payment_date: "2026-03-28", policy_number: "PA 38812" }), row("schedule", {})], TODAY).length, 1);
});
test("never folded", () => {
  const n = (rows: PaymentRow[]) => foldStatedPremiums(rows, TODAY).length;
  assert.equal(n([row("a", { payment_date: "2026-03-28" }), row("b", { payment_date: "2025-03-28" })]), 2, "two paid rows are two payments");
  assert.equal(n([row("r", { payment_date: "2026-03-28", family_member_name: "Liam Brennan" }), row("s", { family_member_name: "Aiko Tanaka" })]), 2, "different people");
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s", { amount: "290.00" })]), 2, "a different amount");
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s", { currency: "USD" })]), 2, "a different currency");
  assert.equal(n([row("r", { payment_date: "2026-03-28", frequency: "Monthly" }), row("s", { frequency: "Annual" })]), 2, "a different frequency");
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s", { policy_number: "PA-99999" })]), 2, "another policy");
  assert.equal(n([row("r", { payment_date: "2026-03-28", policy_number: null }), row("s", { policy_number: null })]), 2, "no policy number");
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s", { starts_on: "2027-03-01" })]), 2, "the next premium, not started yet");
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s1", { family_member_name: "Aiko Tanaka" }), row("s2", { family_member_name: "Ren Tanaka" })]), 2, "one receipt stands for one stated premium");
});
test("'Yearly' and 'Annual' are the same frequency", () => {
  assert.equal(foldStatedPremiums([row("r", { payment_date: "2026-03-28", frequency: "Yearly" }), row("s", { frequency: "Annual" })], TODAY).length, 1);
});
test("the premiums route folds its records", () => {
  const route = readFileSync("app/api/premiums/route.ts", "utf8");
  assert.match(route, /maskShownText\(\{ records: foldStatedPremiums\(result\.rows, singaporeToday\(\)\) \}\)/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`one payment row: ${passed} passed`);
