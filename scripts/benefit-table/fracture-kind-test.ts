/** Scripted tests: a fracture row that pays for one kind of fracture ("(Other Fracture)", "Simple Fracture ...") is given no
 * amount when the person's documents pay another kind differently and the household has not said which kind it was; the
 * answer names the row's kind and asks which kind it was (live walk 17 Nov: "broke his arm" led with S$120,000 for an
 * "Other Fracture" while the simple-fracture row paid far less). Made-up households only. No model, database or network.
 *   npm run benefit-table:fracture-kind-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { amountsFromRows, chatRows, keepLabelledAmounts } from "@/lib/benefit-table/chat";
import { kindAbove, kindSettled, kindsForInjury, kindsSaid, rowFractureKind } from "@/lib/benefit-table/fracture-kind";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const NOW = new Date("2026-11-17T04:00:00Z");
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

const ACC = "55555555-5555-4555-8555-555555555555";
const DOC = "eeeeeeee-0000-4000-8000-000000000091";
const NAME = "Rowan Hartley";
const ben = (o: Record<string, unknown>) => ({ section: null, column: null, pays: "amount", value: null, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null,
  cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 2, ...o });

function household(lines: string[], benefits: Record<string, unknown>[]) {
  const product = "Group Personal Accident";
  const page1 = `Kestrel Assurance Ltd\n${product.toUpperCase()} - CERTIFICATE\nInsured person\tSum Insured\n${NAME}\tS$600,000`;
  const page2 = `TABLE OF BENEFITS\nBenefit\tAmount payable\n${lines.join("\n")}`;
  const d: Household["documents"][number] = { policyId: DOC, name: `${product}.pdf`, insurer: "Kestrel Assurance Ltd", productName: product, policyNumber: null, documentType: null,
    documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-10-01", uploadedFor: null, linkedPeople: [NAME], supersededAt: null,
    processingStatus: "ready", pages: [page1, page2].map((text, i) => ({ page: i + 1, text })) };
  const house: Household = { accountId: ACC, members: [{ name: NAME, relationship: "self" }], documents: [d] };
  const family: FamilyMember[] = [{ id: "m0", display_name: NAME, relationship: "self" }];
  const src: SourceDoc = { id: d.policyId, name: d.name, readable: true, pages: d.pages };
  const reading = checkReading(src, { document: { kind: "personal_proof", product, insurer: d.insurer, namedPeople: [NAME], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: NAME, product, cover: product, plan: null, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null, asOf: null,
      startDate: null, endDate: null, page: 1, sumInsured: 600000, quote: `${NAME}\tS$600,000` }], benefits });
  const key = coverKeyOf({ product, cover: product, plan: null, riderOf: null });
  const links = [...new Set(reading.benefits.map((b) => sectionKeyOf(DOC, b)))].map((section) => ({ section, cover: key, why: "the certificate's table of benefits" }));
  const table = assembleTable([reading], family, links, [], NOW);
  return { house, rows: chatRows(table, house) };
}
const OTHER = "Arm, Elbow, Wrist or Ribs (Other Fracture)\t20% of the Sum Insured";
const SIMPLE = "Simple Fracture: Arm, Elbow, Wrist or Ribs\tS$1,250";
const both = () => household([OTHER, SIMPLE], [
  ben({ section: "Simple Fracture or Other Fracture", benefit: "Arm, Elbow, Wrist or Ribs (Other Fracture)", pays: "percent", value: 20, percentOf: "sum_insured", quote: OTHER }),
  ben({ section: "Simple Fracture", benefit: "Arm, Elbow, Wrist or Ribs", pays: "amount", value: 1250, currency: "SGD", quote: SIMPLE }),
]);
/** `earlier`: the household's earlier messages, oldest first. */
function answer(h: ReturnType<typeof household>, question: string, rowsAsked: RegExp[], modelQuestion: string | null = null, earlier: string[] = [], bottomLine = `${NAME}'s broken arm is covered by the fracture benefit.`) {
  const statements = rowsAsked.map((re) => {
    const row = h.rows.find((r) => re.test([r.section, r.benefit].filter(Boolean).join(": ")));
    assert.ok(row, `no row ${re}: ${h.rows.map((r) => r.benefit).join(" | ")}`);
    return { kind: "amount", text: row.benefit, person: NAME, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null,
      row: row.id, rowBenefit: row.benefit, eventFit: "on_list", waiting: null, period: { from: "", to: "", eventOn: "" }, multiplierNote: "" };
  });
  const raw = { bottomLine, nextSteps: [], question: modelQuestion, statements };
  const fromRows = amountsFromRows(raw, h.rows, h.house, NOW, question, [...earlier].reverse(), false);
  const { answer: a } = verifyAnswer(h.house, readModelAnswer(fromRows.json)!, [question], new Set(fromRows.report.labels), fromRows.report.figures ?? []);
  const { kept } = keepLabelledAmounts(a.statements ?? [], fromRows.report);
  return { bottom: a.summary, rawBottom: String((fromRows.json as { bottomLine?: unknown }).bottomLine ?? ""), amounts: kept.filter((s) => s.amount).map((s) => s.amount!.text), points: kept.filter((s) => !s.amount).map((s) => s.text), question: a.questions?.map((q) => q.text).join(" ") ?? "", report: fromRows.report };
}

