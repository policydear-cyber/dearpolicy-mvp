/** Fresh-household review, 12 Dec 2026. A made-up family uploaded a group certificate that prints one table with an
 * "Employee" column beside a "Dependants" column. Every person on it was shown both columns' rows: the employee's card
 * carried the dependants' "Not covered" and lower daily amount, and each dependant's card led with the employee's amount.
 * Four general rules are tested here, on made-up documents in several currencies and wordings, with no model, database or
 * network:
 * 1. a row in a role column is kept from a person whose printed role the column is not for (roles.ts), and only then;
 * 2. a money cap printed on a figure's own row stays with the row as a condition ("$150 per day, up to $4,500");
 * 3. a policy number whose digits the page check held back is not shown;
 * 4. a row named only as life cover ("Group Term Life") is cover for death (Home listed Death as a gap beside it);
 * and the member-tier label read for the older pages ("Applies to ... (tier)") follows the person's own field label.
 *   npm run benefit-table:role-columns-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type CheckedReading, type SourceDoc } from "@/lib/benefit-table/check";
import { printedRoles, roleColumnProblem, rolesNamed } from "@/lib/benefit-table/roles";
import { categoryOfBenefit } from "@/lib/coverage/table-figures";
import { NOT_CHECKED } from "@/lib/documents/layout-check";
import { personClause, pickMemberTier } from "@/lib/policies/member-tiers";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const ANN = "Ann Lee", BEN = "Ben Lee", CY = "Cy Lee";
const family: FamilyMember[] = [{ id: "p1", display_name: ANN }, { id: "p2", display_name: BEN }, { id: "p3", display_name: CY }];
const PRODUCT = "Group Benefits Plan", COVER = "Hospital Room and Board";
const KEY = coverKeyOf({ product: PRODUCT, cover: COVER, plan: null, riderOf: null });
const cover = (person: string, quote: string, policyNumber: string | null = null) => ({ person, product: PRODUCT, cover: COVER, plan: null, riderOf: null, policyNumber, premium: null,
  premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote });
const row = (benefit: string, column: string | null, pays: string, value: number | null, quote: string, more: Record<string, unknown> = {}) => ({ section: null, column, benefit, pays, value,
  period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote, ...more });
function read(n: number, page: string, covers: unknown[], benefits: unknown[], named = [ANN, BEN, CY]): CheckedReading {
  const id = `dddddddd-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
  const doc: SourceDoc = { id, name: `${n}.pdf`, readable: true, pages: [{ page: 1, text: page }] };
  const r = checkReading(doc, { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: named, plan: null, periodFrom: null, periodTo: null }, covers, benefits });
  assert.equal(r.covers.length, covers.length, `${n}: every cover checks against its page`);
  assert.equal(r.benefits.length, benefits.length, `${n}: every row checks against its page`);
  return r;
}
const linkAll = (r: CheckedReading) => [...new Set(r.benefits.map((b) => sectionKeyOf(r.documentId, b)))].map((section) => ({ section, cover: KEY, why: "the plan's benefits" }));
const own = (t: ReturnType<typeof assembleTable>, id: string) => rowsFor(t, id).filter((x) => x.startsWith(COVER));
const rowsFor = (t: ReturnType<typeof assembleTable>, id: string) => t.people.find((p) => p.id === id)!.rows
  .map((x) => `${x.benefit} [${x.column ?? "-"}] ${x.figure.kind === "printed" ? x.figure.amount : x.figure.kind}`).sort();

/** One certificate for three lives: a people line, then a benefit table with one column per class of life. */
function certificate(n: number, sign: string, people: string, columns: string[], amounts: number[][], named = [ANN, BEN, CY]) {
  const line = (name: string, cells: string[]) => `${name}\t${cells.join("\t")}`;
  const room = columns.map((_, i) => `${sign}${amounts[0][i]} per day`), visit = columns.map((_, i) => `${sign}${amounts[1][i]} per visit`);
  const page = `GROUP CERTIFICATE\n${people}\n${line("Benefit", columns)}\n${line(COVER, room)}\n${line("Specialist visit", visit)}`;
  return read(n, page, named.map((p) => cover(p, line(COVER, room))),
    columns.flatMap((c, i) => [row(COVER, c, "per_day", amounts[0][i], line(COVER, room)), row("Specialist visit", c, "amount", amounts[1][i], line("Specialist visit", visit))]));
}

// ---- 1. Role columns -------------------------------------------------------------------------------------------------

