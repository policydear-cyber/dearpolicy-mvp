/** Scripted tests: a benefit paid by time prints its figure with the period after it ("500 per week, up to 52 weeks"),
 * and a plan column may say the plan has no such cover ("Not applicable"). Under a table's own currency the figure
 * before the period is the amount; the chat left it out as "an amount I couldn't find printed" (chat loop probe, 24 Dec:
 * a weekly income of S$500 on a family accident schedule). What follows the period (a count of weeks) is never money,
 * and a row that does not name money paid by time is read as before. Made-up insurers, people and documents. No model,
 * database or network.
 *   npm run -s simple:paid-by-time-cell-test */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { LEFT_OUT_AMOUNT, readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
type Card = { text: string; amount?: { text: string } | null };
function ask(lines: string[], quote: string, amount: string) {
  const doc = { policyId: "p", name: "p.pdf", insurer: "Made-up Insurer", productName: "Made-up Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Chidi Okonkwo", linkedPeople: ["Chidi Okonkwo"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: lines.join("\n") }] };
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency: null, members: [{ name: "Chidi Okonkwo", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here is what it prints.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "What the schedule prints.", person: "Chidi Okonkwo", document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, ["How much is the cover?"]);
  const statements = (answer.statements ?? []) as Card[];
  return { cards: statements.filter((s) => s.amount).map((s) => s.amount!.text), leftOut: statements.some((s) => s.text === LEFT_OUT_AMOUNT) };
}
const shown = (r: ReturnType<typeof ask>, text: string) => { assert.deepEqual(r.cards, [text], JSON.stringify(r)); assert.equal(r.leftOut, false); };
const hidden = (r: ReturnType<typeof ask>) => { assert.deepEqual(r.cards, [], JSON.stringify(r)); assert.equal(r.leftOut, true); };
const H = "Harbourline General Insurance Limited";
const PLANS = [H, "SCHEDULE OF BENEFITS (amounts in S$)", "Benefit\tPlan A\tPlan B\tChild Plan"];
const WEEKLY = "Weekly income while unable to work\t200 per week, up to 52 weeks\t500 per week, up to 52 weeks\tNot applicable";

test("P1 a weekly income under plan columns, one plan without it: Plan B's figure is shown", () => shown(ask([...PLANS, WEEKLY], WEEKLY, "S$500"), "S$500"));
test("P2 the first plan's figure too", () => shown(ask([...PLANS, WEEKLY], WEEKLY, "S$200"), "S$200"));
test("P3 one value column, words-said currency (RM), \"a day\"", () => {
  const row = "Daily hospital allowance\t150 a day, up to 60 days";
  shown(ask(["Tanjung Life Berhad", "TABLE OF COVER (Limits in Ringgit Malaysia)", "Benefit\tAmount", row], row, "RM150"), "RM150");
});
test("P4 under a heading with the sign on its own line: \"(S$)\"", () => {
  const row = "Monthly disability income\t1,200 per month";
  shown(ask(["Cedar Mutual", "Benefit\tAmount", "(S$)", row], row, "S$1,200"), "S$1,200");
});
test("P5 plain figures with a \"Nil\" plan cell are one under each plan", () => {
  const row = "Accidental dental treatment\t500\tNil\t500";
  shown(ask([...PLANS, row], row, "S$500"), "S$500");
});

test("N1 the count after the period is never the amount (52 weeks)", () => hidden(ask([...PLANS, WEEKLY], WEEKLY, "S$52")));
test("N2 a row that does not name money paid by time: \"10 per year\" may be visits", () => {
  const row = "Physiotherapy\t10 per year\t20 per year\tNot applicable";
  hidden(ask([...PLANS, row], row, "S$20"));
});
test("N3 a count row with a period, one column", () => {
  const row = "Chiropractic visits\t6 per month";
  hidden(ask([H, "BENEFITS (amounts in S$)", "Benefit\tAmount", row], row, "S$6"));
});
test("N4 a period cell beside a figure under headings that are not plans", () => {
  const row = "Weekly income\t500 per week\t52";
  hidden(ask([H, "BENEFITS (amounts in S$)", "Benefit\tLimit\tWeeks", row], row, "S$500"));
});
test("N5 no currency said for the table and another printed on the page: the figure stays out", () => {
  const row = "Weekly income\t500 per week, up to 52 weeks";
  hidden(ask([H, "Benefit\tAmount", row, "Yearly premium\tS$640.00"], row, "S$500"));
});
test("N6 a percentage with a period is not an amount", () => {
  const row = "Weekly income\t75% per week of salary";
  hidden(ask([H, "BENEFITS (amounts in S$)", "Benefit\tAmount", row], row, "S$75"));
});
test("N7 fewer cells than plan columns: not one under each plan", () => {
  const row = "Weekly income while unable to work\t200 per week\t500 per week";
  hidden(ask([...PLANS, row], row, "S$500"));
});
test("N8 under a \"(S$)\" heading: a period cell beside another figure cell is not priced", () => {
  const row = "Weekly income\t500 per week\t52";
  hidden(ask(["Cedar Mutual", "Benefit\tLimit\tWeeks", "(S$)", row], row, "S$500"));
});
test("N9 under a \"(S$)\" heading with plan columns: a further figure cell means the row is not one cell under each plan", () => {
  const row = "Weekly income\t200 per week\tNot applicable\t52";
  hidden(ask(["Cedar Mutual", "Benefit\tPlan A\tPlan B", "(S$)", row], row, "S$200"));
});

// A count or a rate is never money because its label also names income, an allowance or cash (Test engineer, PR 1391 B1).
const SIGN = (row: string) => ["Cedar Mutual", "Benefit\tAmount", "(S$)", row], ALL = (row: string) => ["Cedar Mutual", "All amounts are in Singapore dollars.", "Benefit\tAmount", row];
for (const row of ["Hospital cash (days)\t90", "Hospital cash - maximum days\t365", "Hospital income days\t30", "Weekly income (weeks)\t52", "Income payout period (years)\t10", "Income waiting period (days)\t60", "Income start age\t65",
  "Cash payout age\t65", "Daily allowance - maximum days\t30", "Income percentage\t75", "Number of cash payouts\t4", "Hospital cash days\t90 per year", "Income units\t10 per month", "Income payments\t12 per year", "Cash payouts\t4 per year",
  "Free cash withdrawals\t4 per year", "Income benefit escalation\t3 per year"])
  test(`B1 a count beside a money word under a (S$) line is left out: ${row.replace("\t", " | ")}`, () => hidden(ask(SIGN(row), row, `S$${row.match(/\t([\d,.]+)/)![1]}`)));
for (const row of ["Income crediting rate\t3.50", "Cash bonus rate\t3.50", "Income units\t1,250.00", "Hospital cash maximum days\t1,000"])
  test(`B1 the same on a page that declares its currency: ${row.replace("\t", " | ")}`, () => hidden(ask(ALL(row), row, `S$${row.match(/\t([\d,.]+)/)![1]}`)));
for (const [row, amount] of [["Hospital cash per day\t150", "S$150"], ["Disability income per month\t1,200", "S$1,200"], ["Hospital cash\t150 per day, up to 90 days", "S$150"], ["Weekly income benefit\t500 per week, up to 52 weeks", "S$500"]])
  test(`B1 the sum a label or cell says is paid by time is still shown: ${row.replace("\t", " | ")}`, () => shown(ask(SIGN(row), row, amount), amount));
const THREE = ["Cedar Mutual", "Benefit\tPaid for\tAmount", "(S$)"];
for (const [row, amount] of [["Weekly income\t52 weeks\t500 per week", "S$500"], ["Hospital cash\tUp to 365 days\t150 per day", "S$150"], ["Weekly income\t500 per week\t52 weeks", "S$500"]])
  test(`a length of time in a column of its own beside the amount with its period: the amount is shown (${row.replace(/\t/g, " | ")})`, () => shown(ask([...THREE, row], row, amount), amount));
for (const [row, amount] of [["Weekly income\t52 weeks\t500 per week", "S$52"], ["Hospital cash\tUp to 365 days\t150 per day", "S$365"], ["Weekly income\t52 weeks\t26", "S$26"], ["Weekly income\t75% of salary\t500 per week", "S$500"], ["Weekly income\t52 weeks\t500 per week\t250 per week", "S$500"], ["Weekly income\t200 per week\t500 per week\t52 weeks", "S$200"]])
  test(`the length is never the amount, and any other figure cell leaves the row out (${row.replace(/\t/g, " | ")}, ${amount})`, () => hidden(ask([...THREE, row], row, amount)));
test("two amounts paid by time beside one length of time do not say whose each is", () => { const row = "Weekly income\t200 per week\t500 per week\t52 weeks"; for (const amount of ["S$200", "S$500"]) hidden(ask(["Cedar Mutual", "Benefit\tPlan A\tPlan B\tChild Plan", "(S$)", row], row, amount)); });
test("B1 a plain figure beside a cell of visits is read with every cell before it, as before", () => hidden(ask(["Cedar Mutual", "Benefit\tVisits\tLimit", "(S$)", "Physiotherapy\t12 visits\t80"], "Physiotherapy\t12 visits\t80", "S$80")));
for (const row of ["Hospital cash\tDays\t90 per year", "Weekly income\tMaximum weeks\t52 per year", "Hospital cash\tWaiting period\t3 per year"]) for (const head of [["Cedar Mutual", "Benefit\tDetail\tAmount", "(S$)"], ["Cedar Mutual", "SCHEDULE OF BENEFITS (amounts in S$)", "Benefit\tDetail\tAmount"]])
  test(`C1 a label cell of its own between the row's label and the figure leaves it out (${head.at(-1) === "(S$)" ? "(S$) line" : "words"}): ${row.replace(/\t/g, " | ")}`, () => hidden(ask([...head, row], row, `S$${row.match(/\t(\d+) per/)![1]}`)));
test("B1 a plan cell that is a share of salary leaves the whole row out", () => hidden(ask(["Cedar Mutual", "Benefit\tPlan A\tPlan B", "(S$)", "Weekly income\t200 per week\t75% of salary\tNil"], "Weekly income\t200 per week\t75% of salary\tNil", "S$200")));

// Beside a length, "90 per year" and "3 per day" may count days, and two lengths leave the row unclear (Test engineer, PR 1434).
for (const [row, amount] of [["Hospital cash\tMax 30 days\t90 per year", "S$90"], ["Hospital cash\t30 days\t3 per day", "S$3"], ["Weekly income\t52 weeks\t104 weeks\t500 per week", "S$500"]]) test(`a figure that may be a count beside a length is left out: ${row.replace(/\t/g, " | ")}`, () => hidden(ask([...THREE, row], row, amount)));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`paid-by-time-cell: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
