/** printedPolicyLapse: when a document's own words say the policy itself lapsed (TE2 round 37 #1/#3; Critic and TE2 on
 * #965/#969). One rule for Premiums and Coverage. Made-up text; no model key, database or network.
 *   npm run -s policies:printed-lapse-test */
import assert from "node:assert/strict";
import test from "node:test";
import { lapseIsFor, printedPolicyLapse } from "@/lib/policies/printed-lapse";

const one = (t: string) => printedPolicyLapse([{ page: 1, text: t }]);

test("the policy's own lapse, in the ways letters say it", () => {
  for (const t of ["This policy lapsed on 1 March 2026 due to non-payment.", "Your policy has lapsed on 1 March 2026.",
    "We can confirm that your policy lapsed on 1 March 2026.", "We would like to inform you that your policy lapsed on 1 March 2026.",
    "This policy lapsed on 1 March 2026 for non-payment and all benefits ceased.", "This policy lapsed on 1 March 2026 together with its attached riders.",
    "Inpatient Hospital Benefit\nThis policy\nlapsed on 1 March 2026 due to non-payment."]) assert.equal(one(t)?.date, "2026-03-01", t);
});

test("another policy still in force never takes this policy's lapse back (TE2 on #1403)", () => {
  for (const t of ["This policy lapsed on 1 March 2026. Cover under your other policy HM-T9-9900001 continues in force.",
    "This policy lapsed on 1 March 2026.\nAnother policy you hold with us, EX-2201, remains in force.",
    "This policy lapsed on 1 March 2026. All other policies remain in force."]) assert.equal(one(t)?.date, "2026-03-01", t);
  // This policy itself said to be in force, alone or beside the other one: no lapse is said.
  for (const t of ["This policy lapsed on 1 March 2026. Your other policy and this policy remain in force.",
    "This policy lapsed on 1 March 2026. Your other policy was cancelled. The policy remains in force.",
    "This policy lapsed on 1 March 2026. Cover continues in force.",
    // Wrapped lines, and a sentence that names another policy while saying this one is on (Critic #1416).
    "This policy lapsed on 1 March 2026. This policy has since been reinstated and remains in\nforce.", "This policy lapsed on 1 March 2026. Your policy is still\nin force.",
    "This policy lapsed on 1 March 2026. Your policy remains in force, as does your other policy.", "This policy lapsed on 1 March 2026. Unlike another policy you hold, your policy remains in force.",
    "This policy lapsed on 1 March 2026. It replaces another policy and remains in force.", "This policy lapsed on 1 March 2026. Your other policies are unaffected; the policy remains in force.",
    "This policy lapsed on 1 March 2026. Both this and your other policy remain in force.", "This policy lapsed on 1 March 2026. Another policy replaced it and the cover remains in force.",
    "This policy lapsed on 1 March 2026. Your other policy, like this one, remains in force.", "This policy lapsed on 1 March 2026. The policy\nremains in force."]) assert.equal(one(t), null, t);
  for (const t of ["This policy lapsed on 1 March 2026. Cover under your other policy HM-T9-9900001 continues in\nforce.", "This policy lapsed on 1 March 2026. The other plan remains in force."]) assert.equal(one(t)?.date, "2026-03-01", t);
});

