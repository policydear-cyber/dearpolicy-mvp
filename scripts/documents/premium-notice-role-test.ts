/** TE2 round 90 #1: a national long-term care scheme's "Premium Notice" (its S$238.50 premium paid from MediSave) was read
 * with no role, so its premium was left off Premiums: a "Premium Notice" title named only a receipt, and a "Premium Due
 * Notice" named nothing. Both are the bill for the coming premium, as a renewal notice is: the reader's payment role is kept.
 * Pure; no model call.
 *   npm run -s documents:premium-notice-role-test */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";
import { currentPremiumBasis, renewalPremiumStart } from "@/lib/rag/ingest";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const doc = (title: string) => `${title}\nCareGuard National Long-Term Care Scheme\nInsured: Joanne Lee\nPolicy No: LTC-2208-551\nAnnual premium: S$238.50\nPaid in full from MediSave\nPremium due date: 30 September 2026`;
const role = (r: string, text: string) => plausibleRole(r as never, text, [{ pageNumber: 1, text }] as never, ["CareGuard National Long-Term Care Scheme"]);

for (const title of ["PREMIUM NOTICE 2026/2027", "Premium Due Notice", "Premium Payment Notice", "Notice of Premium Due"]) {
  test(`${title}: a renewal notice's role is kept`, () => assert.equal(role("renewal_statement", doc(title)), "renewal_statement"));
  test(`${title}: a receipt's role is kept`, () => assert.equal(role("premium_receipt", doc(title)), "premium_receipt"));
  test(`${title}: never a personal schedule`, () => assert.equal(role("personal_schedule", doc(title)), null));
}
test("control: a renewal notice as before", () => assert.equal(role("renewal_statement", doc("RENEWAL NOTICE")), "renewal_statement"));
test("control: a policy schedule is no premium notice", () => assert.equal(role("renewal_statement", doc("POLICY SCHEDULE")), null));
test("control: a schedule that tells you a premium notice will follow is still a schedule", () => assert.equal(role("personal_schedule", doc("POLICY SCHEDULE") + "\nA premium notice will be sent before each due date."), "personal_schedule"));

// TE2 on PR 1232: the role was kept but no premium was stored, because the notice prints its period with no start word.
const NOTICE = "PREMIUM NOTICE 2026/2027\nCareGuard National Long-Term Care Scheme\nPolicy No: LTC-2208-551\nInsured: Joanne Lee\nCover period: 01/10/2026 to 30/09/2027\nPremium due: S$238.50\nPaid in full from your MediSave Account on 01/10/2026";
const extraction = (role: string) => ({ documentRole: role, personalCoverageConfirmed: false, policyNumber: "LTC-2208-551", premium: { amount: 238.5, currency: "SGD", frequency: "yearly" }, paymentRecords: [] }) as never;
test("the notice's premium is stored, from the first day of its printed cover period", () => {
  assert.equal(role("renewal_statement", NOTICE), "renewal_statement");
  assert.equal(renewalPremiumStart(NOTICE, 238.5, "SGD"), "2026-10-01");
  assert.equal(currentPremiumBasis(extraction("renewal_statement"), NOTICE, ["m-joanne"]), "renewal");
});
test("a period is no premium start when the premium line names a renewal, two periods are printed, or the range runs backwards", () => {
  assert.equal(renewalPremiumStart("Period of insurance: 01/10/2026 to 30/09/2027\nRenewal premium: S$250.00", 250, "SGD"), null);
  assert.equal(renewalPremiumStart("Period of insurance: 01/10/2025 to 30/09/2026\nPeriod of insurance: 01/10/2026 to 30/09/2027\nPremium due: S$250.00", 250, "SGD"), null);
  assert.equal(renewalPremiumStart("Cover period: 01/10/2027 to 30/09/2026\nPremium due: S$250.00", 250, "SGD"), null);
  assert.equal(renewalPremiumStart("Cover period: 01/10/2026\nPremium due: S$250.00", 250, "SGD"), null, "one date is no range");
});
// Critic on PR 1232: a renewal notice prints the current period while its premium is for the next one; the renewal word sits
// in the title or another line. A coming premium anywhere on the notice gives no start (as before: nothing stored).
test("a renewal or coming premium anywhere on the notice gives no period start", () => {
  for (const t of ["Renewal Notice\nPolicy period: 15/01/2026 to 14/01/2027\nAnnual premium: S$238.50\nPlease pay by 15/01/2027",
    "Renewal Premium Notice\nPolicy period: 15/01/2026 to 14/01/2027\nPremium: S$238.50",
    "Policy period: 15/01/2026 to 14/01/2027\nPremium for the coming year: S$238.50",
    "Period of insurance: 01/01/2026 to 31/12/2026\nYour premium will increase to S$238.50",
    "Previous period: 01/10/2025 to 30/09/2026\nCover period: 01/10/2026 to 30/09/2027\nPremium due: S$238.50"]) assert.equal(renewalPremiumStart(t, 238.5, "SGD"), null, t);
});
console.log(`premium notice role: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
