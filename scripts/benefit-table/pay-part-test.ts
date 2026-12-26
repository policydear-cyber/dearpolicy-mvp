/** What the household pays of a claim itself stands on the cover's card when the reading kept no word of it (TE2 rounds 202 and 203). Made-up
 * documents; no model, database or network.
 *   npm run benefit-table:pay-part-test */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { assembleTable, coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { payPartLines, payPartUnsaid } from "@/lib/benefit-table/pay-part";

globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;
let passed = 0; const failures: string[] = [];
const test = (name: string, run: () => void) => { try { run(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };
const PEOPLE = ["Ana Reyes", "Chidi Okonkwo"], TOP = ["Willow Plan", "Policy number: JP-778812", "Insured person: Ana Reyes", "Tools: up to S$8,000"];
const read = (...lines: string[]) => payPartLines([{ text: [...TOP, ...lines].join("\n") }], PEOPLE);

test("everyday lines, quoted whole", () => {
  for (const l of ["Excess on tools: S$500", "Excess: S$500 each claim", "Policy excess: £250 per claim", "Deductible: S$3,500 per policy year", "Co-insurance: 10% of the bill", "Co-payment: 20%", "Excess for each and every claim: RM 400",
    "You pay the first S$3,000 of hospital bills each year.", "Each insured person pays the first S$3,000 of hospital bills a year.", "You pay 25% of hospital bills above S$15,000.", "You must pay 10% of each bill."])
    assert.deepEqual(read(l), [l.replace(/\.$/, "")], l);
  assert.deepEqual(read("Excess on tools: S$500", "Excess on stock: S$1,000"), ["Excess on tools: S$500", "Excess on stock: S$1,000"]);
});
test("another's share, a condition, a waiver or a premium is not one", () => {
  for (const l of ["Rental car excess: up to S$1,500", "Excess on rental cars: S$1,500", "Excess: not applicable", "Excess waiver: S$500", "Excess protection: S$500", "You pay S$85.00 a month", "You pay the first S$500 of the bill if you see a non-panel doctor.", "We pay the first S$500 of the excess.",
    "You pay 10% of the premium.", "Deductible (waived for children): S$500", "Ana Reyes pays the first S$500 of hospital bills.", "Excess on Ana Reyes's tools: S$500", "Excess\tS$500\tS$1,000", "Excess: S$500 S$1,000"]) assert.deepEqual(read(l), [], l);
});
test("silent where which one holds, or for what, can't be told", () => {
  assert.deepEqual(read("Excess: S$500", "Excess: S$1,000"), []);
  assert.deepEqual(read("Excess: S$500", "for drivers aged 25 and over"), []);
  assert.deepEqual(read("Section 2 Personal liability", "Excess: S$500").length, 1, "a line with a number is a row or a section number");
  assert.deepEqual(read("Personal liability", "Excess: S$500"), []);
  for (const more of ["Plan A: S$8,000", "Optional covers", "Rider: Willow Share Plus", "Example of a claim"]) assert.deepEqual(read("Excess: S$500", more), [], more);
});
test("nothing is said twice", () => {
  const row = (over: object = {}) => ({ benefit: "Tools", conditions: [], source: { excerpt: "Tools: up to S$8,000" }, ...over }), l = ["Excess on tools: S$500"];
  assert.deepEqual(payPartUnsaid(l, [row()]), l);
  assert.deepEqual(payPartUnsaid(l, [row({ conditions: ["Excess on tools: S$500."] })]), []);
  assert.deepEqual(payPartUnsaid(l, [row({ conditions: ["after an excess of S$500"] })]), []);
  assert.deepEqual(payPartUnsaid(l, [row({ benefit: "Tools excess", source: { excerpt: "Excess on tools: S$500" } })]), []);
  assert.deepEqual(payPartUnsaid(l, [row({ source: { excerpt: "Tools in transit: S$500" } })]), l, "another S$500 is not the excess");
});
const card = (lines: string[], conditions: string[] = [], covers = ["Tools"]) => {
  const product = "Willow Trade Plan", quote = "Tools: up to S$8,000", person = "Ana Reyes";
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000c1", name: "t.pdf", readable: true, pages: [{ page: 1, text: [product, "Policy number: JP-778812", `Insured person: ${person}`, quote, ...covers.slice(1).map((c) => `${c}: S$9,000`), ...lines].join("\n") }] };
  const r = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
    covers: covers.map((cover, i) => ({ person, product, cover, plan: null, riderOf: null, policyNumber: "JP-778812", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: i ? 9000 : 8000, quote: i ? `${cover}: S$9,000` : quote })),
    benefits: [{ section: null, column: null, benefit: "Tools", pays: "up_to", value: 8000, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions, page: 1, quote }] } as never);
  const t = assembleTable([r], [{ id: "p1", display_name: person }], [{ section: sectionKeyOf(r.documentId, r.benefits[0]), cover: coverKeyOf({ product, cover: covers[0], plan: null, riderOf: null }), why: "x" }]);
  return renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, documents: [], ...t } as unknown as BenefitTableData })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
};
test("on the card, once, with the amount unchanged", () => {
  const page = card(["Excess on tools: S$500"]);
  assert.match(page, /You pay part of a claim yourself\. The document says “Excess on tools: S\$500\.”/); assert.match(page, /Up to S\$8,000/);
  assert.doesNotMatch(card(["Excess on tools: S$500"], ["Excess on tools: S$500"]), /You pay part/);
  assert.doesNotMatch(card([]), /You pay part/);
  assert.doesNotMatch(card(["Excess: S$500"], [], ["Tools", "Personal liability"]), /You pay part/, "two covers: whose excess it is isn't told");
});
if (failures.length) console.error(failures.join("\n\n"));
console.log(`pay part: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
