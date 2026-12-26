/**
 * Coverage: a benefit-table row that is the premium charged is not one of the cover's benefits (new-household score
 * round 18). Pure functions, no network.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isChargeRow, isPremiumRow, premiumLineFigure, premiumOnCard } from "@/lib/benefit-table/premium-row";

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
  assert.match(c, /const rows=allRows\.filter\(r=>!isPremiumRow\(r\)&&!isChargeRow\(r\)\);/);
  assert.match(c, /const charged=allRows\.filter\(r=>isPremiumRow\(r\)&&!premiumOnCard\(r,cover,premiumCode\)\);/);
  assert.match(c, /data-testid="table-premium-row"/);
  // Its conditions stay beside its amount (Critic LOW on #900).
  assert.match(c, /charged\.map\(\(r,i\)=>\{const d=splitRowDetail\(r\),f=shortFigure\(r\);/);
  assert.match(c, /plural\(person\.rows\.filter\(r=>!isPremiumRow\(r\)&&!isChargeRow\(r\)\)\.length,"benefit"\)/);
});

test("a fee, a charge or a part of the premium is what the policy charges, not a benefit (live check, 26 Dec)", () => {
  const row = (benefit: string, excerpt: string, section: string | null = null, pays = "amount") => isChargeRow({ benefit, pays: pays as "amount", section, source: { excerpt } });
  assert.ok(row("Policy Fee", "The monthly Policy Fee of S$5 shall be charged to Your Policy", "Fees and Charges Provisions: Policy Fee", "per_period"));
  assert.ok(row("Premium Holiday Charge", "Premium Holiday Charge of S$50 per month is payable when your Policy is on Premium Holiday", "Fees and Charges Provisions: Premium Holiday Charge"));
  assert.ok(row("Full Surrender Charge factor, Policy year 1", "1\t75%", "Fees and Charges Provisions: Full Surrender Charge", "percent"));
  assert.ok(row("First policy year reduction of monthly Benefit Charge", "A 50 percentage reduction of the monthly Benefit Charge is given", "Double Critical Cover: Benefit Charge", "percent"));
  assert.ok(row("Administration charge", "An administration charge of RM 6 is deducted each month"));
  assert.ok(row("Total Distribution Cost", "The Total Distribution Cost for this plan is US$3,030 as shown in the illustration."));
  assert.ok(row("Waiver of Premium on TPD Benefit included in monthly premium", "The monthly premiums payable include the premiums payable for Waiver of Premium on TPD Benefit of $3.99.", "Premium Summary"));
  assert.ok(row("Account maintenance fee", "Account maintenance fee: RM8 is deducted every month"));
  assert.ok(row("Monthly policy fee", "Monthly policy fee: S$5"));
  assert.ok(row("Cost of insurance", "Cost of insurance is deducted monthly"));
  assert.ok(row("Stamp duty", "Stamp duty S$10", "Fees and charges"));
  assert.ok(row("Bid-offer spread", "Bid-offer spread 5%", null, "percent"));
  // What the policy pays for the person stays a benefit, whatever fee or charge it names.
  for (const [b, q, s] of [["Emergency phone charges", "Emergency phone charges\nS$200", "Protecting you and your health"], ["Ambulance Cost", "Ambulance Cost\tUp to S$500 per incident", "Group Personal Accident"], ["Reinstatement fees for frequent flyer miles", "Reinstatement fees\tS$1,000", null],
    ["Surgeon fees", "Surgeon fees as charged", "Hospital charges"], ["Hospital charges", "Hospital charges: as charged", null], ["Withdrawal charge", "We will reimburse the withdrawal charge", null], ["Waiver of premium", "Waiver of premium on disability", "Premium Summary"], ["Waiver of Premium", "Included in your premium", null],
    ["Waiver of policy fee", "The policy fee is waived", "Fees and Charges"], ["Room and board", "Room and board S$500", "Hospital: Room Charges"], ["Death benefit", "Death benefit S$100,000", "Fees and Charges"],
    // Critic on #1563: a heading alone, "charged" or "payable" say nothing of who pays.
    ["Surgeon's fees", "Surgeon's fees S$5,000", "Charges"], ["Operating theatre charges", "Operating theatre charges: as charged", "Charges"], ["Ambulance charges", "Ambulance charges S$500", "Schedule of Charges"], ["Room and board charges", "Room and board charges S$600 a day", "Charges: Hospital"],
    ["Doctor's consultation fees", "Doctor's consultation fees up to S$100 a visit", "Fees and charges"], ["Legal costs", "Legal costs S$50,000", "Fees and charges"], ["Stamp duty", "Stamp duty on your new home S$5,000", "Home purchase"], ["Room charges", "Room charges S$400 a day", "Fees and Charges"], ["Anaesthetist fees", "Anaesthetist fees, as charged", "Fees and Charges"], ["Withdrawal fee", "Withdrawal fee payable by us after card theft S$100", null], ["Reinstatement fees", "Reinstatement fees S$1,000", "Frequent flyer"], ["Administration fee", "Administration fee charged by the airline, up to S$100", "Trip cancellation: Administration fee"], ["Administration fee", "Administration fee charged by the airline: S$100", "Trip cancellation"],
    ["Maintenance fees", "Maintenance fees payable to your condominium while your home cannot be lived in: S$500 a month", "Home contents"], ["Management fees", "Management fees payable S$1,000", "Alternative accommodation"], ["Withdrawal fee", "ATM withdrawal fee charged by your bank S$20", "Lost wallet"], ["Withdrawal fee", "ATM withdrawal fee charged on your account S$20", "Lost wallet"],
    ["Free health screening included in annual premium", "Free health screening is included in the annual premium payable for your plan", null], ["Accidental death benefit included in premium", "The premium for this plan includes accidental death benefit S$50,000", null], ["Accidental death benefit included in premium", "The premium for accidental death benefit S$50,000 is included", null]] as const) assert.ok(!row(b, q, s), b + " / " + q);
});