test("role headings: only role and neutral words make a role column", () => {
  assert.deepEqual([...rolesNamed("Employee")!], ["member"]);
  assert.deepEqual([...rolesNamed("Insured Member")!], ["member"]);
  assert.deepEqual([...rolesNamed("Dependants covered")!].sort(), ["child", "dependant", "spouse"]);
  assert.deepEqual([...rolesNamed("Spouse and Children")!].sort(), ["child", "spouse"]);
  for (const other of ["Plan A", "Employee Plus", "Amount", "Member contribution", "Child Plan", "Premier", "", null, "Family"]) assert.equal(rolesNamed(other), null, String(other));
});
test("a person's printed role: a bracket after the name, a field label before it, or a relationship cell on their line", () => {
  const roles = (text: string, names = [ANN, BEN, CY]) => Object.fromEntries(printedRoles([{ text }], names));
  assert.deepEqual(roles(`Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY}\n(child)`), { [ANN]: "member", [BEN]: "spouse", [CY]: "child" });
  assert.deepEqual(roles(`Member: ${ANN}. Dependents: ${BEN} and ${CY}`), { [ANN]: "member", [BEN]: "dependant", [CY]: "dependant" });
  assert.deepEqual(roles(`Name\tRelationship\tDate of birth\n${ANN}\tPrincipal\t01/02/1980\n${BEN}\tHusband\t03/04/1979\n${CY}\tSon\t05/06/2015`), { [ANN]: "member", [BEN]: "spouse", [CY]: "child" });
  // Not a role: a label with any other word, a bracket that is not a role, words between the label and the name.
  assert.deepEqual(roles(`Insured persons: ${ANN}, ${BEN}, ${CY}`), {});
  assert.deepEqual(roles(`${ANN} (Plan B), ${BEN} (Adult)`), {});
  assert.deepEqual(roles(`Employee: see the member list. ${ANN} is covered.`), {});
  assert.deepEqual(roles(`Employee benefits are explained to ${ANN} below`), {});
  // A line that names someone to be paid or to act is not the person's class on the certificate (Critic #666).
  assert.deepEqual(roles(`Nominee: ${ANN} (spouse)\nBeneficiary\t${BEN}\tSon\nEmployee: ${CY}`), { [CY]: "member" });
  // Printed two ways: none. A dependant with a finer word elsewhere: the finer word.
  assert.deepEqual(roles(`Employee: ${ANN}\nSpouse: ${ANN}`), {});
  assert.deepEqual(roles(`Dependants: ${BEN}\n${BEN} (spouse)`), { [BEN]: "spouse" });
  // A longer name that holds a shorter one is its own person.
  assert.deepEqual(roles(`Employee: Mary ${ANN}\nSpouse: ${ANN}`, [ANN, `Mary ${ANN}`]), { [`Mary ${ANN}`]: "member", [ANN]: "spouse" });
});
test("a role column is not a person's only with a different role column beside it, a known role, and a role it is not for", () => {
  assert.match(roleColumnProblem("Dependants", ["Employee", "Dependants"], "member")!, /"Dependants" column/);
  assert.match(roleColumnProblem("Employee", ["Employee", "Dependants"], "child")!, /a child/);
  assert.equal(roleColumnProblem("Employee", ["Employee", "Dependants"], "member"), null);
  assert.equal(roleColumnProblem("Dependants", ["Employee", "Dependants"], "spouse"), null);
  assert.equal(roleColumnProblem("Dependants", ["Employee", "Dependants"], "dependant"), null);
  assert.equal(roleColumnProblem("Spouse", ["Member", "Spouse", "Child"], "dependant"), null, "a dependant of no stated kind fits a spouse column: not withheld");
  assert.match(roleColumnProblem("Child", ["Member", "Spouse", "Child"], "spouse")!, /a spouse/);
  assert.equal(roleColumnProblem("Dependants", ["Employee", "Dependants"], null), null, "role not printed");
  assert.equal(roleColumnProblem("Dependants", ["Dependants", "Amount"], "member"), null, "no other role column");
  assert.equal(roleColumnProblem("Member", ["Member", "Members"], "child"), null, "the same roles twice is no contrast");
  assert.equal(roleColumnProblem("Plan A", ["Plan A", "Employee"], "child"), null, "not a role column");
});

