/**
 * Coverage: a benefit-table row that is the premium charged is not one of the cover's benefits (new-household score
 * round 18). Pure functions, no network.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPremiumRow, premiumOnCard } from "@/lib/benefit-table/premium-row";

const printed = (amount: number, period: string | null = null) => ({ kind: "printed" as const, amount, currency: "SGD", unit: period ? "per_period" as const : "lump_sum" as const, period });
const r = (benefit: string, figure: ReturnType<typeof printed> | { kind: "none"; why: string } = printed(55, "month"), pays = "amount") => ({ benefit, pays: pays as "amount", figure });

test("a premium charged is a premium row", () => {
  for (const name of ["Critical Illness premium payable each month", "Annual Premium", "Premium", "Monthly premiums", "Total Premium Payable"])
    assert.equal(isPremiumRow(r(name)), true, name);
});

test("rows that pay a premium back, or are not a printed amount, stay benefits", () => {
  for (const name of ["Waiver of Premium", "Premium Waiver Benefit", "Return of Premium", "Premium Refund", "Premiums paid back on maturity", "Premium rebate", "Premium holiday", "Death benefit (105% of premiums paid)", "Paid-up premium value", "Critical Illness Sum Insured", "Surrender value of premiums", "Payer premium waiver", "Premium Payor Benefit", "Premium Reimbursement", "Premium relief", "Premium credit", "Premium guarantee", "Premium Protector", "Premium benefit"])
    assert.equal(isPremiumRow(r(name)), false, name);
  assert.equal(isPremiumRow(r("Annual Premium", { kind: "none", why: "not stated" })), false);
  assert.equal(isPremiumRow({ ...r("Annual Premium"), pays: "as_charged" as "amount" }), false);
});

test("premiumOnCard: only the same amount, currency and page as the card's own premium", () => {
  const src = { documentId: "d1", page: 1 };
  const row = { figure: printed(30, "year"), source: src };
  const cover = { premium: 30, premiumSource: null, source: src };
  assert.equal(premiumOnCard(row, cover, "SGD"), true);
  assert.equal(premiumOnCard(row, { ...cover, premium: null }, "SGD"), false);
  assert.equal(premiumOnCard(row, { ...cover, premium: 31 }, "SGD"), false);
  assert.equal(premiumOnCard(row, cover, "USD"), false);
  assert.equal(premiumOnCard({ ...row, source: { documentId: "d1", page: 2 } }, cover, "SGD"), false);
  assert.equal(premiumOnCard(row, { ...cover, premiumSource: { documentId: "d1", page: 2 } }, "SGD"), false);
  assert.equal(premiumOnCard({ ...row, source: { documentId: "d1", page: 2 } }, { ...cover, premiumSource: { documentId: "d1", page: 2 } }, "SGD"), true);
});

test("Coverage uses it: benefits are the other rows, premiums are a quiet line, the count leaves them out", () => {
  const c = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(c, /const rows=allRows\.filter\(r=>!isPremiumRow\(r\)\);/);
  assert.match(c, /const charged=allRows\.filter\(r=>isPremiumRow\(r\)&&!premiumOnCard\(r,cover,premiumCode\)\);/);
  assert.match(c, /data-testid="table-premium-row"/);
  // Its conditions stay beside its amount (Critic LOW on #900).
  assert.match(c, /charged\.map\(\(r,i\)=>\{const d=splitRowDetail\(r\),f=shortFigure\(r\);/);
  assert.match(c, /plural\(person\.rows\.filter\(r=>!isPremiumRow\(r\)\)\.length,"benefit"\)/);
});
