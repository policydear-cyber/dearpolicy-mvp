/** A figure printed in thousands ("Figures in S$'000") is never kept as the plain amount; every other figure stays. Scripted
 * readings of made-up pages, no model call. npm run benefit-table:in-thousands-test */
import assert from "node:assert/strict";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); } }

const TOP = ["Cedar Mutual", "Cedar Plan", "Insured: Ana Reyes", "Currency: SGD"];
/** What is kept for the row and for the cover's sum: [row's value, whether the row is still there, sum insured]. */
function read(lines: string[], quote: string, value: number, o: { sum?: number; sumQuote?: string; other?: string[]; pays?: string; premium?: number } = {}) {
  const pages = [{ page: 1, text: [...TOP, ...lines].join("\n") }, ...(o.other ? [{ page: 2, text: o.other.join("\n") }] : [])];
  const r = checkReading({ id: "a", name: "p.pdf", readable: true, pages } as unknown as SourceDoc, {
    document: { kind: "personal_proof", product: "Cedar Plan", insurer: "Cedar Mutual", namedPeople: ["Ana Reyes"], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: "Ana Reyes", product: "Cedar Plan", cover: "Cedar Plan", plan: null, riderOf: null, policyNumber: null, premium: o.premium ?? null, premiumFrequency: o.premium ? "annual" : null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: o.sum ?? null, quote: o.sumQuote ?? "Insured: Ana Reyes" }],
    benefits: [{ section: null, column: null, benefit: quote.split(/[\t:]/)[0], pays: o.pays ?? "up_to", value, period: null, basis: null, asOf: null, percentOf: o.pays === "percent" ? "other" : null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote }] } as never);
  return { value: r.benefits[0]?.value ?? null, kept: r.benefits.length === 1, sum: r.covers[0]?.sumInsured ?? null, cover: r.covers.length === 1, premium: r.covers[0]?.premium ?? null };
}
const TABLE = ["Benefit\tLimit", "Medical\t800", "Surgery\t5,000"];

for (const note of ["Figures in S$'000", "(in thousands)", "All amounts are shown in S$’000 unless stated otherwise", "Expressed in thousands of Singapore dollars", "Unit: S$'000", "All figures in S$1,000", "Schedule of Benefits (S$'000)", "Amounts in RM million", "S$ million"])
  for (const value of [5000, note.includes("illion") ? 5_000_000_000 : 5_000_000])
    test(`${note}, read as ${value}`, () => { const r = read([note, ...TABLE], "Surgery\t5,000", value); assert.equal(r.value, null); assert.ok(r.kept, "the row stays"); });
for (const head of ["Benefit\tLimit (S$'000)", "Benefit\tLimit S$'000", "Benefit\tLimit (in thousands)", "Benefit\tLimit (S$ million)", "Benefit\tLimit (k)"])
  test(`column ${head}`, () => { const r = read([head, ...TABLE.slice(1)], "Surgery\t5,000", 5000); assert.equal(r.value, null); assert.ok(r.kept); });
test("the note under the table", () => assert.equal(read([...TABLE, "Figures in S$'000"], "Surgery\t5,000", 5000).value, null));
test("the note on a page of its own", () => assert.equal(read(TABLE, "Surgery\t5,000", 5000, { other: ["Notes", "All figures in S$'000"] }).value, null));
test("the line's own label", () => assert.equal(read(["Surgery limit (S$'000): 500"], "Surgery limit (S$'000): 500", 500).value, null));
test("a sum insured", () => { const r = read(["Figures in S$'000", "Sum insured: 500", "Surgery: S$20"], "Surgery: S$20", 20, { sum: 500, sumQuote: "Sum insured: 500" }); assert.equal(r.sum, null); assert.ok(r.cover, "the cover stays"); });
test("a premium", () => assert.equal(read(["Figures in S$'000", "Annual premium: 12", "Surgery: S$20"], "Surgery: S$20", 20, { premium: 12, sumQuote: "Annual premium: 12" }).premium, null));

for (const [name, lines, quote, value] of [
  ["no scale printed", TABLE, "Surgery\t5,000", 5000],
  ["another column's scale", ["Benefit\tLimit (S$)\tGroup total (S$'000)", "Surgery\t5,000\t900"], "Surgery\t5,000\t900", 5000],
  ["a later table with its own currency", ["Figures in S$'000", "Year\tClaims paid", "2024\t800", "Benefit\tLimit (S$)", "Surgery\t5,000"], "Surgery\t5,000", 5000],
  ["a later table's note", [...TABLE, "Figures in S$'000", "Year\tClaims paid", "2024\t800"], "Surgery\t5,000", 5000],
  ["a sentence about millions", ["We look after thousands of families.", "Cover of up to S$1 million is available.", ...TABLE], "Surgery\t5,000", 5000],
  ["a figure with its own scale", ["Figures in S$'000", "Surgery\tS$5 million"], "Surgery\tS$5 million", 5_000_000],
  ["a price for each unit", ["Units: 1,000", "Unit price: S$1,000", ...TABLE], "Surgery\t5,000", 5000],
  ["a limit of S$1,000", ["Limits of S$1,000", ...TABLE], "Surgery\t5,000", 5000],
  ["a figure ending in 000", ["Surgery: S$5,000"], "Surgery: S$5,000", 5000],
  ["a figure with a spaced group", ["Room: S$500", "Surgery: S$5,000"], "Room: S$500", 500],
] as const) test(`kept: ${name}`, () => assert.equal(read([...lines], quote, value).value, value));

if (failures.length) console.error(failures.join("\n\n"));
console.log(`in thousands: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
