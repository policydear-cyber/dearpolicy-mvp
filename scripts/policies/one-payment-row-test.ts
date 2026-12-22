/** Payment records: a schedule's stated premium and the receipt for it are one payment, listed once, with the receipt's
 * paid date and the schedule's person (TE2 round 54 #3). Two paid rows, different people, a next premium not started,
 * or a row with no policy number are never folded.
 *   node --import tsx scripts/policies/one-payment-row-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldStatedPremiums, sameStatedOnce, type PaymentRow } from "../../lib/policies/one-payment-row";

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
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s1", { family_member_name: "Aiko Tanaka" }), row("s2", { family_member_name: "Ren Tanaka" })]), 3, "a receipt naming no one cannot be told apart between two people");
});
// Critic on PR 1068.
test("a receipt naming no one, matched by two people's stated premiums, folds neither", () => {
  const out = foldStatedPremiums([row("r", { payment_date: "2026-03-28" }), row("ann", { family_member_name: "Ann Lee" }), row("ben", { family_member_name: "Ben Lee" })], TODAY);
  assert.deepEqual(out.map((r) => r.id), ["r", "ann", "ben"]);
  assert.equal(out[0].family_member_name, null);
});
test("an old receipt never stands for the current stated premium", () => {
  const n = (rows: PaymentRow[]) => foldStatedPremiums(rows, TODAY).length;
  assert.equal(n([row("r", { payment_date: "2025-03-28" }), row("s", { starts_on: "2026-03-01" })]), 2, "paid a year before the printed start");
  assert.equal(n([row("r", { payment_date: "2024-03-28" }), row("s", {})]), 2, "no printed start: paid more than a year ago");
  assert.equal(n([row("r", { payment_date: "2026-10-01", frequency: "Monthly" }), row("s", { frequency: "Monthly" })]), 2, "a monthly receipt from two months ago");
  assert.equal(n([row("r", { payment_date: "2026-02-20" }), row("s", { starts_on: "2026-03-01" })]), 1, "paid just before the start");
  assert.equal(n([row("r", { payment_date: "2026-03-28" }), row("s", {})]), 1, "no printed start: paid within the year");
});
test("one receipt stands for one stated premium of the same person", () => {
  assert.equal(foldStatedPremiums([row("r", { payment_date: "2026-03-28" }), row("s1", { family_member_name: "Aiko Tanaka" }), row("s2", { family_member_name: "Aiko Tanaka" })], TODAY).length, 2);
});
// TE2 on PR 1068 (HIGH): a bare-$ premium is stored with no currency; the route threw and Payments failed to load.
test("a premium stored with no currency or amount never throws", () => {
  const out = foldStatedPremiums([row("r", { payment_date: "2026-03-28", currency: null }), row("s", { currency: null, family_member_name: "Aiko Tanaka" })], TODAY);
  assert.deepEqual(out.map((r) => [r.id, r.family_member_name]), [["r", "Aiko Tanaka"]], "two unlettered rows of one premium fold");
  assert.equal(foldStatedPremiums([row("r", { payment_date: "2026-03-28", currency: null }), row("s", {})], TODAY).length, 2, "unlettered and SGD are not the same");
  assert.equal(foldStatedPremiums([row("r", { payment_date: "2026-03-28", amount: null }), row("s", { amount: null })], TODAY).length, 2, "no amount never folds");
});
test("'Yearly' and 'Annual' are the same frequency", () => {
  assert.equal(foldStatedPremiums([row("r", { payment_date: "2026-03-28", frequency: "Yearly" }), row("s", { frequency: "Annual" })], TODAY).length, 1);
});
test("the premiums route folds its records", () => {
  const route = readFileSync("app/api/premiums/route.ts", "utf8");
  assert.match(route, /maskShownText\(\{ records: foldStatedPremiums\(result\.rows, singaporeToday\(\)\) \}\)/);
});
test("the same stated premium from a re-scan is listed once (TE2 round 56 #2)", () => {
  const stated = (id: string, o: Partial<PaymentRow> = {}) => row(id, { family_member_id: "m2", family_member_name: "Andres Dizon", policy_number: "BL-88123", amount: "1200.00", currency: "USD", product_name: "Bayanihan Dollar Life", starts_on: "2026-02-01", ...o });
  assert.deepEqual(foldStatedPremiums([stated("scan2"), stated("scan1")], TODAY).map((r) => r.id), ["scan2"]);
  assert.equal(sameStatedOnce([stated("a"), stated("b", { policy_number: "BL 88123" })]).length, 1, "number by letters and digits");
  const n = (rows: PaymentRow[]) => sameStatedOnce(rows).length;
  assert.equal(n([stated("a"), stated("b", { starts_on: "2027-02-01" })]), 2, "a different start (next year's premium)");
  assert.equal(n([stated("a"), stated("b", { family_member_id: "m3", family_member_name: "Lia Dizon" })]), 2, "another person");
  assert.equal(n([stated("a"), stated("b", { product_name: "Dollar Life Rider" })]), 2, "another product under the same number");
  assert.equal(n([stated("a"), stated("b", { amount: "1250.00" })]), 2, "another amount");
  assert.equal(n([stated("a"), stated("b", { frequency: "Monthly" })]), 2, "another frequency");
  assert.equal(n([stated("a", { payment_date: "2026-02-03" }), stated("b", { payment_date: "2026-02-03" })]), 2, "two receipts stay two payments");
  assert.equal(n([stated("a", { policy_number: null }), stated("b", { policy_number: null })]), 2, "no policy number");
  assert.equal(n([stated("a", { starts_on: null }), stated("b", { starts_on: null })]), 2, "no printed start: may be two years' premiums");
  // Critic on PR 1075.
  assert.equal(n([stated("a", { insurer: "Bayanihan Life" }), stated("b", { insurer: "Harbour Assurance" })]), 2, "another insurer");
  assert.equal(n([stated("a", { period_end: "2026-12-31" }), stated("b", { period_end: "2027-12-31" })]), 2, "another period end");
  assert.equal(n([stated("a", { product_name: null, notes: "Rider premium printed on its own rider document" }), stated("b", { product_name: null, notes: "Total premium" })]), 2, "a rider's own premium and a total");
});
test("a dateless statement's stated premium beside the schedule's is listed once (TE2 round 68 #4)", () => {
  const stated = (id: string, o: Partial<PaymentRow> = {}) => row(id, { family_member_id: "m4", family_member_name: "Siti Aminah binti Yusof", policy_number: "KH-LS-3109882", amount: "310.00", currency: "MYR", frequency: "Monthly", product_name: "LifeShield 25", insurer: "Kenanga Hayat", starts_on: "2019-08-05", ...o });
  const ids = (rows: PaymentRow[]) => sameStatedOnce(rows, TODAY).map((r) => r.id);
  assert.deepEqual(ids([stated("statement", { starts_on: null }), stated("schedule")]), ["schedule"]);
  assert.deepEqual(ids([stated("schedule"), stated("statement", { starts_on: null })]), ["schedule"], "either order");
  // Never folded.
  assert.equal(ids([stated("s1"), stated("s2", { starts_on: "2020-08-05" }), stated("statement", { starts_on: null })]).length, 3, "two dated premiums it could be");
  assert.equal(ids([stated("schedule"), stated("statement", { starts_on: null, amount: "320.00" })]).length, 2, "another amount");
  assert.equal(ids([stated("schedule"), stated("statement", { starts_on: null, family_member_id: "m5", family_member_name: "Nur Aisyah" })]).length, 2, "another person");
  assert.equal(ids([stated("schedule"), stated("statement", { starts_on: null, period_end: "2026-12-31" })]).length, 2, "the dateless row prints a period end");
  assert.equal(ids([stated("schedule"), stated("receipt", { starts_on: null, payment_date: "2026-11-05" })]).length, 2, "a paid row is a payment");
  assert.equal(ids([stated("schedule"), stated("statement", { starts_on: null, notes: "Rider premium printed on its own rider document" })]).length, 2, "a rider's own premium");
  // Critic on PR 1144: a renewal's next premium, not started yet, never stands for the current one.
  assert.deepEqual(foldStatedPremiums([stated("statement", { starts_on: null }), stated("renewal-next", { starts_on: "2027-08-05" })], TODAY).map((r) => r.id).sort(), ["renewal-next", "statement"]);
  assert.deepEqual(ids([stated("statement", { starts_on: null }), stated("schedule"), stated("renewal-next", { starts_on: "2027-08-05" })]), ["schedule", "renewal-next"], "a past schedule and a future renewal: folds into the past one");
  assert.equal(sameStatedOnce([stated("statement", { starts_on: null }), stated("schedule")]).length, 2, "without today, nothing folds this way");
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`one payment row: ${passed} passed`);
