/** Scripted tests for Coverage's summary of a cover (lib/benefit-table/headline.ts): which rows lead the card, how each
 * amount is worded, and the grouping of the full list. Synthetic rows only.
 *   npm run benefit-table:headline-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bySection, hidesNoSumLine, keyBenefits, LONG_CONDITION, MAX_KEY, MAX_KEY_AS_CHARGED, rowDetail, shortFigure, splitRowDetail, type SummaryRow } from "@/lib/benefit-table/headline";
import { kindsOfTable } from "@/components/cover-kinds";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}

const row = (benefit: string, o: Partial<SummaryRow> = {}): SummaryRow => ({ benefit, section: null, pays: "amount",
  figure: { kind: "printed", amount: 1000, currency: "SGD", unit: "lump_sum" }, qualifier: null, fromDay: null, maxDays: null, conditions: [], ...o });
const amount = (benefit: string, n: number, o: Partial<SummaryRow> = {}) => row(benefit, { figure: { kind: "printed", amount: n, currency: "SGD", unit: "lump_sum" }, ...o });
const charged = (benefit: string) => row(benefit, { pays: "as_charged", figure: { kind: "none", why: "paid as charged, no limit printed on this row" } });
const names = (rows: SummaryRow[]) => keyBenefits(rows).map((i) => rows[i].benefit);

test("Coverage folds the rest under 'All N benefits': shown only when rows exceed the key rows, N counts every row, the table lists every row, and print opens it", () => {
  const card = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(card, /const key=keyBenefits\(rows\)\.map\(i=>rows\[i\]\)/);
  // A cover whose only row restates its sum insured shows no list at all (#885), so the fold is guarded by that too.
  assert.match(card, /\{!restated&&rows\.length>key\.length\?<details className="cov-all"><summary>All \{plural\(rows\.length,"benefit"\)\}<\/summary>/);
  assert.match(card, /<tbody>\{bySection\(rows\)\.map\(g=>\[/, "the All table is built from every row, key rows included");
  const css = readFileSync("app/globals.css", "utf8");
  // Only where the browser can open a closed details for print; elsewhere print shows what the screen shows (Critic, PR 877).
  assert.match(css, /@supports selector\(::details-content\) \{\n  @media print \{\n    \.cov-all::details-content \{ content-visibility: visible; display: block; \}\n    \.cov-all > summary \{ display: none; \}\n    \.cov-key:has\(~ \.cov-all\) \{ display: none; \}\n  \}\n\}/);
});
test("death, disability and critical illness lead, then ward and surgery, then the deductible, then the largest amounts", () => {
  const rows = [amount("Funeral expenses", 5000), amount("Skull", 5000), amount("Wrist", 1000), row("Deductible", { figure: { kind: "printed", amount: 3500, currency: "SGD", unit: "per_period", period: "year" } }),
    charged("Surgical fees"), amount("Accidental death", 250000), amount("Hip or thigh bone", 3000)];
  // Four lead since DC 15 Dec (Coverage cluttered); the rest open under "All N benefits".
  assert.deepEqual(names(rows), ["Accidental death", "Surgical fees", "Deductible", "Funeral expenses"]);
});
test("at most 4 key rows", () => {
  const rows = Array.from({ length: 20 }, (_, i) => amount(`Benefit ${i}`, 1000 + i));
  assert.equal(keyBenefits(rows).length, MAX_KEY);
  assert.equal(MAX_KEY, 4);
  assert.equal(names(rows)[0], "Benefit 19");
});
test("a cover that is mostly 'as charged' shows at most 3", () => {
  const rows = [charged("Ward and treatment"), charged("Intensive care unit"), charged("Surgical fees"), charged("Day surgery"), charged("Room and board"),
    charged("In-patient specialist"), charged("Surgeon's fees, second"), amount("Stroke rehabilitation", 2000)];
  assert.equal(keyBenefits(rows).length, MAX_KEY_AS_CHARGED);
  assert.equal(MAX_KEY_AS_CHARGED, 3);
});
test("a projection, a 'not covered' row, a row with no amount and a repeated name never lead", () => {
  const rows = [row("Death", { figure: { kind: "projected", amount: 900000, currency: "SGD", basis: "non_guaranteed", asOf: null } }),
    row("Critical illness", { pays: "not_covered", figure: { kind: "none", why: "printed as not covered" } }),
    row("Terminal illness", { pays: "words", figure: { kind: "none", why: "no figure printed" } }),
    charged("Cancer drug treatment"), amount("Wrist", 1000), amount("wrist", 2000)];
  assert.deepEqual(names(rows), ["wrist"]);
});
test("a row that prints no amount but a basis says the basis in its words; anything else keeps the plain reason (TE2 round 45 #4)", () => {
  const row = (excerpt: string, why = "no figure printed") => ({ benefit: "Own damage", section: null, pays: "words", figure: { kind: "none", why }, qualifier: null, fromDay: null, maxDays: null, conditions: [],
    source: { documentId: "d1", document: "Motor schedule", page: 1, excerpt } }) as unknown as SummaryRow;
  assert.deepEqual(shortFigure(row("Section 1 Own damage: Market value at the time of loss")), { text: "See the page", note: "pays the market value at the time of loss, as printed" });
  assert.equal(shortFigure(row("Own damage: Reinstatement basis")).note, "pays on a reinstatement basis, as printed");
  assert.equal(shortFigure(row("Own damage: New for old")).note, "pays on a new for old basis, as printed");
  assert.equal(shortFigure(row("Own damage: paid on the agreed value")).note, "pays the agreed value, as printed");
  // A tail naming whose it is is no qualifier (TE2 on PR 1014).
  assert.equal(shortFigure(row("Own damage: market value at the time of loss, for vehicle SBA1234X driven by Ngozi Okoro.")).note, "pays the market value at the time of loss, as printed");
  assert.equal(shortFigure(row("Own damage: Agreed value in respect of 12 Example Road")).note, "pays the agreed value, as printed");
  assert.equal(shortFigure(row("Own damage: Market Value, for Vehicle SBA1234X Driven By Ngozi Okoro")).note, "pays the market value, as printed");
  // A qualifier stays beside what it conditions: the page alone says these (Critic on PR 1014).
  for (const q of ["Own damage: market value or agreed value, whichever is lower", "Own damage: replacement value, subject to depreciation",
    "Own damage: market value at the time of loss, subject to the sum insured", "Own damage: market value, pro rata to the sum insured",
    "Own damage: reinstatement cost, if you rebuild within 12 months", "Own damage: reinstatement cost only where rebuilt",
    "Own damage: new for old for items under 5 years", "Contents: Reinstatement basis", "Own damage: market value, for vehicles over 10 years old",
    "Own damage: agreed value, for drivers aged 25 and above", "Own damage: market value for total loss only",
    "Own damage: market value, for accidents occurring in Singapore", "Own damage: market value, for accidents outside Malaysia", "Own damage: market value, for private use",
    "Own damage: market value, for named drivers", "Own damage: market value, for each vehicle insured", "Own damage: market value, for authorised repairers",
    "Own damage: Market Value, for Named Drivers", "Own damage: Market Value, for Private Use Only", "Own damage: Market Value, for Authorised Repairers",
    "Own damage: Market Value, for Accidents Occurring In Singapore", "Own damage: Market Value, for Malaysia",
    "Own damage: market value, in respect of Private Use Only", "Own damage: market value, in respect of Named Drivers", "Own damage: market value, in respect of Total Loss Only",
    "Own damage: market value, for vehicle SBA1234X driven by Ann Lee Only", "Own damage: market value, for vehicle SBA1234X driven by Ann Lee Within Malaysia"])
    assert.equal(shortFigure(row(q)).note, "no figure printed", q);
  for (const no of ["Own damage: up to market value", "Own damage: market value less excess S$600", "Market value not covered for vehicles over 10 years", "Own damage: 80% of market value", "Own damage: see schedule"])
    assert.equal(shortFigure(row(no)).note, "no figure printed", no);
  assert.equal(shortFigure(row("Own damage: market value", "printed as not covered")).note, "printed as not covered");
});
test("a waiting or survival period row shows its printed length, whole (TE2 round 47 #2)", () => {
  const row = (benefit: string, excerpt: string, why = "no figure printed") => ({ benefit, section: null, pays: "words", figure: { kind: "none", why }, qualifier: null, fromDay: null, maxDays: null, conditions: [],
    source: { documentId: "d1", document: "CI rider", page: 1, excerpt } }) as unknown as SummaryRow;
  assert.deepEqual(shortFigure(row("Waiting period", "Waiting period: 90 days from the rider start date")), { text: "See the page", note: "90 days from the rider start date, as printed" });
  assert.deepEqual(shortFigure(row("Survival period", "Survival Period | 14 days after diagnosis.")), { text: "See the page", note: "14 days after diagnosis, as printed" });
  assert.equal(shortFigure(row("Deferment period", "Deferment period - 3 months")).note, "3 months, as printed");
  assert.equal(shortFigure(row("Deferment period", "Deferred period: 4 weeks")).note, "4 weeks, as printed");
  // The row's own words after its label belong to the label (TE2 round 48 #2); other words never do.
  assert.equal(shortFigure(row("Waiting period for crowns and bridges", "Waiting period for crowns and bridges: 6 months")).note, "6 months, as printed");
  assert.equal(shortFigure(row("Waiting period", "Waiting period for crowns and bridges: 6 months")).note, "no figure printed");
  assert.equal(shortFigure(row("Waiting period for crowns", "Waiting period for crowns and bridges: 6 months")).note, "no figure printed");
  // A table row: only the length cell is taken.
  assert.equal(shortFigure(row("Waiting period", "Waiting period | 90 days | Critical Illness | 50,000")).note, "90 days, as printed");
  assert.equal(shortFigure(row("Waiting period", "Waiting period is 30 days following the issue date.")).note, "30 days following the issue date, as printed");
  // Not a period row, no length, an amount, a long run of text, or another reason: unchanged.
  for (const [b, e, why] of [["Own damage", "Own damage: 90 days", "no figure printed"], ["Waiting period", "Waiting period: see Section 4", "no figure printed"],
    ["Waiting period", "Waiting period: 30 days, S$500 excess applies", "no figure printed"], ["Waiting period", "Waiting period: 90 days", "printed as not covered"],
    ["Waiting period", "Waiting period: 90 days for illnesses and 12 months for pre-existing conditions declared at the time of application or later on renewal", "no figure printed"],
    // Other cells or clauses never ride along (Critic on PR 1021).
    ["Waiting period", "Waiting period: 90 days 50,000", "no figure printed"],
    ["Waiting period", "Waiting period: Nil; Hospital Income paid for 30 days maximum", "no figure printed"],
    ["Waiting period", "Waiting period: not applicable. Claims must be filed within 30 days", "no figure printed"],
    ["Waiting period", "Waiting period 90 days Sum assured 50,000 Premium 12 months", "no figure printed"],
    ["Waiting period", "Waiting period Ann 30 days Bob 90 days", "no figure printed"],
    ["Waiting period", "Waiting period: 90 days from issue. Accident: none", "no figure printed"],
    // Another kind of period's length is never borrowed (TE2 on PR 1021).
    ["Survival period", "Waiting period: 90 days from the rider start date.", "no figure printed"],
    ["Waiting period", "Survival period: 14 days after diagnosis", "no figure printed"],
    ["Waiting period", "Waiting period of 30 days applies", "no figure printed"]])
    assert.equal(shortFigure(row(b, e, why)).note, why, e);
});
test("a share printed in the row's words is said as printed, not explained (TE2 round 48 #3)", () => {
  const W = "paid as a share printed in the row's words, with no amount worked out: see the document";
  const row = (benefit: string, excerpt: string, why = W) => ({ benefit, section: null, pays: "words", figure: { kind: "none", why }, qualifier: null, fromDay: null, maxDays: null, conditions: [],
    source: { documentId: "d1", document: "Dental plan", page: 1, excerpt } }) as unknown as SummaryRow;
  assert.deepEqual(shortFigure(row("Co-payment", "Co-payment: you pay 20% of each bill.")), { text: "See the page", note: "You pay 20% of each bill, as printed" });
  assert.equal(shortFigure(row("Co-insurance", "Co-insurance | 10% of the claimable amount")).note, "10% of the claimable amount, as printed");
  assert.equal(shortFigure(row("Co-payment", "You pay 20% of each bill")).note, "You pay 20% of each bill, as printed");
  // A condition, a limit, an amount, another row's label, a second figure or clause, or no base: the page alone says it.
  for (const e of ["Co-payment: you pay 20% of each bill, up to S$3,000 a year", "Co-payment: you pay 20% of each bill unless pre-authorised",
    "Co-payment: you pay 20% of each bill subject to the deductible", "Co-payment: 20% of each bill or S$50, whichever is higher",
    "Co-payment: you pay 20% of each bill after the first 30 days", "Co-payment: you pay 20% of each bill. Panel clinics: none",
    "Co-payment: you pay 20%", "Co-payment: 10% for outpatient, 20% for inpatient", "Deductible: 20% of each bill",
    "Co-payment: you pay 20% of each bill; not for accidents", "Co-payment: you pay 20% of each bill only at non-panel clinics",
    "Co-payment: 20% of each bill for overseas treatment and 10% locally", "Co-payment: you pay 20% of each bill for claims within 90 days"])
    assert.equal(shortFigure(row("Co-payment", e)).note, W, e);
  // A percentage read with no base it names is said as printed when the line prints that percentage (TE2 on PR 1025).
  assert.equal(shortFigure(row("Co-payment", "Co-payment: you pay 20% of each bill.", "20% of a base the page does not state")).note, "You pay 20% of each bill, as printed");
  assert.equal(shortFigure(row("Co-payment", "Co-payment: you pay 10% of each bill.", "20% of a base the page does not state")).note, "20% of a base the page does not state");
  assert.equal(shortFigure(row("Co-payment", "Co-payment: you pay 20% of each bill unless pre-authorised", "20% of a base the page does not state")).note, "20% of a base the page does not state");
  // Another reason keeps its own words.
  assert.equal(shortFigure(row("Co-payment", "Co-payment: you pay 20% of each bill", "no figure printed")).note, "no figure printed");
});
test("a trip-length row shows its printed longest trip (TE2 round 48 #5)", () => {
  const row = (benefit: string, excerpt: string, why = "no figure printed") => ({ benefit, section: null, pays: "words", figure: { kind: "none", why }, qualifier: null, fromDay: null, maxDays: null, conditions: [],
    source: { documentId: "d1", document: "Travel policy", page: 1, excerpt } }) as unknown as SummaryRow;
  assert.deepEqual(shortFigure(row("Each trip", "Each trip up to 90 days.")), { text: "See the page", note: "up to 90 days, as printed" });
  assert.equal(shortFigure(row("Maximum trip duration", "Maximum trip duration: 183 days")).note, "183 days, as printed");
  assert.equal(shortFigure(row("Duration of each journey", "Duration of each journey - not exceeding 60 consecutive days")).note, "not exceeding 60 consecutive days, as printed");
  // A condition, a second figure, an amount, another row's words or not a trip row: unchanged.
  for (const [b, e] of [["Each trip", "Each trip up to 90 days, or 30 days for trips to the USA"], ["Each trip", "Each trip up to 90 days for insured persons under 70"],
    ["Each trip", "Each trip up to 90 days. Extensions: none"], ["Each trip", "Each trip up to 90 days; 45 days for cruises"], ["Each trip", "Trip cancellation: up to 90 days"],
    ["Each trip", "Each trip: S$10,000"], ["Trip cancellation", "Each trip up to 90 days"], ["Each trip", "Each trip up to 12 months"], ["Each trip", "Each trip after 90 days"]])
    assert.equal(shortFigure(row(b, e)).note, "no figure printed", e);
  assert.equal(shortFigure(row("Each trip", "Each trip up to 90 days", "printed as not covered")).note, "printed as not covered");
});
test("no key rows from an empty cover", () => assert.deepEqual(keyBenefits([]), []));

test("amounts are worded as printed, never changed", () => {
  assert.equal(shortFigure(charged("Ward")).text, "As charged");
  assert.equal(shortFigure(row("x", { pays: "up_to", figure: { kind: "printed", amount: 5000, currency: "SGD", unit: "up_to" } })).text, "Up to S$5,000");
  assert.equal(shortFigure(row("x", { pays: "per_day", figure: { kind: "printed", amount: 150, currency: "SGD", unit: "per_day" } })).text, "S$150 a day");
  assert.equal(shortFigure(row("x", { figure: { kind: "printed", amount: 2.5, currency: "SGD", unit: "lump_sum" } })).text, "S$2.50");
  assert.equal(shortFigure(row("x", { pays: "not_covered", figure: { kind: "none", why: "printed as not covered" } })).text, "Not covered");
});
test("a worked-out amount shows how it was worked out, and a capped one says 'up to'", () => {
  const w = shortFigure(row("Loss of one eye", { pays: "percent", figure: { kind: "worked_out", amount: 125000, currency: "SGD", how: "50% of S$250,000" } }));
  assert.deepEqual(w, { text: "S$125,000", note: "50% of S$250,000" });
  const c = shortFigure(row("x", { pays: "percent", figure: { kind: "worked_out", amount: 5000, currency: "SGD", how: "20% of S$200,000 is more than the most it pays", capped: true } }));
  assert.equal(c.text, "Up to S$5,000");
});
test("a projection says it is not an amount held or payable; a row with no amount says why", () => {
  const p = shortFigure(row("x", { figure: { kind: "projected", amount: 90000, currency: "SGD", basis: "non_guaranteed", asOf: "2040" } }));
  assert.equal(p.text, "S$90,000 projected"); assert.match(p.note!, /not guaranteed: not an amount held or payable/);
  assert.deepEqual(shortFigure(row("x", { pays: "words", figure: { kind: "none", why: "no figure printed" } })), { text: "See the page", note: "no figure printed" });
});
test("an amount with no currency says so", () => {
  assert.equal(shortFigure(row("x", { figure: { kind: "printed", amount: 500, currency: null, unit: "up_to" } })).text, "Up to $500 (currency not stated)");
});
test("who the figure is for is always shown with it (Critic R89-1), with its days and every condition", () => {
  const r = row("Juvenile illness", { qualifier: "child", fromDay: 2, maxDays: 90, conditions: ["Only 1 claim", "waiting period in Section 3.2", "max 6 claims"] });
  assert.equal(rowDetail(r), "for child · from day 2 · up to 90 days · Only 1 claim · waiting period in Section 3.2 · max 6 claims");
});
test("every condition is shown, so none is hidden when all of a cover's rows are key rows (TE #99)", () => {
  assert.equal(rowDetail(row("Death", { conditions: ["Only 1 claim", "The death benefit is paid only once."] })), "Only 1 claim · The death benefit is paid only once.");
  assert.equal(rowDetail(row("x")), "");
});
test("long clauses leave the detail line but are never cut or dropped (Live tester 27 Nov: Coverage ran clause text into rows)", () => {
  const long = "the Company may at its sole discretion pay an advance payment if the Insured Person's death is highly probable within twelve months";
  const exact = "x".repeat(100), over = "x".repeat(101);
  assert.equal(LONG_CONDITION, 100);
  assert.ok(long.length > LONG_CONDITION);
  const r = row("Advance Payment Benefit", { qualifier: "child", conditions: ["Only 1 claim", long, "max 6 claims"] });
  assert.deepEqual(splitRowDetail(r), { line: "for child · Only 1 claim · max 6 claims", long: [long] });
  assert.deepEqual(splitRowDetail(row("x", { conditions: [exact, over] })), { line: exact, long: [over] }, "the limit is 100 characters: 100 stays in the line, 101 goes behind the control");
  assert.deepEqual(splitRowDetail(row("x")), { line: "", long: [] });
  // A missing or blank condition never throws and never makes an empty paragraph; emoji count once, not twice.
  assert.deepEqual(splitRowDetail(row("x", { conditions: [null, undefined, "  ", " ".repeat(150), "Only 1 claim"] as any })), { line: "Only 1 claim", long: [] });
  assert.deepEqual(splitRowDetail(row("x", { conditions: ["😀".repeat(100)] })), { line: "😀".repeat(100), long: [] });
  // Nothing is lost: every condition is in the line or the long list.
  const all = ["a", long, "b", over];
  const sp = splitRowDetail(row("x", { conditions: all }));
  assert.deepEqual([...sp.line.split(" · "), ...sp.long].sort(), [...all].sort());
});
test("a worked-out amount's note is short when the row carries its percentage and base", () => {
  const f = { kind: "worked_out" as const, amount: 1000000, currency: "SGD", how: "100% of S$1,000,000 (GROUP TERM LIFE, Certificate.pdf p1, as of 06/10/2022)" };
  assert.equal(shortFigure(row("Death", { pays: "percent", percent: 100, base: 1000000, figure: f })).note, "100% of S$1,000,000");
  assert.equal(shortFigure(row("x", { pays: "percent", percent: 20, base: 200000, figure: { ...f, amount: 5000, capped: true } })).note, "20% of S$200,000, capped at the most it pays");
});
test("the full list is grouped by section in first-seen order, with rows that have none last", () => {
  const g = bySection([{ section: "Fractures", n: 1 }, { section: null, n: 2 }, { section: "Death", n: 3 }, { section: "Fractures", n: 4 }]);
  assert.deepEqual(g.map((x) => [x.section, x.rows.map((r) => r.n)]), [["Fractures", [1, 4]], ["Death", [3]], ["Other", [2]]]);
  assert.deepEqual(bySection([{ section: null }]).map((x) => x.section), ["Benefits"]);
});

// Family's "Covered for" line from the benefit table (components/cover-kinds.ts; 24 Oct journeys: "Travel · Home and
// vehicle" for a travel policy whose home cover is printed as not applicable).
test("a person's kinds of cover come from their benefit-table rows", () => {
  const r = (benefit: string, product: string, pays = "up_to", cover = product) => ({ benefit, pays, product, cover });
  const travel = "FWD Travel Insurance";
  assert.deepEqual(kindsOfTable([r("Rental Vehicle Excess", travel), r("Home Guard", travel, "not_covered"), r("Overseas Medical Expenses", travel),
    r("Personal Accident", travel, "amount")]), ["Travel"]);
  assert.deepEqual(kindsOfTable([r("Hospital Cash", "Group Hospital & Surgical", "per_day"), r("Wrist fracture", "Group Personal Accident", "amount"),
    r("Accident medical expenses", "Group Personal Accident", "not_covered"), r("Death", "Group Term Life", "amount")]), ["Death", "Hospital and medical", "Accidents and injuries"]);
  // Nothing but a premium, a value or a cell printed as not covered: no kind of cover.
  assert.deepEqual(kindsOfTable([r("Annual Premium", "Critical Illness II", "amount"), r("Surrender value", "Endowment Plan", "value"), r("Home contents", "HomeShield", "not_covered")]), []);
  // A row named only by its sum is the kind its cover names; real motor and home cover still shows.
  assert.deepEqual(kindsOfTable([r("Sum Insured", "Critical Illness II", "amount"), r("Own damage", "Motor Insurance", "up_to", "Motor Comprehensive")]), ["Critical illness", "Home and vehicle"]);
});

// Critic R199 and TE #124: the benefit's own name never makes "Home and vehicle"; the cover's name decides first.
test("the cover's own name decides the kind, and a home-care benefit is not home insurance", () => {
  const r = (benefit: string, product: string, pays = "up_to", cover = product) => ({ benefit, pays, product, cover });
  assert.deepEqual(kindsOfTable([r("Home Modification", "Group Personal Accident"), r("Mobility Aids", "Group Personal Accident")]), ["Accidents and injuries"]);
  assert.deepEqual(kindsOfTable([r("Room and board", "PRUShield"), r("Home Nursing", "PRUShield"), r("Home Healthcare", "PRUShield")]), ["Hospital and medical"]);
  assert.deepEqual(kindsOfTable([r("Rental Vehicle Excess", "Chubb Holiday Plan", "up_to", "Classic")]), ["Travel"]);
  assert.deepEqual(kindsOfTable([r("Rental Vehicle Excess", "Singlife Journey Plan")]), ["Travel"]);
  // A premium waiver is cover; a premium alone is not.
  assert.deepEqual(kindsOfTable([r("Premium waiver on TPD", "PRUlife Vantage", "words"), r("Annual premium", "PRUlife Vantage", "amount")]), ["Disability"]);
  assert.deepEqual(kindsOfTable([r("Waiver of Premium", "PRUlife Vantage", "words")]), ["Other"]);
  // An annuity is not death cover.
  assert.deepEqual(kindsOfTable([r("Monthly payout", "CPF LIFE Standard Plan", "per_period")]), ["Other"]);
  // A term life's TPD row adds disability; a cover with no row counted still shows.
  assert.deepEqual(kindsOfTable([r("Death", "Group Term Life", "amount"), r("Total and permanent disability", "Group Term Life", "amount")],
    [{ product: "Group Term Life", cover: "Group Term Life" }, { product: "Critical Illness II", cover: "Critical Illness II" }]), ["Death", "Disability", "Critical illness"]);
  assert.deepEqual(kindsOfTable([], [{ product: "HomeShield Contents", cover: "HomeShield Contents" }]), ["Home and vehicle"]);
  // A cover whose rows are all printed as not covered is no cover (TE P124-2); a mortgage plan is death cover (Critic R201-1);
  // a vehicle accident plan is accident cover (TE F12).
  assert.deepEqual(kindsOfTable([r("Home contents", "HomeShield", "not_covered")], [{ product: "HomeShield", cover: "HomeShield" }]), []);
  assert.deepEqual(kindsOfTable([r("Death", "HDB HomeProtect", "amount"), r("Total and permanent disability", "HDB HomeProtect", "amount")]), ["Death", "Disability"]);
  assert.deepEqual(kindsOfTable([], [{ product: "Mortgage Reducing Term", cover: "Mortgage Reducing Term" }]), ["Death"]);
  assert.deepEqual(kindsOfTable([r("Death", "HDB Home Protection Scheme", "amount")]), ["Death"]);
  assert.deepEqual(kindsOfTable([r("Death", "HPS", "amount")]), ["Death"]);
  // A home insurance plan that only calls itself "protection" is still home cover (Critic R205 note).
  assert.deepEqual(kindsOfTable([r("Contents", "Home Protection Plan")]), ["Home and vehicle"]);
  assert.deepEqual(kindsOfTable([r("Accidental death", "Public Vehicle Accident Plan", "amount")]), ["Accidents and injuries"]);
  // A plan with only a value and its premium is still a plan (Critic R204-1).
  assert.deepEqual(kindsOfTable([r("Fund value", "PRUlink Assurance", "value"), r("Annual premium", "PRUlink Assurance")], [{ product: "PRUlink Assurance", cover: "PRUlink Assurance" }]), ["Other"]);
  assert.deepEqual(kindsOfTable([r("Annual premium", "Critical Illness II", "amount")], [{ product: "Critical Illness II", cover: "Critical Illness II" }]), ["Critical illness"]);
});

// headline.ts runs in the browser: a value import from assemble.ts pulls the database driver into the page and the build
// fails (main 999048d, #120). Only types may come from there.
test("headline.ts takes only types from assemble.ts", () => {
  const src = readFileSync(new URL("../../lib/benefit-table/headline.ts", import.meta.url), "utf8");
  for (const m of src.matchAll(/^import\s+(.*?)\s+from\s+["']([^"']+)["']/gm)) if (!/^type\s/.test(m[1])) assert.doesNotMatch(m[2], /assemble|db|policies|linking/, m[0]);
});

test("a deductible, co-payment or excess limit is never 'Up to' like a payout; a benefit's limit keeps it (TE2 round 36 #5)", () => {
  const upTo = (benefit: string) => shortFigure(row(benefit, { pays: "up_to", figure: { kind: "printed", amount: 3000, currency: "SGD", unit: "up_to" } } as Partial<SummaryRow>)).text;
  assert.equal(upTo("Co-payment cap per policy year"), "S$3,000");
  assert.equal(upTo("Deductible"), "S$3,000");
  assert.equal(upTo("Co-insurance limit"), "S$3,000");
  assert.equal(upTo("Excess per claim"), "S$3,000");
  assert.equal(upTo("Hospital and Surgical Benefit"), "Up to S$3,000");
  assert.equal(upTo("Hospital deductible"), "S$3,000");
  // The real round 36 label: judged on its limit after the colon; "co-pay" is co-payment (TE2 #955).
  assert.equal(upTo("ShieldCare Co-pay Rider: co-payment cap per policy year"), "S$3,000");
  assert.equal(upTo("Co-pay cap"), "S$3,000");
  // ...but a label whose first part says the row pays keeps "Up to" (Critic #955).
  for (const payout of ["Deductible Reimbursement Rider: deductible", "Rider pays: Deductible", "Co-payment Waiver Rider: Co-payment", "Benefit: Co-payment", "Cash benefit: copay",
    // Payout rows from the accuracy loop's review of #957.
    "Accident medical expenses in excess of MediShield", "Medical expenses excess of other insurance", "Medical Expenses Excess", "Excess hospital days",
    "Excess of loss", "Deductible/excess compensation", "Deductible: maximum payout"])
    assert.equal(upTo(payout), "Up to S$3,000", payout);
  // A benefit that pays the household's share is a payout: its limit stays "Up to" (Critic #955 MED 2).
  for (const payout of ["Deductible rider: pays the deductible", "Co-payment waiver benefit", "Reimbursement of deductible", "Excess", "Deductible cover", "Co-insurance refund", "Excess protector",
    // TE2 #955: travel and motor payout lines name the share but pay it.
    "Rental vehicle excess", "Excess protection benefit", "Deductible reimbursement", "Loss of deposit or excess cover", "Excess insurance"])
    assert.equal(upTo(payout), "Up to S$3,000", payout);
});

test("'Sum insured not printed' hides beside a hospital plan's own limits, never on a card with a life or CI row (TE2 #955)", () => {
  const amt = { kind: "printed", amount: 3000, currency: "SGD", unit: "up_to" } as SummaryRow["figure"];
  assert.equal(hidesNoSumLine([row("Ward and room", { figure: amt } as Partial<SummaryRow>)]), true);
  assert.equal(hidesNoSumLine([row("Ward and room", { figure: amt } as Partial<SummaryRow>), row("Early critical illness", { figure: amt } as Partial<SummaryRow>)]), false);
  assert.equal(hidesNoSumLine([row("Daily cash", { figure: amt, section: "Death benefit" } as Partial<SummaryRow>)]), false);
  assert.equal(hidesNoSumLine([charged("Ward and room")]), false);
  // "Terminal illness" is a life row too (live 955 recheck: a TI card lost the line above "Up to S$2,000,000").
  assert.equal(hidesNoSumLine([row("Terminal illness benefit", { figure: amt } as Partial<SummaryRow>)]), false);
  assert.equal(hidesNoSumLine([row("Terminally ill", { figure: amt } as Partial<SummaryRow>)]), false);
  // A life row with no amount (a share of premiums, "See the page") cannot read as the sum (TE2 round 45 #8).
  for (const of of ["total premiums paid", "the premiums paid", "the account value"]) {
    const shareOf = { kind: "none", why: "share", share: { percent: 101, of } } as unknown as SummaryRow["figure"];
    assert.equal(hidesNoSumLine([row("Maturity benefit", { figure: amt } as Partial<SummaryRow>), row("Death benefit", { figure: shareOf } as Partial<SummaryRow>)]), true, of);
  }
  assert.equal(hidesNoSumLine([row("Maturity benefit", { figure: amt } as Partial<SummaryRow>), row("Death benefit", { figure: amt } as Partial<SummaryRow>)]), false);
  // A share of the sum insured keeps it: the sum is not known (Critic on PR 1016).
  for (const of of ["the sum insured", "Sum Assured", "Prevailing Insured Amount", "the basic sum", "the amount of cover", "the benefit amount", "cover", "the sum insured or total premiums paid, whichever is higher"]) {
    const ofSum = { kind: "none", why: "share", share: { percent: 100, of } } as unknown as SummaryRow["figure"];
    assert.equal(hidesNoSumLine([row("Maturity benefit", { figure: amt } as Partial<SummaryRow>), row("Death benefit", { figure: ofSum } as Partial<SummaryRow>)]), false, of);
  }
  // A share with its printed maximum prints its own limit (TE2 round 48 #4: a dental card's "80% of charges, up to S$1,000 a year").
  const capped = (capWords: string | null, capMissing = false) => ({ kind: "none", why: "share", share: { percent: 80, of: "charges", capWords, capPage: 1, capMissing } }) as unknown as SummaryRow["figure"];
  assert.equal(hidesNoSumLine([row("Dental treatment", { figure: capped("up to S$1,000 a year") } as Partial<SummaryRow>)]), true);
  // No maximum, or one not captured: the line stays.
  assert.equal(hidesNoSumLine([row("Dental treatment", { figure: capped(null) } as Partial<SummaryRow>)]), false);
  assert.equal(hidesNoSumLine([row("Dental treatment", { figure: capped(null, true) } as Partial<SummaryRow>)]), false);
  // A capped share of the sum leaves the sum unknown: the line stays (TE2 on PR 1025).
  for (const of of ["Sum Insured", "the sum assured", "the amount of cover", "the benefit amount", "Insured Amount"]) {
    const ofSum = { kind: "none", why: "share", share: { percent: 50, of, capWords: "up to S$10,000 per accident", capPage: 1 } } as unknown as SummaryRow["figure"];
    assert.equal(hidesNoSumLine([row("Fracture", { figure: ofSum } as Partial<SummaryRow>)]), false, of);
  }
  // A life row's capped share of the sum keeps it.
  const lifeCap = { kind: "none", why: "share", share: { percent: 50, of: "the sum insured", capWords: "up to S$100,000", capPage: 1 } } as unknown as SummaryRow["figure"];
  assert.equal(hidesNoSumLine([row("Early critical illness", { figure: lifeCap } as Partial<SummaryRow>)]), false);
});

console.log(`benefit-table headline: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
