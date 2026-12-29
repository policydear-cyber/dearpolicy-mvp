/** A joint schedule's benefit that no person could be told for stays on nobody's card, and each card now says so by name, with
 * the page and no amount (TE2 rounds 175, 177 and 178). Made-up documents; no model, database or network.
 *   npm run benefit-table:also-printed-test */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";
import { alsoPrinted, type NotTold } from "@/lib/benefit-table/also-printed";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); } }

/** One cover with the same sum for each person, then rows that name no one. */
function joint(people: string[], product: string, cover: string, sum: [string, number], rows: [string, string, number, string][]) {
  const first = `${sum[0]}: S$${sum[1].toLocaleString("en-SG")}`;
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000b1", name: "j.pdf", readable: true, pages: [{ page: 1, text: [product, "Policy number: JP-778812", `Insured persons: ${people.join(", ")}`, first, ...rows.map((r) => r[0])].join("\n") }] };
  const family: FamilyMember[] = people.map((n, i) => ({ id: `p${i + 1}`, display_name: n }));
  const benefit = (quote: string, name: string, value: number, pays: string) => ({ section: null, column: null, benefit: name, pays, value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  const r = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: people, plan: null, periodFrom: null, periodTo: null },
    covers: people.map((person) => ({ person, product, cover, plan: null, riderOf: null, policyNumber: "JP-778812", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: sum[1], quote: first })),
    benefits: [benefit(first, sum[0], sum[1], "up_to"), ...rows.map(([quote, name, value, pays]) => benefit(quote, name, value, pays))] } as never);
  const t = assembleTable([r], family, [{ section: sectionKeyOf(r.documentId, r.benefits[0]), cover: coverKeyOf({ product, cover, plan: null, riderOf: null }), why: "the one cover" }]);
  const page = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, documents: [], ...t } as unknown as BenefitTableData })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  return { t, page };
}
const JOINT: [string, string[], string, string, [string, number], [string, string, number, string][], string][] = [
  ["hospital cash of a family plan", ["Ana Reyes", "Chidi Okonkwo", "Leo Okonkwo"], "Willow Family Plan", "Hospitalisation", ["Overall limit", 150000], [["Hospital cash: S$100 a day", "Hospital cash", 100, "per_day"]], "This document also prints Hospital cash. We couldn’t tell who it is for, so it isn’t shown here. See page 1 of the document."],
  ["a home policy in two names", ["Ana Reyes", "Chidi Okonkwo"], "Willow Home", "Home contents", ["Contents", 50000], [["Renovations: S$90,000", "Renovations", 90000, "up_to"], ["Valuables: S$1,500", "Valuables", 1500, "up_to"]], "This document also prints Valuables. We couldn’t tell who it is for, so it isn’t shown here. See page 1 of the document."],
  // The rows say spouse, each and shared in words not read as a person's: the line must not say the document is silent.
  ["rows that say whose in their own words", ["Ana Reyes", "Chidi Okonkwo"], "Willow Duo", "Death", ["Death benefit", 50000], [["Spouse accidental death: S$20,000", "Spouse accidental death", 20000, "up_to"], ["Hospital cash: S$100 for each insured person", "Hospital cash", 100, "per_day"], ["Renovations: S$90,000 shared by both", "Renovations", 90000, "up_to"]], "This document also prints Spouse accidental death, Hospital cash and Renovations. We couldn’t tell who they are for, so they aren’t shown here. See page 1 of the document."],
];
for (const [name, people, product, cover, sum, rows, says] of JOINT)
  test(name, () => {
    const { t, page } = joint(people, product, cover, sum, rows);
    for (const p of t.people) {
      assert.equal(p.covers[0].alsoPrinted, says, p.name);
      // Named in the line: no one's row. Not named: the home's own (thing-insured.ts), and so on everyone's card.
      for (const r of rows) assert.equal(p.rows.some((x) => x.benefit === r[1]), !says.includes(r[1]), r[1]);
    }
    assert.equal(page.split(says).length - 1, people.length, page);
  });
test("one person's schedule says nothing", () => assert.doesNotMatch(joint(["Ana Reyes"], "Willow Plan", "Hospitalisation", ["Overall limit", 150000], [["Hospital cash: S$100 a day", "Hospital cash", 100, "per_day"]]).page, /also prints/));

const at = (documentId = "d", page = 1) => ({ documentId, page }), COVER = { coverKey: "k", source: at() };
const row = (benefit: string, over: Partial<NotTold> = {}): NotTold => ({ benefit, section: null, column: null, coverKey: "k", source: at(), ...over });
const PURE: [string, NotTold[], { benefit: string; source: { documentId: string; page: number } }[], RegExp | null][] = [
  ["many are counted", ["A cover", "B cover", "C cover", "D cover", "E cover"].map((b) => row(b)), [], /prints A cover, B cover, C cover and 2 more\. We/],
  ["four are all named", ["A cover", "B cover", "C cover", "D cover"].map((b) => row(b)), [], /prints A cover, B cover, C cover and D cover\. We/],
  ["said once for two columns, on two pages", [row("Dental", { column: "Plan A" }), row("Dental:", { column: "Plan B", source: at("d", 3) })], [], /prints Dental\. We couldn’t tell who it is for, so it isn’t shown here\. See pages 1 and 3 of/],
  ["three pages are each named", [1, 4, 9].map((n) => row(`Cover ${"ABC"[[1, 4, 9].indexOf(n)]}`, { source: at("d", n) })), [], /See pages 1, 4 and 9 of/],
  ["an excess", [row("Own damage excess")], [], null],
  ["a surrender value", [row("Surrender value")], [], null],
  ["another document's row", [row("Dental", { source: at("e") })], [], null],
  ["another cover's row", [row("Dental", { coverKey: "z" })], [], null],
  ["a role column's row has no cover", [row("Dental", { coverKey: undefined })], [], null],
  ["already on the card", [row("Dental")], [{ benefit: "dental", source: at() }], null],
  ["names a person", [row("Accidental death, Ana Reyes")], [], null],
  ["under a person's heading", [row("Death", { section: "Ana Reyes" })], [], null],
  ["a premium", [row("Annual premium")], [], null],
  ["an amount in its name", [row("Death S$50,000")], [], null],
];
for (const [name, rows, shown, want] of PURE)
  test(name, () => {
    const got = alsoPrinted(rows, COVER, shown, ["Ana Reyes", "Chidi Okonkwo"]);
    if (want) assert.match(got ?? "", want); else assert.equal(got, null);
  });

test("the line never says what the document leaves out", () => assert.doesNotMatch(alsoPrinted([row("Dental")], COVER, [], []) ?? "x doesn’t say", /doesn’t say|not say/));

if (failures.length) console.error(failures.join("\n\n"));
console.log(`also printed: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