for (const [sign, people, columns] of [
  ["S$", `Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY}\n(child)`, ["Employee", "Dependants"]],
  ["RM", `Member: ${ANN}\nDependents: ${BEN}, ${CY}`, ["Member", "Dependents"]],
  ["£", `Name\tRelationship\n${ANN}\tEmployee\n${BEN}\tSpouse\n${CY}\tChild`, ["Insured Employee", "Spouse and Children"]],
] as const) {
  test(`end to end (${sign}, "${columns.join(" | ")}"): the employee sees only the employee column, each dependant only the dependants column`, () => {
    const r = certificate(1, sign, people, [...columns], [[300, 200], [120, 80]]);
    const t = assembleTable([r], family, linkAll(r));
    // Without the rule (the reading as it was before 12 Dec) every person is shown both columns' rows of the cover's own line.
    const bare = assembleTable([{ ...r, roles: {} }], family, linkAll(r));
    for (const id of ["p1", "p2", "p3"]) assert.deepEqual(own(bare, id), [`${COVER} [${columns[0]}] 300`, `${COVER} [${columns[1]}] 200`].sort(), `${id} before`);
    assert.deepEqual(own(t, "p1"), [`${COVER} [${columns[0]}] 300`]);
    for (const id of ["p2", "p3"]) assert.deepEqual(own(t, id), [`${COVER} [${columns[1]}] 200`], id);
    // No row of another role's column is shown for anyone, and nothing is shown that was not shown before.
    for (const [id, i] of [["p1", 1], ["p2", 0], ["p3", 0]] as const) assert.ok(!rowsFor(t, id).some((x) => x.includes(`[${columns[i]}]`)), id);
    // A row off the cover's own line ("Specialist visit") was refused as a plan column before 17 Dec and shown for no one.
    // Now each person is given their own class's figure only, and nothing else is added.
    const visit = (id: string) => rowsFor(t, id).filter((x) => x.startsWith("Specialist visit"));
    assert.deepEqual(rowsFor(bare, "p1").filter((x) => x.startsWith("Specialist visit")), [], "before: shown for no one");
    assert.deepEqual(visit("p1"), [`Specialist visit [${columns[0]}] 120`]);
    for (const id of ["p2", "p3"]) assert.deepEqual(visit(id), [`Specialist visit [${columns[1]}] 80`], id);
    for (const id of ["p1", "p2", "p3"]) assert.ok(rowsFor(t, id).every((x) => rowsFor(bare, id).includes(x) || visit(id).includes(x)), `${id}: only the own class's row is added`);
    const visitLeft = (t.notForPerson ?? []).filter((x) => x.benefit === "Specialist visit");
    assert.deepEqual(visitLeft.map((x) => `${x.personId}:${x.column}`).sort(), [`p1:${columns[1]}`, `p2:${columns[0]}`, `p3:${columns[0]}`], "each left-off cell kept with its reason");
    // The rows left off are kept with their reason, never dropped silently.
    const left = (t.notForPerson ?? []).filter((x) => /column; this document names the person/.test(x.why) && x.benefit === COVER);
    assert.deepEqual(left.map((x) => `${x.personId}:${x.column}`).sort(), [`p1:${columns[1]}`, `p2:${columns[0]}`, `p3:${columns[0]}`]);
  });
}
test("three role columns (A$): member, spouse and child each see their own column", () => {
  const r = certificate(2, "A$", `${ANN} (member), ${BEN} (husband), ${CY} (son)`, ["Member", "Spouse", "Child"], [[400, 300, 150], [90, 70, 50]]);
  const t = assembleTable([r], family, linkAll(r));
  assert.deepEqual(own(t, "p1"), [`${COVER} [Member] 400`]);
  assert.deepEqual(own(t, "p2"), [`${COVER} [Spouse] 300`]);
  assert.deepEqual(own(t, "p3"), [`${COVER} [Child] 150`]);
  assert.equal(own(assembleTable([{ ...r, roles: {} }], family, linkAll(r)), "p3").length, 3, "before: all three columns on the child");
});
test("the rule only withholds: with no role printed, a role printed two ways, or plan columns, the table is exactly as without the rule", () => {
  const cases: [string, string[]][] = [
    [`Insured persons: ${ANN}, ${BEN}, ${CY}`, ["Employee", "Dependants"]],
    [`Employee: ${ANN}\nSpouse: ${ANN}\nInsured: ${BEN}, ${CY}`, ["Employee", "Dependants"]],
    [`Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY} (child)`, ["Plan A", "Plan B"]],
    [`Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY} (child)`, ["Employee Plus", "Dependants Plus"]],
  ];
  cases.forEach(([people, columns], i) => {
    const r = certificate(10 + i, "S$", people, columns, [[300, 200], [120, 80]]);
    const without = { ...r, roles: {} };
    assert.deepEqual(assembleTable([r], family, linkAll(r)), assembleTable([without], family, linkAll(without)), people);
    assert.ok(!(assembleTable([r], family, linkAll(r)).notForPerson ?? []).some((x) => /this document names the person/.test(x.why)), people);
  });
});
test("a person whose role is not printed keeps every row while the others are told apart", () => {
  const r = certificate(20, "S$", `Employee: ${ANN}\nAlso insured: ${BEN}\n${CY} (child)`, ["Employee", "Dependants"], [[300, 200], [120, 80]]);
  const t = assembleTable([r], family, linkAll(r)), bare = assembleTable([{ ...r, roles: {} }], family, linkAll(r));
  assert.deepEqual(own(t, "p1"), [`${COVER} [Employee] 300`]);
  assert.deepEqual(own(t, "p3"), [`${COVER} [Dependants] 200`]);
  assert.equal(own(t, "p2").length, 2);
  assert.deepEqual(rowsFor(t, "p2"), rowsFor(bare, "p2"), "Ben's role is not printed: his rows are as without the rule");
});
test("a role column's row off the cover's own line goes only to people printed with that role; anyone else is told why", () => {
  const visitOf = (t: ReturnType<typeof assembleTable>, id: string) => rowsFor(t, id).filter((x) => x.startsWith("Specialist visit"));
  const leftOf = (t: ReturnType<typeof assembleTable>, id: string) => (t.notForPerson ?? []).filter((x) => x.personId === id && x.benefit === "Specialist visit").map((x) => x.why);
  // Ben's class is not printed: he gets neither column, with the reason kept.
  const r1 = certificate(21, "S$", `Employee: ${ANN}\nAlso insured: ${BEN}\n${CY} (child)`, ["Employee", "Dependants"], [[300, 200], [120, 80]]);
  const t1 = assembleTable([r1], family, linkAll(r1));
  assert.deepEqual(visitOf(t1, "p2"), []);
  assert.equal(leftOf(t1, "p2").length, 2);
  assert.ok(leftOf(t1, "p2").every((w) => /does not say which class/.test(w)), leftOf(t1, "p2").join(" | "));
  assert.deepEqual(visitOf(t1, "p1"), ["Specialist visit [Employee] 120"]);
  assert.deepEqual(visitOf(t1, "p3"), ["Specialist visit [Dependants] 80"]);
  // Two columns that both fit a spouse ("Spouse" and "Dependants"): two figures, so neither is given to Ben.
  const r2 = certificate(22, "S$", `Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY} (child)`, ["Employee", "Spouse", "Dependants"], [[300, 250, 200], [120, 100, 80]]);
  const t2 = assembleTable([r2], family, linkAll(r2));
  assert.deepEqual(visitOf(t2, "p2"), [], "spouse fits two columns");
  assert.ok(leftOf(t2, "p2").length >= 1);
  assert.deepEqual(visitOf(t2, "p1"), ["Specialist visit [Employee] 120"]);
  // A dependant of no stated kind gets no "Spouse" or "Child" column's figure.
  const r3 = certificate(23, "S$", `Employee: ${ANN}\nDependants: ${BEN}`, ["Employee", "Spouse", "Child"], [[300, 250, 200], [120, 100, 80]], [ANN, BEN]);
  const t3 = assembleTable([r3], family.slice(0, 2), linkAll(r3));
  assert.deepEqual(visitOf(t3, "p2"), [], "unknown kind of dependant");
  assert.deepEqual(visitOf(t3, "p1"), ["Specialist visit [Employee] 120"]);
  const r4 = certificate(25, "S$", `Employee: ${ANN}\nDependants: ${BEN}`, ["Employee", "Spouse"], [[300, 250], [120, 100]], [ANN, BEN]);
  assert.deepEqual(visitOf(assembleTable([r4], family.slice(0, 2), linkAll(r4)), "p2"), [], "unknown kind of dependant, one Spouse column");
});
test("a page that prints roles and a role table but no cover line of its own keeps its rows named as not placed (Critic on #1009)", () => {
  const people = `Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY} (child)`;
  const a = certificate(26, "S$", people, ["Employee", "Dependants"], [[300, 200], [120, 80]]);
  const visit = "Specialist visit\tS$120\tS$80";
  const b = read(27, `BENEFIT TABLE\n${people}\nBenefit\tEmployee\tDependants\n${visit}`, [],
    [row("Specialist visit", "Employee", "amount", 120, visit), row("Specialist visit", "Dependants", "amount", 80, visit)]);
  const t = assembleTable([a, b], family, [...linkAll(a), ...linkAll(b)]);
  const fromB = (id: string) => t.people.find((p) => p.id === id)!.rows.filter((x) => x.source.documentId === b.documentId);
  for (const id of ["p1", "p2", "p3"]) assert.deepEqual(fromB(id), [], id);
  assert.equal(t.unlinkedSections.filter((u) => u.section.document === b.document || u.section.key.startsWith(b.documentId)).length, 2, "both columns named as not placed");
  assert.equal(t.refusedLinks.filter((x) => x.link.section.startsWith(b.documentId)).length, 2, "its links refused as before 17 Dec: no class is given a row from a page that prints no one's cover");
});
test("tier or age-band columns are no classes: none of their off-line rows is given to anyone (TE2 on #1009)", () => {
  const people = `Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY} (child)`;
  const visitOf = (t: ReturnType<typeof assembleTable>, id: string) => rowsFor(t, id).filter((x) => x.startsWith("Specialist visit"));
  for (const columns of [["Employee only", "Employee & Spouse", "Employee + Children"], ["Employee", "Employee and Spouse"], ["Employee", "Child (under 19)", "Child (19-25)"]]) {
    const amounts = [columns.map((_, i) => 300 - i * 50), columns.map((_, i) => 120 - i * 20)];
    const r = certificate(28 + columns.length, "S$", people, columns, amounts);
    const t = assembleTable([r], family, linkAll(r));
    for (const id of ["p1", "p2", "p3"]) assert.deepEqual(visitOf(t, id), [], `${columns.join(" | ")}: ${id}`);
    assert.ok(t.unlinkedSections.length >= columns.length, `${columns.join(" | ")}: still named as not placed`);
  }
});
test("a certificate printing one life: its own class's column only, and nothing when its class is not printed", () => {
  const visitOf = (t: ReturnType<typeof assembleTable>, id: string) => rowsFor(t, id).filter((x) => x.startsWith("Specialist visit"));
  const r = certificate(24, "S$", `Employee: ${ANN}`, ["Employee", "Spouse"], [[300, 200], [120, 80]], [ANN]);
  const t = assembleTable([r], family.slice(0, 1), linkAll(r));
  assert.deepEqual(visitOf(t, "p1"), ["Specialist visit [Employee] 120"], "never the spouse column's S$80");
  const bare = { ...r, roles: {} };
  const tb = assembleTable([bare], family.slice(0, 1), linkAll(bare));
  assert.deepEqual(visitOf(tb, "p1"), [], "no class printed: no column given");
});
test("a 'Not covered' cell in the dependants column never shows on the employee, and the employee's words never on a dependant", () => {
  const page = `GROUP CERTIFICATE\nEmployee: ${ANN}\tDependants covered: ${BEN} (spouse)\nBenefit\tEmployee\tDependants\n${COVER}\tUS$300 per day\tUS$200 per day\nGroup Term Life\t24 times basic monthly salary\tNot covered`;
  const room = `${COVER}\tUS$300 per day\tUS$200 per day`, life = "Group Term Life\t24 times basic monthly salary\tNot covered";
  const r = read(30, page, [cover(ANN, room), cover(BEN, room)], [row(COVER, "Employee", "per_day", 300, room), row(COVER, "Dependants", "per_day", 200, room),
    row("Group Term Life", "Employee", "words", null, life), row("Group Term Life", "Dependants", "not_covered", null, life)], [ANN, BEN]);
  const t = assembleTable([r], family.slice(0, 2), linkAll(r));
  const kinds = (id: string) => t.people.find((p) => p.id === id)!.rows.filter((x) => x.benefit === "Group Term Life").map((x) => `${x.column}:${x.figure.kind}`);
  assert.ok(kinds("p1").every((k) => k.startsWith("Employee:")) && !kinds("p1").some((k) => /not_covered/.test(k)), kinds("p1").join());
  assert.ok(kinds("p2").every((k) => k.startsWith("Dependants:")), kinds("p2").join());
});