test("the policy said to be in force again takes its lapse back (TE2 on #1416)", () => {
  const L = "This policy lapsed on 1 March 2026. ";
  for (const t of ["This policy is in force again.", "Your policy is back in force.", "The policy is now in force.", "Your policy is once again in force.", "The policy has been put back in force.", "Your policy is now\nback in force.", "Your policy EX-1301 is back in force with effect from 1 April 2026.", "This policy is in force again and your cover continues."]) assert.equal(one(L + t), null, t);
  // A condition, a refusal or what would happen is no such fact: the lapse stands.
  for (const t of ["Once we receive your payment the policy is back in force.", "If you pay by 1 April 2026 your policy is in force again.", "The policy is not now in force.", "Your policy is no longer in force.",
    "Your policy will be back in force after payment.", "The policy is back in force upon receipt of the premium.", "Your other policy is now in force.",
    // Critic on #1426: a negative subject, another person's policy, a limit or an old fact.
    "No cover is now in force.", "None of your policies is now in force.", "Your spouse's policy is in force again.", "Your policy is now in force until 1 March 2026.",
    "The policy is now in force for the grace period only.", "The policy is now in force only as a paid-up policy of nil value.", "The policy was put back in force in 2024 and lapsed again.",
    "Please disregard any statement that the policy is now in force.", "The rider is in force again.", "Is your policy back in force?"]) assert.equal(one(L + t)?.date, "2026-03-01", t);
});

test("back in force said the way letters say it, with its date and number checked (TE2 and Critic on #1426)", () => {
  const L = "Policy Number: EX-1301\nThis policy lapsed on 1 March 2026.\n";
  // Critic on #1446: a welcome letter's undated "now in force" before the lapse is an old fact; "back in force" is not.
  for (const t of ["Your policy is now in force.", "Dear Mr Tan, your policy is now in force.", "We are writing to confirm that your policy is now in force."]) assert.equal(one(t + "\n" + L)?.date, "2026-03-01", t);
  for (const t of ["Your policy is back in force.", "Dear Mr. Tan, your policy is back in force."]) { assert.equal(one(t + "\n" + L), null, t); assert.equal(one(L + t), null, t); }
  for (const t of ["We are pleased to confirm that your policy is back in force.", "We're pleased to confirm that your policy is back in force.", "We\u2019re happy to confirm that your policy number EX-1301 is now in force.", "Reinstatement\nYour policy no EX-1301 is back in force.", "Your policy no. EX-1301 is back in force.",
    "Dear Mr Tan, we are pleased to confirm that your policy is back in force.", "We are writing to confirm that your policy is back in force.", "We have received your payment and\nyour policy is back in force.", "We are happy to inform you that your policy EX-1301 is in force again from 1 April 2026.", "Your policy is back in force and all benefits apply.",
    "Cover under this policy is in force again.", "Your policy is back in force from 1 March 2026."]) assert.equal(one(L + t), null, t);
  for (const t of ["The policy was put back in force from 1 April 2020.", "Your policy EX-9999 is now in force.", "Your policy number EX-9999 is now in force.", "Your policy no EX-9999 is now in force.", "We are pleased to confirm that your policy number EX-9999 is now in force.",
    "Policy Number: EX-9999\nYour policy number EX-9999 is now in force.", "We cannot confirm\nYour policy is now in force.", "Your policy no. EX-9999 is back in force.", "Dear Mr Tan, once we receive payment your policy is back in force.", "We have not received your payment and your policy is back in force.",
    "We are writing to confirm whether your policy is back in force.", "We have received your payment and your rider is back in force.", "This applies only where\nThe policy is now in force.", "We cannot confirm that\nThe policy is now in force.", "We are unable to confirm that your policy is back in force.",
    "We will be pleased to confirm that your policy is back in force once you pay.", "We are pleased to confirm that your rider is back in force.", "Cover under your other policy is in force again.", "Your policy is back in force and all benefits apply after 90 days."])
    assert.equal(one(L + t)?.date, "2026-03-01", t);
});

test("not the policy lapsing", () => {
  for (const t of ["The premium holiday lapsed on 1 May 2026.", "The policy lapsed on 1 May 2026 in respect of the supplementary benefit.",
    "The policy lapsed on 1 March 2026 owing to late payment. The policy remains in force.", "Rider lapsed on 1 May 2026.\nIf the policy lapsed for more than 6 months you must reapply.",
    "If the policy lapsed on 1 March 2026 you must reapply.", "The rider attached to this policy lapsed on 1 May 2026.", "This policy lapsed on 1 March 2026 only as to the waiver of premium benefit.",
    "This policy lapsed on 1 January 2026.\nYour policy has been reinstated with effect from 15 February 2026.", ""]) assert.equal(one(t), null, t);
});

