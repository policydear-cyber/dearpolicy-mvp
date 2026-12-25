/** Fresh review, 13 Dec 2026 (live, read-only): a schedule listed a plan "In Force" and two riders "Manual Lapse". Nothing
 * read that status, so the riders showed as ordinary cover with premiums and "lapse" appeared nowhere. A cover whose own
 * schedule row prints that it is not in force now carries those words: on the cover, on every chat row of it, and its
 * premium is never added beside the premiums the household pays. It also stops counting as cover held: Home's tiles leave
 * its rows out and Payments leaves its premium out of the yearly total, naming it (decided 13 Dec; the 31 Oct rule that a
 * printed DATE never ends a policy is unchanged).
 * Made-up schedule; no model key, database or network.
 *   npm run -s benefit-table:not-in-force-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type CheckedBenefit, type CheckedCover, type CheckedReading, type SourceDoc } from "@/lib/benefit-table/check";
import { categoryRows, lineNotInForce, partsStillHeld, personKinds, sourcesWithoutLeftOut, tileWithoutLeftOut } from "@/lib/coverage/table-figures";
import { kindsOfTable } from "@/components/cover-kinds";
import { tablePremiumItems, tableLeftOutNote, type TablePremiumCover } from "@/lib/policies/premium-summary";
import { amountsFromRows, chatRows, notInForceNote, type ChatRow } from "@/lib/benefit-table/chat";
import { printsInForceRow } from "@/lib/benefit-table/row-status";
import type { Household } from "@/lib/simple-chat/library";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const A = "Farah Idris", DOC = "dddddddd-0000-4000-8000-000000000009";
const family: FamilyMember[] = [{ id: "p1", display_name: A }];
const HEAD = ["LANTERN CASH PLUS - POLICY SCHEDULE", `Life assured: ${A}`, "Benefit\tStatus\tSum assured\tPremium\tOutstanding"];
const PLAN = "Lantern Cash Plus\tIn Force\t13,500.00\t101.95\t0.00", LAPSED = "Accident Death rider\tManual Lapse\t10,000.00\t1.53\t0.00", LIVE = "Medical Refund rider\tIn Force\t1,000.00\t2.13\t0.00";
const house = (page: string): Household => ({ accountId: "44444444-4444-4444-4444-444444444479", members: [{ name: A, relationship: "self" }], currency: "SGD",
  documents: [{ policyId: DOC, name: "Lantern Cash Plus.pdf", insurer: "Lantern Life", productName: "Lantern Cash Plus", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null,
    uploadedAt: "2026-11-01", uploadedFor: null, linkedPeople: [A], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: page }] }] }) as Household;
const cover = (name: string, sum: number, premium: number, quote: string) => ({ person: A, product: "Lantern Cash Plus", cover: name, plan: null, riderOf: null, policyNumber: null, sumInsured: sum, asOf: null, premium,
  premiumFrequency: null, startDate: null, endDate: null, page: 1, quote });
/** The table and chat rows for a page of schedule rows, read as one cover per row (the quote is what the reader gave). */
function read(rows: string[], quotes: string[] = rows) {
  const H = house([...HEAD, ...rows].join("\n"));
  const names = ["Lantern Cash Plus", "Accident Death rider", "Medical Refund rider"], sums = [13500, 10000, 1000], premiums = [101.95, 1.53, 2.13];
  const reading = { document: { kind: "personal_proof", product: "Lantern Cash Plus", insurer: "Lantern Life", namedPeople: [A], plan: null, periodFrom: null, periodTo: null }, benefits: [],
    covers: quotes.map((q, i) => cover(names[i], sums[i], premiums[i], q)) };
  const table = assembleTable([checkReading({ id: DOC, name: "Lantern Cash Plus.pdf", readable: true, pages: H.documents[0].pages, people: [A] } as SourceDoc, reading as never)], family, [], []);
  return { H, table, covers: table.people.flatMap((p) => p.covers), rows: chatRows(table, H) };
}
const NOTE = notInForceNote("Manual Lapse");
/** The premium cards an answer gives when the model names these rows. */
function cards(r: ReturnType<typeof read>, named: ChatRow[]) {
  const raw = { bottomLine: "x", nextSteps: [], question: null, statements: named.map((n) => ({ kind: "amount", text: "x", person: A, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null,
    perDay: null, ofBill: null, row: n.id, eventFit: "no_event", waiting: null, period: { from: "", to: "", eventOn: "" } })) };
  const out = amountsFromRows(raw, r.rows, r.H, new Date("2026-12-13T04:00:00Z"), "How much is the premium for Farah's Lantern Cash Plus?", []);
  return Object.keys(out.report.cards ?? {}).map((id) => r.rows.find((x) => x.id === id)!).map((x) => `${x.cover}|${x.figure.kind === "printed" ? x.figure.amount : "-"}`).sort();
}