test("a role printed on one document never withholds a column of another document's table", () => {
  const people = `Employee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY} (child)`;
  const one = certificate(60, "S$", people, ["Employee", "Dependants"], [[300, 200], [120, 80]]);
  // The same rows, as read from a second document; the roles are on the first document only.
  const two = { ...certificate(61, "S$", `Insured persons: ${ANN}, ${BEN}, ${CY}`, ["Employee", "Dependants"], [[300, 200], [120, 80]]) };
  const moved = { ...two, roles: one.roles };
  assert.deepEqual(assembleTable([moved], family, linkAll(moved)).people.map((p) => p.rows.length), assembleTable([one], family, linkAll(one)).people.map((p) => p.rows.length), "roles on the rows' own document withhold");
  const t = assembleTable([one, two], family, [...linkAll(one), ...linkAll(two)]);
  assert.ok(!(t.notForPerson ?? []).some((x) => x.source.documentId === two.documentId && /this document names the person/.test(x.why)));
});

// ---- 2. A money cap on the figure's own row ---------------------------------------------------------------------------

function capRow(n: number, words: string, value: number, cap: number | null, capQuote: string | null, pays = "per_day") {
  const quote = `Alternative accommodation\t${words}`;
  const r = read(n, `POLICY SCHEDULE\nInsured: ${ANN}\nSection\tSum insured\n${COVER}\t$1,000\n${quote}\nExcess: the first $500 of each claim is not covered.`,
    [{ ...cover(ANN, `${COVER}\t$1,000`), sumInsured: 1000 }], [row("Alternative accommodation", null, pays, value, quote, { cap, capQuote })], [ANN]);
  return r.benefits[0];
}
test("'$150 per day, up to $4,500': the cap's printed words stay with the row", () => {
  assert.deepEqual(capRow(40, "$150 per day, up to $4,500", 150, 4500, "up to $4,500").conditions, ["up to $4,500"]);
  assert.deepEqual(capRow(41, "S$200 per visit, maximum S$2,000 per policy year", 200, 2000, "maximum S$2,000 per policy year", "amount").conditions, ["maximum S$2,000 per policy year"]);
});
test("no cap is added that the row does not print, that is the figure itself, or that a condition already says", () => {
  assert.deepEqual(capRow(42, "$150 per day", 150, 500, "the first $500 of each claim").conditions, [], "another line's figure");
  assert.deepEqual(capRow(43, "$150 per day", 150, 4500, "up to $4,500").conditions, [], "not printed anywhere");
  assert.deepEqual(capRow(44, "up to $150 per day", 150, 150, "up to $150").conditions, [], "the cap is the figure");
  const quote = "Alternative accommodation\t$150 per day, up to $4,500 in total";
  const r = read(45, `POLICY SCHEDULE\nInsured: ${ANN}\n${COVER}\t$1,000\n${quote}`, [{ ...cover(ANN, `${COVER}\t$1,000`), sumInsured: 1000 }],
    [row("Alternative accommodation", null, "per_day", 150, quote, { cap: 4500, capQuote: "up to $4,500", conditions: ["up to $4,500 in total"] })], [ANN]);
  assert.deepEqual(r.benefits[0].conditions, ["up to $4,500 in total"]);
});

