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
console.log(`medisave-split-wordings-test: ${split.length + none.length} passed`);