const BASE = read([PLAN, LAPSED, LIVE]);
test("the cover whose own row prints 'Manual Lapse' carries those words; the plan and the rider in force carry none", () => {
  const by = new Map(BASE.covers.map((c) => [c.cover, c.notInForce ?? null]));
  assert.deepEqual([...by], [["Lantern Cash Plus", null], ["Accident Death rider", "Manual Lapse"], ["Medical Refund rider", null]]);
  // Nothing is hidden: the cover keeps its sum and premium as printed.
  const lapsed = BASE.covers.find((c) => c.cover === "Accident Death rider")!;
  assert.equal(lapsed.sumInsured, 10000); assert.equal(lapsed.premium, 1.53);
});
test("every chat row of that cover says so in the schedule's words; no other row does", () => {
  const of = (name: string) => BASE.rows.filter((r) => r.cover === name);
  assert.ok(of("Accident Death rider").length >= 2, "its sum insured and its premium are both rows");
  for (const r of of("Accident Death rider")) assert.deepEqual(r.conditions, [NOTE], r.benefit);
  for (const r of [...of("Lantern Cash Plus"), ...of("Medical Refund rider")]) assert.deepEqual(r.conditions, [], `${r.cover} / ${r.benefit}`);
  assert.match(NOTE, /“Manual Lapse”/);
});
test("its premium is never added beside the premiums the household pays; named by the model, it is given", () => {
  const premium = (name: string) => BASE.rows.find((r) => r.premium && r.cover === name)!;
  assert.deepEqual(cards(BASE, [premium("Lantern Cash Plus")]), ["Lantern Cash Plus|101.95", "Medical Refund rider|2.13"]);
  assert.deepEqual(cards(BASE, [premium("Medical Refund rider")]), ["Lantern Cash Plus|101.95", "Medical Refund rider|2.13"]);
  assert.deepEqual(cards(BASE, [premium("Accident Death rider")]), ["Accident Death rider|1.53", "Lantern Cash Plus|101.95", "Medical Refund rider|2.13"]);
});
test("the status is read from the page, never from the reader's quote", () => {
  // The reader's quote says "Manual Lapse" where the page prints "In Force": the quote is not on the page, so no status
  // (and by the existing check, such a cover may not be kept at all).
  const invented = read([PLAN, "Accident Death rider\tIn Force\t10,000.00\t1.53\t0.00", LIVE], [PLAN, LAPSED, LIVE]);
  assert.ok(!invented.covers.some((c) => c.notInForce), JSON.stringify(invented.covers.map((c) => [c.cover, c.notInForce])));
  // The reader's quote leaves the status out where the page prints it on the row: the page's row still counts when the
  // quote is found on that row.
  const dropped = read([PLAN, LAPSED, LIVE], [PLAN, "Accident Death rider\tManual Lapse\t10,000.00\t1.53", LIVE]);
  assert.equal(dropped.covers.find((c) => c.cover === "Accident Death rider")?.notInForce, "Manual Lapse");
});
test("the same schedule with its cells one space apart (how many PDFs give a row): the rider is still marked, the others are not", () => {
  const sp = (r: string) => r.replace(/\t/g, " ");
  const spaced = read([sp(PLAN), sp(LAPSED), sp(LIVE)]);
  // HEAD keeps its tabs here; the rows alone show the status column ("In Force" before a figure).
  assert.deepEqual(spaced.covers.map((c) => [c.cover, c.notInForce ?? null]), [["Lantern Cash Plus", null], ["Accident Death rider", "Manual Lapse"], ["Medical Refund rider", null]]);
});
test("a schedule with every row in force is unchanged: no status, no note, all premiums together", () => {
  const all = read([PLAN, "Accident Death rider\tIn Force\t10,000.00\t1.53\t0.00", LIVE]);
  assert.ok(all.covers.every((c) => !c.notInForce));
  assert.ok(all.rows.every((r) => r.conditions.length === 0));
  assert.deepEqual(cards(all, [all.rows.find((r) => r.premium && r.cover === "Lantern Cash Plus")!]), ["Accident Death rider|1.53", "Lantern Cash Plus|101.95", "Medical Refund rider|2.13"]);
});