test("a cap printed in another column's cell is not this column's", () => {
  const quote = "Alternative accommodation\tS$150 per day\tS$100 per day, up to S$2,000";
  const r = read(46, `GROUP CERTIFICATE\nInsured: ${ANN}\n${COVER}\tS$1,000\nBenefit\tEmployee\tDependants\n${quote}`, [{ ...cover(ANN, `${COVER}\tS$1,000`), sumInsured: 1000 }],
    [row("Alternative accommodation", "Employee", "per_day", 150, quote, { cap: 2000, capQuote: "up to S$2,000" }), row("Alternative accommodation", "Dependants", "per_day", 100, quote, { cap: 2000, capQuote: "up to S$2,000" })], [ANN]);
  assert.deepEqual(r.benefits.map((b) => b.conditions), [[], ["up to S$2,000"]]);
});

// ---- 3. A policy number the page check held back ----------------------------------------------------------------------

test("a policy number with held-back digits is not shown; a whole one still is", () => {
  const line = `${COVER}\tS$300 per day`;
  const masked = `NTP-${NOT_CHECKED}-${NOT_CHECKED}`;
  const held = read(50, `CERTIFICATE\nCertificate number: ${masked}\nInsured: ${ANN}\n${line}`, [cover(ANN, line, masked)], [row(COVER, null, "per_day", 300, line)], [ANN]);
  assert.equal(held.covers[0].policyNumber, null);
  const whole = read(51, `CERTIFICATE\nCertificate number: NTP-2026-55120\nInsured: ${ANN}\n${line}`, [cover(ANN, line, "NTP-2026-55120")], [row(COVER, null, "per_day", 300, line)], [ANN]);
  assert.equal(whole.covers[0].policyNumber, "NTP-2026-55120");
});

