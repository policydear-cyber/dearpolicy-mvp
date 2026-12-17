/** A condition's sentence never starts with a filing or system code stored as its cover ("1105 CD-594 COI_SAF: does not
 * pay when …"), while a real cover name still leads it (Live tester 17 Dec, Benefits "Exclusions, waiting periods and
 * limits"). Made-up conditions; no database, no network, no model. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { describeCondition, type CoverCondition } from "@/lib/insurance/cover-conditions";

const c = (productName: string | null, kind: CoverCondition["kind"] = "exclusion"): CoverCondition => ({
  id: "c", policyId: "p", productName, kind, cause: "war_terrorism" as CoverCondition["cause"], appliesToEvents: [], conditionNames: [],
  days: 90, amount: null, amountBasis: null, scope: null, carveOut: null, sourcePage: 2, quote: "q", needsReview: false } as CoverCondition);

test("a code stored as the cover is left out of the sentence", () => {
  for (const code of ["1105 CD-594 COI_SAF", "SGGRP_COI_APP", "POL_SCHED_V2"]) {
    const text = describeCondition(c(code));
    assert.ok(!text.includes(code), text);
    assert.match(text, /^does not pay when the cause is /);
    assert.match(describeCondition(c(code, "waiting_period")), /^pays nothing in the first 90 days of the cover/);
  }
});

test("a real cover name still leads the sentence; no name, no prefix", () => {
  for (const name of ["Harbour Critical Cover", "PRUShield Plus (PW9)", "Term 20", "GTL", "Plan B"])
    assert.ok(describeCondition(c(name)).startsWith(name + ": does not pay"), name);
  assert.match(describeCondition(c(null)), /^does not pay when/);
  assert.match(describeCondition(c("  ")), /^does not pay when/);
});
