// A plain one-off premium printed with its cover's length ("single premium for 26 months") is paid once, unless that length
// is itself a payment period or another payment period is printed (TE2 round 133 #1: a domestic helper's plan for 26 months
// was left out as "how often it is paid is not plain" and the schedule already on file was asked for again).
import assert from "node:assert/strict";
import { isOneOffPremium, isUnclearFrequency } from "@/lib/policies/premium-summary";

let n = 0;
const oneOff = [
  "single premium for 26 months",
  "One-time premium for the 26-month period",
  "One-off premium for 14 months",
  "Single premium, 14 months cover",
  "Lump sum for 2 years",
  "Single premium covering 26 months",
  "One-time premium for a 26 month term",
  // Round 134 LOW and TE2 on #1325: "paid once" with a cover length, and a length alone in brackets.
  "S$5.68 for the 5-year period, paid once", "for the 5-year period, paid once", "Paid once for 26 months", "Single premium (14 months)",
];
for (const f of oneOff) {
  assert.equal(isOneOffPremium({ frequency: f }), true, f);
  assert.equal(isUnclearFrequency({ frequency: f }), false, f);
  n++;
}
const unclear = [
  // The length is one payment period: may be one instalment of a recurring premium.
  "Single payment, 1 year cover", "One-time premium for 12 months", "Once-off for a 2 week trip", "Lump sum for 6 months", "One-off for 3 months",
  // Another payment period printed beside it.
  "Single premium for 26 months, payable yearly", "Single premium for 26 months then monthly", "One-time annual payment",
  "One-time premium, 26 monthly payments",
  // The length is not introduced as the cover's (for/covering/over, or a period/term word).
  "Single premium 26 months",
  // Critic on #1325: instalments, payments, a balance, a renewal or limited pay is not one payment.
  "Single premium paid in 5 instalments over 5 years", "Single premium, 5 payments over 5 years", "Single premium in 3 instalments over 24 months",
  "Single premium paid over 3 installments for 26 months", "one-time premium in 2 payments for 26 months", "Lump sum for 2 years instalments",
  "One-off payment of first premium, balance over 24 months", "Single premium; premiums payable for 10 years", "Limited pay for 5 years, single premium",
  "Single premium for 26 months, renewable for 26 months", "One-time premium for 3 years cover, auto-renew",
  // A length that is one payment period in weeks.
  "Single premium for 52 weeks", "Single premium for 13 weeks", "Single premium for 26 weeks",
  // Weak one-off words stay as they were.
  "Single, covers 12 months", "Paid once for a 6 month term", "Once, for a 3-week trip", "Paid once at the start of the year",
  "Paid once for 26 months, then yearly", "Once for 26 months and renewed", "Single life for 26 months", "Paid once (12 months)", "S$5.68 for 5 years, paid once, then S$5.68",
];
for (const f of unclear) {
  assert.equal(isOneOffPremium({ frequency: f }), false, f);
  assert.equal(isUnclearFrequency({ frequency: f }), true, f);
  n++;
}
console.log(`one-off-cover-length-test: ${n} passed`);
