/** TE2 round 65 #2: a hospital certificate prints its daily room benefit in two columns, "Private room" and "Shared room".
 * They are kinds of stay under the one plan, never two plans, but both were refused as plan columns ("column "Private room"
 * is not the plan "Gold"") and hidden, even on a one-person certificate. A section whose columns are all kinds of room, ward,
 * network or hospital keeps each row, with its column as a condition. Any other column beside them, or a column that names
 * a plan, is refused as before. Made-up documents in several currencies; no model, database or network.
 *   npm run benefit-table:kind-columns-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, kindColumn, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const PERSON = "Thanh Nguyen", PRODUCT = "Wattle Hospital Cover";
const family: FamilyMember[] = [{ id: "p1", display_name: PERSON }];

function table(sign: string, heads: [string, string], plan: string | null) {
  const key = coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan, riderOf: null });
  const line = `Room and board\t${sign}250 a day\t${sign}120 a day`, sumLine = `Hospital cover${plan ? ` - plan ${plan}` : ""}: annual limit ${sign}500,000`;
  const page = `${PRODUCT.toUpperCase()} - CERTIFICATE\nInsured: ${PERSON}\n${sumLine}\nSection 1.2 Ward class\nBenefit\t${heads[0]}\t${heads[1]}\n${line}`;
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000a2", name: "h.pdf", readable: true, pages: [{ page: 1, text: page }] };
  const row = (column: string, value: number) => ({ section: "Section 1.2 Ward class", column, benefit: "Room and board", pays: "up_to", value, period: "day", basis: null, asOf: null, percentOf: null,
    baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: line });
  const r = checkReading(doc, { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: [PERSON], plan, periodFrom: null, periodTo: null },
    covers: [{ person: PERSON, product: PRODUCT, cover: PRODUCT, plan, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: 500000, quote: sumLine }],
    benefits: [row(heads[0], 250), row(heads[1], 120)] });
  const links = [...new Set(r.benefits.map((b) => sectionKeyOf(r.documentId, b)))].map((section) => ({ section, cover: key, why: "the plan's benefits" }));
  return assembleTable([r], family, links);
}
const shown = (t: ReturnType<typeof assembleTable>) => t.people[0].rows.filter((x) => x.benefit === "Room and board")
  .map((x) => `${"amount" in x.figure ? x.figure.amount : x.figure.kind} | ${x.conditions.join("; ")}`).sort();

for (const [sign, heads, plan] of [["A$", ["Private room", "Shared room"], "Gold"], ["A$", ["Private room", "Shared room"], null], ["S$", ["Ward Class A", "Class B1"], "Gold"],
  ["US$", ["In-network", "Out-of-network"], null], ["RM", ["Single room", "4-bed ward"], null]] as [string, [string, string], string | null][]) {
  test(`kind columns "${heads.join(" / ")}" (${sign}, plan ${plan ?? "none"}): both rows kept, each with its column`, () => {
    const t = table(sign, heads, plan);
    assert.deepEqual(shown(t), [`120 | ${heads[1]}`, `250 | ${heads[0]}`], JSON.stringify(t.refusedLinks));
  });
}
test("a plan column beside them, or plan columns, are refused as before", () => {
  assert.deepEqual(shown(table("A$", ["Gold", "Silver"], "Gold")).filter((x) => x.startsWith("120")), [], "the other plan's column");
  assert.ok(shown(table("A$", ["Private room", "Silver"], "Gold")).length === 0, "a mix of a kind and a plan column is refused");
  assert.ok(shown(table("A$", ["Private room", "Plan B"], null)).length === 0);
});
test("a plan that is a ward class, room or network sees only its own column (Critic and TE2 on PR 1129)", () => {
  for (const [plan, heads, own] of [["Class B1", ["Class A", "Class B1"], "120"], ["Plan B1", ["Class A", "Class B1"], "120"], ["B1", ["Ward Class A", "Ward Class B1"], "120"],
    ["Shared room", ["Private room", "Shared room"], "120"], ["Private hospital", ["Private hospital", "Public hospital"], "250"]] as [string, [string, string], string][]) {
    const rows = shown(table("A$", heads, plan));
    assert.ok(rows.every((x) => x.startsWith(own)), `${plan}: ${rows.join(" | ")}`);
  }
});
test("the rule: the whole heading is a kind of room, ward, network or hospital", () => {
  for (const h of ["Private room", "shared rooms", "Semi-private ward", "Ward class A", "Class B1", "Class C ward", "Ward B2", "In-network", "Out of network", "Public hospital", "2-bed ward"]) assert.ok(kindColumn(h), h);
  for (const h of [null, "", "Gold", "Plan A", "Private room plan", "Class A plan", "Premier private room", "Adult", "Thanh", "Private", "Hospital"]) assert.ok(!kindColumn(h), String(h));
});

console.log(`benefit-table kind columns: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
