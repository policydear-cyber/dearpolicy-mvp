/** Word files whose layout hides which amount belongs to which benefit: tables inside tables, a whole list typed in one
 * table row, typed line breaks, and characters Word saves as marks of their own. All documents are made up. */
import assert from "node:assert/strict";
import { docxXmlToPageLines } from "@/lib/documents/formats";

let passed = 0, failed = 0;
const check = (name: string, run: () => void) => { try { run(); passed++; } catch (error) { failed++; console.log(`FAIL ${name}: ${(error as Error).message}`); } };
const t = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const BR = "<w:r><w:br/></w:r>";
const para = (...parts: string[]) => `<w:p>${parts.join("")}</w:p>`;
/** A cell of paragraphs, given as texts; anything that is already markup is kept. */
const cell = (...parts: string[]) => `<w:tc>${parts.map((part) => (part.startsWith("<") ? part : para(t(part)))).join("")}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`;
const table = (...rows: string[]) => `<w:tbl>${rows.join("")}</w:tbl>`;
const read = (...body: string[]) => docxXmlToPageLines(`<w:document><w:body>${body.join("")}</w:body></w:document>`).flat();
const BENEFITS = table(row(cell("Accidental death"), cell("S$100,000")), row(cell("Hospital cash per day"), cell("S$150")));