// Home and Payments, on checked readings as stored (two made-up policies: one in force, one whose row prints "Lapsed").
{
  const src = (doc: string) => ({ documentId: doc, document: `${doc}.pdf`, page: 1, excerpt: "" });
  const held = (doc: string, product: string, sum: number, o: Partial<CheckedCover> = {}): CheckedCover => ({ person: A, product, cover: product, plan: null, riderOf: null, policyNumber: null, sumInsured: sum, premium: 40,
    premiumFrequency: "Monthly", asOf: null, startDate: null, endDate: null, page: 1, quote: "", source: src(doc), currency: "SGD", ...o } as CheckedCover);
  const death = (doc: string, value: number): CheckedBenefit => ({ section: "Benefits", column: null, benefit: "Death Benefit", pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null,
    baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: "", source: src(doc), currency: "SGD", baseSource: null, capSource: null, capUnread: false, droppedConditions: [] } as CheckedBenefit);
  const reading = (doc: string, product: string, sum: number, o: Partial<CheckedCover> = {}): CheckedReading => ({ documentId: doc, document: `${doc}.pdf`, kind: "personal_proof", product, plan: null, namedPeople: [A],
    covers: [held(doc, product, sum, o)], benefits: [death(doc, sum)], dropped: [] } as CheckedReading);
  const person = (status: string | null) => {
    const rs = [reading("kept", "Juniper Term Life", 100000), reading("gone", "Marlow Term Life", 50000, status ? { notInForce: status } : {})];
    const links = rs.flatMap((r) => r.benefits.map((b) => ({ section: sectionKeyOf(r.documentId, b), cover: coverKeyOf({ product: r.product!, cover: r.product!, plan: null }), why: "test" })));
    return assembleTable(rs, family, links).people[0];
  };
  test("Home: a row of a cover marked not in force is no cover held; with no status both count", () => {
    assert.deepEqual(categoryRows("Death", person("Lapsed").rows).map((r) => r.product), ["Juniper Term Life"]);
    assert.deepEqual(categoryRows("Death", person(null).rows).map((r) => r.product).sort(), ["Juniper Term Life", "Marlow Term Life"]);
    // Still on Coverage: the row is there, marked.
    assert.deepEqual(person("Lapsed").rows.map((r) => [r.product, r.notInForce ?? null]).sort(), [["Juniper Term Life", null], ["Marlow Term Life", "Lapsed"]]);
  });
  test("Family and Documents: its kind is not listed as cover held, unless a cover in force supplies it (Critic, PR 725)", () => {
    const kinds = (p: ReturnType<typeof person>, only?: string) => kindsOfTable(p.rows.filter((r) => !only || r.product === only) as never, p.covers.filter((c) => !only || c.product === only) as never);
    // Both policies pay on death: the one in force still supplies the kind.
    assert.deepEqual(kinds(person("Lapsed")), kinds(person(null)));
    assert.ok(kinds(person(null)).length > 0);
    // The marked policy alone: nothing is listed for it; with no status it is.
    assert.deepEqual(kinds(person("Lapsed"), "Marlow Term Life"), []);
    assert.deepEqual(kinds(person(null), "Marlow Term Life"), kinds(person(null), "Juniper Term Life"));
    // A marked cover with no row of its own (its pages not linked) is not listed either.
    const bare = person("Lapsed").covers.filter((c) => c.product === "Marlow Term Life");
    assert.deepEqual(kindsOfTable([], bare as never), []);
    assert.ok(kindsOfTable([], person(null).covers.filter((c) => c.product === "Marlow Term Life") as never).length > 0);
  });
  test("Home: a schedule line whose cover of that kind is all marked not in force is left out; a marked savings plan is no plan held (TE pr725 F1)", () => {
    const marked = person("Lapsed"), plain = person(null);
    assert.equal(lineNotInForce("Death", ["gone"], marked.rows), true);
    assert.equal(lineNotInForce("Death", ["gone"], plain.rows), false, "control: no status");
    assert.equal(lineNotInForce("Death", ["kept"], marked.rows), false, "the policy in force");
    assert.equal(lineNotInForce("Death", ["kept", "gone"], marked.rows), false, "a line over both documents still has cover in force");
    assert.equal(lineNotInForce("Death", ["elsewhere"], marked.rows), false, "a document with no table row of the kind says nothing");
    assert.equal(lineNotInForce("Critical illness", ["gone"], marked.rows), false, "another kind says nothing");
    const savings = (status: string | null) => personKinds([{ product: "Harbour Saver", cover: "Harbour Saver", plan: null, coverKey: "k", planType: { kind: "savings", page: null, quote: "" } as never, ...(status ? { notInForce: status } : {}) }], []);
    assert.deepEqual(savings("Surrendered").get("Savings")?.current ?? [], []);
    assert.deepEqual(savings(null).get("Savings")?.current, ["Harbour Saver"]);
  });
  test("Home route: a tile built only from schedule lines of marked cover is taken back (TE pr725 F3; source pin, the route needs a database)", () => {
    const src = readFileSync("app/api/dashboard/route.ts", "utf8");
    assert.match(src, /const lines=printedLines\.filter\(l=>l\.wholePlan\?!planTileNotInForce\(l\.documentIds,person\?\.rows\?\?\[\]\):!lineNotInForce\(category,l\.documentIds,person\?\.rows\?\?\[\],person\?\.name,l\.amount,l\.currency,l\.evidence\)\);/);
    assert.match(src, /if\(printedLines\.length&&!lines\.length&&!rows\.length\)\{coverageMap\.delete\(category\);sources\.delete\(category\);\}/);
    assert.match(src, /const held=\(person\?\.covers\?\?\[\]\)\.filter\(c=>!c\.notInForce\)\.map\(/);
  });
  test("Home and its cover page: a line whose figure only a cover marked not in force prints is left out, on a plan whose base is in force (live check 23 Dec)", () => {
    // One document: a base plan in force with an accident benefit of S$50,000, and a lapsed accident rider of S$10,000.
    const row = (benefit: string, amount: number, notInForce?: string) => ({ benefit, section: "Benefits", pays: "amount", figure: { kind: "printed", amount, currency: "SGD", unit: "lump_sum" },
      qualifier: null, fromDay: null, maxDays: null, conditions: [], product: "Harbour Flexi Protect", cover: notInForce ? "Accident Rider III" : "Harbour Flexi Protect", plan: null,
      source: { documentId: "flexi" }, ...(notInForce ? { notInForce } : {}) }) as never;
    const rows = [row("Accidental Death Benefit", 50000), row("Accidental Death and Dismemberment", 10000, "Manual Lapse")];
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 10000), true, "the rider's own figure");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 50000), false, "the base plan's figure, in force");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, null), false, "no figure: the base is in force");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 25000), false, "a figure no row prints says nothing");
    assert.equal(lineNotInForce("Personal Accident", ["other"], rows, null, 10000), false, "another document says nothing");
    // The same figure printed by a row in force too, of any kind: still counted.
    const twice = [...rows, row("Outpatient Benefit", 10000)];
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], twice, null, 10000), false);
    // The rider's row read under another kind than the line's: the line's kind holds no row on the document, so its own
    // cover may be one the table did not read, and it stays (Critic, PR 1218; fail-closed).
    const otherKind = [row("Accidental Death Benefit", 50000), row("Medical Reimbursement III", 1000, "Manual Lapse")];
    assert.equal(lineNotInForce("Outpatient", ["flexi"], otherKind, null, 1000), false);
    const outpatient = [row("Outpatient Benefit", 500), row("Outpatient Benefit (rider)", 1000, "Manual Lapse")];
    assert.equal(lineNotInForce("Outpatient", ["flexi"], outpatient, null, 1000), true, "the rider's row of the line's kind, beside a base row printing another figure");
    assert.equal(lineNotInForce("Outpatient", ["flexi"], outpatient.map((r) => ({ ...(r as object), notInForce: undefined })) as never, null, 1000), false, "control: no status");
    // Critic, PR 1218: a base whose row prints no amount (a multiple of salary), or holds no row of the kind, may be the
    // line's own cover; a figure in another currency is another figure. Each keeps the line.
    const multiple = { ...(row("Death Benefit", 1) as object), figure: { kind: "none", why: "36 x monthly salary" } } as never;
    const riderDeath = row("Accidental Death and Dismemberment", 100000, "Manual Lapse");
    assert.equal(lineNotInForce("Death", ["flexi"], [multiple, row("Death Benefit (rider)", 100000, "Lapsed")], null, 100000), false, "base as a multiple");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], [row("Hospital cash", 100, undefined), riderDeath], null, 100000, "SGD"), true, "the base holds another kind only, the rider is the kind's only row: as before");
    assert.equal(lineNotInForce("Death", ["flexi"], [row("Total Permanent Disability", 100000), riderDeath], null, 100000), false, "an in-force row of another kind prints it too");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], [row("Accidental Death Benefit", 50000), riderDeath], null, 100000, "USD"), false, "another currency");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], [row("Accidental Death Benefit", 50000), riderDeath], null, 100000, "SGD"), true, "same currency");
    const page = readFileSync("app/api/coverage/route.ts", "utf8");
    assert.match(page, /seen\.lineGone=\(documentId,amount,currency,evidence\)=>lineNotInForce\(category,\[documentId\],person\?\.rows\?\?\[\],person\?\.name,amount,currency,evidence\);/);
    assert.match(page, /\.filter\(r=>!seen\.lineGone\?\.\(r\.policy_id,r\.amount==null\?null:Number\(r\.amount\),r\.currency,r\.evidence_text\)\)/);
  });
  test("Home and its cover page: a line read from a marked row's own printed words is left out, whatever kind the row was read under (live recheck 23 Dec, PR 1218)", () => {
    // One schedule: the plan in force, and two riders printed "Manual Lapse" whose names carry no spaces or no kind word,
    // so the table reads them under no kind; the stored lines quote their rows.
    const row = (benefit: string, amount: number, excerpt: string, notInForce?: string) => ({ benefit, section: null, pays: "amount", figure: { kind: "printed", amount, unit: "lump_sum" },
      qualifier: null, fromDay: null, maxDays: null, conditions: [], product: "Harbour Flexi Protect", cover: benefit, plan: null,
      source: { documentId: "flexi", excerpt }, ...(notInForce ? { notInForce } : {}) }) as never;
    const rows = [row("Harbour Flexi Protect Sum Assured", 13500, "Harbour Flexi Protect In Force 13,500.00 101.95 0.00"),
      row("AccidentDeath&DismembermentIII Sum Assured", 10000, "AccidentDeath&DismembermentIII Manual Lapse 10,000.00 1.53 23-Nov-2013 23-Nov-2038", "Manual Lapse"),
      row("Medical Reimbursement III Sum Assured", 1000, "Medical Reimbursement III Manual Lapse 1,000.00 2.13 23-Nov-2013 23-Nov-2038", "Manual Lapse")];
    const pa = "AccidentDeath&DismembermentIII\tManual Lapse\t10,000.00", op = "Medical Reimbursement III\tManual Lapse\t1,000.00";
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 10000, "SGD"), false, "control: without its words, the fail-closed rule keeps it");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 10000, "SGD", pa), true);
    assert.equal(lineNotInForce("Outpatient", ["flexi"], rows, null, 1000, "SGD", op), true);
    // Never when the quoted row is in force, the figure differs, the words are another document's, or too short to tie.
    const plain = rows.map((r) => ({ ...(r as object), notInForce: undefined })) as never[];
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], plain, null, 10000, "SGD", pa), false, "no status");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 20000, "SGD", pa), false, "another figure");
    assert.equal(lineNotInForce("Personal Accident", ["other"], rows, null, 10000, "SGD", pa), false, "another document");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], rows, null, 10000, "SGD", "10,000.00"), false, "too short to tie");
    // The same words on a row in force too (a base and a rider printed alike): kept.
    const alike = [...rows, row("AccidentDeath&DismembermentIII Base", 10000, "AccidentDeath&DismembermentIII Manual Lapse 10,000.00 (base)")];
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], alike, null, 10000, "SGD", pa), false);
    // Critic, PR 1231: an excerpt spanning the lines around the rider holds the base line above it; the base line's words
    // never carry the rider's status, so the base line stays, with or without the base row read.
    const wide = [row("AccidentDeath&DismembermentIII Sum Assured", 100000, "Accidental Death Benefit 100,000.00\nAccidentDeath&DismembermentIII Manual Lapse 100,000.00", "Manual Lapse")];
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], wide, null, 100000, "SGD", "Accidental Death Benefit 100,000.00"), false, "base line inside the rider's excerpt");
    assert.equal(lineNotInForce("Personal Accident", ["flexi"], wide, null, 100000, "SGD", "AccidentDeath&DismembermentIII Manual Lapse 100,000.00"), true, "the rider's own line");
    // A line quoting the plan's own in-force row: kept.
    assert.equal(lineNotInForce("Death", ["flexi"], rows, null, 13500, "SGD", "Harbour Flexi Protect\tIn Force\t13,500.00"), false);
  });
  test("Home: a tile's parts no longer name a document whose line was left out; a name a kept line carries stays (TE pr725 LOW2)", () => {
    const parts = [{ name: "Cash Plan Doc", amount: 100 }, { name: "Cash Rider Doc", amount: null }];
    assert.deepEqual(partsStillHeld(parts, [{ name: "Cash Plan Doc" }, { name: "Cash Rider Doc" }], [{ name: "Cash Plan Doc" }]), [parts[0]]);
    assert.deepEqual(partsStillHeld(parts, [{ name: "Cash Plan Doc" }, { name: "Cash Rider Doc" }], [{ name: "Cash Plan Doc" }, { name: "Cash Rider Doc" }]), parts, "nothing left out");
    // Two lines share a name and one is kept: the name stays.
    assert.deepEqual(partsStillHeld([{ name: "Policy" }], [{ name: "Policy" }, { name: "Policy" }], [{ name: "Policy" }]), [{ name: "Policy" }]);
    // A part no line names (from the table) is never removed here.
    assert.deepEqual(partsStillHeld([{ name: "Scheme cover" }], [{ name: "Cash Rider Doc" }], []), [{ name: "Scheme cover" }]);
    // The tile showed its one line's figure and that line was left out: the figure goes, so the rows in force fill it (Critic on #734).
    const one = { policyNames: ["Income Rider Doc"], count: 1, displayAmount: "S$2,400 a month" as string | null };
    tileWithoutLeftOut(one, [{ name: "Income Rider Doc" }], [], true);
    assert.deepEqual(one, { policyNames: [], count: 1, displayAmount: null });
    const none = { policyNames: ["Income Rider Doc"], count: 1, displayAmount: "S$2,400 a month" as string | null };
    tileWithoutLeftOut(none, [{ name: "Income Rider Doc" }], [], false);
    assert.equal(none.count, 0); assert.equal(none.displayAmount, null);
    // Two lines, one kept: its part and name stay, the count follows the kept line.
    const two = { parts: [...parts], policyNames: ["Cash Plan Doc", "Cash Rider Doc"], count: 2, displayAmount: null as string | null };
    tileWithoutLeftOut(two, [{ name: "Cash Plan Doc" }, { name: "Cash Rider Doc" }], [{ name: "Cash Plan Doc" }], true);
    assert.deepEqual(two, { parts: [parts[0]], policyNames: ["Cash Plan Doc"], count: 1, displayAmount: null });
    const src = readFileSync("app/api/dashboard/route.ts", "utf8");
    assert.match(src, /else if\(lines\.length<printedLines\.length&&!LUMP_SUM_CATEGORIES\.has\(category\)\)\{const cur=coverageMap\.get\(category\);if\(cur\)tileWithoutLeftOut\(cur,printedLines,lines,rows\.length>0\);/);
    // Live recheck, 23 Dec: the left-out line's plan was still named on the card ("Lantern Cash Plus + 1 more").
    assert.match(src, /sourcesWithoutLeftOut\(sources\.get\(category\),printedLines\.filter\(l=>!lines\.includes\(l\)\)\.flatMap\(keysOf\),\[\.\.\.lines\.flatMap\(keysOf\),\.\.\.rowKeys\]\)/);
  });
  test("Home card names: a left-out line's policy is no longer named, unless a kept line or a row in force is on it", () => {
    const names = () => new Map([["pol-519", "Lantern Cash Plus"], ["pol-755", "Harbour Link Protector"]]);
    const gone = names(); sourcesWithoutLeftOut(gone, ["pol-519"], ["pol-755"]);
    assert.deepEqual([...gone.values()], ["Harbour Link Protector"]);
    const shared = names(); sourcesWithoutLeftOut(shared, ["pol-519"], ["pol-755", "pol-519"]);
    assert.deepEqual([...shared.values()], ["Lantern Cash Plus", "Harbour Link Protector"]);
    const none = names(); sourcesWithoutLeftOut(none, [], ["pol-755"]);
    assert.equal(none.size, 2);
    sourcesWithoutLeftOut(undefined, ["pol-519"], []);
  });
  test("Payments: its premium is left out of the total and named; with no status both are counted", () => {
    const run = (status: string | null) => tablePremiumItems(person(status).covers as unknown as TablePremiumCover[], [], { id: "p1" }, Date.UTC(2026, 11, 13));
    const marked = run("Lapsed"), plain = run(null);
    assert.deepEqual(marked.items.map((i) => [i.product_name, i.annual]), [["Juniper Term Life", 480]]);
    assert.deepEqual(marked.leftOut, [{ name: "Marlow Term Life", why: "not_current" }]);
    assert.match(tableLeftOutNote(marked.leftOut, marked.unsaid, false) ?? "", /Marlow Term Life.*may not be what is paid now/);
    assert.deepEqual(plain.items.map((i) => [i.product_name, i.annual]).sort(), [["Juniper Term Life", 480], ["Marlow Term Life", 480]]);
    assert.deepEqual(plain.leftOut, []);
  });
}

