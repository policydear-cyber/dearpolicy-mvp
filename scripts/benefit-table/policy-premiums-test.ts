/** Live check, 12 Dec 2026: asked what one policy costs, the chat showed only its riders' premiums one time and only its
 * basic premium another, because the model named different premium rows each time. A premium card is now given with
 * the other premiums the same document charges that person for the same product, each on its own card, never a total.
 * Made-up schedule; no model key, database or network.
 *   npm run -s benefit-table:policy-premiums-test */
import assert from "node:assert/strict";
import { assembleTable, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { amountsFromRows, chatRows } from "@/lib/benefit-table/chat";
import type { Household } from "@/lib/simple-chat/library";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const ACC = "44444444-4444-4444-4444-444444444477", SCHED = "dddddddd-0000-4000-8000-000000000001", OTHER = "dddddddd-0000-4000-8000-000000000002";
const A = "Farah Idris", B = "Omar Idris";
const family: FamilyMember[] = [{ id: "p1", display_name: A }, { id: "p2", display_name: B }];
const doc = (policyId: string, name: string, text: string, people: string[]): Household["documents"][number] => ({ policyId, name, insurer: "Lantern Life", productName: name.replace(/\.pdf$/, ""), policyNumber: null,
  documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-11-01", uploadedFor: null, linkedPeople: people, supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text }] });
// One schedule: a basic plan and two riders, each printing a premium of its own; a second person's plan on the same page.
const PAGE = ["LANTERN FLEXI PROTECT - POLICY SCHEDULE", `Life assured: ${A}`, "Benefit\tSum assured\tPremium",
  "Flexi Protect basic plan\tS$100,000\tS$150.00", "Accident Assist rider\tS$50,000\tS$15.98", "Crisis Waiver rider\tS$0\tS$10.08", `Life assured: ${B}`, "Flexi Protect basic plan\tS$80,000\tS$120.00"].join("\n");
const OTHER_PAGE = ["LANTERN HOME GUARD - SCHEDULE", `Policyholder: ${A}`, "Cover\tSum insured\tPremium", "Home contents\tS$40,000\tS$88.00"].join("\n");
const HOUSE: Household = { accountId: ACC, members: [{ name: A, relationship: "self" }, { name: B, relationship: "spouse" }],
  documents: [doc(SCHED, "Lantern Flexi Protect.pdf", PAGE, [A, B]), doc(OTHER, "Lantern Home Guard.pdf", OTHER_PAGE, [A])], currency: "SGD" };
const src = (d: Household["documents"][number], people: string[]): SourceDoc => ({ id: d.policyId, name: d.name, readable: true, pages: d.pages, people } as SourceDoc);
const cover = (person: string, product: string, name: string, sum: number | null, premium: number, quote: string) => ({ person, product, cover: name, plan: null, riderOf: null, policyNumber: null, sumInsured: sum, asOf: null,
  premium, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote });
const reading = (product: string, covers: unknown[]) => ({ document: { kind: "personal_proof", product, insurer: "Lantern Life", namedPeople: [A, B], plan: null, periodFrom: null, periodTo: null }, covers, benefits: [] });
const TABLE = assembleTable([
  checkReading(src(HOUSE.documents[0], [A, B]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Crisis Waiver rider", null, 10.08, "Crisis Waiver rider\tS$0\tS$10.08"),
    cover(B, "Lantern Flexi Protect", "Flexi Protect basic plan", 80000, 120, "Flexi Protect basic plan\tS$80,000\tS$120.00")]) as never),
  checkReading(src(HOUSE.documents[1], [A]), reading("Lantern Home Guard", [cover(A, "Lantern Home Guard", "Home contents", 40000, 88, "Home contents\tS$40,000\tS$88.00")]) as never),
], family, [], []);
const ROWS = chatRows(TABLE, HOUSE), ROWS_1 = ROWS, HOUSE_1 = HOUSE;
const premiums = ROWS.filter((r) => r.premium);
const premiumOf = (person: string, coverName: RegExp) => { const r = premiums.find((x) => x.person === person && coverName.test(x.cover)); if (!r) throw new Error(`no premium row for ${person} ${coverName}: ${premiums.map((x) => `${x.person}/${x.cover}`).join(", ")}`); return r; };
/** The amounts an answer gives when the model names these rows. */
function give(rows: { id: string; person: string }[], ROWS = ROWS_1, HOUSE = HOUSE_1) {
  const raw = { bottomLine: "The premiums are below.", nextSteps: [], question: null, statements: rows.map((r) => ({ kind: "amount", text: "x", person: r.person, document: null, quote: null, amount: null, percentOf: null,
    conditions: [], alternativeGroup: null, perDay: null, ofBill: null, row: r.id, eventFit: "no_event", waiting: null, period: { from: "", to: "", eventOn: "" } })) };
  const out = amountsFromRows(raw, ROWS, HOUSE, new Date("2026-12-12T04:00:00Z"), "How much is the premium for Farah's Flexi Protect?", []);
  const cards = Object.entries(out.report.cards ?? {}).map(([id, c]) => ({ row: ROWS.find((r) => r.id === id)!, text: c.text }));
  return { cards, statements: (out.json as { statements: { kind: string; alternativeGroup: unknown; text: string }[] }).statements, report: out.report };
}
const names = (g: ReturnType<typeof give>) => g.cards.map((c) => `${c.row.person}|${c.row.cover}|${c.row.figure.kind === "printed" ? c.row.figure.amount : "-"}`).sort();
const ALL_A = [`${A}|Accident Assist rider|15.98`, `${A}|Crisis Waiver rider|10.08`, `${A}|Flexi Protect basic plan|150`];

test("the made-up schedule gives each cover its own premium row", () => {
  assert.equal(premiums.length, 5, premiums.map((x) => `${x.person}/${x.cover}`).join(", "));
});
test("the model names only the basic premium: the riders' premiums are given too", () => {
  assert.deepEqual(names(give([premiumOf(A, /basic/)])), ALL_A);
});
test("the model names only one rider's premium: the basic premium and the other rider's are given too", () => {
  assert.deepEqual(names(give([premiumOf(A, /Accident/)])), ALL_A);
});
test("the model names all three: each once, nothing twice", () => {
  const g = give([premiumOf(A, /basic/), premiumOf(A, /Accident/), premiumOf(A, /Crisis/)]);
  assert.deepEqual(names(g), ALL_A);
  assert.equal(g.statements.filter((s) => s.kind === "amount" || (s as { amount?: unknown }).amount).length, 3);
});
test("never another person's premium, and never another product's or document's", () => {
  const g = names(give([premiumOf(A, /basic/)]));
  assert.ok(!g.some((n) => n.startsWith(B)), g.join(", "));
  assert.ok(!g.some((n) => /Home contents/.test(n)), g.join(", "));
  assert.deepEqual(names(give([premiumOf(B, /basic/)])), [`${B}|Flexi Protect basic plan|120`]);
  assert.deepEqual(names(give([premiumOf(A, /Home/)])), [`${A}|Home contents|88`]);
});
test("the added premiums are cards of their own: not alternatives of the named one, and every one is a premium label", () => {
  const g = give([premiumOf(A, /basic/)]);
  assert.ok(g.statements.every((s) => s.alternativeGroup == null), "premiums are paid together, never either/or");
  assert.equal((g.report.premiumLabels ?? []).length, 3);
});
test("a benefit row never brings premiums with it", () => {
  const sum = ROWS.find((r) => r.person === A && /^Sum insured/.test(r.benefit) && /basic/.test(r.cover))!;
  assert.deepEqual(names(give([sum])), [`${A}|Flexi Protect basic plan|100000`]);
});
// Critic, #712: one statement that lists two policies of the same product for one person. The two basic-plan premiums
// are the same cover, so nothing tells a second policy from a rider: only the premium the model names is given.
{
  const TWO = [PAGE.split("\n").slice(0, 6).join("\n"), "Policy no. 777", "Flexi Protect basic plan\tS$200,000\tS$300.00"].join("\n");
  const H2: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", TWO, [A])] };
  const T2 = assembleTable([checkReading(src(H2.documents[0], [A]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Crisis Waiver rider", null, 10.08, "Crisis Waiver rider\tS$0\tS$10.08"),
    { ...cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 200000, 300, "Flexi Protect basic plan\tS$200,000\tS$300.00"), policyNumber: "777" }]) as never)], family, [], []);
  const R2 = chatRows(T2, H2), prem2 = R2.filter((r) => r.premium);
  test("two premiums printed for one cover (two policies of one product): only the premium the model names is given", () => {
    const basic150 = prem2.find((r) => /basic/.test(r.cover) && r.figure.kind === "printed" && r.figure.amount === 150);
    assert.ok(basic150, "the fixture has the first policy's basic premium");
    assert.deepEqual(names(give([basic150!], R2, H2)), [`${A}|Flexi Protect basic plan|150`]);
    const rider = prem2.find((r) => /Accident/.test(r.cover))!;
    assert.deepEqual(names(give([rider], R2, H2)), [`${A}|Accident Assist rider|15.98`]);
  });
}
// A schedule whose basic plan row prints no premium of its own, only a total for the policy: the total is read as that
// cover's premium. A total already holds the riders' premiums, so nothing is put beside it and nothing beside a rider's
// premium either: side by side they would be added up twice. Only the premium the model names is given.
{
  const TOT = ["LANTERN FLEXI PROTECT - POLICY SCHEDULE", `Life assured: ${A}`, "Benefit\tSum assured\tPremium", "Flexi Protect basic plan\tS$100,000", "Accident Assist rider\tS$50,000\tS$15.98",
    "Crisis Waiver rider\tS$0\tS$10.08", "Total annual premium: S$176.06"].join("\n");
  const H3: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", TOT, [A])] };
  const T3 = assembleTable([checkReading(src(H3.documents[0], [A]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 176.06, "Total annual premium: S$176.06"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Crisis Waiver rider", null, 10.08, "Crisis Waiver rider\tS$0\tS$10.08")]) as never)], family, [], []);
  const R3 = chatRows(T3, H3);
  test("a premium the page calls a total: no other premium is put beside it, or it beside them", () => {
    const total = R3.find((r) => r.premium && /basic/.test(r.cover));
    assert.ok(total && /total/i.test(total.source.excerpt ?? ""), "the fixture's basic premium is the printed total");
    assert.deepEqual(names(give([total!], R3, H3)), [`${A}|Flexi Protect basic plan|176.06`]);
    assert.deepEqual(names(give([R3.find((r) => r.premium && /Accident/.test(r.cover))!], R3, H3)), [`${A}|Accident Assist rider|15.98`]);
  });
}
// A rider named for a total disability is not a total premium: its premium still goes with the others (Critic LOW, #712).
{
  const TPD = PAGE.split("\n").slice(0, 6).join("\n").replace("Crisis Waiver rider", "Total and Permanent Disability rider");
  const H4: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", TPD, [A])] };
  const T4 = assembleTable([checkReading(src(H4.documents[0], [A]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Total and Permanent Disability rider", null, 10.08, "Total and Permanent Disability rider\tS$0\tS$10.08")]) as never)], family, [], []);
  const R4 = chatRows(T4, H4);
  test("a 'Total and Permanent Disability' rider is not a total premium: all three premiums are given", () => {
    assert.deepEqual(names(give([R4.find((r) => r.premium && /basic/.test(r.cover))!], R4, H4)),
      [`${A}|Accident Assist rider|15.98`, `${A}|Flexi Protect basic plan|150`, `${A}|Total and Permanent Disability rider|10.08`]);
  });
}
// Test engineer, #712: one dimension at a time. Another product on the SAME document, and the same product on ANOTHER
// document, each with a premium for the same person: neither is ever put beside this policy's premiums.
{
  const SAME_DOC = [PAGE.split("\n").slice(0, 6).join("\n"), "LANTERN SAVER", "Saver plan\tS$20,000\tS$45.00"].join("\n");
  const SECOND = ["LANTERN FLEXI PROTECT - ENDORSEMENT", `Life assured: ${A}`, "Benefit\tSum assured\tPremium", "Hospital Cash rider\tS$100\tS$33.00"].join("\n");
  const H5: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", SAME_DOC, [A]), doc(OTHER, "Lantern Flexi Protect endorsement.pdf", SECOND, [A])] };
  const T5 = assembleTable([
    checkReading(src(H5.documents[0], [A]), reading("Lantern Flexi Protect", [
      cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
      cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
      cover(A, "Lantern Flexi Protect", "Crisis Waiver rider", null, 10.08, "Crisis Waiver rider\tS$0\tS$10.08"),
      cover(A, "Lantern Saver", "Saver plan", 20000, 45, "Saver plan\tS$20,000\tS$45.00")]) as never),
    checkReading(src(H5.documents[1], [A]), reading("Lantern Flexi Protect", [cover(A, "Lantern Flexi Protect", "Hospital Cash rider", 100, 33, "Hospital Cash rider\tS$100\tS$33.00")]) as never),
  ], family, [], []);
  const R5 = chatRows(T5, H5), prem5 = R5.filter((r) => r.premium);
  test("another product on the same document, and the same product on another document, are never added", () => {
    assert.ok(prem5.some((r) => r.product === "Lantern Saver" && r.source.documentId === SCHED), "fixture: another product's premium on the same document");
    assert.ok(prem5.some((r) => r.product === "Lantern Flexi Protect" && r.source.documentId === OTHER), "fixture: the same product's premium on another document");
    assert.deepEqual(names(give([prem5.find((r) => /basic/.test(r.cover))!], R5, H5)), ALL_A);
    assert.deepEqual(names(give([prem5.find((r) => /Saver/.test(r.cover))!], R5, H5)), [`${A}|Saver plan|45`]);
    assert.deepEqual(names(give([prem5.find((r) => /Hospital Cash/.test(r.cover))!], R5, H5)), [`${A}|Hospital Cash rider|33`]);
  });
}
// A rider named for a total loss is not a total premium either.
{
  const LOSS = PAGE.split("\n").slice(0, 6).join("\n").replace("Crisis Waiver rider", "Total Loss of Limbs rider");
  const H6: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", LOSS, [A])] };
  const T6 = assembleTable([checkReading(src(H6.documents[0], [A]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Total Loss of Limbs rider", null, 10.08, "Total Loss of Limbs rider\tS$0\tS$10.08")]) as never)], family, [], []);
  const R6 = chatRows(T6, H6);
  test("a 'Total Loss' rider is not a total premium: all three premiums are given", () => {
    assert.equal(names(give([R6.find((r) => r.premium && /basic/.test(r.cover))!], R6, H6)).length, 3);
  });
}
// Live check, 12 Dec: riders printed with a premium of nil were added as six S$0 cards. A nil premium is given only when
// the model names it.
{
  const NIL = [PAGE.split("\n").slice(0, 6).join("\n"), "Terminal Illness rider\tS$100,000\tS$0.00"].join("\n");
  const H7: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", NIL, [A])] };
  const T7 = assembleTable([checkReading(src(H7.documents[0], [A]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Crisis Waiver rider", null, 10.08, "Crisis Waiver rider\tS$0\tS$10.08"),
    cover(A, "Lantern Flexi Protect", "Terminal Illness rider", 100000, 0, "Terminal Illness rider\tS$100,000\tS$0.00")]) as never)], family, [], []);
  const R7 = chatRows(T7, H7), nil = R7.find((r) => r.premium && /Terminal/.test(r.cover));
  test("a rider printed with a nil premium is not added beside the others; named by the model, it is given", () => {
    if (!nil) { assert.deepEqual(names(give([R7.find((r) => r.premium && /basic/.test(r.cover))!], R7, H7)), ALL_A); return; }
    assert.deepEqual(names(give([R7.find((r) => r.premium && /basic/.test(r.cover))!], R7, H7)), ALL_A);
    assert.deepEqual(names(give([nil], R7, H7)), [...ALL_A, `${A}|Terminal Illness rider|0`].sort());
  });
  console.log("  nil premium row in fixture: " + (nil ? "yes" : "NO"));
}
// Test engineer, #716: only a premium of nil is left out. A tiny real premium is money the household pays and is added.
{
  const TINY = [PAGE.split("\n").slice(0, 6).join("\n"), "Terminal Illness rider\tS$100,000\tS$0.01"].join("\n");
  const H8: Household = { ...HOUSE, documents: [doc(SCHED, "Lantern Flexi Protect.pdf", TINY, [A])] };
  const T8 = assembleTable([checkReading(src(H8.documents[0], [A]), reading("Lantern Flexi Protect", [
    cover(A, "Lantern Flexi Protect", "Flexi Protect basic plan", 100000, 150, "Flexi Protect basic plan\tS$100,000\tS$150.00"),
    cover(A, "Lantern Flexi Protect", "Accident Assist rider", 50000, 15.98, "Accident Assist rider\tS$50,000\tS$15.98"),
    cover(A, "Lantern Flexi Protect", "Crisis Waiver rider", null, 10.08, "Crisis Waiver rider\tS$0\tS$10.08"),
    cover(A, "Lantern Flexi Protect", "Terminal Illness rider", 100000, 0.01, "Terminal Illness rider\tS$100,000\tS$0.01")]) as never)], family, [], []);
  const R8 = chatRows(T8, H8);
  test("a premium of one cent is a real premium: it is added beside the others", () => {
    assert.ok(R8.some((r) => r.premium && /Terminal/.test(r.cover)), "fixture: the one-cent premium row exists");
    assert.deepEqual(names(give([R8.find((r) => r.premium && /basic/.test(r.cover))!], R8, H8)), [...ALL_A, `${A}|Terminal Illness rider|0.01`].sort());
  });
}
console.log(`benefit-table policy premiums: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