test("a schedule's status field for the policy itself (TE2 round 46)", () => {
  for (const t of ["Policy status: Lapsed on 1 March 2026 for non-payment of premium.", "Plan status - Lapsed on 1 March 2026", "Status of policy: lapsed on 1 March 2026.",
    "Junior Hospital Plan\nPolicy no. JH-4410\nPolicy status: Lapsed on 1 March 2026 for non-payment of premium.\nAnnual premium: S$300.00", "Contract status Lapsed on 1 March 2026", "Policy Status\nLapsed on 1 March 2026", "Policy status:\nLapsed on 1 March 2026 for non-payment."]) assert.equal(one(t)?.date, "2026-03-01", t);
  for (const t of ["Rider status: Lapsed on 1 March 2026.", "Benefit status: Lapsed on 1 March 2026", "Policy status: Lapsed on 1 March 2026.\nYour policy has been reinstated with effect from 1 April 2026.",
    "Policy status: Lapsed on 1 March 2026. The policy remains in force for the basic plan.", "If your policy status: lapsed on 1 March 2026 you must reapply.", "Premium status: Lapsed on 1 March 2026", "Previous policy status: Lapsed on 1 March 2024.\nPolicy status: In force.", "Policy\tStatus\nA1\tLapsed on 1 March 2026\nB2\tIn force",
    "Rider status\nLapsed on 1 March 2026"]) assert.equal(one(t), null, t);
});

test("a file of several policies: the lapse is only the one its page shows, whatever the label (TE2 #965)", () => {
  const two = (label: string) => printedPolicyLapse([{ page: 1, text: `Duo Care\n${label} EX-1301\nThis policy lapsed on 1 March 2026.` }, { page: 2, text: `Duo Term\n${label} EX-1302\nIn force.` }]);
  for (const label of ["Policy no.", "Contract no.", "Certificate No.", "Ref"]) {
    const l = two(label), care = { number: "EX-1301", page: 1, product: "Duo Care" }, term = { number: "EX-1302", page: 2, product: "Duo Term" };
    assert.ok(l, label);
    assert.equal(lapseIsFor(l, care, [term]), true, label);
    assert.equal(lapseIsFor(l, term, [care]), false, label);
    // No numbers on the records: the page each was read from, or its product printed beside the lapse, decides.
    assert.equal(lapseIsFor(l, { product: "Duo Care", page: 1 }, [{ product: "Duo Term", page: 2 }]), true, label);
    assert.equal(lapseIsFor(l, { product: "Duo Term", page: 2 }, [{ product: "Duo Care", page: 1 }]), false, label);
    assert.equal(lapseIsFor(l, { product: "Duo Term" }, [{ product: "Duo Care" }]), false, label + ": no page, name not beside the lapse");
    assert.equal(lapseIsFor(l, { product: "Duo Care" }, [{ product: "Duo Term" }]), true, label + ": its name is beside the lapse");
  }
  // Both numbers on the lapse's page: whose it is is not known.
  const both = printedPolicyLapse([{ page: 1, text: "Policy no. EX-1301\nPolicy no. EX-1302\nThis policy lapsed on 1 March 2026." }]);
  assert.equal(lapseIsFor(both, { number: "EX-1301" }, [{ number: "EX-1302" }]), false);
  // "EX-1" is not printed inside "EX-10".
  const ten = printedPolicyLapse([{ page: 1, text: "Policy no. EX-10\nThis policy lapsed on 1 March 2026." }]);
  assert.equal(lapseIsFor(ten, { number: "EX-10" }, [{ number: "EX-1" }]), true);
  assert.equal(lapseIsFor(ten, { number: "EX-1" }, [{ number: "EX-10" }]), false);
});

