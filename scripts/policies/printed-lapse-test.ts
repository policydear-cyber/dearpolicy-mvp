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

test("not the policy lapsing", () => {
  for (const t of ["The premium holiday lapsed on 1 May 2026.", "The policy lapsed on 1 May 2026 in respect of the supplementary benefit.",
    "The policy lapsed on 1 March 2026 owing to late payment. The policy remains in force.", "Rider lapsed on 1 May 2026.\nIf the policy lapsed for more than 6 months you must reapply.",
    "If the policy lapsed on 1 March 2026 you must reapply.", "The rider attached to this policy lapsed on 1 May 2026.", "This policy lapsed on 1 March 2026 only as to the waiver of premium benefit.",
    "This policy lapsed on 1 January 2026.\nYour policy has been reinstated with effect from 15 February 2026.", ""]) assert.equal(one(t), null, t);
});

test("a file of several policies: the lapse is only the policy its page names", () => {
  const lapse = printedPolicyLapse([{ page: 1, text: "Duo Care\nPolicy no. EX-1301\nThis policy lapsed on 1 March 2026." }, { page: 2, text: "Duo Term\nPolicy no. EX-1302\nIn force." }]);
  assert.ok(lapse);
  assert.equal(lapseIsFor(lapse, "EX-1301"), true);
  assert.equal(lapseIsFor(lapse, "EX-1302"), false);
  assert.equal(lapseIsFor(lapse, null), false);
  // Whose it is can't be told when its page prints two numbers: no lapse at all.
  assert.equal(printedPolicyLapse([{ page: 1, text: "Policy no. EX-1301\nPolicy no. EX-1302\nThis policy lapsed on 1 March 2026." }]), null);
  // Any label ("Contract no.", "Certificate No.", or none): the document's own numbers decide (TE2 #965).
  for (const label of ["Contract no.", "Certificate No.", "Ref"]) {
    const l = printedPolicyLapse([{ page: 1, text: `Duo Care\n${label} EX-1301\nThis policy lapsed on 1 March 2026.` }, { page: 2, text: `Duo Term\n${label} EX-1302\nIn force.` }]);
    assert.ok(l, label);
    assert.equal(lapseIsFor(l, "EX-1301", ["EX-1301", "EX-1302"]), true, label);
    assert.equal(lapseIsFor(l, "EX-1302", ["EX-1301", "EX-1302"]), false, label);
    assert.equal(lapseIsFor(l, null, ["EX-1301", "EX-1302"]), false, label);
  }
  // One policy: every record of it.
  assert.equal(lapseIsFor(one("Policy no. EX-1001\nThis policy lapsed on 1 March 2026."), null), true);
});
