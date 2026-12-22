/** A renewal notice prints the premium of the coming period for the one person it names: that premium is recorded, with the
 * notice's start, so Premiums keeps today's premium and names the new one with its start (TE2 round 72 #1: "New monthly
 * premium from 15/03/2027: NZ$96.40" was never stored, because a renewal notice is not personal proof of cover). Only under
 * a printed policy number, for exactly one household member, and only an amount the page prints. The summary's side (a
 * later-starting premium is named, never counted) is policies:upcoming-premium-test. Pure; no database or model.
 *   npm run -s premiums:renewal-premium-basis-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RENEWAL_PREMIUM_NOTE, currentPremiumBasis } from "../../lib/rag/ingest";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const PAGE = "SYNTHETIC KAURI LIFE Renewal notice\nPolicy number: KL-55120-02\nLife insured: Ari Example\nYour cover renews on 15/03/2027 for the year to 14/03/2028.\nNew monthly premium from 15/03/2027: NZ$96.40 (was NZ$88.10).";
const notice = (extra: Record<string, unknown> = {}) => ({ documentRole: "renewal_statement", personalCoverageConfirmed: false, policyNumber: "KL-55120-02",
  premium: { amount: 96.4, currency: "NZD", frequency: "monthly" }, paymentRecords: [], ...extra }) as never;

test("RB1 a renewal notice naming one member under a printed policy number records its printed premium", () => {
  assert.equal(currentPremiumBasis(notice(), PAGE, ["m-ari"]), "renewal");
  assert.equal(currentPremiumBasis(notice(), PAGE, ["m-ari", "m-ari"]), "renewal", "the same member twice is one");
});
test("RB2 never without a policy number, for no one or for two people, or an amount the page does not print", () => {
  assert.equal(currentPremiumBasis(notice({ policyNumber: null }), PAGE, ["m-ari"]), null);
  assert.equal(currentPremiumBasis(notice(), PAGE, []), null);
  assert.equal(currentPremiumBasis(notice(), PAGE, ["m-ari", "m-bea"]), null);
  assert.equal(currentPremiumBasis(notice({ premium: { amount: 69.4, currency: "NZD", frequency: "monthly" } }), PAGE, ["m-ari"]), null);
  assert.equal(currentPremiumBasis(notice({ paymentRecords: [{ amount: 96.4 }] }), PAGE, ["m-ari"]), null, "a payment list is recorded as payments");
});
test("RB3 a letter (a premium revision) or an annual statement is not a renewal notice", () => {
  for (const role of ["insurer_letter", "annual_statement", "premium_receipt", "policy_wording"]) assert.equal(currentPremiumBasis(notice({ documentRole: role }), PAGE, ["m-ari"]), null, role);
});
test("RB4 the record says where it came from, and carries the document's own start through the summary", () => {
  const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
  assert.match(ingest, /premiumBasis === "renewal" \? RENEWAL_PREMIUM_NOTE/);
  assert.equal(RENEWAL_PREMIUM_NOTE, "Premium printed on the renewal notice");
});

for (const f of failures) console.error("FAIL", f);
console.log(`renewal premium basis: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
