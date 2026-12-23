/** TE2 round 90 #1: a national long-term care scheme's "Premium Notice" (its S$238.50 premium paid from MediSave) was read
 * with no role, so its premium was left off Premiums: a "Premium Notice" title named only a receipt, and a "Premium Due
 * Notice" named nothing. Both are the bill for the coming premium, as a renewal notice is: the reader's payment role is kept.
 * Pure; no model call.
 *   npm run -s documents:premium-notice-role-test */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";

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

console.log(`premium notice role: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
