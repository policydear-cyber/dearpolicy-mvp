/** A figure printed in thousands ("Figures in S$'000") is never kept as the plain amount; every other figure stays. Scripted
 * readings of made-up pages, no model call. npm run benefit-table:in-thousands-test */
import assert from "node:assert/strict";
import { noSumText } from "@/lib/benefit-table/headline";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); } }

const TOP = ["Cedar Mutual", "Cedar Plan", "Insured: Ana Reyes", "Currency: SGD"];
/** What is kept for the row and for the cover's sum: [row's value, whether the row is still there, sum insured]. */
function read(lines: string[], quote: string, value: number, o: { sum?: number; sumQuote?: string; other?: string[]; pays?: string; premium?: number; cap?: number; capQuote?: string } = {}) {
  const pages = [{ page: 1, text: [...TOP, ...lines].join("\n") }, ...(o.other ? [{ page: 2, text: o.other.join("\n") }] : [])];
  const r = checkReading({ id: "a", name: "p.pdf", readable: true, pages } as unknown as SourceDoc, {
    document: { kind: "personal_proof", product: "Cedar Plan", insurer: "Cedar Mutual", namedPeople: ["Ana Reyes"], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: "Ana Reyes", product: "Cedar Plan", cover: "Cedar Plan", plan: null, riderOf: null, policyNumber: null, premium: o.premium ?? null, premiumFrequency: o.premium ? "annual" : null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: o.sum ?? null, quote: o.sumQuote ?? "Insured: Ana Reyes" }],
    benefits: [{ section: null, column: null, benefit: quote.split(/[\t:]/)[0], pays: o.pays ?? "up_to", value, period: null, basis: null, asOf: null, percentOf: o.pays === "percent" ? "other" : null, baseAmount: null, baseQuote: null, cap: o.cap ?? null, capQuote: o.capQuote ?? null, fromDay: null, maxDays: null, conditions: [], page: 1, quote }] } as never);
  const b = r.benefits[0];
  return { cap: b?.cap ?? null, capUnread: b?.capUnread ?? null, value: b?.value ?? null, kept: r.benefits.length === 1, sum: r.covers[0]?.sumInsured ?? null, sumSaid: r.covers[0]?.inThousands ?? false, said: b?.inThousands ?? false, cover: r.covers.length === 1, premium: r.covers[0]?.premium ?? null };
}
const TABLE = ["Benefit\tLimit", "Medical\t800", "Surgery\t5,000"];

for (const note of ["Figures in S$'000", "(in thousands)", "All amounts are shown in S$’000 unless stated otherwise", "Expressed in thousands of Singapore dollars", "Unit: S$'000", "All figures in S$1,000", "Schedule of Benefits (S$'000)", "Amounts in RM million", "S$ million",
  "Maximum limits in S$'000", "Benefit amounts payable in S$'000", "Plan limits are in S$'000", "Please note that all amounts are in thousands of dollars.", "Benefits and limits, in S$'000", "Values in SGD 000", "Limits (thousand S$)", "Sums insured in thousands of ringgit", "NT$ thousand", "Limits shown x 1,000", "Multiply all figures by 1,000", "000's",
  "All amounts of cover are shown in thousands of Singapore dollars.", "Please note that all sums on this schedule are shown in thousands of dollars.", "Benefits payable are in thousands of dollars.", "Your cover amounts are in S$'000.", "Unless stated, amounts are in thousands.", "Amounts in S$ thousands", "Policy schedule (amounts in S$'000)", "Amount of insurance in thousands of US dollars", "All monetary values are expressed in thousands of Ringgit.", "Sum assured is in thousands.", "Please read all money amounts as thousands of dollars.", "Every amount below is in thousand Singapore dollars.", "Limits are stated in millions of rupiah.", "The limits we pay are in thousands of dollars.", "Schedule of benefits for 2026 (S$'000)"])
  for (const value of [5000, note.includes("illion") ? 5_000_000_000 : 5_000_000])
    test(`${note}, read as ${value}`, () => { const r = read([note, ...TABLE], "Surgery\t5,000", value); assert.equal(r.value, null); assert.ok(r.kept, "the row stays"); });
for (const head of ["Benefit\tLimit (S$'000)", "Benefit\tLimit S$'000", "Benefit\tLimit (in thousands)", "Benefit\tLimit (S$ million)", "Benefit\tLimit (k)"])
  test(`column ${head}`, () => { const r = read([head, ...TABLE.slice(1)], "Surgery\t5,000", 5000); assert.equal(r.value, null); assert.ok(r.kept); });
