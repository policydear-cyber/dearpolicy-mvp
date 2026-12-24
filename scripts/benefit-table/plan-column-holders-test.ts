/** Chat loop finding, 24 Dec 2026: a made-up family accident schedule prints each insured person on a line of their own
 * with their plan ("Ana Reyes | 12 April 1988 | Plan B"), and one benefit table with a column per plan. The one person on
 * the child's plan was shown that column; the two people on "Plan B" were shown nothing, because the rows did not say
 * which of the two they were for. A row in the column headed with the very plan a person's own line prints is that
 * person's, for everyone the document prints with that plan, unless anything on the document may change a figure for
 * some of the lives. Made-up documents in several currencies; no model, database or network.
 *   npm run benefit-table:plan-column-holders-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const PRODUCT = "Harbour Family Accident";
type Opts = {
  sign?: string; plans?: [string, string, string]; people?: [string, string][]; forWhom?: string | null;
  /** Lines added below the table. */ notes?: string[]; /** Replaces the insured persons block. */ insured?: (people: [string, string][]) => { text: string; quoteOf: (name: string, plan: string) => string };
  /** Benefit names of the three rows. */ names?: [string, string, string]; /** A condition on the first row. */ condition?: string; /** A condition on the third row. */ condition2?: string; policyNumbers?: (string | null)[];
};
function schedule(o: Opts = {}) {
  const sign = o.sign ?? "S$", plans = o.plans ?? ["Plan A", "Plan B", "Child Plan"];
  const people = o.people ?? [["Ana Reyes", plans[1]], ["Chidi Okonkwo", plans[1]], ["Leo Okonkwo", plans[2]]];
  const names = o.names ?? ["Accidental death", "Medical expenses for each accident", "Accidental dental treatment"];
  const figures = [[100000, 250000, 50000], [2000, 5000, 2500], [500, 800, 300]];
  const line = (i: number) => `${names[i]}\t${figures[i].map((v) => v.toLocaleString("en-US")).join("\t")}`;
  const insured = o.insured ? o.insured(people) : { text: `Insured person\tPlan\n${people.map(([n, p]) => `${n}\t${p}`).join("\n")}`, quoteOf: (n: string, p: string) => `${n}\t${p}` };
  const page1 = `${PRODUCT.toUpperCase()} - POLICY SCHEDULE\nPolicy number: HF-778812\n${insured.text}`;
  const page2 = `SCHEDULE OF BENEFITS (amounts in ${sign})\nBenefit\t${plans.join("\t")}\n${[0, 1, 2].map(line).join("\n")}${o.notes?.length ? "\n" + o.notes.join("\n") : ""}`;
  const doc: SourceDoc = { id: "dddddddd-0000-4000-8000-0000000000a1", name: "f.pdf", readable: true, pages: [{ page: 1, text: page1 }, { page: 2, text: page2 }] };
  const family: FamilyMember[] = people.map(([n], i) => ({ id: `p${i + 1}`, display_name: n }));
  const cover = ([person, plan]: [string, string], i: number) => ({ person, product: PRODUCT, cover: PRODUCT, plan, riderOf: null, policyNumber: o.policyNumbers ? o.policyNumbers[i] : "HF-778812", premium: null, premiumFrequency: null,
    asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote: insured.quoteOf(person, plan) });
  const row = (i: number, c: number) => ({ section: "SCHEDULE OF BENEFITS", column: plans[c], benefit: names[i], pays: "amount", value: figures[i][c], period: null, basis: null, asOf: null, percentOf: null, baseAmount: null,
    baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: i === 0 && o.condition ? [o.condition] : i === 2 && o.condition2 ? [o.condition2] : [], page: 2, quote: line(i), ...(o.forWhom === null ? {} : { forWhom: o.forWhom ?? "each_named_insured" }) });
  const r = checkReading(doc, { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: people.map(([n]) => n), plan: null, periodFrom: null, periodTo: null }, covers: people.map(cover),
    benefits: [0, 1, 2].flatMap((i) => [0, 1, 2].map((c) => row(i, c))) });
  const held = new Set(people.map(([, p]) => p));
  const links = [...new Map(r.benefits.filter((b) => held.has(b.column ?? "")).map((b) => [sectionKeyOf(r.documentId, b), b.column] as const))].map(([section, plan]) =>
    ({ section, cover: coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: plan!, riderOf: null }), why: "the plan's column" }));
  const t = assembleTable([r], family, links);
  const rows = (id: string) => t.people.find((p) => p.id === id)?.rows.map((x) => `${x.benefit} [${x.column}] ${"amount" in x.figure ? x.figure.amount : x.figure.kind}`).sort() ?? [];
  return { r, t, rows };
}

