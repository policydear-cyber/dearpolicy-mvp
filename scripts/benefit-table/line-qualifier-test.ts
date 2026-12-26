/** What a benefit's own line prints beside its amount is shown when the reading left it out ("S$4,000 or 75% of salary,
 * whichever is lower" showed as "S$4,000"). Made-up lines; no model, database or network.
 *   npm run -s benefit-table:line-qualifier-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { rowDetail, shortFigure, splitRowDetail } from "@/lib/benefit-table/headline";
import { lineQualifier } from "@/lib/benefit-table/line-qualifier";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const beside = (line: string, amount: number, said: string[] = []) => lineQualifier(line, line.split(/[:\t]/)[0], amount, said);

test("a limit, a condition or a second amount beside the amount is given as printed", () => {
  for (const [line, amount] of [["Monthly benefit: S$4,000 or 75% of salary, whichever is lower", 4000], ["Medical expenses overseas: S$500,000 (S$150,000 if aged 70 or over)", 500000],
    ["Pregnancy complications: S$10,000 per pregnancy, once only", 10000], ["Alternative accommodation: up to S$200 per day for 90 days", 200], ["Scaling: S$80 per visit, 2 visits a year", 80],
    ["Root canal: S$400 after a co-payment of S$50", 400], ["Vet fees: £3,000 a year with 20% co-insurance", 3000], ["Death benefit: US$12,000 less any benefit paid", 12000], ["Hospital cash: S$150 a day from the 4th day", 150],
    ["Travel delay: S$100 for each full 6 hours, up to S$1,000", 100], ["Baggage: RM 5,000 total, RM 500 per item", 5000], ["Final expenses\tS$300 if your pet is over 1 year old", 300]] as const)
    assert.equal(beside(line, amount), line.split(/[:\t]\s*/).slice(1).join(": "), line);
});
test("a plain amount, its own unit and what the row already says add nothing", () => {
  for (const [line, amount] of [["Renovation: S$80,000", 80000], ["Fillings: S$50 per tooth", 50], ["Annual limit: S$1,500", 1500], ["Room and board: up to S$500 per day", 500], ["Surgery: Up to S$25,000", 25000], ["Maximum benefit: maximum of S$9,000 a year", 9000],
    ["Accidental death after retirement\tS$20,000", 20000], ["Death S$50,000 S$100,000 S$200,000", 100000]] as const) assert.equal(beside(line, amount), null, line);
  assert.equal(beside("Phototherapy: S$100 per day, maximum 10 days", 100, ["maximum 10 days"]), null);
  assert.equal(beside("Trip cancellation: S$10,000 (S$5,000 for pre-existing conditions)", 10000, ["S$5,000 for pre-existing conditions"]), null);
});
test("another column's words are another plan's: only the cell that prints the amount is read", () => {
  assert.equal(beside("Dental\tS$500\tS$800 if referred", 500), null);
  assert.equal(beside("Dental\tS$500\tS$800 if referred", 800), "S$800 if referred");
  assert.equal(beside("Dental\tS$500 if referred\tS$500", 500), null, "two plans pay the same: whose words they are can't be told");
});

function row(line: string, benefit: string, value: number, more: Record<string, unknown> = {}) {
  const id = "dddddddd-0000-4000-8000-000000000071", product = "Merlin Care", person = "Nora Aziz";
  const doc: SourceDoc = { id, name: "c.pdf", readable: true, pages: [{ page: 1, text: `${product}\nPolicy Schedule\nPolicy number: AB-99107\nInsured: ${person}\n${line}` }] };
  const reading = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person, product, cover: "Health", plan: null, riderOf: null, policyNumber: "AB-99107", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote: `Insured: ${person}` }],
    benefits: [{ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: line, ...more }] } as never);
  const t = assembleTable([reading], [{ id: "p1", display_name: person }], [{ section: sectionKeyOf(id, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Health", plan: null, riderOf: null }), why: "its own" }]);
  assert.equal(t.people[0].rows.length, 1); return t.people[0].rows[0];
}
test("through the table: the words are under the amount, once, and the amount and conditions stay as read", () => {
  const r = row("Monthly benefit: S$4,000 or 75% of salary, whichever is lower", "Monthly benefit", 4000);
  assert.match(shortFigure(r).text, /^S\$4,000/); assert.deepEqual(r.conditions, []);
  assert.equal(rowDetail(r), "S$4,000 or 75% of salary, whichever is lower"); assert.equal(splitRowDetail(r).line, rowDetail(r));
  const days = row("Hospital cash: S$150 a day, up to 30 days", "Hospital cash", 150, { period: "day", maxDays: 30 });
  assert.equal(rowDetail(days), "up to 30 days");
  const said = row("Vet fees: S$3,000 a year with 20% co-insurance", "Vet fees", 3000, { conditions: ["with 20% co-insurance"] });
  assert.equal(rowDetail(said), "with 20% co-insurance");
  assert.equal(rowDetail(row("Renovation: S$80,000", "Renovation", 80000)), "");
});
console.log(`line qualifier: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(" - " + f);
process.exit(failures.length ? 1 : 0);