test("the note under the table", () => assert.equal(read([...TABLE, "Figures in S$'000"], "Surgery\t5,000", 5000).value, null));
test("the note on a page of its own", () => assert.equal(read(TABLE, "Surgery\t5,000", 5000, { other: ["Notes", "All figures in S$'000"] }).value, null));
test("a notes page with a footer", () => assert.equal(read(TABLE, "Surgery\t5,000", 5000, { other: ["All figures in S$'000", "Cedar Plan 2026"] }).value, null));
for (const note of ["Total claims paid (S$ million)", "Fund size (S$ million)", "Premiums collected in S$ million"])
  test(`kept: a figure written in full, with another page's "${note}"`, () => assert.equal(read(["Annual limit: S$500,000"], "Annual limit: S$500,000", 500000, { other: ["About us", note] }).value, 500000));
test("the line's own label", () => assert.equal(read(["Surgery limit (S$'000): 500"], "Surgery limit (S$'000): 500", 500).value, null));
test("a sum insured", () => { const r = read(["Figures in S$'000", "Sum insured: 500", "Surgery: S$20"], "Surgery: S$20", 20, { sum: 500, sumQuote: "Sum insured: 500" }); assert.equal(r.sum, null); assert.ok(r.cover, "the cover stays"); assert.ok(r.sumSaid && r.said, "both say why"); });
test("the card says it is printed in thousands, never that no sum is printed", () => { assert.equal(noSumText({ cover: "Death", inThousands: true }), "Printed in thousands or millions: see the page"); assert.equal(noSumText({ cover: "Death" }), "Sum insured not printed"); });
test("a premium", () => assert.equal(read(["Figures in S$'000", "Annual premium: 12", "Surgery: S$20"], "Surgery: S$20", 20, { premium: 12, sumQuote: "Annual premium: 12" }).premium, null));

for (const [lines, quote, capQuote] of [[["Figures in S$'000", "Surgery: 80% of the bill, up to S$5,000"], "Surgery: 80% of the bill, up to S$5,000", "up to S$5,000"],
  [["Benefit\tLimit (S$'000)", "Surgery\t80% of expenses, max 5,000"], "Surgery\t80% of expenses, max 5,000", "max 5,000"]] as const)
  test(`a share's cap: ${quote}`, () => { const r = read([...lines], quote, 80, { pays: "percent", cap: 5000, capQuote }); assert.equal(r.cap, null); assert.equal(r.value, 80); assert.equal(r.capUnread, true, "says there is a cap"); });
test("a share's cap with no scale stays", () => assert.equal(read(["Surgery: 80% of the bill, up to S$5,000"], "Surgery: 80% of the bill, up to S$5,000", 80, { pays: "percent", cap: 5000, capQuote: "up to S$5,000" }).cap, 5000));
for (const line of ["Ana Reyes (M)", "Male (M)", "Plan (M)", "Option (K)", "Hospital (M)", "Height (m)", "Helping people (in thousands of cases)", "Paid-up capital in S$'000", "Trusted by millions", "We insure thousands of families.", "In thousands of cases we pay within a day.", "We paid benefits in millions.", "We pay benefits in thousands of cases.", "The amounts we pay families are in millions of dollars.", "Benefits as thousands of customers know them.", "Enjoy the same benefits as millions.", "The same benefits as thousands.", "Get benefits shown to be the same as thousands.", "We paid S$ million in claims last year."])
  test(`kept under "${line}"`, () => assert.equal(read([line, ...TABLE], "Surgery\t5,000", 5000).value, 5000));
for (const [name, other] of [["colon rows", ["Our results", "Figures in S$'000", "Premiums: 900", "Claims: 300"]], ["plain rows", ["Our results", "Figures in S$'000", "Premiums earned 900"]]] as const)
  test(`kept: another page's note over its own ${name}`, () => assert.equal(read(TABLE, "Surgery\t5,000", 5000, { other: [...other] }).value, 5000));
test("kept: a later table's note over colon rows", () => assert.equal(read([...TABLE, "Our results", "Figures in S$'000", "Premiums: 900"], "Surgery\t5,000", 5000).value, 5000));
test("kept: signed figures under a new heading", () => assert.equal(read(["Company assets", "Figures in S$'000", "Assets\t900", "Your cover", "Surgery: S$5,000"], "Surgery: S$5,000", 5000).value, 5000));
test("a section of the same table is still in thousands", () => assert.equal(read(["Figures in S$'000", "Hospital", "Medical\t800", "Operations", "Surgery\t5,000"], "Surgery\t5,000", 5000).value, null));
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
