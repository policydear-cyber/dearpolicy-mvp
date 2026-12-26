/** A bill is set against a benefit row's limit only when the question and the row are both plain (lib/benefit-table/plain-bill.ts;
 * Test engineer, PR 1634). Pure: no model, network or database.
 *   npm run simple:plain-bill-test */
import assert from "node:assert/strict";
import { billFits, plainBill } from "@/lib/benefit-table/plain-bill";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const PEOPLE = ["Mira Castell", "Otto Castell"];
type Row = Parameters<typeof billFits>[0];
const row = (line = "A&E visit\tUp to S$100 per visit", more: object = {}): Row => ({ benefit: line.split(/[\t:]/)[0], section: null, column: null, qualifier: null, conditions: [], combinedLimit: false, personId: "p1", figure: { kind: "printed", amount: 100, currency: "SGD", unit: "up_to", period: null }, source: { documentId: "d", page: 1, excerpt: line }, ...more }) as unknown as Row;
const fits = (q: string, r = row(), o: { earlier?: string[]; rows?: Row[]; currency?: string | null } = {}) => billFits(r, o.rows ?? [r], plainBill(q, o.earlier ?? [], PEOPLE), o.currency === undefined ? "SGD" : o.currency);
const Q = "My A&E bill was $800. How much will I get back?";

for (const q of [Q, "My A&E bill was $800, how much can I claim?", "Hi, my A&E bill was S$800. Is it covered?", "My emergency bill came to SGD 800.", "My son's A&E bill was $800. How much can he claim?", "Otto's A&E bill was $800. How much can I claim for it?", "What can I claim? My A&E visit bill was $1,250.50"])
  test(`plain: ${q}`, () => assert.ok(fits(q)));
for (const q of [
  // Whose it is
  "My colleague went to A&E, I paid the $800 bill. How much can I claim?", "Mum fell yesterday. My A&E bill was $800.", "The A&E bill was $800.", "Our A&E bill was $800.", "We paid $800 at A&E.", "My friend's A&E bill was $800.", "Leo's A&E bill was $800.", "My son's friend's A&E bill was $800.",
  // Where
  "I was on holiday in Australia. My A&E bill was $800.", "My A&E bill was $800. I was in New York.", "My A&E bill in Bali was $800.", "My A&E bill was US$800.",
  // What is left of it
  "My A&E bill was $800 and insurance already paid $700.", "My A&E bill was $800. I got $700 back.", "My A&E bill was $800 before subsidy.",
  // How many, or not one
  "My A&E bill was $800. My GP bill was $60.", "My A&E bills were $800.", "My A&E bill was $800 to $900.", "If my A&E bill is $800, what do I get?", "My A&E bill was $800 a year ago.", "My dental bill was $800.", "My premium was $800."])
  test(`the limit alone: ${q}`, () => assert.ok(!fits(q)));
test("the limit alone where an earlier message told something", () => {
  assert.ok(fits(Q, row(), { earlier: ["How much can I claim?"] }));
  for (const t of ["I was in Australia last week.", "My A&E bill was $60.", "Insurance paid part of it."]) assert.ok(!fits(Q, row(), { earlier: [t] }), t);
});
for (const line of ["A&E visit: S$100 per claim", "A&E treatment\tS$100 for each visit", "Accident and emergency\tMaximum S$100 per bill"]) test(`one bill's limit: ${line}`, () => assert.ok(fits(Q, row(line))));
for (const line of ["A&E visit\tS$100 per item", "A&E visit\tS$100 per X-ray", "A&E visit\tS$100 each day", "A&E visit\tS$100 per visit for the whole family", "A&E visit\tS$100 a year", "A&E visit\tS$100 per visit, S$500 per year", "A&E visit\tS$100 lifetime", "A&E visit\tS$100", "A&E visit\tS$100 per visit, 20% co-payment",
  "Overseas A&E visit\tS$100 per visit", "Annual A&E limit\tS$100 per claim", "Ambulance\tS$100 per visit", "Specialist visit\tS$100 per visit", "A&E visit\tup to S$100 per visit after S$20"]) test(`not one bill's limit: ${line}`, () => assert.ok(!fits(Q, row(line))));
for (const [why, more] of [["their own part", { youPay: true }], ["words beside it", { besideAmount: "less S$20" }], ["a condition", { conditions: ["Singapore only"] }], ["a shared limit", { combinedLimit: true }], ["a section", { section: "Family limits" }], ["a plan's column", { column: "Plan B" }], ["whom it is for", { qualifier: "per family" }]] as const)
  test(`the limit alone with ${why}`, () => assert.ok(!fits(Q, row(undefined, more))));
test("the bill and the limit are in one currency", () => {
  assert.ok(!fits(Q, row(), { currency: "MYR" })); assert.ok(!fits(Q, row(), { currency: null }));
  assert.ok(fits("My A&E bill was S$800.", row(), { currency: null }));
  assert.ok(!fits("My A&E bill was RM800.")); 
});
test("two policies' limits do not both pay one bill", () => {
  const a = row(), b = row("A&E treatment\tS$150 per visit"), other = row(undefined, { personId: "p2" });
  assert.ok(!fits(Q, a, { rows: [a, b] })); assert.ok(fits(Q, a, { rows: [a, other, row("GP visit\tS$50 per visit")] }));
});

console.log(`plain-bill: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`  FAIL ${f}`);
process.exit(failures.length ? 1 : 0);
