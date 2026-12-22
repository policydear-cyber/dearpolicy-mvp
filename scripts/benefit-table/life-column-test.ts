/** Second review round, 12 Dec 2026: a made-up family accident schedule printed one column per insured person, headed with
 * the person's name. Each person's cover was read from the "Accidental death" line, which prints every person's sum; that
 * line's rows were placed under each cover as its own line, so one person's S$100,000 showed under the other person's
 * S$300,000 cover and the reverse. A row in a column headed with another named life of the same document is never shown
 * under this person. Made-up documents in several currencies; no model, database or network.
 *   npm run benefit-table:life-column-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, givenNameLife, otherLifeColumn, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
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
  for (const heading of [null, "", "Amount", "Plan A", "Child", `Payee: ${CY}`, `Beneficiary ${CY}`, "Ann", `${ANN} and ${CY}`, "Someone Else", "Lee"]) assert.equal(otherLifeColumn(heading, ANN, names), null, String(heading));
  // A given name alone that is exactly one named life's is that life's column (TE2 round 65 #1; this changes the pin of
  // #674, which withheld nothing on a given name).
  assert.match(otherLifeColumn("Cy", ANN, names, ["Ann", "Cy"])!, /another person on this document/);
  assert.equal(otherLifeColumn("Cy", ANN, names), null, "no table columns given: fails closed (Critic LOW on PR 1127)");
  assert.equal(otherLifeColumn(CY, "Ann", names), null, "a given name alone withholds nothing");
});
test("a heading that may be this person's own name spelt another way withholds nothing (Critic on #674)", () => {
  assert.equal(otherLifeColumn("Ann Mei Lee", ANN, ["Ann Mei Lee", CY]), null);
  assert.equal(otherLifeColumn("ANN MEI LEE", ANN, ["Ann Mei Lee", CY]), null);
  assert.equal(otherLifeColumn("Lee Ann", ANN, ["Lee Ann", CY]), null);
  assert.equal(otherLifeColumn("Lee, Ann", ANN, ["Lee, Ann", CY]), null);
  assert.equal(otherLifeColumn("A. Lee", ANN, ["A. Lee", "Cy Tan"]), null);
  assert.equal(otherLifeColumn(ANN, "Ann Mei Lee", [ANN, CY]), null);
  // The other person's column is still left off in each of those documents.
  assert.match(otherLifeColumn(CY, ANN, ["Ann Mei Lee", CY])!, /another person/);
  assert.match(otherLifeColumn("Cy Tan", ANN, ["A. Lee", "Cy Tan"])!, /another person/);
  // Two people whose names share words, both named exactly: each other's column is another person's.
  assert.match(otherLifeColumn("Ann Lee Mei", ANN, [ANN, "Ann Lee Mei"])!, /another person/);
  assert.match(otherLifeColumn(ANN, "Ann Lee Mei", [ANN, "Ann Lee Mei"])!, /another person/);
});
test("a title, a bracket, an id or another word order around the name is still that person's heading (Test engineer on #674)", () => {
  const names = [ANN, CY];
  for (const h of ["Ms Cy Lee", "Mr. Cy Lee", "Cy Lee (Policyholder)", "Cy Lee S1234567A", "Lee Cy", "LEE, CY", "Dr Cy Lee (Insured 2)"]) assert.match(otherLifeColumn(h, ANN, names)!, /another person/, h);
  // A title before a single word is not a full name, and a given name alone names no one (Test engineer's mutants on #674).
  for (const h of ["Dr Lee", "Ms Lee", "Ann", "Mr Cy"]) assert.equal(otherLifeColumn(h, ANN, names), null, h);
  for (const h of ["Mr Ann Lee", "Ann Lee (Policyholder)", "Ann Lee S1234567A", "Lee Ann", "LEE, ANN"]) assert.equal(otherLifeColumn(h, ANN, names), null, h);
  for (const [sign, heads] of [["S$", ["Mr Ann Lee", "Ms Cy Lee"]], ["RM", ["LEE, ANN", "LEE, CY"]], ["HK$", ["Ann Lee (Policyholder)", "Cy Lee (Child)"]]] as [string, [string, string]][]) {
    const { t } = schedule(sign, heads);
    assert.ok(rows(t, "p1").every((x) => x.includes(`[${heads[0]}]`)) && rows(t, "p2").every((x) => x.includes(`[${heads[1]}]`)), `${heads[0]}: ${rows(t, "p1").join(" | ")} / ${rows(t, "p2").join(" | ")}`);
    assert.ok(rows(t, "p1").length > 0 && rows(t, "p2").length > 0);
  }
});
test("columns headed with given names alone (TE2 round 65 #1): each person gets only their own column, none refused as a plan", () => {
  for (const sign of ["A$", "$", "S$"]) {
    const { t } = schedule(sign, ["Ann", "Cy"]);
    assert.deepEqual(rows(t, "p1"), ["Accidental death [Ann] 300000", "Medical expenses due to accident [Ann] 3000"], rows(t, "p1").join(" | "));
    assert.deepEqual(rows(t, "p2"), ["Accidental death [Cy] 100000", "Medical expenses due to accident [Cy] 1500"], rows(t, "p2").join(" | "));
    assert.ok(!(t.refusedLinks ?? []).some((x) => /names a plan/.test(x.why)), JSON.stringify(t.refusedLinks));
    const left = (t.notForPerson ?? []).filter((x) => /another person on this document/.test(x.why));
    assert.ok(left.some((x) => x.personId === "p1" && x.column === "Cy") && left.some((x) => x.personId === "p2" && x.column === "Ann"));
  }
});
test("a given-name heading is a life's only when it fits exactly one named life", () => {
  assert.equal(givenNameLife("Cy", [ANN, CY], ["Ann", "Cy"]), "cy lee");
  assert.equal(givenNameLife("Mei Ling", ["Tan Mei Ling", "Tan Wei Jie"], ["Mei Ling", "Wei Jie"]), "tan mei ling", "a name printed family name first");
  assert.match(otherLifeColumn("Wei Jie", "Tan Mei Ling", ["Tan Mei Ling", "Tan Wei Jie"], ["Mei Ling", "Wei Jie"])!, /another person/);
  assert.equal(otherLifeColumn("Mei Ling", "Tan Mei Ling", ["Tan Mei Ling", "Tan Wei Jie"], ["Mei Ling", "Wei Jie"]), null, "their own column");
  for (const [h, names] of [["Lee", [ANN, CY]], ["Tan", ["Tan Mei Ling", "Tan Wei Jie"]], ["Ann", [ANN, "Ann Tan"]], ["Gold", [ANN, CY]], ["Cy Lee", [ANN, CY]],
    ["Plan Cy", [ANN, CY]], ["Cy 2", [ANN, CY]], ["Child", ["Child Lee", ANN]], ["Adult", [ANN, CY]], ["Cy", ["Cy"]]] as [string, string[]][])
    assert.equal(givenNameLife(h, names), null, `${h} / ${names.join(", ")}`);
});
test("given names with a title or a bracketed note are the same lives (TE2 on PR 1127)", () => {
  const cols = ["Mr Ann", "Cy (Child)"];
  assert.equal(givenNameLife("Mr Ann", [ANN, CY], cols), "ann lee");
  assert.equal(givenNameLife("Cy (Child)", [ANN, CY], cols), "cy lee");
  assert.equal(givenNameLife("Ann (Policyholder)", [ANN, CY], ["Ann (Policyholder)", "Cy"]), "ann lee");
  assert.equal(givenNameLife("Dr Lee", [ANN, CY], ["Dr Lee", "Cy"]), null, "a shared family name after a title is nobody's");
  assert.equal(givenNameLife("Gold (Plan A)", ["Gold Tan", "Silver Lim"], ["Gold (Plan A)", "Silver (Plan B)"]), null, "a bracket naming a plan is kept (Critic LOW)");
  for (const [sign, heads] of [["A$", ["Mr Ann", "Miss Cy"]], ["S$", ["Ann (Policyholder)", "Cy (Child)"]]] as [string, [string, string]][]) {
    const { t } = schedule(sign, heads);
    assert.deepEqual(rows(t, "p1"), [`Accidental death [${heads[0]}] 300000`, `Medical expenses due to accident [${heads[0]}] 3000`], rows(t, "p1").join(" | "));
    assert.deepEqual(rows(t, "p2"), [`Accidental death [${heads[1]}] 100000`, `Medical expenses due to accident [${heads[1]}] 1500`], rows(t, "p2").join(" | "));
  }
});
test("a plan or tier column is never a life's because a person shares its word (Critic on PR 1127)", () => {
  const names = ["Gold Tan", "Mei Lim"];
  assert.equal(givenNameLife("Gold", names, ["Gold", "Silver"]), null);
  assert.equal(otherLifeColumn("Gold", "Mei Lim", names, ["Gold", "Silver"]), null, "Mei keeps the Gold plan's rows");
  assert.equal(givenNameLife("Gold", names, ["Gold", "Mei"]), "gold tan", "every column a life's: the heading is Gold Tan's");
  assert.equal(givenNameLife("Ruby", ["Ruby Tan", "Ruby Lim"], ["Ruby", "Mei"]), null, "a given name two lives share");
  assert.equal(givenNameLife("Ann", [ANN, CY], ["Ann", "Ann"]), null, "one heading only: not told apart from a plan's (Critic LOW)");
  assert.equal(givenNameLife("Gold", names, ["Gold"]), null);
  assert.equal(otherLifeColumn("Gold", "Mei Lim", names, ["Gold"]), null);
  assert.equal(givenNameLife("Ann", [ANN, CY], ["Ann", "Cy", "Total"]), null, "a column that is no life beside them");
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
