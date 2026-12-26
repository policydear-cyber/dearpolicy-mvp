/** One schedule, two people: "Hospital cash: S$200 per day, double in ICU" for one and "Hospital cash: S$200 per day" for the other. The
 * second row carried the first one's words, since its quote is found inside the first line (Critic on #1612). Pure; no model call.
 *   npm run benefit-table:own-words-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { ownWords } from "@/lib/benefit-table/own-words";
import { rowDetail } from "@/lib/benefit-table/headline";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
/** What Coverage shows beside each person's amount, from a page with one block each. */
function shown(benefit: string, value: number, pays: string, blocks: [person: string, line: string, quote: string][]) {
  const id = "dddddddd-0000-4000-8000-000000000072", product = "Merlin Care";
  const doc: SourceDoc = { id, name: "c.pdf", readable: true, pages: [{ page: 1, text: `${product}\nPolicy Schedule\nPolicy number: AB-99107\n${blocks.map(([p, l]) => `Insured: ${p}\n${l}`).join("\n")}` }] };
  const covers = blocks.map(([person]) => ({ person, product, cover: "Health", plan: null, riderOf: null, policyNumber: "AB-99107", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote: `Insured: ${person}` }));
  const out = blocks.map(([person, , quote], i) => {
    const reading = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null }, covers: [covers[i]],
      benefits: [{ section: null, column: null, benefit, pays, value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote }] } as never);
    const t = assembleTable([reading], [{ id: "p1", display_name: person }], [{ section: sectionKeyOf(id, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Health", plan: null, riderOf: null }), why: "its own" }]);
    const r = t.people[0].rows[0];
    return r ? [rowDetail(r) || null, !!r.youPay] : null;
  });
  return out;
}
const ICU = "Hospital cash: S$200 per day, double in ICU", PLAIN = "Hospital cash: S$200 per day";

test("each person's row has its own line's words, whoever is printed first", () => {
  assert.deepEqual(shown("Hospital cash", 200, "per_day", [["Nora Aziz", ICU, ICU], ["Omar Aziz", PLAIN, PLAIN]]), [["S$200 per day, double in ICU", false], [null, false]]);
  assert.deepEqual(shown("Hospital cash", 200, "per_day", [["Omar Aziz", PLAIN, PLAIN], ["Nora Aziz", ICU, ICU]]), [[null, false], ["S$200 per day, double in ICU", false]]);
});
test("a short quote that two different lines hold gets neither line's words, and nobody is told they pay", () => {
  assert.deepEqual(shown("Hospital cash", 200, "per_day", [["Nora Aziz", ICU, "Hospital cash: S$200"], ["Omar Aziz", PLAIN, "Hospital cash: S$200"]]), [[null, false], [null, false]]);
  assert.deepEqual(shown("GP visit", 10, "amount", [["Omar Aziz", "GP visit: S$10 co-pay per visit", "GP visit: S$10"], ["Nora Aziz", "GP visit: S$10 per visit", "GP visit: S$10"]]).map((r) => r?.[1]), [false, false]);
});
test("a quote of the figure alone takes the words of the line that names the benefit, not the first line with that figure", () => {
  for (const [other, quote] of [["Medical: S$200 a visit, 5 visits only", "S$200"], ["ICU cash: S$200 per day, 10 days only", "S$200 per day"], ["Medical: S$200 co-pay per visit", "S$200"]]) {
    assert.deepEqual(shown("Hospital cash", 200, "per_day", [["Nora Aziz", `${other}\n${PLAIN}`, quote]]), [[null, false]], other);
    assert.deepEqual(shown("Hospital cash", 200, "per_day", [["Nora Aziz", `${other}\n${ICU}`, quote]]), [["S$200 per day, double in ICU", false]], other);
  }
});
test("the line below joins only where every such line goes on the same way", () => {
  assert.deepEqual(ownWords(`${PLAIN}\n(double in ICU)\n${PLAIN}\nDental: S$300`, PLAIN, "Hospital cash"), { ownWords: { line: PLAIN, next: null } });
  assert.deepEqual(ownWords(`${PLAIN}\n(double in ICU)\n${PLAIN}\n(double in ICU)`, PLAIN, "Hospital cash"), {});
});
test("control: one line, or lines that print the same, stand as they were", () => {
  assert.deepEqual(ownWords(`${ICU}\nSurgery: S$200 per day`, "Hospital cash: S$200 per day", "Hospital cash"), {});
  assert.deepEqual(ownWords(`${ICU}\nWard: S$200 per day`, "S$200 per day", "Hospital cash"), { ownWords: { line: ICU, next: "Ward: S$200 per day" } }, "another benefit's line is no other line of this one");
  assert.deepEqual(shown("Hospital cash", 200, "per_day", [["Nora Aziz", ICU, PLAIN], ["Omar Aziz", ICU, PLAIN]]), [["S$200 per day, double in ICU", false], ["S$200 per day, double in ICU", false]]);
});
console.log(`own words: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(" - " + f);
process.exit(failures.length ? 1 : 0);
