/**
 * Coverage: a benefit-table row that is the premium charged is not one of the cover's benefits (new-household score
 * round 18). Pure functions, no network.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPremiumRow, premiumLineFigure, premiumOnCard } from "@/lib/benefit-table/premium-row";

const printed = (amount: number, period: string | null = null) => ({ kind: "printed" as const, amount, currency: "SGD", unit: period ? "per_period" as const : "lump_sum" as const, period });
const r = (benefit: string, figure: ReturnType<typeof printed> | { kind: "none"; why: string } = printed(55, "month"), pays = "amount") => ({ benefit, pays: pays as "amount", figure });

test("the round-18 row exactly as /api/benefit-table serves it: pays per_period (Test engineer D1 on #900)", () => {
  const served = { benefit: "Critical Illness premium payable each month", pays: "per_period" as "amount", figure: { kind: "printed" as const, amount: 55, currency: "SGD", unit: "per_period" as const, period: "month" } };
  assert.equal(isPremiumRow(served), true);
});

test("Premium as a plan tier, ward class, limit or sum stays a benefit (Test engineer D2 on #900)", () => {
  for (const name of ["Daily Room and Board (Premium Ward)", "Room & Board - Premium Class", "Premium Class Ward Hospital Cash", "Premium Plan: Hospital Room and Board",
    "Hospital Cash (Premium plan)", "Premium Ward Accommodation", "Premium Room daily limit", "Outpatient cancer treatment (Premium tier)",
    "Premium hospitalisation limit per year", "Premium rider sum assured", "Premium Package", "Premium cover", "Maternity (Premium)", "Dental ( premium )", "Premium payable term 20 years", "Annual premium cap", "Maximum premium per year", "Premium payment period"])
    assert.equal(isPremiumRow(r(name, printed(500))), false, name);
});

test("a premium charged is a premium row", () => {
  for (const name of ["Critical Illness premium payable each month", "Annual Premium", "Premium", "Monthly premiums", "Total Premium Payable", "Rider premium", "Premium due each year", "Modal premium (quarterly)", "Premium:"])
    assert.equal(isPremiumRow(r(name)), true, name);
});

test("rows that pay a premium back, or are not a printed amount, stay benefits", () => {
  for (const name of ["Waiver of Premium", "Premium Waiver Benefit", "Return of Premium", "Premium Refund", "Premiums paid back on maturity", "Premium rebate", "Premium holiday", "Death benefit (105% of premiums paid)", "Paid-up premium value", "Critical Illness Sum Insured", "Surrender value of premiums", "Payer premium waiver", "Premium Payor Benefit", "Premium Reimbursement", "Premium relief", "Premium credit", "Premium guarantee", "Premium Protector", "Premium benefit"])
    assert.equal(isPremiumRow(r(name)), false, name);
  assert.equal(isPremiumRow(r("Annual Premium", { kind: "none", why: "not stated" })), false);
  assert.equal(isPremiumRow({ ...r("Annual Premium"), pays: "as_charged" as "amount" }), false);
});

test("a premium stored as a plain value with no period is still the premium, never a benefit (stored readings, 25 Dec)", () => {
  const value = (amount: number, asOf: string | null = null) => ({ kind: "value" as const, amount, currency: null, asOf });
  const v = (benefit: string, figure = value(399.24)) => ({ benefit, pays: "value" as "amount", figure });
  for (const name of ["Basic Premium", "Total Premium", "Premium", "Rider premium", "Modal premium (quarterly)"]) assert.equal(isPremiumRow(v(name)), true, name);
  // A running total, a value as at a date, a tier and a payout stay as they were.
  for (const name of ["Total Basic Premiums Paid To-Date", "Total premiums paid", "Premiums paid to date", "Premium Ward", "Return of Premium", "Cash value", "Surrender value"]) assert.equal(isPremiumRow(v(name, value(47909))), false, name);
  assert.equal(isPremiumRow(v("Basic Premium", value(399.24, "31 December 2026"))), false);
  // A total so far, a balance, a part of the premium or one not charged yet is not the premium charged (Critic LOW on #1415).
  for (const name of ["Accumulated premium", "Cumulative premium", "YTD premium", "Lifetime premium", "Overpaid premium", "Excess premium", "Advance premium", "Unpaid premium",
    "Outstanding premium", "Loan against premium", "Projected premium", "Future premium", "Discount on premium", "GST on premium", "Tax on premium", "Value of premiums", "Allocated premium", "Invested premium", "No-claim discount on premium", "Premium due date"]) assert.equal(isPremiumRow(v(name)), false, name);
  for (const name of ["Basic Premium", "Total Premium", "Rider Premium", "Annual Premium"]) assert.equal(isPremiumRow(v(name)), true, name);
  // The card's own premium from the same page is not said twice.
  const cover = { premium: 399.24, premiumSource: null, source: { documentId: "d", page: 2 } };
  assert.equal(premiumOnCard({ ...v("Basic Premium"), source: { documentId: "d", page: 2 } }, cover, null), true);
  assert.equal(premiumOnCard({ ...v("Basic Premium"), source: { documentId: "d", page: 3 } }, cover, null), false);
});

test("a premium named first, then the cover it is for, is a premium row (Live tester 16 Dec on #900)", () => {
  for (const name of ["Instalment Premium - Comprehensive Critical Illness Benefit", "Instalment Premium - Health Extra", "Annual Premium \u2013 Critical Illness Benefits", "Monthly premium - Early CI Benefit"])
    assert.equal(isPremiumRow(r(name)), true, name);
  // The part after the dash still keeps the row a benefit when it names a payout, a tier, a waiver or another premium.
  for (const name of ["Instalment Premium - Death Benefit", "Annual Premium - Waiver of Premium Benefit", "Annual Premium - Hospital Cash Benefit", "Premium - Refund Benefit",
    "Instalment Premium - Benefit", "Monthly premium - Premium Ward", "Annual Premium - Premium Benefit", "Annual Premium - TPD Benefit", "Room & Board - Premium Class", "Death Benefit - Annual Premium", "Premium Refund - Critical Illness"])
    assert.equal(isPremiumRow(r(name)), false, name);
  assert.equal(isPremiumRow(r("Instalment Premium - Comprehensive Critical Illness Benefit", { kind: "none", why: "not stated" })), false);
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

test("the premium line's figure drops its period words only when the label says that same period (round 26)", () => {
  const row = (benefit: string, period: string) => ({ benefit, figure: printed(55, period) });
  assert.equal(premiumLineFigure(row("Critical Illness premium payable each month", "month"), "S$55 a month"), "S$55");
  assert.equal(premiumLineFigure(row("Monthly premium", "month"), "S$55 a month"), "S$55");
  assert.equal(premiumLineFigure(row("Annual Premium", "year"), "S$55 a year"), "S$55");
  assert.equal(premiumLineFigure(row("Premium per annum", "year"), "S$55 a year"), "S$55");
  assert.equal(premiumLineFigure(row("Quarterly premium", "quarter"), "S$55 a quarter"), "S$55");
  // Another period, none, or two named: the figure keeps its own words.
  assert.equal(premiumLineFigure(row("Annual Premium", "month"), "S$55 a month"), "S$55 a month");
  assert.equal(premiumLineFigure(row("Premium", "month"), "S$55 a month"), "S$55 a month");
  assert.equal(premiumLineFigure(row("Premium payable monthly or yearly", "month"), "S$55 a month"), "S$55 a month");
  assert.equal(premiumLineFigure(row("Half-yearly premium", "year"), "S$55 a year"), "S$55 a year");
  // "PA" is Personal Accident, never "per annum" (Critic MED on #918); only the dotted "p.a." is.
  for (const name of ["PA Plus premium", "Hospital and PA premium", "Personal Accident (PA) Premium", "PA premium", "Premium (pa)"]) assert.equal(premiumLineFigure(row(name, "year"), "S$120 a year"), "S$120 a year", name);
  assert.equal(premiumLineFigure(row("Premium p.a.", "year"), "S$120 a year"), "S$120");
  assert.equal(premiumLineFigure(row("Premium (p. a.)", "year"), "S$120 a year"), "S$120");
  assert.equal(premiumLineFigure({ benefit: "Annual Premium", figure: printed(55) }, "S$55"), "S$55");
  const c = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(c, /<p>\{r\.benefit\}: \{premiumLineFigure\(r,f\.text\)\} <PageLink/);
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
