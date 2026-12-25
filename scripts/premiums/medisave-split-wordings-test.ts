/**
 * TE2 round 81 #1: a Shield certificate printed "Paid by MediSave: S$1,230.00", "Paid in cash: S$416.50" and "Total annual
 * premium (incl. GST): S$1,646.50", and Premiums showed S$1,646.50 as the cost with no word that S$1,230 comes from
 * MediSave. The split was read in one wording only, and only when the reading took a part. Now any common wording counts,
 * whichever figure was read, but only when the two parts add up to the printed total or the reading. Pure functions
 * (printedPremiumTable at ingestion, premiumSplit on the Premiums page); no model.
 */
import assert from "node:assert/strict";
import { paymentSplitNote, printedPremiumTable } from "@/lib/rag/ingest";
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
  ["below, still all of it: No cash payment is needed", "Annual premium S$612.00\nPaid from your MediSave Account\nNo cash payment is needed", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: No cash is payable", "Annual premium S$612.00\nPaid from your MediSave Account\nNo cash is payable", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: Nothing to pay in cash", "Annual premium S$612.00\nPaid from your MediSave Account\nNothing to pay in cash", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: You pay S$0.00", "Annual premium S$612.00\nPaid from your MediSave Account\nYou pay S$0.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: GIRO S$0.00", "Annual premium S$612.00\nPaid from your MediSave Account\nGIRO S$0.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: Co-insurance 10%", "Annual premium S$612.00\nPaid from your MediSave Account\nCo-insurance 10%", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: Accidental death S$50,000", "Annual premium S$612.00\nPaid from your MediSave Account\nAccidental death S$50,000", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: GST S$50.53", "Annual premium S$612.00\nPaid from your MediSave Account\nGST S$50.53", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: Insurance card enclosed", "Annual premium S$612.00\nPaid from your MediSave Account\nInsurance card enclosed", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, still all of it: Your MediSave balance will show this", "Annual premium S$612.00\nPaid from your MediSave Account\nYour MediSave balance will show this", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: With effect from 1 July 2026", "Annual premium S$612.00\nPaid from your MediSave Account\nWith effect from 1 July 2026", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: Next premium due 1 July 2027", "Annual premium S$612.00\nPaid from your MediSave Account\nNext premium due 1 July 2027", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: Annual limit S$1,000,000.00", "Annual premium S$612.00\nPaid from your MediSave Account\nAnnual limit S$1,000,000.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: Sum assured S$50,000.00", "Annual premium S$612.00\nPaid from your MediSave Account\nSum assured S$50,000.00", 612, { total: 612, medisave: 612, cash: 0 }],
  // Test engineer, 25 Dec: nothing due, in other words.
  ["below, nothing about paying: No cash outlay is required", "Annual premium S$612.00\nPaid from your MediSave Account\nNo cash outlay is required", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: You do not need to pay any cash", "Annual premium S$612.00\nPaid from your MediSave Account\nYou do not need to pay any cash", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: Deductible S$3,500.00", "Annual premium S$612.00\nPaid from your MediSave Account\nDeductible S$3,500.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: Policy owner: Mei Lim", "Annual premium S$612.00\nPaid from your MediSave Account\nPolicy owner: Mei Lim", 612, { total: 612, medisave: 612, cash: 0 }],
  ["below, nothing about paying: Annual premium S$612.00", "Annual premium S$612.00\nPaid from your MediSave Account\nAnnual premium S$612.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["cash S$0.00 beside", "Annual Premium: S$612.00\nMediSave: S$612.00 (Cash: S$0.00)", 612, { total: 612, medisave: 612, cash: 0 }],
  ["cash S$0.00 below", "Annual premium S$612.00\nPayable by MediSave: S$612.00\nPayable in cash: S$0.00", 612, { total: 612, medisave: 612, cash: 0 }],
  ["paid in full, no figure", "Cover period: 01/10/2026 to 30/09/2027\nPremium due: S$238.50\nPaid in full from your MediSave Account on 01/10/2026", 238.5, { total: 238.5, medisave: 238.5, cash: 0 }],
  // TE2 round 132 #1: MediSave named as the payer without "in full", on the premium's own line or the next.
  ["policyholder's MediSave, same line", "Premium: S$180.00 per year, paid from the policyholder's MediSave", 180, { total: 180, medisave: 180, cash: 0 }],
  ["your MediSave Account, next line", "Annual premium S$180.00\nPaid from your MediSave Account", 180, { total: 180, medisave: 180, cash: 0 }],
  ["payable by MediSave, next line", "Annual premium S$180.00\nPayable by MediSave", 180, { total: 180, medisave: 180, cash: 0 }],
  ["in full, same line", "Premium: S$180.00 per year, paid in full from MediSave", 180, { total: 180, medisave: 180, cash: 0 }],
  ["the premium is paid", "Annual premium S$180.00\nThe premium is paid from your MediSave Account", 180, { total: 180, medisave: 180, cash: 0 }],
  // TE2 round 150 #1: a family member's MediSave pays (a baby's plan): the possessive names the payer, not another's premium.
  ["the parent's MediSave, next line", "Premium: S$210.00 per year\nThe premium is paid in full from the parent's MediSave.", 210, { total: 210, medisave: 210, cash: 0 }],
  ["your spouse’s MediSave, same line", "Premium: S$210.00 per year, paid from your spouse’s MediSave", 210, { total: 210, medisave: 210, cash: 0 }],
  ["his daughter's MediSave Account", "Annual premium S$210.00\nDeducted from his daughter's MediSave Account", 210, { total: 210, medisave: 210, cash: 0 }],
  ["the parent's MediSave, same line", "Premium: S$210.00 per year, paid in full from the parent's MediSave", 210, { total: 210, medisave: 210, cash: 0 }],
  ["your spouse's MediSave, next line", "Annual premium S$210.00\nPaid from your spouse's MediSave.", 210, { total: 210, medisave: 210, cash: 0 }],
  ["your parents' MediSave, same line", "Premium: S$210.00 per year, paid from your parents' MediSave", 210, { total: 210, medisave: 210, cash: 0 }],
  ["your children's MediSave", "Annual premium S$210.00\nPaid from your children's MediSave", 210, { total: 210, medisave: 210, cash: 0 }],
  // Honest wordings the closed tail also knows (Critic on #1428).
  ["Paid from your MediSave Account (MA)", "Annual premium S$180.00\nPaid from your MediSave Account (MA)", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Deducted from your MediSave Account (MA) on 1 April 2026", "Annual premium S$180.00\nDeducted from your MediSave Account (MA) on 1 April 2026", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave savings", "Annual premium S$180.00\nPaid from your MediSave savings", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave funds", "Annual premium S$180.00\nPaid from your MediSave funds", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave Account in full", "Annual premium S$180.00\nPaid from your MediSave Account in full", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Deducted from your MediSave Account from 1 April 2026", "Annual premium S$180.00\nDeducted from your MediSave Account from 1 April 2026", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Deducted from your MediSave Account as at 1 April 2026", "Annual premium S$180.00\nDeducted from your MediSave Account as at 1 April 2026", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Deducted from your MediSave Account automatically", "Annual premium S$180.00\nDeducted from your MediSave Account automatically", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave Account\nWith effect from 1 April 2026", "Annual premium S$180.00\nPaid from your MediSave Account\nWith effect from 1 April 2026", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave Account by automatic deduction", "Annual premium S$180.00\nPaid from your MediSave Account by automatic deduction", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave Account ending 4417", "Annual premium S$180.00\nPaid from your MediSave Account ending 4417", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid from your MediSave Account annually on 1 Jan", "Annual premium S$180.00\nPaid from your MediSave Account annually on 1 Jan", 180, { total: 180, medisave: 180, cash: 0 }],
  ["Paid via MediSave deduction", "Annual premium S$180.00\nPaid via MediSave deduction", 180, { total: 180, medisave: 180, cash: 0 }],
  // The closed tail after the payer words: a printed date, how often, the same figure.
  ["a written date", "Annual premium S$180.00\nDeducted from your MediSave Account on 1 April 2026.", 180, { total: 180, medisave: 180, cash: 0 }],
  ["yearly", "Annual premium S$180.00\nPaid from your MediSave Account yearly", 180, { total: 180, medisave: 180, cash: 0 }],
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
  // Round 150 controls: another person's premium stays refused, whoever's MediSave pays it, as does a share or a limit.
  ["a child's premium from a parent's MediSave", "Annual premium S$612.00\nChild's premium paid from the parent's MediSave", 612],
  ["a rider from a parent's MediSave", "Annual premium S$612.00\nRider paid from the parent's MediSave", 612],
  ["a parent's MediSave and cash", "Annual premium S$612.00\nPaid from the parent's MediSave and cash", 612],
  ["a parent's MediSave up to a limit", "Annual premium S$612.00\nPaid from the parent's MediSave up to the withdrawal limit", 612],
  ["paid for a spouse", "Annual premium S$612.00\nPaid from MediSave for your spouse", 612],
  ["a spouse's premium", "Annual premium S$612.00\nSpouse's premium paid in full from MediSave", 612],
  // Round 132 controls: MediSave with another payer, only a share or a limit, is not all of it.
  ["MediSave and cash", "Annual premium S$612.00\nPayable by MediSave and cash", 612],
  // A second payer in any words: MediSave does not pay it all (Critic, 25 Dec).
  ["and your bank account", "Annual premium S$612.00\nPaid from your MediSave and your bank account", 612],
  ["a mother's MediSave and yours", "Annual premium S$612.00\nPaid from your mother's MediSave and yours", 612],
  ["and by credit deduction", "Annual premium S$612.00\nPaid from your MediSave and by credit deduction", 612],
  ["& your bank account, same line", "Premium: S$612.00 per year, paid from your MediSave & your bank account", 612],
  ["plus the employer", "Annual premium S$612.00\nPaid by MediSave plus your employer", 612],
  ["together with", "Annual premium S$612.00\nPaid from your MediSave together with your employer", 612],
  ["a comma, then another payer", "Annual premium S$612.00\nPaid from your MediSave Account, your employer", 612],
  ["another payer first", "Annual premium S$612.00\nPaid from your savings and your mother's MediSave", 612],
  // A second payer that only the line below names (Critic on #1428).
  ["below: up to the Additional Withdrawal Limit", "Annual premium S$612.00\nPaid from your MediSave Account\nup to the Additional Withdrawal Limit", 612],
  ["below: subject to the withdrawal limit", "Annual premium S$612.00\nPaid from your MediSave Account\nsubject to the withdrawal limit", 612],
  ["below: up to S$300.00", "Annual premium S$612.00\nPaid from your MediSave Account\nup to S$300.00", 612],
  ["below: in part", "Annual premium S$612.00\nPaid from your MediSave Account\nin part", 612],
  ["below: The excess is paid in cash", "Annual premium S$612.00\nPaid from your MediSave Account\nThe excess is paid in cash", 612],
  ["below: Any excess is payable in cash", "Annual premium S$612.00\nPaid from your MediSave Account\nAny excess is payable in cash", 612],
  ["below: Any amount above the withdrawal limit is paid by GIRO", "Annual premium S$612.00\nPaid from your MediSave Account\nAny amount above the withdrawal limit is paid by GIRO", 612],
  ["below: GIRO S$200.00", "Annual premium S$612.00\nPaid from your MediSave Account\nGIRO S$200.00", 612],
  ["below: Paid by GIRO S$212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nPaid by GIRO S$212.00", 612],
  ["below: S$212.00 by GIRO", "Annual premium S$612.00\nPaid from your MediSave Account\nS$212.00 by GIRO", 612],
  ["below: PayNow S$200.00", "Annual premium S$612.00\nPaid from your MediSave Account\nPayNow S$200.00", 612],
  ["below: You pay S$212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nYou pay S$212.00", 612],
  ["below: Outstanding S$212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nOutstanding S$212.00", 612],
  ["below: GIRO", "Annual premium S$612.00\nPaid from your MediSave Account\nGIRO", 612],
  ["below: Cash", "Annual premium S$612.00\nPaid from your MediSave Account\nCash", 612],
  ["below: Credit card ending 4417", "Annual premium S$612.00\nPaid from your MediSave Account\nCredit card ending 4417", 612],
  ["below: CPF Ordinary Account", "Annual premium S$612.00\nPaid from your MediSave Account\nCPF Ordinary Account", 612],
  ["below: Your son's MediSave Account", "Annual premium S$612.00\nPaid from your MediSave Account\nYour son's MediSave Account", 612],
  ["below: Also from your GIRO account", "Annual premium S$612.00\nPaid from your MediSave Account\nAlso from your GIRO account", 612],
  ["below: Policy year 2026\nThe excess is payable by you", "Annual premium S$612.00\nPaid from your MediSave Account\nPolicy year 2026\nThe excess is payable by you", 612],
  ["below: Any difference is payable by you", "Annual premium S$612.00\nPaid from your MediSave Account\nAny difference is payable by you", 612],
  ["below: The other half is paid by your wife", "Annual premium S$612.00\nPaid from your MediSave Account\nThe other half is paid by your wife", 612],
  ["below: Half by your spouse", "Annual premium S$612.00\nPaid from your MediSave Account\nHalf by your spouse", 612],
  // Test engineer, 25 Dec: another payer in other words, and money above the premium that someone pays.
  ["below: You will pay the rest yourself", "Annual premium S$612.00\nPaid from your MediSave Account\nYou will pay the rest yourself", 612],
  ["below: Topped up by your parents", "Annual premium S$612.00\nPaid from your MediSave Account\nTopped up by your parents", 612],
  ["below: Your company pays the other part", "Annual premium S$612.00\nPaid from your MediSave Account\nYour company pays the other part", 612],
  ["below: We will bill you for what MediSave does not cover", "Annual premium S$612.00\nPaid from your MediSave Account\nWe will bill you for what MediSave does not cover", 612],
  ["below: Payer: Mei Lim", "Annual premium S$612.00\nPaid from your MediSave Account\nPayer: Mei Lim", 612],
  ["below: Excess payable in cash S$3,500.00", "Annual premium S$612.00\nPaid from your MediSave Account\nExcess payable in cash S$3,500.00", 612],
  ["below: You pay S$1,212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nYou pay S$1,212.00", 612],
  // The premium read may be one component, and a benefit's name may open another plan's price: a sum below, however large,
  // leaves the split unsaid (Critic and test engineer, 25 Dec).
  ["below: Accident and health plan S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nAccident and health plan S$812.00", 612],
  ["below: Ward upgrade S$1,300.00 yearly", "Annual premium S$612.00\nPaid from your MediSave Account\nWard upgrade S$1,300.00 yearly", 612],
  ["below: Sum owed S$1,212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nSum owed S$1,212.00", 612],
  ["below: Surgery S$5,000.00\nYou will pay the rest yourself", "Annual premium S$612.00\nPaid from your MediSave Account\nSurgery S$5,000.00\nYou will pay the rest yourself", 612],
  ["below: Sum assured S$50,000.00\nYou will pay the rest yourself", "Annual premium S$612.00\nPaid from your MediSave Account\nSum assured S$50,000.00\nYou will pay the rest yourself", 612],
  ["below: Annual limit S$1,000,000.00\nTopped up by your parents", "Annual premium S$612.00\nPaid from your MediSave Account\nAnnual limit S$1,000,000.00\nTopped up by your parents", 612],
  ["below: Critical illness cover S$900.00 annually", "Annual premium S$612.00\nPaid from your MediSave Account\nCritical illness cover S$900.00 annually", 612],
  ["below: Inpatient cover, your cost S$900.00", "Annual premium S$612.00\nPaid from your MediSave Account\nInpatient cover, your cost S$900.00", 612],
  ["below: Private insurance component S$800.00", "Annual premium S$612.00\nPaid from your MediSave Account\nPrivate insurance component S$800.00", 612],
  ["below: Amount due S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nAmount due S$812.00", 612],
  ["below: Total due S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nTotal due S$812.00", 612],
  ["below: Outstanding S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nOutstanding S$812.00", 612],
  ["below: Difference S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nDifference S$812.00", 612],
  ["below: Shortfall S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nShortfall S$812.00", 612],
  ["below: Mei Lim S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nMei Lim S$812.00", 612],
  ["below: Cheque S$812.00", "Annual premium S$612.00\nPaid from your MediSave Account\nCheque S$812.00", 612],
  ["below: Rider S$1,212.00 yearly", "Annual premium S$612.00\nPaid from your MediSave Account\nRider S$1,212.00 yearly", 612],
  ["below: Critical illness rider S$50,000.00 S$212.00 a year", "Annual premium S$612.00\nPaid from your MediSave Account\nCritical illness rider S$50,000.00 S$212.00 a year", 612],
  ["below: Critical illness S$50,000.00 S$212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nCritical illness S$50,000.00 S$212.00", 612],
  ["below: Hospitalisation riders S$800.00", "Annual premium S$612.00\nPaid from your MediSave Account\nHospitalisation riders S$800.00", 612],
  ["below: Critical illness S$50,000.00 212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nCritical illness S$50,000.00 212.00", 612],
  ["below: Paid by your spouse", "Annual premium S$612.00\nPaid from your MediSave Account\nPaid by your spouse", 612],
  ["below: Jointly with your spouse", "Annual premium S$612.00\nPaid from your MediSave Account\nJointly with your spouse", 612],
  ["below: subject to sufficient funds", "Annual premium S$612.00\nPaid from your MediSave Account\nsubject to sufficient funds", 612],
  ["below: subject to available balance", "Annual premium S$612.00\nPaid from your MediSave Account\nsubject to available balance", 612],
  ["below: Withdrawal is capped each year", "Annual premium S$612.00\nPaid from your MediSave Account\nWithdrawal is capped each year", 612],
  ["below: Direct debit", "Annual premium S$612.00\nPaid from your MediSave Account\nDirect debit", 612],
  ["below: Internet banking", "Annual premium S$612.00\nPaid from your MediSave Account\nInternet banking", 612],
  ["below: Visa ending 4417", "Annual premium S$612.00\nPaid from your MediSave Account\nVisa ending 4417", 612],
  ["below: Mastercard", "Annual premium S$612.00\nPaid from your MediSave Account\nMastercard", 612],
  ["below: NETS", "Annual premium S$612.00\nPaid from your MediSave Account\nNETS", 612],
  ["below: AXS", "Annual premium S$612.00\nPaid from your MediSave Account\nAXS", 612],
  ["below: SRS account", "Annual premium S$612.00\nPaid from your MediSave Account\nSRS account", 612],
  ["below: Policy year 2026\nGIRO S$212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nPolicy year 2026\nGIRO S$212.00", 612],
  ["below: No cash is payable except the excess", "Annual premium S$612.00\nPaid from your MediSave Account\nNo cash is payable except the excess", 612],
  ["below: No cash is needed for the first S$300.00", "Annual premium S$612.00\nPaid from your MediSave Account\nNo cash is needed for the first S$300.00", 612],
  ["below: You pay S$212.00 for this cover", "Annual premium S$612.00\nPaid from your MediSave Account\nYou pay S$212.00 for this cover", 612],
  ["below: Amount you pay including GST S$212.00", "Annual premium S$612.00\nPaid from your MediSave Account\nAmount you pay including GST S$212.00", 612],
  ["below: If your MediSave is insufficient, you will be billed", "Annual premium S$612.00\nPaid from your MediSave Account\nIf your MediSave is insufficient, you will be billed", 612],
  ["below: If there is not enough in your MediSave Account we will write to you", "Annual premium S$612.00\nPaid from your MediSave Account\nIf there is not enough in your MediSave Account we will write to you", 612],
  ["below: Standing instruction", "Annual premium S$612.00\nPaid from your MediSave Account\nStanding instruction", 612],
  ["below: as well as your bank account", "Annual premium S$612.00\nPaid from your MediSave Account\nas well as your bank account", 612],
  ["below: along with your bank account", "Annual premium S$612.00\nPaid from your MediSave Account\nalong with your bank account", 612],
  ["below: together with your employer", "Annual premium S$612.00\nPaid from your MediSave Account\ntogether with your employer", 612],
  ["below: The remainder is paid by your employer", "Annual premium S$612.00\nPaid from your MediSave Account\nThe remainder is paid by your employer", 612],
  ["below: Bank account S$200.00", "Annual premium S$612.00\nPaid from your MediSave Account\nBank account S$200.00", 612],
  ["below: (and your employer)", "Annual premium S$612.00\nPaid from your MediSave Account\n(and your employer)", 612],
  ["below: - and your bank account", "Annual premium S$612.00\nPaid from your MediSave Account\n- and your bank account", 612],
  ["your account of a named person", "Annual premium S$612.00\nPaid from the MediSave Account of Mei Tan", 612],
  ["another payer on the next line", "Annual premium S$612.00\nPaid from your MediSave Account\nand your bank account", 612],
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
// TE2 round 137: the MediSave figure in the printed note is the one tied to MediSave, never the line's first figure.
{
  assert.equal(paymentSplitNote("New premium from 01/07/2027: S$1,380.00 per year, of which MediSave pays S$600.00"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("Premium: S$1,250.00 per year, of which MediSave pays S$600.00"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("MediSave: S$600.00"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("S$600.00 payable from MediSave"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("MediSave withdrawal limit S$300.00 per policy year"), null);
  assert.equal(paymentSplitNote("Premium S$1,250.00, may be paid by MediSave"), null, "MediSave named with no figure of its own");
  // Critic/self-probe on #1334: a figure before "partly paid by MediSave" or "paid by MediSave and cash" is the whole premium.
  for (const t of ["Premium payable: S$412.00 per year (partly paid by MediSave)", "Premium: S$1,380.00 per year paid by MediSave and cash",
    "Premium: S$1,380.00 per year paid by MediSave / cash", "Premium: S$1,380.00, part paid by MediSave", "MediSave balance: S$12,000.00",
    "Balance in your MediSave account: S$12,000.00"]) assert.equal(paymentSplitNote(t), null, t);
  // "Balance" as the rest of the premium never hides MediSave's own figure.
  assert.equal(paymentSplitNote("S$600.00 payable from MediSave; balance S$780.00 by cash"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("Premium S$1,380.00. MediSave pays S$600.00, balance S$780.00 in cash"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("Premium payable: S$412.00 per year (paid by MediSave)"), "As printed: MediSave pays S$412.00");
  // Critic on #1334: other genuine wordings keep MediSave's figure when it is the line's only one.
  for (const t of ["MediSave to pay S$600.00", "MediSave will pay S$600.00", "MediSave payment S$600.00", "MediSave deducts S$600.00",
    "MediSave covers S$600.00", "MediSave contribution S$600.00", "MediSave Basic S$600.00", "S$600.00 (MediSave)", "S$600.00 MediSave"]) {
    assert.equal(paymentSplitNote(t + "\nCash payable S$780.00"), "As printed: MediSave pays S$600.00; cash payable S$780.00", t);
  }
  // ... but a refusal, or a second figure on the line, never falls back to the first figure.
  assert.equal(paymentSplitNote("Premium S$1,250.00 is not payable by MediSave"), null);
  assert.equal(paymentSplitNote("Premium S$1,250.00, MediSave not applicable"), null);
  assert.equal(paymentSplitNote("New premium S$1,380.00 per year, MediSave portion applies"), null);
  assert.equal(paymentSplitNote("Premium S$1,380.00 per year; MediSave covers up to S$600.00"), null);
  // Critic on #1334: a refusal first is no MediSave part; a tied figure keeps its own beside a cash figure.
  assert.equal(paymentSplitNote("Not payable by MediSave S$600.00"), null);
  assert.equal(paymentSplitNote("MediSave declined S$600.00"), null);
  assert.equal(paymentSplitNote("S$600.00 from MediSave and S$780.00 cash"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("S$1,380.00 by MediSave or cash"), null);
  // Critic LOWs: a refusal in another clause leaves MediSave's figure; "no cash payable" is no cash figure.
  assert.equal(paymentSplitNote("MediSave pays S$600.00; no GST"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("MediSave pays S$600.00 (no cash needed)"), "As printed: MediSave pays S$600.00");
  assert.equal(paymentSplitNote("MediSave pays S$1,380.00, no cash payable"), "As printed: MediSave pays S$1,380.00");
  // Critic on #1334 (also on main): the cash figure is the one tied to "cash payable", never the line's first.
  assert.equal(paymentSplitNote("MediSave pays S$600.00 and cash payable S$780.00"), "As printed: MediSave pays S$600.00; cash payable S$780.00");
  assert.equal(paymentSplitNote("Premium S$1,380.00: MediSave S$600.00, cash payable S$780.00"), "As printed: MediSave pays S$600.00; cash payable S$780.00");
  assert.equal(paymentSplitNote("S$780.00 cash payable"), "As printed: cash payable S$780.00");
  assert.equal(paymentSplitNote("Cash payable (after MediSave): S$780.00"), "As printed: cash payable S$780.00");
  assert.equal(paymentSplitNote("Premium S$1,380.00, cash payable after MediSave"), null);
  // ... and a cash line's only figure, or a figure alone on the next line, is still the cash (Critic on #1334).
  for (const c of ["Cash payable is S$780.00", "Cash payable per year S$780.00", "Cash payable by giro S$780.00", "Cash payable (S$780.00)",
    "Cash payable on renewal S$780.00", "Cash payable\nS$780.00"]) {
    const note = paymentSplitNote("MediSave pays S$600.00\n" + c);
    assert.equal(note, "As printed: MediSave pays S$600.00; cash payable S$780.00", c);
    assert.deepEqual(premiumSplit(780, note), { total: 1380, cash: 780, medisave: 600 }, c);
  }
  // A cash line that names MediSave is the cash, never MediSave's part.
  for (const t of ["Cash payable after MediSave S$780.00", "Cash payable upon MediSave deduction S$780.00"]) {
    assert.equal(paymentSplitNote(t), "As printed: cash payable S$780.00", t);
  }
  // A cash line whose figure can't be told apart says nothing, so MediSave alone never makes up a cash of S$180 (Critic).
  for (const c of ["Cash payable for the year S$780.00 including GST S$51.00", "Cash payable in 12 instalments of S$65.00 totalling S$780.00",
    "Cash payable: Premium S$1,380.00 less MediSave S$600.00 = S$780.00", "Cash payable: nil"]) {
    assert.equal(paymentSplitNote("MediSave pays S$600.00\n" + c), null, c);
  }
}
// Premiums never takes a MediSave part larger than the row's own premium (a renewal's plan figure copied onto a cash-only rider).
assert.deepEqual(premiumSplit(468, "As printed: MediSave pays S$600.00"), { total: 468, cash: null, medisave: null });
console.log(`medisave-split-wordings-test: ${59 + split.length + none.length + whole.length + stillNone.length + first.length + firstNone.length} passed`);
