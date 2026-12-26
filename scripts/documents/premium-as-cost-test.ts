/** Policies often call the premium a cost or a price ("Plan cost: US$143.00", "Annual cost: £320"). The reader gave it right,
 * then the check threw it away because its line said no "premium", so Premiums showed nothing. Another cost on the page
 * ("Purchase price", "Cost of treatment") is never the premium. Made-up papers.   npm run -s documents:premium-as-cost-test */
import assert from "node:assert/strict";
import { buildCodeOnlyExtraction } from "@/lib/ai/extract-policy";
import { verifiedExtraction } from "@/lib/rag/ingest";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : String(e)); } };
const premium = (line: string, frequency: string | null = null, currency = "SGD") => {
  const pages = [{ pageNumber: 1, text: `Harbour Mutual\nPolicy Schedule\nPolicy number: AB-20931\nInsured: Tobias Quill\nSum insured: S$50,000\n${line}` }];
  return verifiedExtraction({ ...buildCodeOnlyExtraction(pages), documentRole: "personal_schedule", policyNumber: "AB-20931", premium: { amount: 143, currency, frequency },
    insuredPeople: [{ name: "Tobias Quill", relationshipHint: null, coverages: [] }] } as never, pages).premium;
};

T("C1 a cost or a price that names the insurance or says how often", () => {
  for (const l of ["Plan cost: S$143.00", "Policy price: S$143.00", "Insurance cost\tS$143.00", "Cover cost (incl. GST): S$143.00", "Annual cost: S$143.00", "Total annual cost S$143.00", "Monthly cost  S$143.00", "Your price for the year: S$143.00", "Cost of this policy: S$143.00", "Price for your cover: S$143.00 including tax",
    "Price: S$143.00 a month", "Cost: S$143.00 per month", "Direct Debit: S$143.00 a month", "Your cover costs S$143.00 a month.", "Policy cost (incl. GST)\nS$143.00", "Plan cost: 143.00 SGD"]) assert.equal(premium(l).amount, 143, l);
  assert.deepEqual([premium("Plan cost: US$143.00", null, "USD").amount, premium("Plan cost: US$143.00", null, "USD").currency], [143, "USD"]);
});
T("C2 another cost, price or share is not the premium", () => {
  for (const l of ["Rate: S$143.00 per week", "Weekly benefit\nRate: S$143.00 per week", "Price: S$143.00", "Cost: S$143.00", "Cost of insurance: S$143.00 a year", "Room price: S$143.00", "Repair cost up to S$143.00", "Cost of treatment: S$143.00", "Medical cost cover: S$143.00", "Funeral costs S$143.00", "Replacement cost: S$143.00", "Purchase price: S$143.00", "Price of your vehicle: S$143.00",
    "Plan cost is not covered up to S$143.00", "Cost of living benefit S$143.00", "Your plan costs are capped at S$143.00 a year", "Your cover pays S$143.00 a month", "Policy price list S$143.00", "We pay the cost of your cover: S$143.00", "Annual cost of nursing care S$143.00", "Plan cost\nMedical: S$143.00"]) assert.equal(premium(l).amount, null, l);
});
T("C5 the same said other ways", () => {
  for (const l of ["What your cover costs: S$143.00 a year", "What you'll pay: S$143.00 a month", "What you will pay  S$143.00 per month", "Price per year: S$143.00", "Cost per month\tS$143.00", "Yearly cost of cover S$143.00", "Your insurance costs S$143.00 a year, including GST.", "Policy cost: S$143.00 (incl. 9% GST)", "Plan cost: S$143.00 per annum", "Annual price (including 12% IPT): S$143.00"]) assert.equal(premium(l).amount, 143, l);
  for (const l of ["What you'll pay: S$143.00", "What you pay for each claim: S$143.00", "Annual cost of medication: S$143.00", "Annual cost of insurance: S$143.00", "Price per visit: S$143.00", "Cost per night S$143.00", "Cost: S$143.00 a day", "Last year's price: S$143.00", "Plan cost for your spouse: S$143.00", "Price: S$143.00 a month for the phone", "What your cover costs us: S$143.00 a year"]) assert.equal(premium(l).amount, null, l);
});
T("C3 how often it is paid is checked on that line", () => {
  assert.equal(premium("Monthly cost: S$143.00", "monthly").frequency, "monthly");
  assert.equal(premium("Annual cost: S$143.00", "monthly").frequency, null);
});
T("C4 a page with long runs of spaces is read at once", () => {
  const at = Date.now(); for (const l of ["Plan cost" + " ".repeat(20000) + "x", "Your ".repeat(5000) + "cost", "Cost: " + "1,".repeat(10000)]) premium(l); assert.ok(Date.now() - at < 3000, `${Date.now() - at} ms`);
});
console.log(`premium as cost: ${failed} failed`);
if (failed) process.exit(1);