/** The live shape (17 Nov): the "Other Fracture" row in the certificate's Benefit Summary, under a numbered section heading,
 * and the simple-fracture row in a separate Product Summary, as a share of the table's own printed limit that the reading
 * left unsettled. */
function twoDocuments(live = false, marked = false, unnamed = false, stored = false) {
  const product = "Group Personal Accident", DOC2 = "eeeeeeee-0000-4000-8000-000000000092";
  const otherLine = "Arm, Elbow, Wrist or Ribs (Other Fracture)\t20%";
  const certPages = [`Kestrel Assurance Ltd\n${product.toUpperCase()} - CERTIFICATE\nInsured person\tSum Insured\n${NAME}\tS$600,000`,
    `BENEFIT 2: GROUP PERSONAL ACCIDENT\nE. Simple Fracture or Other Fracture\tCompensation (% of Sum Insured)\n${otherLine}`];
  const armLine = "Arm , Elbow, Wrist or Ribs\t25%";
  const psPages = ["Product Summary", ["Insurance Benefits (continued)", "\u2022\tSimple Fracture due to Accident", "If an Insured Person sustains a Simple Fracture, we will pay the amount below:",
    "Simple Fracture Benefit Limit: S$5,000", "Schedule\tCompensation", "(% of S$5,000)", "Hip\t75%", "#", armLine].join("\n")];
  const doc = (id: string, name: string, role: string, pages: string[]): Household["documents"][number] => ({ policyId: id, name, insurer: "Kestrel Assurance Ltd", productName: product,
    policyNumber: null, documentType: null, documentRole: role as never, effectiveDate: null, expiryDate: null, uploadedAt: "2026-10-01", uploadedFor: null, linkedPeople: [NAME],
    supersededAt: null, processingStatus: "ready", pages: pages.map((text, i) => ({ page: i + 1, text })) });
  const cert = doc(DOC, "Benefit Summary.pdf", "personal_schedule", certPages), ps = doc(DOC2, "Product Summary.pdf", "product_summary", psPages);
  const house: Household = { accountId: ACC, members: [{ name: NAME, relationship: "self" }], documents: [cert, ps] };
  const family: FamilyMember[] = [{ id: "m0", display_name: NAME, relationship: "self" }];
  const meta = { product, insurer: "Kestrel Assurance Ltd", namedPeople: [NAME], plan: null, periodFrom: null, periodTo: null };
  const a = checkReading({ id: DOC, name: cert.name, readable: true, pages: cert.pages }, { document: { kind: "personal_proof", ...meta },
    covers: [{ person: NAME, product, cover: product, plan: null, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null, asOf: null,
      startDate: null, endDate: null, page: 1, sumInsured: 600000, quote: `${NAME}\tS$600,000` }],
    benefits: [ben(stored ? { section: "BENEFIT 2: GROUP PERSONAL ACCIDENT", benefit: "E. Arm, Elbow, Wrist or Ribs (Other Fracture)", pays: "percent", value: 20, percentOf: "sum_insured", quote: otherLine }
      : live ? { section: "BENEFIT 2: GROUP PERSONAL ACCIDENT", benefit: "E. Simple Fracture or Other Fracture: Arm, Elbow, Wrist or Ribs (Other Fracture)", pays: "percent", value: 20, percentOf: "sum_insured", quote: otherLine }
      : { section: "BENEFIT 2: GROUP PERSONAL ACCIDENT: E. Simple Fracture or Other Fracture", benefit: "Arm, Elbow, Wrist or Ribs (Other Fracture)", pays: "percent", value: 20, percentOf: "sum_insured", quote: otherLine })] } as never);
  const b = checkReading({ id: DOC2, name: ps.name, readable: true, pages: ps.pages }, { document: { kind: "scheme_terms", ...meta, namedPeople: [] }, covers: [],
    benefits: [ben(unnamed ? { section: "Insurance Benefits (continued)", benefit: "Arm, Elbow, Wrist or Ribs", pays: "percent", value: 25, percentOf: "fixed_amount", baseAmount: 5000, baseQuote: "% of S$5,000", quote: armLine }
      : live ? { section: "Group Personal Accident", benefit: "Simple Fracture due to Accident: Arm, Elbow, Wrist or Ribs", pays: "percent", value: 25, percentOf: "fixed_amount", baseAmount: 5000, baseQuote: "% of S$5,000", quote: marked ? "#\nArm , Elbow, Wrist or Ribs 25%" : armLine }
      : { section: "Simple Fracture due to Accident", benefit: "Arm, Elbow, Wrist or Ribs", pays: "percent", value: 25, percentOf: "other", quote: armLine })] } as never);
  const key = coverKeyOf({ product, cover: product, plan: null, riderOf: null });
  const links = [...a.benefits.map((x) => sectionKeyOf(DOC, x)), ...b.benefits.map((x) => sectionKeyOf(DOC2, x))].map((section) => ({ section, cover: key, why: "the scheme's benefits" }));
  const table = assembleTable([a, b], family, links, [], NOW);
  return { house, rows: chatRows(table, house) };
}
test("live shape: the two documents' kinds side by side, S$1,250 worked out from the table's own limit, smaller first", () => {
  const h = twoDocuments();
  const simple = h.rows.find((r) => /Simple Fracture due to Accident/.test(r.section ?? ""));
  assert.ok(simple, h.rows.map((r) => `${r.section}: ${r.benefit}`).join(" | "));
  assert.equal(simple.figure.kind, "worked_out");
  const a = answer(h, "Rowan broke his arm in an accident and was in hospital for 5 days. What can he claim?", [/Other Fracture\)/]);
  assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"]);
  assert.match(a.question, /Which kind of fracture did Rowan Hartley have: "Simple Fracture" or "Other Fracture"\?/);
  const said = answer(h, "It was a simple fracture.", [/Other Fracture\)/], null, ["Rowan broke his arm in an accident and was in hospital for 5 days. What can he claim?"]);
  assert.deepEqual(said.amounts, ["S$1,250"]);
  assert.doesNotMatch(said.question, /Which kind/);
});
test("launch pass 22 Dec, as stored: a list letter and the numbered cover heading above the other-fracture row are not its bones", () => {
  const h = twoDocuments(false, false, false, true);
  const first = "Desmond broke his arm. He was in hospital for 5 days. What can he claim?".replace("Desmond", "Rowan");
  const a = answer(h, first, [/Other Fracture\)/], "When did the accident happen, and was an ambulance used?");
  assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"]);
  assert.ok(a.points.some((p) => /^Arm, Elbow, Wrist or Ribs: this amount is for what the policy calls "Simple Fracture"/.test(p)), a.points.join(" | "));
  assert.match(a.question, /Which kind of fracture did Rowan Hartley have: "Simple Fracture" or "Other Fracture"\?/);
  for (const rowsGiven of [[/Other Fracture\)/], [/Other Fracture\)/, /^Simple Fracture due to Accident: Arm/]]) {
    const said = answer(h, "It was a simple fracture.", rowsGiven, null, [first]);
    assert.deepEqual(said.amounts, ["S$1,250"]);
  }
});
test("once the kind is settled, a model point weighing the kinds is left out; before, it stays (live recheck 22 Dec, C5)", () => {
  const h = twoDocuments(false, false, false, true);
  const other = h.rows.find((r) => /Other Fracture\)/.test(r.benefit))!;
  const card = { kind: "amount", text: "x", person: NAME, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null,
    row: other.id, rowBenefit: other.benefit, eventFit: "on_list", waiting: null, period: { from: "", to: "", eventOn: "" }, multiplierNote: "" };
  const point = (text: string, kind = "uncertainty") => ({ ...card, kind, text, row: null, rowBenefit: "", eventFit: null });
  const doubt = ["The Benefit Summary lists it as a simple or other fracture on the full sum insured. The two figures differ and the insurer confirms which applies.",
    "Which one applies depends on the case: an other fracture pays more."];
  const keep = ["Recuperation is paid after a 24-hour stay.", "The fracture must be confirmed by X-ray.",
    // TE2 on #1119: a second injury's open question, how the insurer decides the kind, a neutral "differ".
    "For the hip fracture, it depends on the case whether it counts as a simple or other fracture.",
    "The insurer decides from the medical report whether it is a simple or other fracture.",
    "Fracture amounts differ by bone, as the table shows.", "As a simple fracture, the insurer confirms which bone category applies."];
  const texts = (question: string, earlier: string[]) => ((amountsFromRows({ bottomLine: "q", nextSteps: [], question: null, statements: [card, ...doubt.map((t) => point(t)), ...keep.map((t) => point(t, "fact"))] },
    h.rows, h.house, NOW, question, earlier, false).json as { statements: { text: string }[] }).statements.map((x) => x.text));
  const first = "Rowan broke his arm. What can he claim?";
  const before = texts(first, []);
  for (const t of [...doubt, ...keep]) assert.ok(before.includes(t), t);
  const after = texts("It was a simple fracture.", [first]);
  for (const t of doubt) assert.ok(!after.includes(t), t);
  for (const t of keep) assert.ok(after.includes(t), t);
  // A general caveat stays (Critic LOW on #1119).
  assert.ok(((amountsFromRows({ bottomLine: "q", nextSteps: [], question: null, statements: [card, point("Whether a fracture benefit is paid depends on the case; the insurer decides.")] },
    h.rows, h.house, NOW, "It was a simple fracture.", [first], false).json as { statements: { text: string }[] }).statements.some((x) => /depends on the case/.test(x.text))));
});
test("a capitalised body heading stays part of the bones (TE2 on #1114)", () => {
  const h = twoDocuments(false, false, false, true);
  const base = h.rows.find((r) => /Other Fracture\)/.test(r.benefit))!;
  const mk = (id: string, section: string, benefit: string, amount: number) => ({ ...base, id, section, benefit, figure: { kind: "printed", amount, currency: "SGD", unit: "lump_sum" } }) as typeof base;
  const rows = [mk("U1", "SKULL", "Vault (Other Fracture)", 9000), mk("L1", "PELVIS", "Vault (Simple Fracture)", 1000)];
  const statements = [{ kind: "amount", text: "x", person: NAME, document: null, quote: null, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null,
    row: "U1", rowBenefit: "Vault (Other Fracture)", eventFit: "on_list", waiting: null, period: { from: "", to: "", eventOn: "" }, multiplierNote: "" }];
  const out = amountsFromRows({ bottomLine: "q", nextSteps: [], question: null, statements }, rows, h.house, NOW, "It was a simple fracture.", ["Rowan broke his arm."], false);
  // The lower limb's simple row is never brought in as the upper limb's alternative, and the upper limb's row is not ruled out by it.
  assert.ok(!Object.keys(out.report.cards ?? {}).includes("L1"), JSON.stringify(out.report.cards));
  // Critic on #1114: a generic row name under capitalised body headings ("SKULL: Fracture (Simple Fracture)", "FOOT: Fracture
  // (Other Fracture)") is two bones; after "it was simple" the foot's row is never pulled in or ruled out for the skull.
  const two = [mk("S1", "SKULL", "Fracture (Simple Fracture)", 1000), mk("F1", "FOOT", "Fracture (Other Fracture)", 9000)];
  const foot = amountsFromRows({ bottomLine: "q", nextSteps: [], question: null, statements: [{ ...statements[0], row: "F1", rowBenefit: "Fracture (Other Fracture)" }] }, two, h.house, NOW, "It was a simple fracture.", ["Rowan broke his foot."], false);
  assert.deepEqual(Object.keys(foot.report.cards ?? {}), ["F1"], JSON.stringify(foot.report));
});
test("launch pass 22 Dec: a row whose name prints no kind takes the kind its page prints above its table", () => {
  const h = twoDocuments(false, false, true);
  const arm = h.rows.find((r) => r.benefit === "Arm, Elbow, Wrist or Ribs" && r.section === "Insurance Benefits (continued)");
  assert.ok(arm, h.rows.map((r) => `${r.section}: ${r.benefit}`).join(" | "));
  const first = "Rowan broke his arm in an accident and was in hospital for 5 days. What can he claim?";
  const a = answer(h, first, [/Other Fracture\)/], "When did the accident happen, and was an ambulance used?");
  assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"]);
  assert.ok(a.points.some((p) => /Arm, Elbow, Wrist or Ribs: this amount is for what the policy calls "Simple Fracture"/.test(p)), a.points.join(" | "));
  assert.match(a.question, /Which kind of fracture did Rowan Hartley have: "Simple Fracture" or "Other Fracture"\?/);
  for (const reply of ["It was a simple fracture.", "Simple"]) {
    const said = answer(h, reply, [/Other Fracture\)/, /^Insurance Benefits \(continued\): Arm/], null, [first]);
    assert.deepEqual(said.amounts, ["S$1,250"], reply);
  }
  const other = answer(h, "It was an other fracture.", [/Other Fracture\)/, /^Insurance Benefits \(continued\): Arm/], null, [first]);
  assert.deepEqual(other.amounts, ["S$120,000"]);
});
test("kindAbove: the nearest heading naming one kind; two kinds, a bare fracture line or no line settle nothing", () => {
  const page = (above: string[]) => [...above, "Schedule\tCompensation", "Hip\t75%", "Arm , Elbow, Wrist or Ribs\t25%"].join("\n");
  assert.equal(kindAbove(page(["Simple Fracture Benefit Limit: S$5,000"]), "Arm , Elbow, Wrist or Ribs\t25%"), "simple");
  assert.equal(kindAbove(page(["\u2022\tCompound Fracture due to Accident"]), "#\nArm, Elbow, Wrist or Ribs 25%"), "compound");
  assert.equal(kindAbove(page(["Simple Fracture due to Accident", "Other Fracture means a fracture that is not a Simple Fracture."]), "Arm , Elbow, Wrist or Ribs\t25%"), null);
  assert.equal(kindAbove(page(["Simple Fracture due to Accident", "Fracture Benefit"]), "Arm , Elbow, Wrist or Ribs\t25%"), null);
  assert.equal(kindAbove(page(["Simple Fracture due to Accident", "Hip (Other Fracture)\t30%"]), "Arm , Elbow, Wrist or Ribs\t25%"), "simple");
  assert.equal(kindAbove(page(["Simple Fracture due to Accident", ...Array(12).fill("Wording line")]), "Arm , Elbow, Wrist or Ribs\t25%"), null);
  assert.equal(kindAbove(page(["Simple Fracture due to Accident"]), "Leg 40%"), null);
  // The same bone line under two tables (Critic MED, TE2 HIGH on #1110): no kind, in either order.
  for (const tables of [["\u2022 Simple Fracture due to Accident", "Arm 25%", "\u2022 Other Fracture", "Arm 25%"], ["Other Fracture Benefit Limit: S$120,000", "Skull 25%", "Simple Fracture Benefit Limit: S$5,000", "Skull 25%"]]) {
    assert.equal(kindAbove(tables.join("\n"), tables[1]), null, tables.join(" / "));
    assert.equal(kindAbove(tables.join("\n"), "Arm , Elbow"), null);
  }
  // Another benefit's heading ends the search (TE2 MED); a list of kinds with their own figures is not a heading (Critic LOW).
  assert.equal(kindAbove(["Simple Fracture Benefit Limit: S$5,000", "Arm 25%", "Dislocation Benefit Limit: S$3,000", "Shoulder 20%"].join("\n"), "Shoulder 20%"), null);
  assert.equal(kindAbove(["Simple Fracture Benefit Limit: S$5,000", "Arm 25%", "Dislocation Benefit Limit: S$3,000", "Shoulder 20%"].join("\n"), "Arm 25%"), "simple");
  assert.equal(kindAbove(["Simple Fracture\t5,000", "Other Fracture\t120,000", "Arm, Elbow\t25%"].join("\n"), "Arm, Elbow\t25%"), null);
  // TE2 on #1110: another treatment's heading ends it; a grouping of body parts does not.
  assert.equal(kindAbove(["Simple Fracture Benefit Limit: S$5,000", "Arm 25%", "Outpatient Treatment", "Physiotherapy 10%"].join("\n"), "Physiotherapy 10%"), null);
  assert.equal(kindAbove(["Simple Fracture Benefit Limit: S$5,000", "Upper limbs", "Arm 25%"].join("\n"), "Arm 25%"), "simple");
});
test("a settled kind is for this injury and person only, and is taken back by any doubt or other kind (Critic on #520)", () => {
  const M = ["Rowan Hartley", "Amy Hartley-Lim", "Charmaine Ong", "Desmond Tan"];
  const k = (msgs: string[]) => kindSettled(msgs, M)?.kind ?? null;
  assert.equal(k(["Rowan broke his arm.", "It was a simple fracture."]), "simple");
  assert.equal(k(["Desmond broke his arm.", "It was a simple fracture.", "Sorry, actually it was Charmaine, not Desmond."]), "simple");
  assert.deepEqual([...kindSettled(["Desmond broke his arm.", "It was a simple fracture.", "Sorry, actually it was Charmaine, not Desmond."], M)!.whose!], ["Charmaine Ong"]);
  for (const later of ["He also hurt his wrist in the fall.", "Desmond broke his arm too.", "Sorry, I meant other.", "Actually the doctor now says it's compound.",
    "Not sure actually, could be other.", "Wait, no."]) assert.equal(k(["Desmond broke his arm.", "Simple", later]), null, later);
  assert.equal(k(["Rowan had a simple fracture last year. Now Amy broke her arm."]), null);
  // A person added is never a swap: the kind stays the told person's (Critic on #520, re-review 3).
  for (const added of ["Actually Amy was in the accident too.", "It was Amy as well.", "Amy and Rowan both.", "Amy was there, not just Rowan.", "To be clear, it was Rowan, not Amy.", "Not Amy, Rowan."]) {
    const st = kindSettled(["Rowan broke his arm.", "Simple", added], M);
    assert.ok(!st || ([...(st.whose ?? [])].join() === "Rowan Hartley"), `${added}: ${JSON.stringify(st && [...(st.whose ?? [])])}`);
  }
  assert.deepEqual([...kindSettled(["Rowan broke his arm.", "Simple", "I meant Amy."], M)!.whose!], ["Amy Hartley-Lim"]);
  assert.deepEqual([...kindSettled(["Rowan broke his arm.", "Simple", "It was Amy instead of Rowan."], M)!.whose!], ["Amy Hartley-Lim"]);
  // Live recheck 23 Dec: the swap and the kind in one message settle the kind for the new person.
  const one = kindSettled(["Desmond broke his arm.", "Sorry, actually it was Charmaine, not Desmond. It was a simple fracture."], M);
  assert.equal(one?.kind, "simple"); assert.deepEqual([...one!.whose!], ["Charmaine Ong"]);
  assert.deepEqual([...kindSettled(["Rowan broke his arm.", "I meant Amy. Simple."], M)!.whose!], ["Amy Hartley-Lim"]);
  // Never when either part fails alone: a person added, a doubt, a question, or another sentence.
  for (const m of ["Amy was there too. It was a simple fracture.", "Maybe it was Charmaine, not Desmond. It was a simple fracture.",
    "It was Charmaine, not Desmond. Was it a simple fracture?", "It was Charmaine, not Desmond. Not sure. It was a simple fracture."])
    assert.equal(kindSettled(["Desmond broke his arm.", m], M), null, m);
  // A person added later is not settled: the kind stays the told person's.
  assert.deepEqual([...kindSettled(["Amy broke her arm.", "Simple", "Rowan was in the same accident."], M)!.whose!], ["Amy Hartley-Lim"]);
});
test("a settled kind leaves another person's amounts alone", () => {
  const a = answer(both(), "And Rowan? Same accident.", [/Other Fracture/], null, ["Amy broke her arm.", "Simple"]);
  assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"]);
  assert.match(a.question, /Which kind/);
  const b = answer(both(), "Rowan was in the same accident.", [/Other Fracture/], null, ["Amy broke her arm.", "Simple"]);
  assert.deepEqual(b.amounts, ["S$1,250", "S$120,000"]);
});
test("a swap and the kind in one message settle the kind for the new person: no second ask (live recheck 23 Dec)", () => {
  const h = both();
  const two = { ...h, house: { ...h.house, members: [...h.house.members, { name: "Amy Hartley-Lim", relationship: "spouse" }] } } as typeof h;
  const a = answer(two, "Sorry, actually it was Rowan, not Amy. It was a simple fracture.", [/Other Fracture/], null, ["Amy broke her arm in an accident. What can she claim?"]);
  assert.deepEqual(a.amounts, ["S$1,250"]);
  assert.doesNotMatch(a.question, /Which kind/);
  // A doubt in the same message settles nothing: both amounts and the question stay.
  const b = answer(two, "Maybe it was Rowan, not Amy. It was a simple fracture.", [/Other Fracture/], null, ["Amy broke her arm in an accident. What can she claim?"]);
  assert.ok(b.amounts.includes("S$120,000"), b.amounts.join());
});
test("once the kind is settled, the opening never says the documents list the amount differently (live recheck 23 Dec)", () => {
  const told = ["Rowan broke his arm in an accident. What can he claim?"];
  const open = "The two Kestrel documents list the fracture amount differently. Rowan's broken arm is covered by the fracture benefit.";
  const a = answer(both(), "It was a simple fracture.", [/Other Fracture/], null, told, open);
  assert.deepEqual(a.amounts, ["S$1,250"]);
  assert.doesNotMatch(a.bottom, /differently/, a.bottom);
  assert.match(a.bottom, /covered by the fracture benefit/);
  // Critic on #1267: a sentence carrying a figure, a condition or a real distinction stays.
  for (const keep of ["The fracture benefit differs by plan: S$1,250 under Plan A and S$2,500 under Plan B.", "The fracture amount differs if the injury needs surgery: S$2,000 instead of S$1,250.",
    "The fracture amount differs for children under 12.", "A fracture of the skull is paid differently from one of the arm.", "Different amounts apply to a fracture caused by an accident and one caused by illness.",
    "Fracture amounts differ between the two policies, so the higher one applies once you claim from both.", "The two documents list the fracture amount differently for children.",
    "The two documents print the fracture amount differently in the first policy year.", "The policies list the fracture amount differently after the waiting period.",
    "The schedules show the fracture amount differently once you are admitted to hospital.", "The policies state the fracture amount differently at older ages.",
    "The documents list the fracture amount differently while abroad.", "Your policy lists the fracture amount differently in a car accident.",
    "In the first year, the documents list the fracture amount differently.", "Abroad the documents list the fracture amount differently.",
    "Overseas policies list the fracture amount differently.", "In hospital the policies list the fracture amount differently.", "Children's policies list the fracture amount differently."]) {
    const k = answer(both(), "It was a simple fracture.", [/Other Fracture/], null, told, `${keep} Rowan's broken arm is covered by the fracture benefit.`);
    assert.ok(k.rawBottom.includes(keep), keep);
  }
  for (const drop of ["The two Kestrel documents list the fracture amount differently.", "Kestrel Assurance documents list the fracture amount differently.", "The two policies print the fracture amount differently.", "The documents' fracture amounts differ.", "They show the fracture amount differently."]) {
    const d = answer(both(), "It was a simple fracture.", [/Other Fracture/], null, told, `${drop} Rowan's broken arm is covered by the fracture benefit.`);
    assert.ok(!d.rawBottom.includes(drop), drop);
  }
  // Unsettled: the opening stays as written, both amounts shown.
  const b = answer(both(), "Rowan broke his arm in an accident. What can he claim?", [/Other Fracture/], null, [], open);
  assert.match(b.bottom, /differently/);
  // Only that sentence goes: an opening that is only it stays.
  const c = answer(both(), "It was a simple fracture.", [/Other Fracture/], null, told, "The two Kestrel documents list the fracture amount differently.");
  assert.match(c.bottom, /differently/);
});
test("bones under different headings stay apart: a leg's simple fracture is never the arm's (Critic on #520, NEW-HIGH 2)", () => {
  const h = household(["Fracture of Leg: Simple Fracture: Lump sum\tS$2,000", "Fracture of Arm: Other Fracture: Lump sum\t20% of the Sum Insured"], [
    ben({ section: "Fracture of Leg: Simple Fracture", benefit: "Lump sum", pays: "amount", value: 2000, currency: "SGD", quote: "Fracture of Leg: Simple Fracture: Lump sum\tS$2,000" }),
    ben({ section: "Fracture of Arm: Other Fracture", benefit: "Lump sum", pays: "percent", value: 20, percentOf: "sum_insured", quote: "Fracture of Arm: Other Fracture: Lump sum\t20% of the Sum Insured" })]);
  const a = answer(h, "It was a simple fracture.", [/Fracture of Arm/], null, ["Rowan broke his arm. What can he claim?"]);
  assert.deepEqual(a.amounts, ["S$120,000"]);
});
test("DC's stored shape (coverage capture 17 Nov): the table's own S$1,250 record is paired with the Other Fracture row; no heading rule needed", () => {
  const h = twoDocuments(true);
  const simple = h.rows.find((r) => /Simple Fracture due to Accident/.test(r.benefit));
  assert.ok(simple && simple.figure.kind === "worked_out" && simple.figure.amount === 1250, JSON.stringify(simple?.figure));
  for (const asked of [[/Other Fracture\)/], [/Simple Fracture due to Accident/], [/Other Fracture\)/, /Simple Fracture due to Accident/]]) {
    const a = answer(h, "Rowan broke his arm in an accident and was in hospital for 5 days. What can he claim?", asked);
    assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"], String(asked));
    assert.match(a.question, /Which kind of fracture/);
  }
  assert.deepEqual(answer(h, "It was a simple fracture.", [/Other Fracture\)/], null, ["Rowan broke his arm in an accident. What can he claim?"]).amounts, ["S$1,250"]);
});
test("DC's stored quote opens on the table's footnote mark line (\"#\" above the row, live 17 Nov C4): S$1,250 is still shown", () => {
  const h = twoDocuments(true, true);
  const simple = h.rows.find((r) => /Simple Fracture due to Accident/.test(r.benefit));
  assert.ok(simple && simple.figure.kind === "worked_out" && simple.figure.amount === 1250 && /^#\n/.test(simple.source.excerpt), JSON.stringify(simple?.source));
  const told = ["Rowan broke his arm in an accident and was in hospital for 5 days. What can he claim?"];
  const first = answer(h, told[0], [/Other Fracture\)/]);
  assert.deepEqual(first.amounts, ["S$1,250", "S$120,000"]);
  assert.match(first.question, /Which kind of fracture/);
  assert.deepEqual(answer(h, "It was a simple fracture.", [/Other Fracture\)/], null, told).amounts, ["S$1,250"]);
});
test("a mark line is read past only into the quote's own next line, and only to that line's own percentage", () => {
  const h = twoDocuments(true);
  const ps = h.house.documents.findIndex((d) => d.name === "Product Summary.pdf");
  const said = (quote: string, percent: number) => {
    const raw = { bottomLine: "x", nextSteps: [], question: null, statements: [{ kind: "amount", text: "Simple Fracture due to Accident: Arm, Elbow, Wrist or Ribs", person: NAME,
      document: `D${ps + 1}`, quote, amount: null, percentOf: { percent, baseAmount: "S$5,000" }, conditions: [], alternativeGroup: null, perDay: null, ofBill: null }] };
    const { answer: a } = verifyAnswer(h.house, readModelAnswer(raw)!, ["What does an arm fracture pay?"]);
    return (a.statements ?? []).filter((s) => s.amount).map((s) => s.amount!.text);
  };
  assert.deepEqual(said("#\nArm , Elbow, Wrist or Ribs 25%", 25), ["S$1,250"]);
  // The row after the mark prints another share: refused, as before.
  assert.deepEqual(said("#\nArm , Elbow, Wrist or Ribs 25%", 75), []);
  // A quote of the mark alone, or of the row above and the mark, is not the row.
  assert.deepEqual(said("Hip 75% #", 25), []);
});
test("rowFractureKind: a closing kind bracket, or one kind in the name; two kinds with no bracket is none", () => {
  assert.equal(rowFractureKind("Simple Fracture or Other Fracture: Arm, Elbow, Wrist or Ribs (Other Fracture)"), "other");
  assert.equal(rowFractureKind("Simple Fracture due to Accident: Arm, Elbow, Wrist or Ribs"), "simple");
  assert.equal(rowFractureKind("Simple or Compound Fracture: Wrist (Compound)"), "compound");
  assert.equal(rowFractureKind("Simple Fracture or Other Fracture: Arm"), null);
  assert.equal(rowFractureKind("Fracture of the Hip"), null);
  assert.equal(rowFractureKind("Hospital cash (Other)"), null);
  assert.equal(rowFractureKind("Accidental Fracture (Other)"), null);
});
test("kindsSaid: only a kind said of the fracture itself", () => {
  assert.deepEqual([...kindsSaid("He had a simple fracture of the wrist")], ["simple"]);
  assert.deepEqual([...kindsSaid("it was a compound break")], ["compound"]);
  assert.deepEqual([...kindsSaid("the fracture was simple")], ["simple"]);
  assert.deepEqual([...kindsSaid("He broke his arm. Any other benefits?")], []);
});
test("live walk 17 Nov shape: no kind said, two kinds printed: both amounts as alternatives, smaller first, each named, one question", () => {
  for (const asked of [[/Other Fracture/, /^Simple Fracture: /], [/Other Fracture/]]) {
    const a = answer(both(), "Rowan broke his arm in an accident. What can he claim?", asked);
    assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"], String(asked));
    assert.ok(a.points.some((t) => /this amount is for what the policy calls "Other Fracture"/.test(t)), a.points.join(" | "));
    assert.ok(a.points.some((t) => /this amount is for what the policy calls "Simple Fracture"/.test(t)), a.points.join(" | "));
    assert.match(a.question, /Which kind of fracture did Rowan Hartley have: "Simple Fracture" or "Other Fracture"\?/);
  }
});
test("a kind said in passing only puts its card first; a kind given as the answer shows only its amount (live 17 Nov, Critic on #520)", () => {
  const passing = answer(both(), "Rowan had a simple fracture of his arm. What can he claim?", [/Other Fracture/, /^Simple Fracture: /]);
  assert.deepEqual(passing.amounts, ["S$1,250", "S$120,000"]);
  const other = answer(both(), "Rowan had an other fracture of his arm. What can he claim?", [/Other Fracture/]);
  assert.deepEqual(other.amounts, ["S$120,000", "S$1,250"]);
  const told = ["Rowan broke his arm. What can he claim?"];
  for (const q of ["Simple", "It was simple.", "It was a simple fracture.", "just a simple one"]) {
    const a = answer(both(), q, [/Other Fracture/], null, told);
    assert.deepEqual(a.amounts, ["S$1,250"], q);
    assert.ok(a.points.some((t) => /"Simple Fracture", the kind you described/.test(t)), a.points.join(" | "));
    assert.doesNotMatch(a.question, /Which kind/);
  }
  assert.deepEqual(answer(both(), "Other", [/Other Fracture/], null, told).amounts, ["S$120,000"]);
  // Anything more than the answer, or about another time or person, settles nothing: both amounts stay, with the question.
  for (const q of ["The X-ray doesn't look like a simple fracture.", "The doctor ruled out a simple fracture.", "Last year he had a simple fracture of his leg.",
    "His sister had a simple fracture once.", "My sister had a simple fracture last month.", "Does the simple fracture benefit cover it?",
    "How much would he get for a simple fracture?", "Simple fracture was ruled out by the X-ray.", "A simple fracture? No.", "A simple fracture was unlikely.", "Not simple."]) {
    const a = answer(both(), q, [/Other Fracture/], null, told);
    assert.equal(a.amounts.length, 2, q);
    assert.ok(!a.points.some((t) => /the kind you described/.test(t)), q);
  }
});
test("a kind said carries across a correction of who it was, not to a new injury (live 17 Nov)", () => {
  const earlier = ["My brother broke his arm in an accident. What can he claim?", "It was a simple fracture."];
  assert.deepEqual(answer(both(), "Sorry, actually it was Rowan, not his brother.", [/Other Fracture/], null, earlier).amounts, ["S$1,250"]);
  const again = answer(both(), "Rowan broke his arm too in the same accident.", [/Other Fracture/], null, [...earlier, "Sorry, actually it was his brother."]);
  assert.deepEqual(again.amounts, ["S$1,250", "S$120,000"]);
  assert.match(again.question, /Which kind of fracture/);
  assert.deepEqual([...kindsForInjury([...earlier, "Rowan broke his arm too."])], []);
  assert.deepEqual([...kindsForInjury(earlier)], ["simple"]);
});
test("a kind the documents do not print says nothing: both as alternatives", () => {
  const a = answer(both(), "Rowan had a compound fracture of his arm. What can he claim?", [/Other Fracture/]);
  assert.deepEqual(a.amounts, ["S$1,250", "S$120,000"]);
});
test("Critic #518 H1: same-label cards keep their own kind's point, smaller first", () => {
  const h = household(["Simple Fracture: Arm\tS$1,000", "Other Fracture: Arm\tS$5,000"], [
    ben({ section: "Simple Fracture", benefit: "Arm", pays: "amount", value: 1000, currency: "SGD", quote: "Simple Fracture: Arm\tS$1,000" }),
    ben({ section: "Other Fracture", benefit: "Arm", pays: "amount", value: 5000, currency: "SGD", quote: "Other Fracture: Arm\tS$5,000" })]);
  const a = answer(h, "Rowan broke his arm. What can he claim?", [/^Other Fracture: /]);
  assert.deepEqual(a.amounts, ["S$1,000", "S$5,000"]);
  const kinds = a.points.filter((t) => /this amount is for/.test(t)).map((t) => /"(\w+) Fracture"/.exec(t)![1]);
  assert.deepEqual(kinds, ["Simple", "Other"]);
});
test("Critic #518 H2, H3: a denied or unsure kind is not said", () => {
  for (const q of ["It was not a simple fracture.", "It was not just a simple break.", "I don't know if it was a simple fracture or not.",
    "Not sure whether it was a simple fracture.", "Was it a simple fracture or an other fracture?"]) {
    assert.deepEqual([...kindsSaid(q)], [], q);
    assert.deepEqual(answer(both(), `Rowan broke his arm. ${q}`, [/Other Fracture/]).amounts, ["S$1,250", "S$120,000"], q);
  }
});
test("Critic #518 M1, M2: kinds and alternatives are per bones", () => {
  const h = household([OTHER, SIMPLE, "Compound Fracture: Skull\tS$50,000"], [
    ben({ section: "Simple Fracture or Other Fracture", benefit: "Arm, Elbow, Wrist or Ribs (Other Fracture)", pays: "percent", value: 20, percentOf: "sum_insured", quote: OTHER }),
    ben({ section: "Simple Fracture", benefit: "Arm, Elbow, Wrist or Ribs", pays: "amount", value: 1250, currency: "SGD", quote: SIMPLE }),
    ben({ section: "Compound Fracture", benefit: "Skull", pays: "amount", value: 50000, currency: "SGD", quote: "Compound Fracture: Skull\tS$50,000" })]);
  const a = answer(h, "Rowan broke his arm and fractured his skull. What can he claim?", [/Other Fracture/, /Skull/]);
  assert.ok(a.amounts.includes("S$50,000"), a.amounts.join(" "));
  assert.doesNotMatch(a.question, /Compound/);
  assert.match(a.question, /"Simple Fracture" or "Other Fracture"/);
});
test("one kind printed only: the amount as before", () => {
  const h = household([OTHER.replace("(Other Fracture)", "")], [ben({ section: "Fracture", benefit: "Arm, Elbow, Wrist or Ribs", pays: "percent", value: 20, percentOf: "sum_insured", quote: OTHER.replace("(Other Fracture)", "") })]);
  assert.deepEqual(answer(h, "Rowan broke his arm. What can he claim?", [/Arm/]).amounts, ["S$120,000"]);
});
test("the kind of fracture is asked before another question (launch pass 22 Dec); a model question about the kind is kept", () => {
  // Was (until 22 Dec): the model's own question was kept. The kind decides between the amounts shown, so it is asked first.
  const a = answer(both(), "Rowan broke his arm in an accident. What can he claim?", [/Other Fracture/], "Was Rowan admitted to hospital?");
  assert.match(a.question, /^Which kind of fracture did Rowan Hartley have/);
  const own = answer(both(), "Rowan broke his arm in an accident. What can he claim?", [/Other Fracture/], "Was Rowan's fracture simple, or another kind?");
  assert.equal(own.question, "Was Rowan's fracture simple, or another kind?");
  // No kinds waiting: the model's question stands.
  const settled = answer(both(), "It was a simple fracture.", [/Other Fracture/], "Was Rowan admitted to hospital?", ["Rowan broke his arm in an accident. What can he claim?"]);
  assert.match(settled.question, /admitted/);
});

console.log(`fracture-kind: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(`FAIL ${f}`);
if (failures.length) process.exit(1);
