/** A renewal notice prints the premium of the coming period for the one person it names: that premium is recorded, with the
 * start printed beside it (never the policy's first commencement), so Premiums keeps today's premium and names the new one with its start (TE2 round 72 #1: "New monthly
 * premium from 15/03/2027: NZ$96.40" was never stored, because a renewal notice is not personal proof of cover). Only under
 * a printed policy number, for exactly one household member, and only an amount the page prints. The summary's side (a
 * later-starting premium is named, never counted) is policies:upcoming-premium-test. Pure; no database or model.
 *   npm run -s premiums:renewal-premium-basis-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RENEWAL_PREMIUM_NOTE, currentPremiumBasis, premiumStartOnRecord, renewalPremiumStart } from "../../lib/rag/ingest";
import { isShortPeriodPremium, startsAfter } from "../../lib/policies/premium-summary";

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
test("RB4b the printed start is kept on the record whatever the basis (TE2 round 101: a renewal notice read as personal proof)", () => {
  const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
  assert.ok(ingest.includes("dedupeKey, premiumStartOnRecord(premiumBasis, renewalPremiumStart(printedText, extraction.premium.amount, extraction.premium.currency), new Date(), printedText)],"));
  const page = "Kingfisher Life\nCritiCare 70 renewal notice\nPolicy number: KL-70-0042\nCurrent premium: S$540.00 per year\nNew premium from 01/02/2027: S$612.00 per year";
  const now = new Date("2026-12-23T08:00:00Z");
  assert.equal(premiumStartOnRecord("personal", "2027-02-01", now, page), "2027-02-01", "a later start on personal proof is kept");
  assert.equal(premiumStartOnRecord("rider", "2027-02-01", now, page), "2027-02-01");
  assert.equal(premiumStartOnRecord("renewal", "2026-03-15", now, ""), "2026-03-15", "a renewal notice keeps its start, as before");
  // Critic on #1262: a schedule's own period start already passed is never written (a short trip's premium stays short-period).
  assert.equal(premiumStartOnRecord("personal", "2026-09-29", now, page), null);
  assert.equal(premiumStartOnRecord("personal", "2026-12-23", now, page), null, "today is no later start");
  assert.equal(premiumStartOnRecord("personal", "2026-12-24", new Date("2026-12-23T17:00:00Z"), page), null, "Singapore's today, not UTC's");
  assert.equal(premiumStartOnRecord("personal", null, now, page), null);
  assert.equal(currentPremiumBasis(notice({ personalCoverageConfirmed: true, premium: { amount: 612, currency: "SGD", frequency: "yearly" } }), page, ["m-faizal"]), "personal");
  assert.equal(renewalPremiumStart(page, 612, "SGD"), "2027-02-01");
  assert.equal(renewalPremiumStart(page, 540, "SGD"), null, "today's premium has no start");
  assert.equal(startsAfter({ period_start: "2027-02-01", document_start: null, payment_date: null } as never, "2026-12-23"), true, "Premiums names it, never counts it, until 1 Feb 2027");
});
test("RB4c a trip still to come keeps its premium short-period: its period's start is no new premium (Critic on #1262)", () => {
  const trip = "Kingfisher Travel\nTripEase Single Trip schedule\nPeriod of insurance: 10/01/2027 to 16/01/2027\nTotal premium payable: S$73.17";
  const start = renewalPremiumStart(trip, 73.17, "SGD");
  assert.equal(premiumStartOnRecord("personal", start, new Date("2026-12-23T08:00:00Z"), trip), null);
  assert.equal(isShortPeriodPremium({ frequency: null, period_start: null, period_end: null, document_start: "2027-01-10", document_end: "2027-01-16" }), true);
  const plan = "Policy schedule\nPolicy effective from 01/02/2027\nAnnual premium from 01/02/2027: S$540.00";
  assert.equal(premiumStartOnRecord("personal", renewalPremiumStart(plan, 540, "SGD"), new Date("2026-12-23T08:00:00Z"), plan), null, "a new policy's first premium is no new premium");
});
test("RB4 the record says where it came from", () => {
  const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
  assert.match(ingest, /premiumBasis === "renewal" \? RENEWAL_PREMIUM_NOTE/);
  assert.equal(RENEWAL_PREMIUM_NOTE, "Premium printed on the renewal notice");
});

const FIRST_START = "SYNTHETIC KAURI LIFE Renewal notice\nPolicy number: KL-55120-02\nCommencement date: 15/03/2019\nLife insured: Ari Example\nNew monthly premium from 15/03/2027: NZ$96.40";
test("RB5 the new premium's start is the date printed beside it, never the policy's first commencement", () => {
  assert.equal(renewalPremiumStart(PAGE, 96.4, "NZD"), "2027-03-15");
  assert.equal(renewalPremiumStart(FIRST_START, 96.4, "NZD"), "2027-03-15");
  assert.equal(currentPremiumBasis(notice(), FIRST_START, ["m-ari"]), "renewal");
  for (const [line, iso] of [
    ["Premium payable with effect from 1 April 2027: NZ$96.40", "2027-04-01"], ["Your premium w.e.f. 01/04/2027 is NZ$96.40", "2027-04-01"],
    ["On renewal on 15 March 2027 your premium will be NZ$96.40", "2027-03-15"], ["Renewal date: 15/03/2027\nNew premium: NZ$96.40 a month", "2027-03-15"],
    ["Your policy renews on 15/03/2027.\nRenewal premium NZ$96.40", "2027-03-15"], ["Effective 15 March 2027 the premium is NZ$96.40", "2027-03-15"],
  ] as const) assert.equal(renewalPremiumStart(line, 96.4, "NZD"), iso, line);
});
test("RB6 no printed start beside the premium (or only the first commencement, or two starts) records nothing", () => {
  const bare = "Renewal notice\nPolicy number: KL-55120-02\nLife insured: Ari Example\nYour new premium: NZ$96.40";
  assert.equal(renewalPremiumStart(bare, 96.4, "NZD"), null);
  assert.equal(currentPremiumBasis(notice(), bare, ["m-ari"]), null);
  assert.equal(renewalPremiumStart("Commencement date: 15/03/2019\nPolicy start date: 15/03/2019\nYour new premium: NZ$96.40", 96.4, "NZD"), null);
  assert.equal(renewalPremiumStart("New premium NZ$96.40 from 15/03/2027 (effective 01/04/2027)", 96.4, "NZD"), null, "two different starts");
  assert.equal(renewalPremiumStart("Policy effective date: 15/03/2019\nRenewal premium: NZ$96.40 monthly", 96.4, "NZD"), null, "the policy's effective date");
  assert.equal(renewalPremiumStart("Effective from 15/03/2019 (policy start)\nNew premium NZ$96.40", 96.4, "NZD"), null, "(policy start)");
  assert.equal(renewalPremiumStart("First premium from 15/03/2019\nRenewal premium NZ$96.40", 96.4, "NZD"), null, "first premium from");
  assert.equal(renewalPremiumStart("Starting from 15/03/2019\nLife insured: Ari\nNew premium NZ$96.40", 96.4, "NZD"), null, "a line above that is not about the premium");
  assert.equal(renewalPremiumStart("Policy effective date: 15/03/2019\nRenewal date: 15/03/2027\nNew premium NZ$96.40", 96.4, "NZD"), "2027-03-15");
  assert.equal(renewalPremiumStart("New premium from 15/03/2027: NZ$96.40\n\n\n\nOther", 69.4, "NZD"), null, "an amount it does not print");
});
test("RB7 the record's period start decides: a later start is not today's premium, a start already passed is", () => {
  const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
  // The start is written for every basis now (RB4b), the renewal basis included.
  assert.match(ingest, /dedupeKey, premiumStartOnRecord\(premiumBasis, renewalPremiumStart\(printedText/);
  assert.match(ingest, /notes=EXCLUDED\.notes, period_start=EXCLUDED\.period_start/);
  assert.equal(startsAfter({ period_start: "2027-03-15", document_start: "2019-03-15", payment_date: null }, "2026-12-22"), true);
  assert.equal(startsAfter({ period_start: "2026-03-15", document_start: "2019-03-15", payment_date: null }, "2026-12-22"), false);
});

for (const f of failures) console.error("FAIL", f);
console.log(`renewal premium basis: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
