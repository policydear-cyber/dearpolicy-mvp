/** Buddhist-era dates (Thailand) are read as their common-era dates, never shown as 2570 (TE2 round 70 #2: Home and Life
 * stages said "End date not printed" for "01/04/2569 - 31/03/2570 (B.E.)"). Made-up lines; no model call.
 *   node --import tsx scripts/documents/buddhist-era-dates-test.ts */
import assert from "node:assert/strict";
import { parsePrintedDate, printedDates } from "@/lib/documents/evidence";
import { dateFitsRole, factCheckExtraction, labelledDate, printedDateKinds } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const page = (text: string) => [{ pageNumber: 1, text }];

test("a Buddhist-era date is its common-era date, in every printed form", () => {
  assert.equal(parsePrintedDate("31/03/2570"), "2027-03-31");
  assert.equal(parsePrintedDate("15 June 2563"), "2020-06-15");
  assert.equal(parsePrintedDate("June 15, 2563"), "2020-06-15");
  assert.equal(parsePrintedDate("2569-04-01"), "2026-04-01");
  assert.equal(parsePrintedDate("12.09.2569"), "2026-09-12");
  // A grandparent's birth date in the Buddhist era (2490 = 1947).
  assert.equal(parsePrintedDate("02/01/2490"), "1947-01-02");
});
test("common-era dates are unchanged", () => {
  assert.equal(parsePrintedDate("31/03/2027"), "2027-03-31");
  assert.equal(parsePrintedDate("15 June 2020"), "2020-06-15");
  assert.equal(parsePrintedDate("1 January 2199"), "2199-01-01");
  assert.deepEqual(printedDates("Policy period 01/04/2026 - 31/03/2027"), ["2026-04-01", "2027-03-31"]);
});
test("never a year 2570: a date no era can make sense of is not a date", () => {
  assert.equal(parsePrintedDate("01/01/2300"), null);
  assert.equal(parsePrintedDate("01/01/2900"), null);
});
const FAMILY = "Lotus Family health plan\nPolicyholder: Mr. Somchai Wongsakul\nPeriod of insurance: 01/04/2569 - 31/03/2570 (B.E.)";
const LIFE = "Golden Lotus Whole Life 99/20\nDate of commencement: 15 June 2563\nPremium paying term: 20 years";
const MOTOR = "Voluntary motor insurance Type 1\nPeriod of insurance: 12/09/2569 - 12/09/2570";
test("a Buddhist-era period's dates fit their roles, and its end is the labelled end (Home's 'Policy dates')", () => {
  assert.deepEqual(printedDateKinds(page(FAMILY), "2027-03-31"), ["expiry"]);
  assert.equal(dateFitsRole(page(FAMILY), "2027-03-31", "end"), true);
  assert.equal(dateFitsRole(page(FAMILY), "2026-04-01", "start"), true);
  assert.equal(labelledDate(page(FAMILY), "end"), "2027-03-31");
  assert.equal(labelledDate(page(MOTOR), "end"), "2027-09-12");
  assert.equal(labelledDate(page(MOTOR), "start"), "2026-09-12");
  assert.equal(labelledDate(page(LIFE), "start"), "2020-06-15");
});
test("a reading that took the printed year literally (2570) never fits", () => {
  assert.equal(dateFitsRole(page(FAMILY), "2570-03-31", "end"), false);
});

const reading = (startDate: string | null, renewalOrExpiryDate: string | null) => PolicyExtractionSchema.parse({
  documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Lotus Assurance (fictitious)", productName: "Lotus Family", productsMentioned: ["Lotus Family"],
  policyNumber: "LF-2569-0042", groupPolicyNumber: null, policyType: "Health", policyholder: null, personalCoverageConfirmed: true, startDate, renewalOrExpiryDate,
  insuredPeople: [], referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const SCHEDULE = [{ pageNumber: 1, text: "Lotus Assurance (fictitious)\nLotus Family - Policy schedule\nPolicy number LF-2569-0042\nPeriod of insurance: 01/04/2569 - 31/03/2570 (B.E.)" }];
test("fact-check keeps the period in common-era dates, whether the reading gave them so or copied the printed year", () => {
  for (const [start, end] of [["2026-04-01", "2027-03-31"], ["2569-04-01", "2570-03-31"], ["01/04/2569", "31/03/2570"]] as const) {
    const out = factCheckExtraction(reading(start, end), SCHEDULE).extraction;
    assert.deepEqual([out.startDate, out.renewalOrExpiryDate], ["2026-04-01", "2027-03-31"], start + " - " + end);
  }
});
test("a reading with no dates gets none invented", () => {
  const out = factCheckExtraction(reading(null, null), SCHEDULE).extraction;
  assert.deepEqual([out.startDate, out.renewalOrExpiryDate], [null, null]);
});

console.log(`buddhist era dates: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
process.exit(failures.length ? 1 : 0);