test("one policy: every record of it, even with a second labelled number on the page (TE2 #965 MED)", () => {
  const l = printedPolicyLapse([{ page: 1, text: "Policy no. EX-1001\nMember no. M-88231\nThis policy lapsed on 1 March 2026." }]);
  assert.ok(l);
  assert.equal(lapseIsFor(l, { number: "EX-1001", product: "CarePlan" }, [{ number: "EX-1001", product: "CarePlan Rider" }]), true);
  assert.equal(lapseIsFor(l, { product: "CarePlan" }), true, "a record with no number of a one-product document");
});

test("a form's bare status line (TE2 round 68 #1)", () => {
  for (const t of ["Senior Hospital & Surgical\nPolicy no. SH-7781\nStatus: Lapsed on 15 October 2026 (premium not paid within the grace period).\nAnnual premium: RM3,600.00",
    "Status: Lapsed on 15 October 2026", "Status - lapsed on 15 October 2026.",
    // The policy's own benefit rows above it (TE2 on PR 1139).
    "Senior Hospital & Surgical\nBenefit limit: RM 50,000 per year\nStatus: Lapsed on 15 October 2026",
    "Life Plan\nSum assured (death benefit): RM 200,000\n\nStatus: Lapsed on 15 October 2026",
    "Benefits\nRoom and board: RM 200 a day\nSurgical fees: RM 5,000\n\nPolicy no. SH-7781\nStatus: Lapsed on 15 October 2026",
    "Policy: Senior Hospital & Surgical\nBenefit limit: RM 50,000 per year\nRoom and board: RM 200 a day\nStatus: Lapsed on 15 October 2026",
    "Plan: Family Benefit Plan\nStatus: Lapsed on 15 October 2026", "Benefits\nRoom and board RM 200\nStatus: Lapsed on 15 October 2026"]) assert.equal(one(t)?.date, "2026-10-15", t);
  for (const t of [
    // A rider's block, or more than one status line: not the policy's own.
    "Rider: Critical Illness Booster\nSum assured: RM50,000\nStatus: Lapsed on 15 October 2026",
    "Hospital Rider\n\nStatus: Lapsed on 15 October 2026",
    "Waiver of Premium Benefit\nStatus: Lapsed on 15 October 2026",
    "Waiver of Premium Benefit\n\nStatus: Lapsed on 15 October 2026",
    // A benefit block's heading over its figure row, or the policy printed in force elsewhere (Critic on PR 1146).
    "Policy status: In force\n\nHospital Income Benefit\nDaily benefit RM200\nStatus: Lapsed on 15 October 2026",
    "Basic plan: SecureLife (in force)\n\nHospital Income Benefit\nDaily benefit RM200\nStatus: Lapsed on 15 October 2026",
    "SecureLife\nSum assured RM200,000\n\nHospital Income Benefit\nDaily benefit RM200\nStatus: Lapsed on 15 October 2026",
    "SecureLife\nPolicy status: Active\nStatus: Lapsed on 15 October 2026",
    "SUPPLEMENTARY BENEFITS\n\nCritical Illness Booster\nSum assured RM50,000\n\nStatus: Lapsed on 15 October 2026",
    "Status: Lapsed on 15 October 2026 (rider premium not paid)",
    "Basic plan\nStatus: In force\n\nHospital rider\nStatus: Lapsed on 15 October 2026",
    "Status: Lapsed on 15 October 2026\nStatus: Reinstated",
    // Not at the start of its line, a condition, or still in force.
    "Rider Status: Lapsed on 15 October 2026", "Payment status: Lapsed on 15 October 2026", "If status: lapsed on 15 October 2026 you must reapply.",
    "Status: Lapsed on 15 October 2026.\nThe policy remains in force for the basic plan.",
    "Status: Lapsed on 15 October 2026.\nYour policy has been reinstated with effect from 1 November 2026."]) assert.equal(one(t), null, t);
});