for (const [sign, plans] of [["S$", ["Plan A", "Plan B", "Child Plan"]], ["RM", ["Silver", "Gold", "Junior"]], ["£", ["Option 1", "Option 2", "Option 3"]], ["US$", ["Essential", "Essential Plus", "Premier"]]] as [string, [string, string, string]][]) {
  test(`two people on one plan each see that plan's column, and only it (${sign}, "${plans[1]}")`, () => {
    const { r, rows, t } = schedule({ sign, plans });
    assert.equal(r.covers.length, 3); assert.equal(r.benefits.length, 9);
    const mine = [`Accidental death [${plans[1]}] 250000`, `Accidental dental treatment [${plans[1]}] 800`, `Medical expenses for each accident [${plans[1]}] 5000`];
    assert.deepEqual(rows("p1"), mine); assert.deepEqual(rows("p2"), mine);
    assert.deepEqual(rows("p3"), [`Accidental death [${plans[2]}] 50000`, `Accidental dental treatment [${plans[2]}] 300`, `Medical expenses for each accident [${plans[2]}] 2500`]);
    // The plan no one holds is shown for no one, and is still named as not placed.
    assert.ok(t.unlinkedSections.some((u) => u.section.column === plans[0]));
    assert.ok(!t.unlinkedSections.some((u) => u.section.column === plans[1]), JSON.stringify(t.unlinkedSections.map((u) => [u.section.column, u.why])));
  });
}
test("three people on one plan, and a reader that left forWhom out: the same", () => {
  const { rows } = schedule({ people: [["Ana Reyes", "Plan B"], ["Chidi Okonkwo", "Plan B"], ["Rosa Reyes", "Plan B"]], forWhom: null });
  for (const id of ["p1", "p2", "p3"]) assert.deepEqual(rows(id), ["Accidental death [Plan B] 250000", "Accidental dental treatment [Plan B] 800", "Medical expenses for each accident [Plan B] 5000"], id);
});

/** Anything that may change a figure for some of the lives keeps the two people's column shown for no one. The one person
 * on the third plan is not this rule's subject. */
const nobody = (name: string, o: Opts) => test(`shown for no one: ${name}`, () => {
  const { rows, t } = schedule(o);
  assert.deepEqual([rows("p1"), rows("p2")], [[], []], JSON.stringify([rows("p1"), rows("p2")]));
  assert.ok((t.notToldRows ?? []).some((x) => x.column === (o.people?.[0][1] ?? (o.plans ?? ["", "Plan B"])[1])), "kept as rows not placed, never dropped silently");
});
nobody("the reader says the rows are for some of the insured people", { forWhom: "some_insured" });
nobody("a note gives children another figure", { notes: ["Note: for insured children the limits are 50% of those shown."] });
nobody("a note gives a spouse another figure", { notes: ["For the spouse, all benefits are half of the amounts shown."] });
nobody("a note makes a figure one limit for the family", { notes: ["Limits are per family and shared by all insured persons."] });
nobody("an aggregate limit under the policy", { notes: ["The most we will pay in total under this policy is S$500,000."] });
test("the closed set of other lines changes nothing", () => {
  const { rows } = schedule({ notes: ["Cover is worldwide, 24 hours a day.", "This schedule forms part of your policy.", "Thank you for insuring with us.", "Amounts are in Singapore dollars.", "Please read with the policy wording.",
    "Issued in Singapore on 1 January 2027", "Page 2 of 2", "E&OE", "Authorised signature", "Hotline 6000 0000", "Tel 6000 0000", "For claims call 6000 0000.", "All amounts are in S$.", "Policy currency: SGD", "Stamp duty paid.", "E. & O.E.", "Issued on 01/12/2026 at Singapore.", "Harbour General Insurance Limited"] });
  for (const id of ["p1", "p2"]) assert.equal(rows(id).length, 3, id + ": " + rows(id).join(" | "));
});
test("a row that carries any condition of its own is held back; the rows without one stay (TE2: 'Paid to the earner alone')", () => {
  const note = "Accidental death: Paid to the earner alone.";
  const { rows, t } = schedule({ notes: [note], condition: note });
  for (const id of ["p1", "p2"]) assert.deepEqual(rows(id), ["Accidental dental treatment [Plan B] 800", "Medical expenses for each accident [Plan B] 5000"], id);
  assert.ok((t.notToldRows ?? []).some((x) => x.benefit === "Accidental death" && x.column === "Plan B"));
});
nobody("a row names a life", { names: ["Accidental death - spouse", "Medical expenses for each accident", "Accidental dental treatment"] });
test("a condition printed right under the last row is that row's alone when the reader tied it to another row", () => {
  // The note under the third row is the first row's condition: the third row is not held back for it.
  const note = "Accidental death is paid only for an insured person in paid work.";
  const { rows } = schedule({ notes: [note], condition: note });
  for (const id of ["p1", "p2"]) assert.deepEqual(rows(id), ["Accidental dental treatment [Plan B] 800", "Medical expenses for each accident [Plan B] 5000"], id);
});
nobody("a row is printed again with words after it", { names: ["Hospital cash", "Hospital cash for a child", "Accidental dental treatment"] });
nobody("a row's condition changes the figure for some", { condition: "reduced by half for an insured person aged 70 or over", notes: ["Accidental death: reduced by half for an insured person aged 70 or over"] });
nobody("the people share one line that prints no plan of their own", { insured: (people) => ({ text: `Insured persons: ${people.map(([n]) => n).join(", ")}\nPlans: Plan B, Child Plan`, quoteOf: () => `Insured persons: ${people.map(([n]) => n).join(", ")}` }) });
// Critic on #1376: the person's own line prints a longer plan that holds the linked plan's words.
nobody("a person's line prints the longer plan of another column", { plans: ["Plan A", "Plan B", "Plan B Plus"], people: [["Ana Reyes", "Plan B"], ["Chidi Okonkwo", "Plan B"], ["Leo Okonkwo", "Plan B Plus"]],
  insured: (people) => ({ text: `Insured person\tPlan\n${people.map(([n], i) => `${n}\t${i === 1 ? "Plan B Plus" : people[i][1]}`).join("\n")}`, quoteOf: (n, p) => `${n}\t${n.startsWith("Chidi") ? "Plan B Plus" : p}` }) });