check("W1 a table inside a cell keeps its rows", () => {
  assert.deepEqual(read(table(row(cell("Your benefits", BENEFITS)))), ["Your benefits", "Accidental death\tS$100,000", "Hospital cash per day\tS$150"]);
  assert.deepEqual(read(table(row(cell("Left column"), cell(BENEFITS, "Subject to the policy.")))), ["Left column", "Accidental death\tS$100,000", "Hospital cash per day\tS$150", "Subject to the policy."]);
});
check("W2 a table two levels down keeps its rows, and the outer table goes on after it", () => {
  assert.deepEqual(read(table(row(cell(table(row(cell("A"), cell("B")), row(cell(BENEFITS), cell("C"))))), row(cell("Excess"), cell("S$500")))),
    ["A\tB", "Accidental death\tS$100,000", "Hospital cash per day\tS$150", "C", "Excess\tS$500"]);
});
check("W3 a small box inside a cell is still that cell's words", () => {
  assert.deepEqual(read(table(row(cell("Dental"), cell(table(row(cell("RM2,000"), cell("per year"))))))), ["Dental\tRM2,000 per year"]);
});
check("W4 a plan row inside a cell keeps its empty slot", () => {
  assert.deepEqual(read(table(row(cell(table(row(cell("Benefit"), cell("Plan A"), cell("Plan B")), row(cell("Maternity"), cell(""), cell("US$3,000"))))))), ["Benefit\tPlan A\tPlan B", "Maternity\t\tUS$3,000"]);
});
check("W5 a list typed in one row gives each name its own amount", () => {
  assert.deepEqual(read(table(row(cell("Accidental death", "Hospital cash per day", "Medical expenses"), cell("S$100,000", "S$150", "S$5,000")))), ["Accidental death\tS$100,000", "Hospital cash per day\tS$150", "Medical expenses\tS$5,000"]);
  assert.deepEqual(read(table(row(cell(para(t("Death"), BR, t("Burns"))), cell(para(t("100,000"), BR, t("20,000"))), cell(para(t("200,000"), BR, t("Nil")))))), ["Death\t100,000\t200,000", "Burns\t20,000\tNil"]);
  // An empty paragraph typed to keep the two cells level is not a value.
  assert.deepEqual(read(table(row(cell("Accidental death", "", "Medical expenses"), cell("€100,000", "€5,000")))), ["Accidental death\t€100,000", "Medical expenses\t€5,000"]);
  assert.deepEqual(read(table(row(cell("1", "2"), cell("Death", "Burns"), cell("S$9,000", "S$800")))), ["1\tDeath\tS$9,000", "2\tBurns\tS$800"]);
});
check("W6 labels that end in a colon go with the value beside them", () => {
  assert.deepEqual(read(table(row(cell("Policy number:", "Insured person:"), cell("QT-4471", "Oriel Tamsin")))), ["Policy number:\tQT-4471", "Insured person:\tOriel Tamsin"]);
});
check("W7 a name or a value that runs over two lines stays whole", () => {
  assert.deepEqual(read(table(row(cell("Accidental death", "and disability"), cell("S$100,000", "S$50,000")))), ["Accidental death and disability\tS$100,000 S$50,000"]);
  assert.deepEqual(read(table(row(cell("Hospital Cash", "Benefit"), cell("S$150", "S$300")))), ["Hospital Cash Benefit\tS$150 S$300"]);
  assert.deepEqual(read(table(row(cell("Loss of", "Luggage"), cell("S$150", "S$300")))), ["Loss of Luggage\tS$150 S$300"]);
  assert.deepEqual(read(table(row(cell("Accidental Death"), cell("S$100,000", "S$50,000")))), ["Accidental Death\tS$100,000 S$50,000"]);
  assert.deepEqual(read(table(row(cell("Overseas Care", "Emergency Only"), cell("S$100,000", "for each trip")))), ["Overseas Care Emergency Only\tS$100,000 for each trip"]);
  // Three names and two amounts: which name has none is not printed, so nothing is paired.
  assert.deepEqual(read(table(row(cell("Death", "Burns", "Dental"), cell("S$9,000", "S$800")))), ["Death Burns Dental\tS$9,000 S$800"]);
});
check("W8 a box around paragraphs prints them as lines", () => {
  assert.deepEqual(read(table(row(cell("Accidental death: S$100,000", "Hospital cash per day: S$150")))), ["Accidental death: S$100,000", "Hospital cash per day: S$150"]);
  // An amount alone under the second plan keeps its column.
  assert.deepEqual(read(table(row(cell(""), cell("S$150")))), ["\tS$150"]);
});
check("W9 a typed line break before a new name starts a line", () => {
  assert.deepEqual(read(para(t("Accidental death: S$100,000"), BR, t("Hospital cash per day: S$150"))), ["Accidental death: S$100,000", "Hospital cash per day: S$150"]);
  assert.deepEqual(read(para(t("Accidental death"), "<w:r><w:tab/></w:r>", t("S$100,000"), BR, t("Medical expenses"), "<w:r><w:tab/></w:r>", t("S$5,000"))), ["Accidental death\tS$100,000", "Medical expenses\tS$5,000"]);
});
check("W10 a typed line break inside a sentence, or after a label, joins", () => {
  assert.deepEqual(read(para(t("We pay up to"), BR, t("S$5,000 for each trip."))), ["We pay up to S$5,000 for each trip."]);
  assert.deepEqual(read(para(t("Insured person:"), BR, t("Oriel Tamsin"))), ["Insured person: Oriel Tamsin"]);
  assert.deepEqual(read(para(t("This cover ends"), BR, t("when you turn 70."))), ["This cover ends when you turn 70."]);
  assert.deepEqual(read(para(t("a certificate of"), BR, t("Insurance"))), ["a certificate of Insurance"]);
});
check("W11 a hyphen kept on one line is read", () => {
  const hyphen = "<w:r><w:noBreakHyphen/></w:r>";
  assert.deepEqual(read(para(t("Waiting period: 14"), hyphen, t("30 days"))), ["Waiting period: 14-30 days"]);
  assert.deepEqual(read(table(row(cell("Policy number"), cell(para(t("QT"), hyphen, t("4471")))))), ["Policy number\tQT-4471"]);
  assert.deepEqual(read(para(t("Excess S$500"), "<w:r><w:rPr><w:strike/></w:rPr><w:noBreakHyphen/><w:t>old</w:t></w:r>")), ["Excess S$500"]);
});
check("W12 ticks and crosses from a symbol font are read, other symbols are not", () => {
  const sym = (font: string, char: string) => para(`<w:r><w:sym w:font="${font}" w:char="${char}"/></w:r>`);
  assert.deepEqual(read(table(row(cell("Dental"), cell(sym("Wingdings", "F0FC")), cell(sym("Wingdings", "F0FB")), cell(sym("Wingdings 2", "F050"))))), ["Dental\t✓\t✗\t✓"]);
  assert.deepEqual(read(para(t("Call us"), `<w:r><w:sym w:font="Wingdings" w:char="F028"/></w:r>`)), ["Call us"]);
});

