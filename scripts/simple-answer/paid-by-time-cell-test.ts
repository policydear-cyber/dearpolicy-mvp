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

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`paid-by-time-cell: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
