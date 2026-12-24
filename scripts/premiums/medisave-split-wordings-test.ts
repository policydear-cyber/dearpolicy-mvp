/**
 * TE2 round 81 #1: a Shield certificate printed "Paid by MediSave: S$1,230.00", "Paid in cash: S$416.50" and "Total annual
 * premium (incl. GST): S$1,646.50", and Premiums showed S$1,646.50 as the cost with no word that S$1,230 comes from
 * MediSave. The split was read in one wording only, and only when the reading took a part. Now any common wording counts,
 * whichever figure was read, but only when the two parts add up to the printed total or the reading. Pure functions
 * (printedPremiumTable at ingestion, premiumSplit on the Premiums page); no model.
 */
import assert from "node:assert/strict";
import { printedPremiumTable } from "@/lib/rag/ingest";
import { premiumSplit } from "@/lib/policies/premium-summary";

function premiums(text: string, read: number) {
  const t = printedPremiumTable(text, read);
  const amount = t.total ?? read;
  return { amount, ...premiumSplit(amount, t.split) };
}
const full = { total: 1646.5, medisave: 1230, cash: 416.5 };
const split: [string, string, number][] = [
  ["paid by / paid in", "Shield Plan Certificate\nPaid by MediSave: S$1,230.00\nPaid in cash: S$416.50\nTotal annual premium (incl. GST): S$1,646.50", 1646.5],
  ["colon labels, total read", "Premium\nMediSave: S$1,230.00\nCash: S$416.50\nTotal annual premium: S$1,646.50", 1646.5],
  ["colon labels, cash read, total printed", "Premium\nMediSave: S$1,230.00\nCash: S$416.50\nTotal annual premium: S$1,646.50", 416.5],
  ["colon labels, cash read, no total", "Annual premium\nMediSave: S$1,230.00\nCash: S$416.50", 416.5],
  ["one line", "Annual premium S$1,646.50. Payable by MediSave S$1,230.00 and cash S$416.50", 1646.5],
  ["of which", "Annual premium S$1,646.50, of which S$1,230.00 is payable from MediSave", 1646.5],
  ["deduction", "Total premium S$1,646.50\nLess: MediSave deduction S$1,230.00\nCash payable S$416.50", 1646.5],
  ["SGD", "Total annual premium SGD 1,646.50\nPayable by MediSave SGD 1,230.00\nPayable in cash SGD 416.50", 1646.5],
  ["round 15 wording, component read", "MediShield Life premium S$400.00\nTotal annual premium S$1,646.50\nPremium payable by MediSave S$1,230.00\nPremium payable in cash S$416.50", 400],
];
for (const [name, text, read] of split) {
  const p = premiums(text, read);
  assert.deepEqual({ total: p.total, medisave: p.medisave, cash: p.cash }, full, name);
  assert.equal(p.amount, 1646.5, name);
}
// Never a split that the page does not print as one.
const none: [string, string, number][] = [
  ["a MediSave limit", "Total annual premium S$1,646.50\nMediSave withdrawal limit: S$300.00\nCash: S$1,346.50", 1646.5],
  ["parts do not add up", "Total annual premium S$1,646.50\nMediSave: S$1,000.00\nCash: S$416.50", 1646.5],
  ["a bill, not a premium", "Hospital bill\nMediSave: S$1,230.00\nCash: S$416.50", 416.5],
  ["MediSave claim", "Total annual premium S$1,646.50\nMediSave claimable up to S$1,230.00\nCash: S$416.50", 1646.5],
  // Critic on #1203: parts of two members or two plans never pair, and a balance or a bonus is not a part.
  ["two members, Lim's cash read", "Tan Ah Kow\nPremium\nMediSave S$1,230.00\nCash S$416.50\nLim Mei Ling\nPremium\nMediSave S$800.00\nCash S$200.00", 200],
  ["two plans", "Plan A annual premium\nMediSave: S$1,230.00\nPlan B annual premium\nCash: S$416.50", 416.5],
  ["MediSave balance", "Premium\nMediSave balance S$1,230.00\nCash: S$416.50", 416.5],
  ["two plans, each line named", "Plan A annual premium MediSave: S$1,230.00\nPlan B annual premium Cash: S$416.50", 416.5],
  ["cash bonus", "Premium\nCash bonus: S$416.50\nMediSave: S$1,230.00", 416.5],
  ["two blocks add up alike", "Premium\nMediSave: S$1,230.00\nCash: S$416.50\nRenewal premium\nMediSave: S$1,246.50\nCash: S$400.00\nTotal annual premium S$1,646.50", 1646.5],
];
for (const [name, text, read] of none) {
  const t = printedPremiumTable(text, read);
  assert.equal(t.split, null, name);
  assert.equal(t.total, null, name);
}
// TE2 rounds 90 #1, 91 #1 and 93 #1: MediSave pays it all (a cash part of S$0.00, or "paid in full from your MediSave
// Account"), or the MediSave line names whose account pays: the split is said, never a premium read as all cash.
const whole: [string, string, number, { total: number; medisave: number; cash: number }][] = [
  ["cash S$0.00 beside", "Annual Premium: S$612.00\nMediSave: S$612.00 (Cash: S$0.00)", 612, { total: 612, medisave: 612, cash: 0 }],
  ["cash S$0.00 below", "Annual premium S$612.00\nPayable by MediSave: S$612.00\nPayable in cash: S$0.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["paid in full, no figure", "Cover period: 01/10/2026 to 30/09/2027\nPremium due: S$238.50\nPaid in full from your MediSave Account on 01/10/2026", 238.5, { total: 238.5, medisave: 238.5, cash: 0 }],
  // TE2 round 132 #1: MediSave named as the payer without "in full", on the premium's own line or the next.
  ["policyholder's MediSave, same line", "Premium: S$180.00 per year, paid from the policyholder's MediSave", 180, { total: 180, medisave: 180, cash: 0 }],
  ["your MediSave Account, next line", "Annual premium S$180.00\nPaid from your MediSave Account", 180, { total: 180, medisave: 180, cash: 0 }],
  ["payable by MediSave, next line", "Annual premium S$180.00\nPayable by MediSave", 180, { total: 180, medisave: 180, cash: 0 }],
  ["in full, same line", "Premium: S$180.00 per year, paid in full from MediSave", 180, { total: 180, medisave: 180, cash: 0 }],
  ["the premium is paid", "Annual premium S$180.00\nThe premium is paid from your MediSave Account", 180, { total: 180, medisave: 180, cash: 0 }],
  ["deducted from MediSave", "Annual premium S$180.00\nDeducted from your MediSave Account on 01/04/2026", 180, { total: 180, medisave: 180, cash: 0 }],
  ["whose account", "Annual Premium: S$2,140.00\nPayable by MediSave (Policy Owner's account): S$1,800.00\nPayable by Cash: S$340.00", 2140, { total: 2140, medisave: 1800, cash: 340 }],
];
for (const [name, text, read, want] of whole) {
  const p = premiums(text, read);
  assert.deepEqual({ total: p.total, medisave: p.medisave, cash: p.cash }, want, name);
}
const stillNone: [string, string, number][] = [
  ["MediSave account balance", "Annual premium S$612.00\nMediSave account balance: S$612.00\nCash: S$0.00", 612],
  ["paid in full, far from the premium", "Annual premium S$612.00\nA\nB\nC\nPaid in full from your MediSave Account", 612],
  ["in full, but a cash part printed", "Annual premium S$612.00\nPaid in full from MediSave\nCash: S$100.00", 612],
  ["MediSave may pay", "Annual premium S$612.00\nPremiums may be paid in full from MediSave", 612],
  // Critic on PR 1241: "paid in full" said of a rider, another plan or another person is not this premium's split.
  ["a rider paid in full", "Basic premium: S$612.00\nRider premium: S$150.00\nRider paid in full from MediSave", 612],
  ["another plan paid in full", "Plan A annual premium S$612.00\nPlan B annual premium S$900.00\nPlan B paid in full from your MediSave", 612],
  ["a spouse's premium", "Annual premium S$612.00\nSpouse's premium paid in full from MediSave", 612],
  // Round 132 controls: MediSave with another payer, only a share or a limit, is not all of it.
  ["MediSave and cash", "Annual premium S$612.00\nPayable by MediSave and cash", 612],
  ["MediSave or cash", "Annual premium S$612.00\nPayable by MediSave or cash", 612],
  ["partly from MediSave", "Annual premium S$612.00\nPaid partly from your MediSave Account", 612],
  ["up to a limit", "Annual premium S$612.00\nPayable by MediSave up to the withdrawal limit", 612],
  ["the rest from MediSave", "Annual premium S$612.00\nCash top-up required; remaining paid from MediSave", 612],
  ["a child's MediSave line about another plan", "Annual premium S$612.00\nChild's premium paid from MediSave", 612],
  // Critic on #1323: refused, conditional and time-limited MediSave lines are never all of it.
  ["not payable by MediSave", "Annual premium S$180.00\nNot payable by MediSave", 180],
  ["MediSave not allowed", "Annual premium S$180.00\nPremium payable by MediSave is not allowed for this plan", 180],
  ["to the extent available", "Annual premium S$180.00\nPaid from MediSave Account to the extent available", 180],
  ["where sufficient", "Annual premium S$180.00\nDeducted from your MediSave Account where sufficient", 180],
  ["for the first year", "Annual premium S$180.00\nPaid from MediSave for the first year", 180],
  ["declined", "Annual premium S$180.00\nPayable by MediSave (declined)", 180],
  ["same line, then a time limit", "Premium: S$180.00 per year, paid from MediSave until age 70", 180],
  // Critic + TE2 LOWs on #1323: a time or request qualifier, or a next line naming another premium.
  ["on renewal", "Annual premium S$180.00\nPaid from MediSave on renewal", 180],
  ["in a year", "Annual premium S$180.00\nPaid from MediSave in 2026", 180],
  ["at a request", "Annual premium S$180.00\nPaid from MediSave at the policyholder's request", 180],
  ["a component's premium", "Annual premium S$180.00\nPremium for MediShield Life paid by MediSave", 180],
  ["two lines below", "Annual premium S$612.00\nPolicy No: X1\nPaid in full from MediSave", 612],
];
for (const [name, text, read] of stillNone) assert.equal(printedPremiumTable(text, read).split, null, name);
// TE2 round 100 #1: MediSave named before its figure, with no cash line: the cash part is the rest of the premium.
const first: [string, string][] = [
  ["of which MediSave pays", "Premium: S$612.00 yearly, of which MediSave pays S$410.00"],
  ["of which MediSave payable", "Annual premium S$612.00, of which MediSave payable S$410.00"],
  ["bracket on the premium's line", "Annual premium: S$612.00 (MediSave: S$410.00)"],
  ["the control", "Annual premium S$612.00, of which S$410.00 is paid from MediSave"],
  ["of which on the next line", "Annual premium S$612.00\nof which MediSave pays S$410.00"],
];
for (const [name, text] of first) {
  const p = premiums(text, 612);
  assert.deepEqual({ total: p.total, medisave: p.medisave, cash: p.cash }, { total: 612, medisave: 410, cash: 202 }, name);
}
// TE2 LOW on #1255: MediSave pays all of it.
for (const text of ["Annual premium S$612.00, of which MediSave pays S$612.00", "Annual premium S$612.00, of which S$612.00 is paid from MediSave"]) {
  const p = premiums(text, 612);
  assert.deepEqual({ total: p.total, medisave: p.medisave, cash: p.cash }, { total: 612, medisave: 612, cash: 0 }, text);
}
// Never from a MediSave line that is not this premium's part.
const firstNone: [string, string][] = [
  ["a bracket on another line", "Annual premium: S$612.00\nRider premium S$90.00 (MediSave: S$410.00)"],
  ["a MediSave limit after of which", "Annual premium S$612.00, of which MediSave withdrawal limit S$300.00"],
  ["a bracket beside a cash part", "Annual premium: S$612.00 (MediSave: S$410.00)\nCash: S$100.00"],
  ["MediSave pays more than the premium", "Annual premium S$612.00, of which MediSave pays S$700.00"],
  // Critic on #1255: an "of which" printed under another person's or a rider's premium, either wording.
  ["a spouse's of which", "Annual premium S$612.00\nSpouse Mary Lim annual premium S$800.00, of which MediSave pays S$300.00"],
  ["a rider's of which", "Basic plan annual premium S$612.00\nRider premium S$200.00, of which MediSave pays S$50.00"],
  ["a next line naming someone", "Annual premium S$612.00\nMary Lim: of which MediSave pays S$300.00"],
  ["a rider's of which, figure first", "Basic plan annual premium S$612.00\nRider premium S$200.00, of which S$50.00 is paid from MediSave"],
];
for (const [name, text] of firstNone) assert.equal(printedPremiumTable(text, 612).split, null, name);
console.log(`medisave-split-wordings-test: ${split.length + none.length + whole.length + stillNone.length + first.length + firstNone.length} passed`);
