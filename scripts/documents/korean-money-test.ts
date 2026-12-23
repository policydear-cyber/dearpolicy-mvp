/**
 * Round 75 (TE2 #2 and #3): won and yuan amounts printed with the sign after the figure ("38,500원", "500元"), and amounts
 * in Korean and Chinese large units ("1억원", "5천만원", "3,000만원", "1억 5,000만원", "50万元"), are confirmed as printed.
 * Before this, a Korean premium was left out of the household total and a Korean death benefit was hidden as unconfirmed.
 * A figure that is only part of one of them is never vouched for.
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";
import { amountPrintedWith } from "@/lib/chat/assertions";

const yes: [string, number][] = [
  ["Monthly premium: 38,500원", 38500], ["월 보험료: 52,300원", 52300], ["Premium 52,300 원 per month", 52300],
  ["Death benefit: 1억원", 1e8], ["Sum assured: 5천만원", 5e7], ["Sum assured: 3,000만원", 3e7], ["사망보험금 1억 5,000만원", 1.5e8],
  ["Death benefit: ₩2억", 2e8], ["Sum insured: 50万元", 5e5], ["保额：1亿元", 1e8], ["Premium: 1,200元", 1200],
  ["Monthly premium: ₩126,000", 126000], ["Annual premium: KRW 845,000", 845000],
];
const no: [string, number][] = [
  ["Death benefit: 21억원", 1e8], ["Death benefit: 1억원", 1], ["Death benefit: 1억원", 1.5e8], ["Death benefit: 1억 5,000만원", 1e8],
  ["Death benefit: 1억 5,000만원", 5000], ["Monthly premium: 38,500원", 385], ["Monthly premium: 38,500원", 500],
  ["보험기간 10년 만기", 10], ["Cover term: 20 years", 20], ["Sum assured: 5천만원", 5],
];
for (const [t, v] of yes) assert.equal(moneyPrinted(t, v), true, `${t} prints ${v}`);
for (const [t, v] of no) assert.equal(moneyPrinted(t, v), false, `${t} does not print ${v}`);
// Chat's answer check reads the sign after the figure as that figure's currency, never bare.
assert.equal(amountPrintedWith(38500, "KRW", "Monthly premium: 38,500원"), "match");
assert.equal(amountPrintedWith(3280, "JPY", "Monthly premium: 3280円"), "match");
assert.equal(amountPrintedWith(1200, "CNY", "Premium: 1,200元"), "match");
assert.equal(amountPrintedWith(38500, "SGD", "Monthly premium: 38,500원"), "other");
console.log(`korean-money-test: ${yes.length + no.length + 4} passed`);