{
  // Live check, 23 Dec: the reader tied a lapsed rider's benefit row to the plan (in force), with no cover of its own. The
  // row's own line prints "Manual Lapse", so the row is not counted as cover; the plan's own row and a rider in force are.
  const page = [...HEAD, PLAN, "Medical Reimbursement III\tManual Lapse\t1,000.00\t2.13\t0.00", LIVE].join("\n");
  const ben = (name: string, value: number, quote: string) => ({ section: null, column: null, benefit: name, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null,
    baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote });
  const reading = { document: { kind: "personal_proof", product: "Lantern Cash Plus", insurer: "Lantern Life", namedPeople: [A], plan: null, periodFrom: null, periodTo: null },
    covers: [cover("Lantern Cash Plus", 13500, 101.95, PLAN)],
    benefits: [ben("Medical Reimbursement III Sum Assured", 1000, "Medical Reimbursement III\tManual Lapse\t1,000.00"), ben("Medical Refund rider Sum Assured", 1000, LIVE)] };
  const checked = checkReading({ id: DOC, name: "Lantern Cash Plus.pdf", readable: true, pages: [{ page: 1, text: page }], people: [A] } as SourceDoc, reading as never);
  const links = checked.benefits.map((b) => ({ section: sectionKeyOf(DOC, b), cover: coverKeyOf({ product: "Lantern Cash Plus", cover: "Lantern Cash Plus", plan: null }), why: "test" }));
  const table = assembleTable([checked], family, links, []);
  const rows = table.people.flatMap((p) => p.rows);
  test("a benefit row whose own line prints a lapse is not in force, whatever cover the reader tied it to", () => {
    const by = (b: string) => rows.find((r) => r.benefit === b);
    assert.ok(by("Medical Reimbursement III Sum Assured"), JSON.stringify(rows.map((r) => r.benefit)));
    assert.equal(by("Medical Reimbursement III Sum Assured")!.notInForce, "Manual Lapse");
    assert.equal(by("Medical Refund rider Sum Assured")?.notInForce ?? null, null);
    assert.equal(table.people[0].covers.find((c) => c.cover === "Lantern Cash Plus")?.notInForce ?? null, null, "the plan stays in force");
    // Home's tile rows leave it out; the row in force stays.
    const kept = categoryRows("Outpatient", rows, A).concat(categoryRows("Hospitalisation", rows, A)).map((r) => r.benefit);
    assert.ok(!kept.includes("Medical Reimbursement III Sum Assured"), kept.join(", "));
  });
  test("a wording's table whose condition cell names a lapse or a cancellation is no status (Critic on PR 1247)", () => {
    const wording = ["SCHEDULE OF FEES AND REFUNDS", "Item\tWhen\tAmount", "Reinstatement fee\tLapsed (within 12 months)\tS$500.00", "Refund of premium\tCancelled (within 14 days)\tS$500.00"].join("\n");
    const r = { ...reading, covers: [], benefits: [ben("Reinstatement fee", 500, "Reinstatement fee\tLapsed (within 12 months)\tS$500.00"), ben("Refund of premium", 500, "Refund of premium\tCancelled (within 14 days)\tS$500.00")] };
    const c = checkReading({ id: DOC, name: "Fees.pdf", readable: true, pages: [{ page: 1, text: wording }], people: [A] } as SourceDoc, r as never);
    assert.ok(c.benefits.length === 2, JSON.stringify(c.benefits.map((b) => b.benefit)));
    assert.deepEqual(c.benefits.map((b) => b.notInForce ?? null), [null, null]);
  });
}

test("a page prints its rows' own status only by an In Force / Active cell, or a spaced one under a Status heading (Critic on PR 1247)", () => {
  const cases: [string, boolean][] = [
    ["Plan\tIn Force\t13,500.00\nRider\tManual Lapse\t1,000.00", true], ["Plan\tActive\t500.00", true],
    ["Benefit Status Sum\nLantern Plan In Force 13,500.00", true], ["Lantern Plan In Force 13,500.00", false],
    ["Death benefit\tPolicy in force\tS$100,000", false], ["Benefits while the policy is in force 5,000.00", false],
    ["Status\nBenefit applies if in force 10,000.00", false]];
  for (const [t, want] of cases) assert.equal(printsInForceRow(t), want, t);
});

console.log(`benefit-table not in force: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
