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
const ONE = ["Ana Reyes"], TOP = ["Willow Plan", "Policy number: JP-778812", "Insured person: Ana Reyes", "Tools: up to S$8,000"];
const read = (...lines: string[]) => payPartLines([{ text: [...TOP, ...lines].join("\n") }], ONE);

test("everyday lines, quoted whole", () => {
  for (const l of ["Excess on tools: S$500", "Excess on tools: S$500 each claim", "Policy excess on water damage: £250 per claim", "Deductible for hospital stays: S$3,500 per policy year", "Co-payment for scans: 10% of the bill",
    "You pay the first S$3,000 of hospital bills each year.", "Each insured person pays the first S$3,000 of hospital bills a year.", "You pay 25% of hospital bills above S$15,000.", "You must pay 10% of each hospital bill."])
    assert.deepEqual(read(l), [l.replace(/\.$/, "")], l);
  assert.deepEqual(read("Excess on tools: S$500", "Excess on stock: S$1,000", "Premium: S$38.00 a month"), ["Excess on tools: S$500", "Excess on stock: S$1,000"]);
  // As four test households' papers print them (TE2 round 221).
  for (const [l, below] of [["Excess on tools: S$500", "Work done outside Singapore is not covered."], ["Excess on water damage: S$300", "Period of cover: 15/08/2026 to 14/08/2027"], ["You pay the first S$3,000 of hospital bills each year.", "This plan is guaranteed renewable for life."], ["Each insured person pays the first S$3,000 of hospital bills a year.", "A child is covered until age 21."], ["You pay the first S$1,500 of each hospital stay.", "Illness in the first 14 days is not covered."]])
    assert.deepEqual(read(l, below), [l.replace(/\.$/, "")], below);
  assert.equal(read("Public liability: up to S$1,000,000", "Excess on tools: S$500").length, 1);
  assert.deepEqual(read("What you pay", "Excess on tools: S$500"), ["Excess on tools: S$500"]);
});
test("another's share, no share, a condition, a waiver or a premium is not one (Critic on #1631)", () => {
  for (const l of ["Rental car excess: up to S$1,500", "Excess on rental cars: S$1,500", "Excess: not applicable", "Excess waiver: S$500", "Excess protection: S$500", "You pay S$85.00 a month", "You pay the first S$500 of the bill if you see a non-panel doctor.", "We pay the first S$500 of the excess.",
    "You pay 10% of the premium.", "Deductible (waived for children): S$500", "Ana Reyes pays the first S$500 of hospital bills.", "Excess on Ana Reyes's tools: S$500", "Excess\tS$500\tS$1,000", "Excess: S$500 S$1,000",
    "Excess: S$0", "Co-payment: 0%", "Coinsurance: 80%", "Coinsurance: 80% of covered costs", "Co-insurance: 10%", "You pay 5% of your salary", "You pay 20% of the cost of this plan", "You pay 50% of the monthly contribution", "You pay 1% of the surrender value", "You pay 3% of the loan balance", "You pay 8% of the amount as sales charge", "Deductible for tax relief: S$5,000", "Excess on the previous policy: S$300", "Excess for drivers under 25: S$1,000"]) assert.deepEqual(read(l), [], l);
});
test("silent where another line may limit it (Critic on #1631)", () => {
  for (const l of ["for drivers aged 25 and over", "This does not apply at a public hospital.", "The deductible is waived in a public hospital ward.", "Waived at approved workshops.", "Except accidents.", "Only for private hospitals.", "From age 81: S$5,250", "*Waived while your MediShield plan is in force.", "Children: S$1,000", "Public hospital: S$1,000", "Private ward: S$2,000", "Accidents are covered in full.", "It is not covered.", "These are covered until age 65.", "Accidents are exempt.", "At a public hospital the whole stay is covered.", "In a public ward all of it is covered.", "From the second year these costs are covered.", "Such costs are covered.", "Your bills after an accident are covered from age 65."]) assert.deepEqual(read("Deductible for hospital stays: S$3,500", l), [], l);
  for (const l of ["You pay nothing at a public hospital.", "We pay the whole bill at a panel hospital.", "The S$3,500 is not charged at a public hospital.", "Your share is halved at a panel hospital.", "Your part of the bill is S$5,250 from age 81."]) assert.deepEqual(read("Deductible for hospital stays: S$3,500", "Premium: S$38.00 a month", l), [], l);
  for (const l of ["Cover: overseas treatment only", "Date: from 1 March 2028 the amount above is S$5,000"]) assert.deepEqual(read("Deductible for hospital stays: S$3,500", l), [], l);
  assert.deepEqual(read("Deductible for hospital stays: S$3,500", "Period: 1 May 2026 to 30 April 2027").length, 1);
  assert.deepEqual(read("The following apply only in a private hospital.", "Deductible for hospital stays: S$3,500"), []);
  assert.deepEqual(read("Deductible for hospital stays: S$3,500", "Co-payment for scans: 10%", "Neither applies in a public hospital."), []);
  assert.deepEqual(read("Deductible for hospital stays: S$3,500", "Premium: S$38.00 a month", "The deductible does not apply at panel clinics."), []);
  assert.deepEqual(payPartLines([{ text: [...TOP, "Excess on tools: S$500"].join("\n") }, { text: "for drivers under 25" }], ONE), [], "the next page goes on");
  assert.deepEqual(read("Excess on tools: S$500", "Excess on tools: S$1,000"), []);
});
test("silent where whose or which benefit's it is can't be told (Critic on #1631)", () => {
  const two = [...ONE, "Chidi Okonkwo"], family = (...l: string[]) => payPartLines([{ text: l.join("\n") }], two);
  assert.deepEqual(family("Insured person: Ana Reyes", "Hospital bills: up to S$150,000", "Insured person: Chidi Okonkwo", "Hospital bills: up to S$150,000", "Deductible: S$3,500 per policy year"), []);
  assert.deepEqual(family("Insured persons: Ana Reyes, Chidi Okonkwo", "Hospital bills: up to S$150,000", "Each insured person pays the first S$3,000 of hospital bills a year."), ["Each insured person pays the first S$3,000 of hospital bills a year"]);
  for (const l of ["Excess: S$500", "Deductible: S$3,500 per policy year", "Co-payment: 20%", "You pay 10% of each bill."]) assert.deepEqual(read(l), [], `names no part: ${l}`);
  assert.deepEqual(read("Insured: Chidi Okonkwo", "Deductible for hospital stays: S$3,500"), [], "someone the reading missed");
  assert.deepEqual(read("Outpatient: up to S$2,000", "Co-payment: 20%"), []); assert.deepEqual(payPartLines([{ text: [...TOP, "Co-payment: 20%"].join("\n") }], ONE), []);
  assert.deepEqual(read("Outpatient care", "Limit: up to S$2,000", "Co-payment: 20%"), []);
  for (const heading of ["Section 2 Personal liability", "Personal liability", "2. Outpatient care"]) assert.deepEqual(read(heading, "Excess on tools: S$500"), [], heading);
  assert.deepEqual(payPartLines([{ text: [...TOP, "Personal liability"].join("\n") }, { text: "Excess on tools: S$500" }], ONE), []);
  for (const more of ["Plan A: S$8,000", "Optional covers", "Rider: Willow Share Plus", "Example of a claim"]) assert.deepEqual(read("Excess on tools: S$500", "Premium: S$38.00 a month", more), [], more);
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
  assert.doesNotMatch(card(["Excess on tools: S$500"], [], ["Tools", "Personal liability"]), /You pay part/, "two covers: whose excess it is isn't told");
});
if (failures.length) console.error(failures.join("\n\n"));
console.log(`pay part: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