// ---- 4. A row named only as life cover is cover for death -------------------------------------------------------------

test("life cover names are Death; a name with any other word is left where it was", () => {
  for (const name of ["Group Term Life", "Term Life", "Group Term Life Insurance", "Whole Life", "Life Insurance", "Life Assurance", "Group Life", "Group Life Cover", "Term Life (24 times salary)", "Whole Life Plan"])
    assert.equal(categoryOfBenefit(name), "Death", name);
  for (const name of ["Whole Life maturity benefit", "Term Life premium", "Life Assured", "Life", "Lifestyle benefit", "Whole Life cash value", "Group Life premium waiver", "Term Life conversion option"])
    assert.notEqual(categoryOfBenefit(name), "Death", name);
  // A bracket that may name another payment leaves the row alone (Critic #666).
  for (const name of ["Whole Life (Cash Value)", "Whole Life (Surrender Value)", "Term Life (Maturity)", "Whole Life (Paid-up)", "Life Insurance (Premium)", "Whole Life (Bonus)", "Group Term Life (Spouse)", "Whole Life (cash value 5,000)"])
    assert.notEqual(categoryOfBenefit(name), "Death", name);
  for (const name of ["Term Life (Disability 50%)", "Term Life (Permanent disability 100%)", "Term Life (Accelerated 50%)", "Whole Life (Advance payment 50%)", "Term Life (Living benefit 25%)",
    "Group Life (Accelerated 50%)", "Term Life (Funeral expenses 5000)", "Term Life (Terminal Illness)", "Whole Life (Terminal Illness)", "Term Life (TPD)", "Term Life (Rider)", "Term Life (Option 1)", "Term Life (Plan A)"])
    assert.notEqual(categoryOfBenefit(name), "Death", name);
  for (const name of ["Group Term Life (Death)", "Term Life (Basic, 24x)", "Term Life (Coverage until age 65)", "Term Life (Level Term 20 years)", "Whole Life (sum assured)", "Group Life (basic salary multiple)"])
    assert.equal(categoryOfBenefit(name), "Death", name);
  // A bracket that only says whose cover it is: the employee's or member's own (TE2 round 48 #1).
  for (const name of ["Group Term Life (Employee)", "Group Life (Member)", "Term Life (Insured Person)", "Group Term Life (Principal Member)", "Term Life (Main Insured)", "Whole Life (Life Assured)" ])
    assert.equal(categoryOfBenefit(name), "Death", name);
  for (const name of ["Group Term Life (Spouse)", "Group Term Life (Employee cash value)", "Group Term Life (Employee, Accelerated)", "Term Life (Plan A)", "Group Term Life (Employee's children)", "Group Term Life (Omar Ahmed, spouse)",
    // Another person's or another kind's cover, whatever its case (Critic on PR 1023).
    "Group Term Life (Dependant Of Employee)", "Group Term Life (Member Dependants)", "Group Term Life (Parent Of Employee)", "Group Term Life (Employee Hospital)", "Group Term Life (Employee Plan B)",
    "Group Term Life (Omar Ahmed, dependant)", "Group Term Life (Employee, Parent)", "Group Term Life (Anna Kowalski)", "Group Term Life (Employee, Plan B)",
    // A name beside the role is never read as the person's own: it may be a relative's (Critic on PR 1023).
    "Group term life (Anna Kowalski, employee)", "Group Term Life (Employee, Anna Kowalski)", "Group Term Life (Employee, Mother)", "Group Term Life (Mother, Employee)",
    "Group Term Life (Employee, Father In Law)", "Group Term Life (Father In Law, Employee)", "Group Term Life (Employee, Grandparent)", "Group Term Life (Grandparent, Employee)",
    "Group Term Life (Employee, Brother)", "Group Term Life (Brother, Employee)", "Group Term Life (Employee, Dependant)"])
    assert.notEqual(categoryOfBenefit(name), "Death", name);
  // A name beside the role counts only for that person, word for word (TE2 on PR 1023: the real certificate prints
  // "Group term life (Anna Kowalski, employee)").
  for (const name of ["Group term life (Anna Kowalski, employee)", "Group Term Life (Employee, Anna Kowalski)", "Group term life (KOWALSKI ANNA, Employee)"])
    assert.equal(categoryOfBenefit(name, null, "Anna Kowalski"), "Death", name);
  for (const [name, who] of [["Group term life (Anna Kowalski, employee)", "Omar Ahmed"], ["Group term life (Anna Kowalski, employee)", "Anna"],
    ["Group term life (Anna Kowalski, employee)", null], ["Group Term Life (Employee, Mother)", "Anna Kowalski"], ["Group Term Life (Anna Kowalski, Mother)", "Anna Kowalski"], ["Group Term Life (Anna Kowalski)", "Anna Kowalski"]] as const)
    assert.notEqual(categoryOfBenefit(name, null, who), "Death", `${name} for ${who}`);
  assert.equal(categoryOfBenefit("Death Benefit"), "Death", "unchanged");
  // A dependant's own row, naming them with how they are related, is theirs on their own Home (TE2 on PR 1023: Omar's
  // S$50,000 "Dependant term life (Omar Ahmed, spouse)" was hidden there). Never for anyone else, nor without a name.
  for (const name of ["Dependant term life (Omar Ahmed, spouse)", "Term life (Omar Ahmed, spouse)", "Spouse term life (Omar Ahmed, spouse)", "Group Term Life (Spouse, Omar Ahmed)", "Dependent term life (AHMED OMAR, Dependant)"])
    assert.equal(categoryOfBenefit(name, null, "Omar Ahmed"), "Death", name);
  for (const [name, who] of [["Dependant term life (Omar Ahmed, spouse)", "Anna Kowalski"], ["Dependant term life (Omar Ahmed, spouse)", null], ["Dependant term life (Omar Ahmed, spouse)", "Omar"],
    ["Child term life (Omar Ahmed, spouse)", "Omar Ahmed"], ["Dependant term life (Omar Ahmed, spouse) (child)", "Omar Ahmed"], ["Dependant term life (Omar Ahmed, spouse, child)", "Omar Ahmed"],
    ["Dependant term life (Omar Ahmed, mother)", "Omar Ahmed"], ["Dependant term life", "Omar Ahmed"], ["Dependant term life (spouse)", "Omar Ahmed"]] as const)
    assert.notEqual(categoryOfBenefit(name, null, who), "Death", `${name} for ${who}`);
  // Home and the cover page pass the person's name with their rows.
  const fs = { readFileSync };
  assert.match(fs.readFileSync("app/api/dashboard/route.ts", "utf8"), /categoryRows\(category,person\?\.rows\?\?\[\],person\?\.name,hospitalPlans\)/);
  assert.match(fs.readFileSync("app/api/dashboard/route.ts", "utf8"), /lineNotInForce\(category,l\.documentIds,person\?\.rows\?\?\[\],person\?\.name,l\.amount,l\.currency,l\.evidence\)/);
  assert.match(fs.readFileSync("app/api/coverage/route.ts", "utf8"), /categoryRows\(category,person\?\.rows\?\?\[\],person\?\.name,hospitalPlanDocuments\(documents\)\)/);
});

