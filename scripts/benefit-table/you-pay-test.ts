/** What the household pays is never listed as what the policy pays (wording probe, 26 Dec). Pure, no model calls.
 *   npm run benefit-table:you-pay-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { rowDetail, shortFigure } from "@/lib/benefit-table/headline";
import { youPayThis } from "@/lib/benefit-table/you-pay";
import { withTableBenefits } from "@/lib/claims/table-benefits";
import { tableDisplay } from "@/lib/coverage/table-figures";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

function row(line: string, benefit: string, value: number, more: Record<string, unknown> = {}) {
  const id = "dddddddd-0000-4000-8000-000000000072", product = "Merlin Care", person = "Nora Aziz";
  const doc: SourceDoc = { id, name: "c.pdf", readable: true, pages: [{ page: 1, text: `${product}\nPolicy Schedule\nPolicy number: AB-99107\nInsured: ${person}\n${line}` }] };
  const reading = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person, product, cover: "Health", plan: null, riderOf: null, policyNumber: "AB-99107", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote: `Insured: ${person}` }],
    benefits: [{ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: line, ...more }] } as never);
  const t = assembleTable([reading], [{ id: "p1", display_name: person }], [{ section: sectionKeyOf(id, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Health", plan: null, riderOf: null }), why: "its own" }]);
  assert.equal(t.people[0].rows.length, 1, line); return { row: t.people[0].rows[0], table: { rows: t.people[0].rows, covers: t.people[0].covers } };
}
const PAYS: [string, string, number][] = [["GP visit: S$10 co-pay per visit", "GP visit", 10], ["GP visit: you pay S$10 per visit", "GP visit", 10], ["Specialist: you pay the first S$50", "Specialist", 50], ["Specialist: You must pay a co-payment of S$30", "Specialist", 30],
  ["Hospital stay: S$3,500 deductible", "Hospital stay", 3500], ["Windscreen: S$100 excess payable by you", "Windscreen", 100], ["Ambulance: S$50 payable by you", "Ambulance", 50], ["Physiotherapy\tCo-payment of S$15", "Physiotherapy", 15], ["Dental: the member pays S$25 a visit", "Dental", 25]];
const PAID: [string, string, number][] = [["GP visit: S$50 per visit", "GP visit", 50], ["Rental car excess: S$1,500", "Rental car excess", 1500], ["Rental car: S$1,500 excess", "Rental car", 1500], ["Co-payment waiver: S$10 co-pay", "Co-payment waiver", 10], ["Rider: covers the S$3,500 deductible", "Rider", 3500],
  ["Hospital stay: S$500,000 after S$3,500 deductible", "Hospital stay", 500000], ["Hospital stay: S$100 a day, you pay nothing", "Hospital stay", 100], ["Dental: we refund the S$25 you pay", "Dental", 25], ["Cash back: if you pay S$500", "Cash back", 500], ["Deductible benefit: S$2,000 deductible reimbursed", "Deductible benefit", 2000], ["Baggage: S$3,000 (excess S$100)", "Baggage", 3000],
  // A policy's own limit with its deductible, co-payment or excess printed after it, and a rental firm's excess (Critic on #1598).
  ["Hospital stay: S$500,000 (deductible S$3,500)", "Hospital stay", 500000], ["Hospital stay: S$500,000 deductible S$3,500", "Hospital stay", 500000], ["Hospital stay: S$500,000 (deductible applies)", "Hospital stay", 500000], ["Outpatient: S$500 co-pay 10%", "Outpatient", 500], ["Outpatient: S$500 (co-payment 10%)", "Outpatient", 500], ["Windscreen: S$1,000 (excess applies)", "Windscreen", 1000], ["Windscreen: S$1,000 excess applies", "Windscreen", 1000], ["Hospital stay: S$500,000 deductible applies", "Hospital stay", 500000], ["Dental: S$500 co-payment applies", "Dental", 500], ["Annual limit: S$500,000 deductible", "Annual limit", 500000],
  ["Ambulance: S$150 (co-payment S$20)", "Ambulance", 150], ["Hospital stay: S$150,000 co-payment up to S$3,000", "Hospital stay", 150000], ["Rental car: S$1,500 deductible", "Rental car", 1500], ["Rental car damage: you must pay the first S$1,500", "Rental car damage", 1500], ["Car hire: S$2,000 deductible charged by the rental company", "Car hire", 2000], ["Loss of deductible: S$1,500 deductible", "Loss of deductible", 1500],
  ["Hospital stay: S$100,000 deductible-free", "Hospital stay", 100000], ["GP visit: S$300 co-pay free", "GP visit", 300], ["Deposit: S$5,000 paid by the insured is returned", "Deposit", 5000]];

test("the figure's own words say who pays it", () => {
  for (const [l, b, n] of PAYS) assert.ok(youPayThis(l, b, n), l);
  for (const [l, b, n] of PAID) assert.equal(youPayThis(l, b, n), null, l);
});
test("Coverage says 'You pay', Home gives no amount for it, and a claim never counts it", () => {
  for (const [l, b, n] of PAYS) { const r = row(l, b, n).row; assert.match(shortFigure(r).text, /^You pay S\$/, l); assert.equal(tableDisplay([r]), null, l); }
  for (const [l, b, n] of PAID) assert.doesNotMatch(shortFigure(row(l, b, n).row).text, /You pay/, l);
  assert.equal(shortFigure(row("GP visit: you pay up to S$10", "GP visit", 10, { pays: "up_to" }).row).text, "You pay up to S$10");
  const facts = { eventType: "accident", ambulanceUsed: true } as never;
  assert.equal(withTableBenefits(facts, [], row("Ambulance: S$50 payable by you", "Ambulance", 50).table, []).length, 0);
  assert.equal(withTableBenefits(facts, [], row("Ambulance: S$150 (co-payment S$20)", "Ambulance", 150).table, []).length, 1);
  assert.equal(withTableBenefits(facts, [], row("Ambulance: S$50 per trip", "Ambulance", 50).table, []).length, 1);
});
test("what else the line says stays beside it", () => {
  const r = row("GP visit: S$10 co-pay per visit", "GP visit", 10).row;
  assert.equal(`${shortFigure(r).text} | ${rowDetail(r)}`, "You pay S$10 | S$10 co-pay per visit");
  const own = row("Hospital stay: S$3,500 deductible", "Hospital stay", 3500, { conditions: ["S$3,500 deductible"] }).row;
  assert.equal(rowDetail(own), "S$3,500 deductible");
});
console.log(`you pay: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(" - " + f);
process.exit(failures.length ? 1 : 0);