check("W13 tables side by side stay under the person or plan named over them", () => {
  const his = table(row(cell("Accidental death"), cell("S$20,000")), row(cell("Hospital cash per day"), cell("S$30")));
  assert.deepEqual(read(table(row(cell("Alice Tan"), cell("Bob Tan")), row(cell(BENEFITS), cell(his)))),
    ["Alice Tan\tBob Tan", "Alice Tan", "Accidental death\tS$100,000", "Hospital cash per day\tS$150", "Bob Tan", "Accidental death\tS$20,000", "Hospital cash per day\tS$30"]);
  assert.deepEqual(read(table(row(cell("Benefit"), cell("Plan A"), cell("Plan B")), row(cell("Personal accident"), cell(BENEFITS), cell(his)))),
    ["Benefit\tPlan A\tPlan B", "Personal accident", "Plan A", "Accidental death\tS$100,000", "Hospital cash per day\tS$150", "Plan B", "Accidental death\tS$20,000", "Hospital cash per day\tS$30"]);
  // The policyholder's name is not the heading of the table that happens to stand under it.
  assert.deepEqual(read(table(row(cell("Policyholder"), cell("Alice Tan")), row(cell(BENEFITS), cell(his)))).filter((line) => line === "Alice Tan"), []);
});
check("W14 a name that has no value, or that only counts the first, is never given one", () => {
  assert.deepEqual(read(table(row(cell("Basic cover", "Death", "Burns"), cell("", "S$9,000", "S$800", "S$9,800")))), ["Basic cover Death Burns\tS$9,000 S$800 S$9,800"]);
  assert.deepEqual(read(table(row(cell("Death", "Optional covers", "Burns"), cell("S$9,000", "", "S$800", "S$9,800")))), ["Death Optional covers Burns\tS$9,000 S$800 S$9,800"]);
  assert.deepEqual(read(table(row(cell("Overseas Medical", "Per Trip"), cell("S$500,000", "S$1,000,000")))), ["Overseas Medical Per Trip\tS$500,000 S$1,000,000"]);
  assert.deepEqual(read(table(row(cell("Alice Tan", "Daughter"), cell("01/01/2026", "31/12/2026")))), ["Alice Tan Daughter\t01/01/2026 31/12/2026"]);
  assert.deepEqual(read(table(row(cell("1", "2"), cell("Death", "Burns"), cell("S$100,000 or five times", "Annual salary")))), ["1 2\tDeath Burns\tS$100,000 or five times Annual salary"]);
  // An empty line beside a name that runs over two lines, and lists that do have a value each, are still paired.
  assert.deepEqual(read(table(row(cell("Accidental death and permanent disablement", "Burns"), cell("S$9,000", "", "S$800")))), ["Accidental death and permanent disablement\tS$9,000", "Burns\tS$800"]);
  assert.deepEqual(read(table(row(cell("", "Death", "Burns"), cell("", "S$9,000", "S$800")))), ["Death\tS$9,000", "Burns\tS$800"]);
  assert.deepEqual(read(table(row(cell("Per day", "Per year"), cell("S$200", "S$6,000")))), ["Per day\tS$200", "Per year\tS$6,000"]);
});
check("W15 a line break never parts a label from its one amount, or a refusal from what it refuses", () => {
  assert.deepEqual(read(para(t("Sum assured"), BR, t("S$100,000"), BR, t("Death benefit"), BR, t("RM5,000"))), ["Sum assured S$100,000", "Death benefit RM5,000"]);
  assert.deepEqual(read(para(t("Death"), BR, t("Burns"), BR, t("S$9,000"), BR, t("S$800"))), ["Death", "Burns", "S$9,000", "S$800"]);
  assert.deepEqual(read(para(t("This policy does not cover"), BR, t("Hospital cash"))), ["This policy does not cover Hospital cash"]);
  assert.deepEqual(read(para(t("We cover all trips except"), BR, t("Travel to war zones"))), ["We cover all trips except Travel to war zones"]);
});

check("W16 explicit money and its own simple unit in a parallel list keep each row", () => {
  const printed = (labels: string[], amounts: string[]) => read(table(row(cell(...labels), cell(...amounts))));
  assert.deepEqual(printed(["Accidental death and permanent disablement", "Hospital cash"], ["S$100,000", "S$150 per day"]), ["Accidental death and permanent disablement\tS$100,000", "Hospital cash\tS$150 per day"]);
  assert.deepEqual(printed(["Dental", "Hospital cash"], ["RM 500 per visit", "RM 200 a day"]), ["Dental\tRM 500 per visit", "Hospital cash\tRM 200 a day"]);
  assert.deepEqual(printed(["Accidental death", "and disability"], ["S$100,000", "S$150 per day"]), ["Accidental death and disability\tS$100,000 S$150 per day"]);
  assert.deepEqual(printed(["Overseas medical", "Per trip"], ["S$100,000", "S$150 per day"]), ["Overseas medical Per trip\tS$100,000 S$150 per day"]);
  for (const unsafe of ["150 per day", "TPD 150 per day", "S$150 per day if referred", "S$150 per day S$300", "S$150 per day for 90 days"]) {
    assert.deepEqual(printed(["Accidental death", "Hospital cash"], ["S$100,000", unsafe]), ["Accidental death Hospital cash\tS$100,000 " + unsafe]);
  }
});
console.log(`word layout: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
