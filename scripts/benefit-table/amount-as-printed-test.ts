/** An amount keeps the currency and the period printed with it. "US$2 million" showed as "$2,000,000 (currency not stated)", and
 * "S$1,400 weekly" or "S$600/day" as the bare sum when the reading brought it back as one payment. Made-up lines; no model,
 * database or network.
 *   npm run -s benefit-table:amount-as-printed-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { shortFigure } from "@/lib/benefit-table/headline";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
function row(line: string, benefit: string, value: number, more: Record<string, unknown> = {}, above = "") {
  const id = "dddddddd-0000-4000-8000-000000000072", product = "Merlin Care", person = "Nora Aziz";
  const doc: SourceDoc = { id, name: "c.pdf", readable: true, pages: [{ page: 1, text: `${product}\nPolicy Schedule\nPolicy number: AB-99107\nInsured: ${person}\n${above}${line}` }] };
  const reading = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person, product, cover: "Health", plan: null, riderOf: null, policyNumber: "AB-99107", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote: `Insured: ${person}` }],
    benefits: [{ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: line, ...more }] } as never);
  const t = assembleTable([reading], [{ id: "p1", display_name: person }], [{ section: sectionKeyOf(id, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Health", plan: null, riderOf: null }), why: "its own" }]);
  assert.equal(t.people[0].rows.length, 1, line); return t.people[0].rows[0];
}
const shown = (line: string, value: number, more: Record<string, unknown> = {}, above = "") => shortFigure(row(line, line.split(":")[0], value, more, above)).text;

test("a figure in millions or thousands keeps its own currency, on a page of one currency or of two", () => {
  for (const above of ["", "Policy currency: SGD\nWard charges: S$5,000\n"]) for (const [own, value, want] of [["S$1 million", 1e6, "S$1,000,000"], ["US$2 million", 2e6, "US$2,000,000"], ["US$2 million any one accident", 2e6, "US$2,000,000"],
    ["RM 1.5 million", 1.5e6, "MYR 1,500,000"], ["2 million USD", 2e6, "US$2,000,000"], ["2 million US dollars", 2e6, "US$2,000,000"], ["US$500k", 5e5, "US$500,000"], ["S$1.5m", 1.5e6, "S$1,500,000"]] as const)
    assert.ok(shown(`Liability: ${own}`, value, {}, above).startsWith(want), `${above}${own}: ${shown(`Liability: ${own}`, value, {}, above)}`);
});
test("a bare figure in millions still names no currency, and two currencies for one amount give none", () => {
  assert.match(shown("Liability: $1 million", 1e6), /currency not stated/);
  assert.match(shown("Liability: S$1 million (US$1 million abroad)", 1e6), /currency not stated/);
});
test("the period printed straight after an amount stays with it", () => {
  for (const [own, value, want] of [["S$1,400 weekly", 1400, "S$1,400 a week"], ["S$1,400 per week", 1400, "S$1,400 a week"], ["S$500/wk up to 26 wks", 500, "S$500 a week"], ["S$3,500 p.m.", 3500, "S$3,500 a month"], ["S$3,500 monthly", 3500, "S$3,500 a month"],
    ["S$3,500 (monthly)", 3500, "S$3,500 a month"], ["S$1,000 a month, 3 months", 1000, "S$1,000 a month"], ["S$10,000 p.a. till age 21", 10000, "S$10,000 a year"], ["S$9,000 per annum", 9000, "S$9,000 a year"], ["S$9,000 per policy year", 9000, "S$9,000 per policy year"],
    ["S$600/day", 600, "S$600 a day"], ["S$600 daily", 600, "S$600 a day"], ["S$200 for each day in hospital", 200, "S$200 a day"], ["S$200 for each day you are in hospital", 200, "S$200 a day"]] as const) assert.equal(shown(`Income: ${own}`, value), want, own);
  assert.equal(shown("Income: S$3,500 monthly", 3500, { pays: "per_period", period: "month" }), "S$3,500 a month");
});
test("control: words that only look like a period, or belong to another figure, add none", () => {
  for (const [own, value] of [["S$1,000 per year of service", 1000], ["S$600 per day surgery", 600], ["S$1,000 a month after the first", 1000], ["S$800 monthly premium waived", 800], ["S$5,000", 5000], ["S$5,000 a year, S$500 per visit", 5000], ["S$700 daily living aids", 700]] as const)
    assert.equal(shown(`Income: ${own}`, value), `S$${value.toLocaleString("en-US")}`, own);
  for (const own of ["S$100,000\tMonthly", "S$100,000\tMonthly\tS$50", "S$100,000\nMonthly", "S$100,000   Yearly", "S$100,000 | Monthly"]) assert.equal(shown(`Death benefit: ${own}`, 100000), "S$100,000", own);
  assert.equal(shown("Monthly income plan: S$50,000", 50000), "S$50,000");
});
console.log(`amount as printed: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(" - " + f);
process.exit(failures.length ? 1 : 0);
