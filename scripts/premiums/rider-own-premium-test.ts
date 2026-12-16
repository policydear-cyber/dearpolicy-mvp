/** A rider filed as its own document prints its own premium: that premium is the household's current cost, recorded like a
 * schedule's (TE2 round 36: a separate co-pay rider's S$310 a year was never counted and had no "Not counted" line). Only
 * when the rider prints a policy number and names exactly one household member; a rider's general wording, a rider that
 * names no one or several people, and a premium the page does not print are never recorded. Pure; no database or model.
 *   npm run -s premiums:rider-own-premium-test */
import assert from "node:assert/strict";
import { currentPremiumBasis } from "../../lib/rag/ingest";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const PAGE = "SYNTHETIC CORAL ShieldCare Co-pay Rider\nPolicy number: CRL-77120\nLife insured: Priya Kumar\nRider premium: SGD 310 a year\nCo-payment cap per policy year: S$3,000";
const rider = (extra: Record<string, unknown> = {}) => ({ documentRole: "rider", personalCoverageConfirmed: false, policyNumber: "CRL-77120",
  premium: { amount: 310, currency: "SGD", frequency: "annual" }, paymentRecords: [], ...extra }) as never;

test("P1 a stand-alone rider naming one member under a printed policy number records its own printed premium", () => {
  assert.equal(currentPremiumBasis(rider(), PAGE, ["m-priya"]), "rider");
});
test("P2 personal proof is unchanged", () => {
  assert.equal(currentPremiumBasis(rider({ documentRole: "personal_schedule", personalCoverageConfirmed: true }), PAGE, ["m-priya"]), "personal");
  assert.equal(currentPremiumBasis(rider({ documentRole: "personal_schedule", personalCoverageConfirmed: true }), PAGE, []), "personal");
});
test("C1 control: a rider's wording (no policy number, or no member named) records nothing", () => {
  assert.equal(currentPremiumBasis(rider({ policyNumber: null }), PAGE, ["m-priya"]), null);
  assert.equal(currentPremiumBasis(rider(), PAGE, []), null);
});
test("C2 control: a rider naming two members is not given to either", () => {
  assert.equal(currentPremiumBasis(rider(), PAGE, ["m-priya", "m-daniel"]), null);
});
test("C3 control: a premium the page does not print, or a payment list, is never recorded this way", () => {
  assert.equal(currentPremiumBasis(rider({ premium: { amount: 410, currency: "SGD", frequency: "annual" } }), PAGE, ["m-priya"]), null);
  assert.equal(currentPremiumBasis(rider({ paymentRecords: [{ amount: 310 }] }), PAGE, ["m-priya"]), null);
});
test("C4 control: other non-personal roles stay as before (a wording, a product summary)", () => {
  for (const role of ["policy_wording", "product_summary", "brochure", "endorsement"]) assert.equal(currentPremiumBasis(rider({ documentRole: role }), PAGE, ["m-priya"]), null, role);
});
console.log(`rider own premium: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
if (failures.length) process.exit(1);