// ---- The member-tier label on the older pages -------------------------------------------------------------------------

test("member tier: the person's own field label picks the column; another person's bracket on the line is not theirs", () => {
  const text = `Master policy number: GEB-000417\tPolicyholder: Orbit Logistics Pte Ltd\nEmployee: ${ANN}\tDependants covered: ${BEN} (spouse), ${CY}\n(child)\nPeriod of insurance: 1 January 2026`;
  const people = [ANN, BEN, CY], tiers = ["Employee", "Dependants"];
  const tier = (name: string) => pickMemberTier({ tiers, clause: personClause(text, name, people), name });
  assert.equal(tier(ANN), "Employee");
  assert.equal(tier(BEN), "Dependants");
  assert.equal(tier(CY), "Dependants");
  // A plan printed for the person is the finer column and still wins over their field label (r7 H1 booklet shape).
  const booklet = "Employee: TAN WEI MING               Staff no.: KF-02291         Grade: M2    Benefit plan: Plan 2 (Managers)";
  assert.equal(pickMemberTier({ tiers: ["Plan 1", "Plan 2", "Employee", "Spouse"], clause: personClause(booklet, "Tan Wei Ming", ["Tan Wei Ming"]), name: "Tan Wei Ming" }), "Plan 2");
  // A plan printed with no bracket after the previous person is that person's, never the next one's (Test engineer F3).
  const two = "Spouse: LIM MEI LING Plan B   Employee: TAN WEI MING Plan A", names = ["Lim Mei Ling", "Tan Wei Ming"], plans = ["Plan A", "Plan B", "Plan C"];
  assert.equal(pickMemberTier({ tiers: plans, clause: personClause(two, "Tan Wei Ming", names), name: "Tan Wei Ming" }), "Plan A");
  assert.notEqual(pickMemberTier({ tiers: plans, clause: personClause(two, "Lim Mei Ling", names), name: "Lim Mei Ling" }), "Plan A", "never the other person's plan");
  assert.equal(pickMemberTier({ tiers: plans, clause: personClause("LIM MEI LING Plan B, TAN WEI MING Plan A", "Tan Wei Ming", names), name: "Tan Wei Ming" }), "Plan A");
  assert.equal(pickMemberTier({ tiers: ["Employee", "Plan 1", "Plan 2"], clause: personClause("Dependants: LIM MEI LING Plan 1   Employee: TAN WEI MING  Plan 2", "Tan Wei Ming", names), name: "Tan Wei Ming" }), "Plan 2");
  // A plan with no bracket between the previous person and this person's label is not read for either: asks, never the plain label column.
  assert.equal(pickMemberTier({ tiers: ["Employee", "Plan 1", "Plan 2"], clause: personClause("Dependants: LIM MEI LING (spouse)   Benefit plan: Plan 2 Employee: TAN WEI MING", "Tan Wei Ming", names), name: "Tan Wei Ming" }), null);
  assert.equal(pickMemberTier({ tiers: ["Employee", "Dependants"], clause: personClause("Dependants: LIM MEI LING (Plan B)   Employee: TAN WEI MING", "Tan Wei Ming", names), name: "Tan Wei Ming" }), "Employee");
  // The clause is the person's alone.
  assert.ok(!/spouse|child/i.test(personClause(text, ANN, people)!), personClause(text, ANN, people)!);
  assert.match(personClause(text, CY, people)!, /\(child\)/);
  // Without the other names the clause is as it was (older callers).
  assert.equal(personClause("Insured: Tan Mei Ling (Plan B); Lim Xin Yi (child)", "Tan Mei Ling"), "Insured: Tan Mei Ling (Plan B)");
});

console.log(`benefit-table role columns: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
