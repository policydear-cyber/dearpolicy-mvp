/** Second review round, 12 Dec 2026: a made-up family accident schedule printed one column per insured person, headed with
 * the person's name. Each person's cover was read from the "Accidental death" line, which prints every person's sum; that
 * line's rows were placed under each cover as its own line, so one person's S$100,000 showed under the other person's
 * S$300,000 cover and the reverse. A row in a column headed with another named life of the same document is never shown
 * under this person. Made-up documents in several currencies; no model, database or network.
 *   npm run benefit-table:life-column-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, otherLifeColumn, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type CheckedReading, type SourceDoc } from "@/lib/benefit-table/check";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const ANN = "Ann Lee", CY = "Cy Lee", PRODUCT = "Family Accident Guard";
const family: FamilyMember[] = [{ id: "p1", display_name: ANN }, { id: "p2", display_name: CY }];
const KEY = coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null });

/** A schedule with one column per person. `heads`: the two column headings. The covers are read from the death line. */
function schedule(sign: string, heads: [string, string], people = `Policyholder: ${ANN}`): { r: CheckedReading; t: ReturnType<typeof assembleTable> } {
  const death = `Accidental death\t${sign}300,000\t${sign}100,000`, medical = `Medical expenses due to accident\tUp to ${sign}3,000 per accident\tUp to ${sign}1,500 per accident`;
  const page = `${PRODUCT.toUpperCase()} - SCHEDULE\n${people}\nBenefit\t${heads[0]}\t${heads[1]}\n${death}\n${medical}`;
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000f1", name: "f.pdf", readable: true, pages: [{ page: 1, text: page }] };
  const cover = (person: string, sum: number) => ({ person, product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null, asOf: null, startDate: null,
    endDate: null, page: 1, sumInsured: sum, quote: death });
  const row = (benefit: string, column: string, pays: string, value: number, quote: string) => ({ section: null, column, benefit, pays, value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null,
    baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  const r = checkReading(doc, { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: [ANN, CY], plan: null, periodFrom: null, periodTo: null }, covers: [cover(ANN, 300000), cover(CY, 100000)],
    benefits: [row("Accidental death", heads[0], "amount", 300000, death), row("Accidental death", heads[1], "amount", 100000, death),
      row("Medical expenses due to accident", heads[0], "up_to", 3000, medical), row("Medical expenses due to accident", heads[1], "up_to", 1500, medical)] });
  const links = [...new Set(r.benefits.map((b) => sectionKeyOf(r.documentId, b)))].map((section) => ({ section, cover: KEY, why: "the plan's benefits" }));
  return { r, t: assembleTable([r], family, links) };
}
const rows = (t: ReturnType<typeof assembleTable>, id: string) => t.people.find((p) => p.id === id)!.rows.map((x) => `${x.benefit} [${x.column}] ${"amount" in x.figure ? x.figure.amount : x.figure.kind}`).sort();

for (const [sign, heads] of [["S$", [ANN, CY]], ["RM", [`Insured: ${ANN}`, `Insured: ${CY}`]], ["£", [`Life Assured ${ANN}`, `Life Assured ${CY}`]]] as [string, [string, string]][]) {
  test(`one column per person (${sign}, "${heads[0]}"): no person is shown the other person's column`, () => {
    const { r, t } = schedule(sign, heads);
    assert.equal(r.covers.length, 2); assert.equal(r.benefits.length, 4);
    assert.ok(rows(t, "p1").length > 0 && rows(t, "p2").length > 0, "each person keeps their own rows");
    assert.ok(rows(t, "p1").every((x) => x.includes(`[${heads[0]}]`)), rows(t, "p1").join(" | "));
    assert.ok(rows(t, "p2").every((x) => x.includes(`[${heads[1]}]`)), rows(t, "p2").join(" | "));
    assert.ok(rows(t, "p1").includes(`Accidental death [${heads[0]}] 300000`) && rows(t, "p2").includes(`Accidental death [${heads[1]}] 100000`));
    assert.ok(!rows(t, "p1").some((x) => / 100000$| 1500$/.test(x)) && !rows(t, "p2").some((x) => / 300000$| 3000$/.test(x)));
  });
}
test("the rule: only a heading that is another named life's, and only for a person with a full name", () => {
  const names = [ANN, CY];
  assert.match(otherLifeColumn(CY, ANN, names)!, /another person on this document/);
  assert.match(otherLifeColumn(`Life Assured: ${CY}`, ANN, names)!, /another person/);
  assert.equal(otherLifeColumn(ANN, ANN, names), null, "their own column");
  assert.equal(otherLifeColumn("ann lee", "ANN LEE", names), null, "their own column, any case");
  for (const heading of [null, "", "Amount", "Plan A", "Child", `Payee: ${CY}`, `Beneficiary ${CY}`, "Cy", `${ANN} and ${CY}`, "Someone Else"]) assert.equal(otherLifeColumn(heading, ANN, names), null, String(heading));
  assert.equal(otherLifeColumn(CY, "Ann", names), null, "a given name alone withholds nothing");
});
test("columns that name no life are untouched: the table is the same with plan or plain headings as before", () => {
  const { t } = schedule("S$", ["Adult", "Child"]);
  assert.ok(!(t.notForPerson ?? []).some((x) => /another person on this document/.test(x.why)));
});
test("the rows left off are kept with their reason", () => {
  const { t } = schedule("S$", [ANN, CY]);
  const left = (t.notForPerson ?? []).filter((x) => /another person on this document/.test(x.why));
  assert.ok(left.some((x) => x.personId === "p1" && x.column === CY) && left.some((x) => x.personId === "p2" && x.column === ANN));
  assert.ok(left.every((x) => (x.personId === "p1") === (x.column === CY)));
});

console.log(`benefit-table life column: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
