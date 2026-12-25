/** A PDF page with two tables set one under the other in the same columns. The page then has two spacings (between rows,
 * between tables), exactly as a table of wrapped rows does, and each whole table was read as ONE row: "Benefit Death
 * Total and permanent disability | Plan A S$100,000 S$100,000 | Plan B S$200,000 S$200,000". No benefit was found at all.
 * Made-up pages, any insurer and currency, built from text positions as a PDF gives them. [scripted] */
import assert from "node:assert/strict";
import { benefitRows, renderPageLayout } from "../../lib/documents/layout";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${(error as Error).message}`); }
}
type Row = { y: number; cells: (string | null)[] };
const page = (rows: Row[], xs = [94, 314, 414]) => renderPageLayout(rows.flatMap((row) => row.cells.flatMap((text, col) => text ? [{ text, x: xs[col], y: row.y, w: text.length * 5 }] : [])), 595);
const lines = (rows: Row[], xs?: number[]) => page(rows, xs).text.split("\n");
const read = (rows: Row[], xs?: number[]) => benefitRows(page(rows, xs).lines).map((r) => `${r.label}|${r.value}|${r.tier ?? ""}`);

test("C1 two tables in the same columns, a wider gap between them: every row is its own line", () => {
  const rows: Row[] = [
    { y: 723, cells: ["Benefit", "Plan A", "Plan B"] }, { y: 705, cells: ["Death", "S$100,000", "S$200,000"] }, { y: 687, cells: ["Total and permanent disability", "S$100,000", "S$200,000"] },
    { y: 655, cells: ["Benefit", "Plan A", "Plan B"] }, { y: 637, cells: ["Hospital cash", "S$100", "S$200"] }, { y: 619, cells: ["Dental", "S$500", "S$900"] },
  ];
  assert.deepEqual(lines(rows), ["Benefit\tPlan A\tPlan B", "Death\tS$100,000\tS$200,000", "Total and permanent disability\tS$100,000\tS$200,000", "Benefit\tPlan A\tPlan B", "Hospital cash\tS$100\tS$200", "Dental\tS$500\tS$900"]);
  const got = read(rows);
  assert.ok(got.includes("Death|S$100,000|Plan A") && got.includes("Dental|S$900|Plan B") && got.includes("Total and permanent disability|S$200,000|Plan B"), got.join("\n"));
});
test("C2 one table whose rows sit in groups (a wider gap after every second row), four columns, another currency", () => {
  const xs = [60, 250, 350, 450];
  const rows: Row[] = [
    { y: 700, cells: ["Benefit", "Basic", "Plus", "Premier"] }, { y: 686, cells: ["Death", "£50,000", "£100,000", "£200,000"] },
    { y: 660, cells: ["Hospital cash", "£50", "£100", "£200"] }, { y: 646, cells: ["Dental", "£100", "£200", "£400"] },
    { y: 620, cells: ["Optical", "£60", "£120", "£240"] }, { y: 606, cells: ["Physiotherapy", "£300", "£600", "£900"] },
  ];
  const got = read(rows, xs);
  for (const want of ["Death|£200,000|Premier", "Hospital cash|£50|Basic", "Dental|£200|Plus", "Optical|£240|Premier", "Physiotherapy|£300|Basic"]) assert.ok(got.includes(want), `${want}\n${got.join("\n")}`);
});
test("C3 a name that wraps onto a line of its own is still joined to its row", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit", "Plan A", "Plan B"] },
    { y: 680, cells: ["Total and permanent", "RM100,000", "RM200,000"] }, { y: 670, cells: ["disability before age 65", null, null] },
    { y: 650, cells: ["Accidental death while", "RM50,000", "RM80,000"] }, { y: 640, cells: ["travelling overseas", null, null] },
  ];
  const got = read(rows);
  assert.ok(got.includes("Total and permanent disability before age 65|RM200,000|Plan B") && got.includes("Accidental death while travelling overseas|RM50,000|Plan A"), got.join("\n"));
});
test("C4 a name that starts on the line above its amounts is still joined to its row", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit", "Plan A", "Plan B"] },
    { y: 680, cells: ["Total and permanent", null, null] }, { y: 670, cells: ["disability", "US$100,000", "US$200,000"] },
    { y: 650, cells: ["Accidental death while", null, null] }, { y: 640, cells: ["travelling", "US$50,000", "US$80,000"] },
  ];
  const got = read(rows);
  assert.ok(got.includes("Total and permanent disability|US$100,000|Plan A") && got.includes("Accidental death while travelling|US$80,000|Plan B"), got.join("\n"));
});
test("C5 an amount that wraps under one plan only is still joined to its row", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] },
    { y: 680, cells: ["Hospital cash for each day in hospital", "A$100 per day", "A$200 per day"] }, { y: 670, cells: [null, "up to 30 days", null] },
    { y: 650, cells: ["Dental treatment after an accident", "A$500", "A$900"] }, { y: 640, cells: [null, null, "per policy year"] },
  ];
  assert.deepEqual(lines(rows), ["Benefit payable under this policy\tPlan A\tPlan B", "Hospital cash for each day in hospital\tA$100 per day up to 30 days\tA$200 per day", "Dental treatment after an accident\tA$500\tA$900 per policy year"]);
});
test("C6 a row whose every cell wraps, each running on from the one above, is still one row", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] },
    { y: 680, cells: ["Hospital cash for each day in", "€100 per day", "€200 per day"] }, { y: 670, cells: ["hospital after an accident", "up to 30 days", "up to 60 days"] },
    { y: 650, cells: ["Dental treatment needed after", "€500", "€900"] }, { y: 640, cells: ["an accident", "per policy year", "per policy year"] },
  ];
  assert.deepEqual(lines(rows), ["Benefit payable under this policy\tPlan A\tPlan B", "Hospital cash for each day in hospital after an accident\t€100 per day up to 30 days\t€200 per day up to 60 days", "Dental treatment needed after an accident\t€500 per policy year\t€900 per policy year"]);
});
test("C7 a row of words set close under a row of amounts is its own row, not the end of the one above", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] }, { y: 686, cells: ["Death", "S$100,000", "S$200,000"] }, { y: 672, cells: ["Ward type", "Private", "Class A"] },
    { y: 640, cells: ["Hospital cash", "S$100", "S$200"] }, { y: 626, cells: ["Dental", "S$500", "S$900"] },
  ];
  const got = lines(rows);
  assert.ok(got.includes("Death\tS$100,000\tS$200,000") && got.includes("Ward type\tPrivate\tClass A") && got.includes("Dental\tS$500\tS$900"), got.join("\n"));
});
test("C8 a wrapped row whose second line is in brackets keeps its qualifier with its amount (Critic 2)", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] },
    { y: 680, cells: ["Room and board", "S$300", "S$500"] }, { y: 670, cells: ["(each day)", "(Class B1 ward)", "(Class A ward)"] },
    { y: 650, cells: ["Intensive care unit", "S$600", "S$900"] }, { y: 640, cells: ["(each day)", "(any ward)", "(any ward)"] },
  ];
  assert.deepEqual(lines(rows), ["Benefit payable under this policy\tPlan A\tPlan B", "Room and board (each day)\tS$300 (Class B1 ward)\tS$500 (Class A ward)", "Intensive care unit (each day)\tS$600 (any ward)\tS$900 (any ward)"]);
});
test("C9 an amount that stops unfinished is finished by the line under it, digits or capitals (Critic 2)", () => {
  const rows: Row[] = [
    { y: 700, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] },
    { y: 680, cells: ["Hospital cash for", "S$100 a day for", "S$200 a day for"] }, { y: 670, cells: ["each admission", "30 days at most", "60 days at most"] },
    { y: 650, cells: ["Dental treatment", "S$500 in any", "S$900 in any"] }, { y: 640, cells: ["after an accident", "1 policy year", "1 policy year"] },
  ];
  assert.deepEqual(lines(rows), ["Benefit payable under this policy\tPlan A\tPlan B", "Hospital cash for each admission\tS$100 a day for 30 days at most\tS$200 a day for 60 days at most", "Dental treatment after an accident\tS$500 in any 1 policy year\tS$900 in any 1 policy year"]);
});
test("C10 two tables where a row leaves a plan empty: still every row its own line", () => {
  const rows: Row[] = [
    { y: 723, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] }, { y: 705, cells: ["Death", "S$100,000", "S$200,000"] }, { y: 687, cells: ["Total and permanent disability", "S$100,000", null] },
    { y: 655, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] }, { y: 637, cells: ["Dental", "S$500", "S$900"] }, { y: 619, cells: ["Optical", null, "S$300"] },
  ];
  const got = lines(rows);
  for (const want of ["Death\tS$100,000\tS$200,000", "Total and permanent disability\tS$100,000", "Dental\tS$500\tS$900", "Optical\t\tS$300"]) assert.ok(got.includes(want), `${want}\n${got.join("\n")}`);
});
test("C11 a wrapped row whose second line has part of the name and an amount under one plan stays one row (Critic 2)", () => {
  const head: Row = { y: 700, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] };
  assert.deepEqual(lines([head, { y: 680, cells: ["Accidental death, or", "S$100,000 plus", "S$200,000"] }, { y: 670, cells: ["disablement", "S$5,000 funeral", null] }, { y: 650, cells: ["Hospital cash each day", "S$100", "S$200"] }, { y: 640, cells: ["in hospital", null, null] }]),
    ["Benefit payable under this policy\tPlan A\tPlan B", "Accidental death, or disablement\tS$100,000 plus S$5,000 funeral\tS$200,000", "Hospital cash each day in hospital\tS$100\tS$200"]);
  assert.deepEqual(lines([head, { y: 680, cells: ["Dental", "S$500", "S$900"] }, { y: 670, cells: ["after accident", null, "S$50 excess"] }, { y: 650, cells: ["Optical each policy year", "S$100", "S$200"] }, { y: 640, cells: ["for adults", null, null] }]),
    ["Benefit payable under this policy\tPlan A\tPlan B", "Dental after accident\tS$500\tS$900 S$50 excess", "Optical each policy year for adults\tS$100\tS$200"]);
});
test("C12 a full row under a row with an empty plan is its own row: no amount moves under another benefit's name (Critic 2)", () => {
  const rows: Row[] = [
    { y: 723, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] }, { y: 705, cells: ["Death", "S$100,000", "S$200,000"] }, { y: 687, cells: ["Total and permanent disability", "S$100,000", "S$200,000"] },
    { y: 655, cells: ["Benefit payable under this policy", "Plan A", "Plan B"] }, { y: 637, cells: ["Dental", null, "S$900"] }, { y: 619, cells: ["Optical", "S$100", "S$300"] },
  ];
  const got = read(rows);
  for (const want of ["Dental|S$900|Plan B", "Optical|S$100|Plan A", "Optical|S$300|Plan B"]) assert.ok(got.includes(want), `${want}\n${got.join("\n")}`);
  assert.ok(got.every((row) => !row.startsWith("Dental Optical")), got.join("\n"));
});
test("C13 blocks side by side, each label above its value: every value stays in its label's cell (Test engineer)", () => {
  const xs = [60, 230, 400];
  const rows: Row[] = [
    { y: 700, cells: ["Insured name", "Insured name", "Insured name"] }, { y: 688, cells: ["Aaron Lim", "Bella Koh", "Chandra Raj"] },
    { y: 660, cells: ["Sum assured", "Sum assured", "Sum assured"] }, { y: 648, cells: ["S$100,000", "S$200,000", "S$300,000"] },
  ];
  assert.deepEqual(lines(rows, xs), ["Insured name Aaron Lim\tInsured name Bella Koh\tInsured name Chandra Raj", "Sum assured S$100,000\tSum assured S$200,000\tSum assured S$300,000"]);
});
const GRID = [60, 200, 330, 440];
const details = (n: number): Row[] => [["Policy No", "HX-22-B", "Plan", "Gold"], ["Life assured", "Mei Okafor", "Smoker", "No"], ["Issue date", "1 Jan 2026", "Expiry date", "1 Jan 2046"]].slice(0, n).map((cells, k) => ({ y: 760 - k * 18, cells }));
test("C14 a table set close under a wider grid of details keeps its rows, with or without printed signs", () => {
  for (const n of [1, 2, 3]) for (const a of ["RM", "", "S$"]) {
    const y = 760 - n * 18 - 10, body: Row[] = [["Benefit", "Plan A", "Plan B", null], ["Dental", `${a}500`, `${a}900`, null], ["Surgery", `${a}60,000`, `${a}80,000`, null]].map((cells, k) => ({ y: y - k * 18, cells }));
    const title: Row = { y: 790, cells: ["Certificate of insurance for the household named below, issued by Kestrel Mutual (a made-up insurer), 2026", null, null, null] };
    assert.deepEqual(lines([title, ...details(n), ...body], GRID).slice(-3), ["Benefit\tPlan A\tPlan B", `Dental\t${a}500\t${a}900`, `Surgery\t${a}60,000\t${a}80,000`], `${n} detail rows, "${a}"`);
  }
});
test("C15 a list of payments set close under a plan table keeps its rows", () => {
  const rows: Row[] = [{ y: 700, cells: ["Benefit", "Plan A", "Plan B"] }, { y: 682, cells: ["Dental", "500", "900"] }, { y: 664, cells: ["Surgery", "60,000", "80,000"] },
    { y: 636, cells: ["Due date", "Amount paid", null] }, { y: 618, cells: ["1 Jan 2026", "420.00", null] }, { y: 600, cells: ["1 Feb 2026", "420.00", null] }];
  assert.deepEqual(lines(rows).slice(-3), ["Due date\tAmount paid", "1 Jan 2026\t420.00", "1 Feb 2026\t420.00"]);
});
test("C16 in a block of wrapped rows, a wrapped name, limit or currency is still joined to its row", () => {
  const wrapped = (above: (string | null)[], under: (string | null)[]): Row[] => [{ y: 720, cells: ["Benefit", "Limit", "Notes", "Section"] }, { y: 700, cells: above }, { y: 690, cells: under }, { y: 670, cells: ["Dental", "S$500", "Yearly", "2"] }];
  for (const [above, under, want] of [
    [["Accidental death", "SGD", null, null], ["Benefit", "100,000", null, null], "Accidental death Benefit\tSGD 100,000"],
    [["Room and board", "S$300 per day up to", null, null], ["Ward", "120 days", null, null], "Room and board Ward\tS$300 per day up to 120 days"],
    [["Daily income while", "S$100", null, null], ["in hospital", "120 days", null, null], "Daily income while in hospital\tS$100 120 days"],
  ] as const) assert.ok(lines(wrapped([...above], [...under]), GRID).some((line) => line.startsWith(want)), `${want}\n${lines(wrapped([...above], [...under]), GRID).join("\n")}`);
});
test("C17 a row whose value is not finished goes on in the line under it (Critic 2)", () => {
  for (const [value, name, under] of [["Not exceeding", "Benefit", "100,000"], ["Maximum:", "Benefit", "S$100,000"], ["Aggregate", "Benefit", "100,000"], ["Singapore dollars", "Benefit", "100,000"], ["S$100,000 /", "Benefit", "S$100,000"],
    ["S$50,000 -", "Benefit", "S$100,000"], ["S$1,000 x", "Benefit", "12"], ["S$300 per day, maximum", "Ward", "S$3,000"]]) {
    const rows: Row[] = [{ y: 720, cells: ["Benefit", "Limit", "Notes", "Section"] }, { y: 700, cells: ["Accidental death", value, null, null] }, { y: 690, cells: [name, under, null, null] }, { y: 670, cells: ["Dental", "S$500", "Yearly", "2"] }];
    assert.ok(lines(rows, GRID).some((line) => line.startsWith(`Accidental death ${name}\t${value} ${under}`)), `${value}\n${lines(rows, GRID).join("\n")}`);
  }
});

console.log(`close-set tables: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
