/** "You pay 5% of the bill, up to S$3,000 each policy year with a panel doctor" keeps its 5% and its panel doctor beside the
 * figure (TE2 round 176). Made-up documents; no model, database or network.
 *   npm run benefit-table:share-words-test */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { shareBeforeCap } from "@/lib/benefit-table/share-words";

globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); } }

const LINE = "You pay 5% of the bill, up to S$3,000 each policy year with a panel doctor";
const READ: [string, number, string[], string | null, string | null][] = [
  [LINE, 3000, [], null, LINE],
  ["Physiotherapy\t80% of fees, capped at S$500 a year", 500, [], null, "80% of fees, capped at S$500 a year"],
  ["Dental: 50% of the bill to a maximum of S$300", 300, [], null, "Dental: 50% of the bill to a maximum of S$300"],
  ["You pay 5% of the bill, up to S$3,000", 3000, [], "with a panel doctor", "You pay 5% of the bill, up to S$3,000 with a panel doctor"],
  ["You pay 5% of the bill, up to S$3,000", 3000, [], "Doctor visit: up to S$50", "You pay 5% of the bill, up to S$3,000"],
  ["You pay 5% of the bill, up to S$3,000\nwith a panel doctor", 3000, [], null, "You pay 5% of the bill, up to S$3,000 with a panel doctor"],
  ["You pay 5% of the bill, up to S$3,000\nwith a panel doctor\nin Singapore\nDoctor visit: S$50", 3000, [], null, "You pay 5% of the bill, up to S$3,000 with a panel doctor in Singapore"],
  ["You pay 5% of the bill, up to S$3,000\nDoctor visit: up to S$50", 3000, [], null, "You pay 5% of the bill, up to S$3,000"],
  ["Physio\t80% of fees, up to S$500\tPanel only", 500, [], null, "80% of fees, up to S$500 · Panel only"],
  ["Physio\t80% of fees, up to S$500\t90% of fees, up to S$700", 500, [], null, null],
  ["Co-insurance 10%, maximum S$3,000", 3000, ["10% of the bill"], null, null],
  ["Dental 50% S$300", 300, [], null, null],
  ["Death S$100,000, 25% up to S$25,000", 25000, [], null, null],
  ["5% with a panel doctor, 10% otherwise, up to S$3,000", 3000, [], null, null],
  ["GST 9% | up to S$200", 200, [], null, null],
  ["Surgery: up to S$3,000", 3000, [], null, null],
  ["You pay 5%, up to S$3,000", 5000, [], null, null],
];
for (const [text, amount, said, next, want] of READ) test(`${text} / ${next ?? ""}`, () => assert.equal(shareBeforeCap(text, amount, said, next), want));
test("a line too long to quote whole is not quoted", () => assert.equal(shareBeforeCap(LINE, 3000, [], `and ${"more words ".repeat(30)}`), null));

/** One row through the reader's check, the table and the page. */
function page(line: string, benefit: string, value: number, conditions: string[] = []) {
  const first = "Overall limit: S$150,000";
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000c1", name: "s.pdf", readable: true, pages: [{ page: 1, text: ["Willow Shield Rider", "Policy number: SR-778812", "Insured person: Ana Reyes", first, line].join("\n") }] };
  const family: FamilyMember[] = [{ id: "p1", display_name: "Ana Reyes" }];
  const row = (quote: string, name: string, v: number, c: string[]) => ({ section: null, column: null, benefit: name, pays: "up_to", value: v, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: c, page: 1, quote });
  const r = checkReading(doc, { document: { kind: "personal_proof", product: "Willow Shield Rider", insurer: null, namedPeople: ["Ana Reyes"], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: "Ana Reyes", product: "Willow Shield Rider", cover: "Hospitalisation", plan: null, riderOf: null, policyNumber: "SR-778812", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: 150000, quote: first }],
    benefits: [row(first, "Overall limit", 150000, []), row(line, benefit, value, conditions)] } as never);
  const t = assembleTable([r], family, [{ section: sectionKeyOf(r.documentId, r.benefits[0]), cover: coverKeyOf({ product: "Willow Shield Rider", cover: "Hospitalisation", plan: null, riderOf: null }), why: "the one cover" }]);
  return renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, documents: [], ...t } as unknown as BenefitTableData })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}
test("the page shows the share and the panel doctor with the cap", () => { const p = page(LINE, "Bill share you pay", 3000); assert.match(p, /S\$3,000/); assert.ok(p.includes(LINE), p); });
test("a row with no share printed is unchanged", () => assert.doesNotMatch(page("Bill share you pay: up to S$3,000", "Bill share you pay", 3000), /%/));

test("two covers of one policy for a person not in the family are said once; two policies twice", () => {
  const other = (cover: string, page: number, product = "Osprey Helper Care") => ({ person: "Maya Santos", product, cover, plan: null, riderOf: null, source: { documentId: "d1", document: "Osprey Helper Care", page, excerpt: "" } });
  const lines = (covers: unknown[]) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, documents: [], people: [], unmatchedCovers: covers, ambiguousCovers: [], illustrationCovers: [], unlinkedSections: [], staleConfirmations: [], refusedLinks: [] } as unknown as BenefitTableData })).split("Maya Santos</strong>").length - 1;
  assert.equal(lines([other("Hospitalisation", 1), other("Personal accident", 2)]), 1);
  assert.equal(lines([other("Hospitalisation", 1), other("Hospitalisation", 1, "Osprey Travel")]), 2);
});

if (failures.length) console.error(failures.join("\n\n"));
console.log(`share words: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