nobody("the plan is only part of a cell on the person's line", { plans: ["Essential", "Essential Plus", "Premier"], people: [["Ana Reyes", "Essential"], ["Chidi Okonkwo", "Essential"], ["Leo Okonkwo", "Premier"]],
  insured: (people) => ({ text: `Insured person\tPlan\n${people.map(([n, p]) => `${n}\t${p === "Essential" ? "Essential Plus" : p}`).join("\n")}`, quoteOf: (n, p) => `${n}\t${p === "Essential" ? "Essential Plus" : p}` }) });
// Critic and TE2 on #1376: a line beside the table that this rule cannot read as about everyone alike.
for (const note of ["Accidental death applies to the principal insured only.", "Insured persons who are not gainfully employed are limited to S$50,000 for accidental death.", "Amounts shown apply to occupation class 1 and 2 only.",
  "Paid once for the family.", "Amounts shown apply to the policyholder only.", "Cover for the policyholder only unless an endorsement is attached.", "Only the first named insured is covered for Accidental death.",
  "Dependants: see endorsement.", "Benefits differ for some insured persons as set out in the policy.", "The amounts above are before the adjustment in clause 4.",
  // Final round: lines with no listed word at all. Only a closed set of lines is read; these are none of them.
  "Death benefit nil for retirees.", "Retirees get nothing for accidental death.", "Insured persons outside Singapore get nothing for medical expenses.", "Outside Singapore 50,000", "Motorcycling 25,000",
  "Hotline 6000 0000 for homemakers 50,000", "Page 2 of 2 Chidi 50,000", "Life assured: Ana Reyes", "The life insured is the person shown at the top of this schedule.", "We do not cover Chidi Okonkwo for dental treatment.",
  "Claims: nothing is paid for the second person.",
  // The cut (Critic, final round): an exclusion or a claims sentence is never read, and every closed shape is the whole line.
  "We do not cover retirees.", "We do not cover housewives for accidental death.", "We do not cover anyone above seventy.", "We do not cover injury from motor racing.", "Claims: tell us within 30 days of the accident.",
  "Issued in Singapore for the eldest insured.", "Please read with the policy wording for homemakers.", "Hotline 6000 0000 homemakers fifty thousand"])
  nobody(`a line beside the table: ${note}`, { notes: [note] });
test("a line that makes the currency two currencies: no amount is shown to anyone (the rows keep their names only, as on main)", () => {
  const { rows } = schedule({ notes: ["Amounts are in Singapore dollars for adults and in ringgit for minors."] });
  for (const id of ["p1", "p2"]) assert.ok(rows(id).every((x) => / none$/.test(x)), rows(id).join(" | "));
});
nobody("two policies printed together", { policyNumbers: ["HF-778812", "HF-990031", "HF-778812"] });

if (failures.length) { console.error(failures.map((f) => `  FAIL ${f}`).join("\n")); console.error(`plan column holders: ${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`plan column holders: ${passed} passed`);
