/**
 * TE2 round 79 (Vietnam). #1: a certificate headed "Bảo hiểm sức khỏe - Giấy chứng nhận", or just "Giấy chứng nhận", lost its
 * kind, so its hospital and accident cover and its premium were lost. #2: "đồng", "VNĐ" and "đ" were not money, so a life
 * cover of "500.000.000 đồng" and its "12.500.000 VNĐ" premium were dropped. #3: "Tổng phí thanh toán" (total payable)
 * was no paying line while "Phí bảo hiểm (chưa VAT)" (premium before VAT) was. The real premium was dropped and a
 * pre-VAT figure would have been confirmed. When a total is printed, a before-tax figure never vouches for the premium.
 */
import assert from "node:assert/strict";
import { factCheckExtraction, moneyPrinted, plausibleRole } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

// #1 certificate headings
const particulars = "Số hợp đồng: 0099123\nNgười được bảo hiểm: Nguyễn Văn Hùng";
for (const heading of ["Bảo hiểm sức khỏe - Giấy chứng nhận", "GIẤY CHỨNG NHẬN", "Giấy chứng nhận bảo hiểm"])
  assert.equal(plausibleRole("certificate", `${heading}\n${particulars}`), "certificate", heading);
// A land-use or graduation certificate is not insurance.
assert.equal(plausibleRole("certificate", `Giấy chứng nhận quyền sử dụng đất\n${particulars}`), null);

// #2 money
const money: [string, number, boolean][] = [
  ["Số tiền bảo hiểm: 500.000.000 đồng", 500000000, true],
  ["Phí bảo hiểm: 12.500.000 VNĐ", 12500000, true],
  ["Phí: 8.640.000đ", 8640000, true],
  ["Quyền lợi tai nạn: 100.000.000 đồng", 100000000, true],
  ["500.000.000 đồng", 500, false],
  ["Điều 3 đến 5", 3, false],
  ["3 điều khoản", 3, false],
];
for (const [text, value, printed] of money) assert.equal(moneyPrinted(text, value), printed, `${text} → ${value}`);

// #3 total payable vs before-VAT
const extraction = (amount: number) => PolicyExtractionSchema.parse({
  documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Bảo Việt Mẫu (fictitious)", productName: "Xe cơ giới", productsMentioned: ["Xe cơ giới"],
  policyNumber: "XCG-2026-1188", groupPolicyNumber: null, policyType: "Motor", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: "Nguyễn Văn Hùng", relationshipHint: "self", coverages: [] }],
  referenceCoverages: [], premium: { amount, currency: "VND", frequency: "yearly" }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const car = "Số hợp đồng: XCG-2026-1188\nNgười được bảo hiểm: Nguyễn Văn Hùng\nPhí bảo hiểm (chưa VAT): 10.200.000 VND\nThuế VAT 10%: 1.020.000 VND\nTổng phí thanh toán: 11.220.000 VND";
const kept = (text: string, amount: number) => factCheckExtraction(extraction(amount), [{ pageNumber: 1, text }]).extraction.premium.amount;
assert.equal(kept(car, 11220000), 11220000);
assert.equal(kept(car, 10200000), null);
// With no total printed, a premium line is still kept, whatever it says about tax.
assert.equal(kept("Số hợp đồng: XCG-2026-1188\nNgười được bảo hiểm: Nguyễn Văn Hùng\nPhí bảo hiểm (chưa VAT): 10.200.000 VND", 10200000), 10200000);
assert.equal(kept("Policy number XCG-1\nInsured person: Hùng\nPremium (before GST): S$100.00\nTotal premium payable: S$109.00", 100), null);
// Only a paying total counts: a total sum insured, a number of members, a benefits limit or premiums paid to date never
// hides the page's only premium (TE2 and Critic on #1195).
const sg = (line: string) => `Policy number XCG-1\nInsured person: Hùng\nAnnual premium (before GST): S$1,000.00\n${line}`;
for (const other of ["Total premiums paid: S$5,450.00", "Total sum insured (premium basis): S$500,000.00", "Total GST payable: S$90.00", "Total of all premiums for 5 years: S$5,000.00", "Total sum insured: S$500,000.00", "Total benefits limit: S$500,000", "Total number of members: 12", "Total premium paid to date: S$3,000.00"])
  assert.equal(kept(sg(other), 1000), 1000, other);
assert.equal(kept("Versicherungsnummer: 55-1\nVersicherte Person: Jonas Weber\nJahresbeitrag zzgl. Versicherungsteuer: 1.000,00 EUR\nGesamt Versicherungssumme: 500.000,00 EUR", 1000), 1000);
assert.equal(kept(sg("GST 9%: S$90.00\nTotal premium: S$1,090.00"), 1090), 1090);
assert.equal(kept(sg("GST 9%: S$90.00\nTotal premium: S$1,090.00"), 1000), null);
// "đồng ý" is "agree", not a sum in đồng; a birth or medical certificate is not insurance.
assert.equal(moneyPrinted("12.345 đồng ý", 12345), false);
for (const h of ["Giấy chứng nhận khai sinh", "Giấy chứng nhận y tế"]) assert.equal(plausibleRole("certificate", `${h}\n${particulars}`), null, h);
console.log(`vietnam-cert-money-test: ${3 + 1 + money.length + 17} passed`);
