/** A premium or a person the reader read right was thrown away because the paper prints it another common way. Made-up
 * papers; pure, no database or model.
 *   node --import tsx scripts/documents/premium-printed-ways-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction, frequencyContradicted, personPrinted } from "@/lib/documents/fact-check";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const premium = (line: string, amount: number, frequency: string | null, currency = "SGD") => {
  const text = "Certificate of Insurance\nHarbour Life Insurance\nPolicy number: HL-20418\nInsured person: Ada Lim\n" + line;
  const raw = { insurer: null, productName: null, policyNumber: "HL-20418", groupPolicyNumber: null, policyType: "Life", policyholder: null, documentRole: "certificate", personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
    insuredPeople: [{ name: "Ada Lim", relationshipHint: null, coverages: [] }], premium: { amount, currency, frequency }, paymentRecords: [], productsMentioned: [], referenceCoverages: [], documentNotes: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [] };
  const p = factCheckExtraction(raw as never, [{ pageNumber: 1, text }] as never, { roleFromReader: true }).extraction.premium;
  return [p.amount, p.frequency];
};

check("W1 a premium under its own column heading is kept", () => {
  assert.deepEqual(premium("Premium\tFrequency\nS$100.00\tMonthly", 100, "monthly"), [100, "monthly"]);
  assert.deepEqual(premium("Plan | Annual premium\nHarbour Shield | S$1,200.00", 1200, "annual"), [1200, "annual"]);
  assert.deepEqual(premium("Benefit    Sum insured    Premium (S$)\nDeath    100,000    120.00\nHospital    50,000    80.00\nTotal    150,000    200.00", 200, null), [200, null]);
});
check("W2 a figure under another heading is not the premium", () => {
  assert.equal(premium("Benefit\tSum insured\tPremium\nDeath\tS$100,000\tS$120.00", 100000, null)[0], null);
  assert.equal(premium("Premium waiver\tCover\nS$100.00\tYes", 100, null)[0], null);
  assert.equal(premium("Premiums paid to date\tCash value\nS$5,000.00\tS$4,000.00", 4000, null)[0], null);
  assert.equal(premium("Premium\tFrequency\nWard\tClass\tBed\nS$100.00\tMonthly", 100, null)[0], null, "another table's heading between them");
});
check("W3 \"You pay\" and a subscription are premiums, a share of a bill is not", () => {
  assert.deepEqual(premium("You pay S$100 a month", 100, "monthly"), [100, "monthly"]);
  assert.deepEqual(premium("Subscription: \u00a345.00 per month", 45, "monthly", "GBP"), [45, "monthly"]);
  assert.deepEqual(premium("Monthly subscription \u00a345.00", 45, "monthly", "GBP"), [45, "monthly"]);
  for (const [line, amount] of [["You pay S$500 excess per claim", 500], ["You pay S$20 per visit", 20], ["You pay S$1,000 a year deductible", 1000], ["You pay S$50 a month towards each bill", 50], ["Gym subscription: up to S$45.00 a month", 45]] as [string, number][]) assert.equal(premium(line, amount, null)[0], null, line);
});
check("W4 half-yearly is not yearly", () => {
  assert.deepEqual(premium("Payment frequency: Every 6 months\nInstalment premium: S$600.00", 600, "half_yearly"), [600, "half_yearly"]);
  assert.deepEqual(premium("Half-yearly premium S$600.00", 600, "half_yearly"), [600, "half_yearly"]);
  assert.deepEqual(premium("Semi-annual premium S$600.00", 600, "semi-annual"), [600, "semi-annual"]);
  assert.deepEqual(premium("Half-yearly premium S$600.00", 600, "annual"), [600, null], "S$600 twice a year is not S$600 a year");
  assert.deepEqual(premium("Annual premium S$1,200.00", 1200, "half_yearly"), [1200, null]);
  assert.equal(frequencyContradicted("Annual premium S$1,200.00", "yearly"), false);
});
check("W5 accents and apostrophes make no difference to a name", () => {
  for (const [printed, name] of [["Jos\u00e9 Garc\u00eda", "Jose Garcia"], ["Jose Garcia", "Jos\u00e9 Garc\u00eda"], ["Siti Nur'aini Bte Osman", "Siti Nuraini Binte Osman"], ["Sean O\u2019Brien", "Sean OBrien"]]) assert.equal(personPrinted("Insured person: " + printed, name), true, printed);
  for (const [printed, name] of [["Jos\u00e9 Garc\u00eda", "Jose Garza"], ["Ada Lim's cover", "Ada Lims"], ["Sean O'Brien", "Sean Brien Tan"]]) assert.equal(personPrinted("Insured person: " + printed, name), name === "Ada Lims", printed);
});
check("W6 one of several premiums, a rate table or an unpaid row is not the premium; the row's own frequency counts (Critic)", () => {
  for (const [t, amount] of [["Benefit    Sum insured    Premium (S$)\nDeath    100,000    120.00\nHospital    50,000    80.00", 80], ["Age band\tFrequency\tAnnual premium\n30 to 39\tYearly\tS$100.00\n40 to 49\tYearly\tS$200.00\n50 to 59\tYearly\tS$300.00\n60 to 69\tYearly\tS$400.00\n70 to 79\tYearly\tS$500.00", 500], ["Item\tPremium\nCash value\tS$4,000.00", 4000]] as [string, number][]) assert.equal(premium(t, amount, null)[0], null, t);
  assert.deepEqual(premium("Premium\tFrequency\nS$100.00\tMonthly", 100, "annual"), [100, null], "S$100 a month is not S$100 a year");
  assert.deepEqual(premium("Frequency\tPremium\nMonthly\tS$100.00\nYearly\tS$1,100.00", 1100, "annual"), [1100, "annual"]);
  for (const line of ["You pay S$5,000 a year before the plan pays.", "You pay S$2,000 a year and we pay the rest."]) assert.equal(premium(line, Number(/[\d,]+/.exec(line)![0].replace(",", "")), null)[0], null, line);
});
check("W7 a deductible, a total paid to date, a rider's figure or another bill is not the premium (Test engineer)", () => {
  for (const [t, amount] of [["Cover\tPremium\nWard\tS$88.00\nDeductible\tS$3,500", 3500], ["Cover\tPremium\nWard\tS$88.00\nMaximum claim\tS$9,000", 9000], ["Premium\tFrequency\nS$88.00\tMonthly\nS$9,500\tSurrender value", 9500],
    ["Policy year\tTotal premiums\tSurrender value\n10\tS$12,000\tS$9,500", 12000], ["Rider\tPremium\nAccident rider\tS$12.00", 12], ["You pay S$3,500 a year before we pay anything", 3500], ["You pay S$3,500 per year of your hospital costs", 3500],
    ["You pay S$200 a month for your loan", 200], ["You pay S$30 a week rent", 30], ["You pay S$100 a month if you are off work longer than we agreed", 100]] as [string, number][]) assert.equal(premium(t, amount, null)[0], null, t);
  assert.deepEqual(premium("You'll pay S$45.00 each month for this cover.", 45, "monthly"), [45, "monthly"]);
  for (const t of ["Bi-annual premium: S$500.00", "Premium: S$500.00 twice a year", "Premium: S$500.00 every six months"]) { assert.deepEqual(premium(t, 500, "annual"), [500, null], t); assert.deepEqual(premium(t, 500, "half_yearly"), [500, "half_yearly"], t); }
  assert.equal(personPrinted("Insured person: S\u00f8ren \u00d8deg\u00e5rd", "Soren Odegard"), true);
});
console.log(`premium printed ways: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
