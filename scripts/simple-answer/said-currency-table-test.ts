/** Scripted tests: a table whose heading says in words which currency its figures are in ("SCHEDULE OF BENEFITS (amounts
 * in S$, for each insured person)") prints its figures plain ("50,000"). The benefit table reads those words (check.ts
 * declaredCurrency) and Coverage shows S$50,000, but the chat's own check left the same figure out as "an amount I couldn't
 * find printed" (chat loop probe, 24 Dec). The chat now reads the same words, held to the table they head and to a page
 * that names no other currency. Made-up insurers, people and documents; several layouts and currencies. No model,
 * database or network.
 *   npm run -s simple:said-currency-table-test */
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
type Doc = Household["documents"][number];
type Card = { kind?: string; text: string; amount?: { text: string } | null };
function ask(person: string, lines: string[], quote: string, amount: string, currency: string | null = null) {
  const doc = { policyId: "p", name: "p.pdf", insurer: "Made-up Insurer", productName: "Made-up Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: person, linkedPeople: [person], supersededAt: null, processingStatus: "ready",
    pages: [{ page: 1, text: lines.join("\n") }] } as unknown as Doc;
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency, members: [{ name: person, relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here is what it prints.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "What the schedule prints.", person, document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, ["How much is the cover?"]);
  const statements = (answer.statements ?? []) as Card[];
  return { cards: statements.filter((s) => s.amount).map((s) => s.amount!.text), leftOut: statements.some((s) => s.text === LEFT_OUT_AMOUNT) };
}
const shown = (r: ReturnType<typeof ask>, text: string) => { assert.deepEqual(r.cards, [text], JSON.stringify(r)); assert.equal(r.leftOut, false); };
const hidden = (r: ReturnType<typeof ask>) => { assert.deepEqual(r.cards, [], JSON.stringify(r)); assert.equal(r.leftOut, true); };

// A family accident schedule with plan columns (Harbourline General, made up).
const PLAN = ["Harbourline General Insurance Limited", "SCHEDULE OF BENEFITS (amounts in S$, for each insured", "person)", "Benefit\tPlan A\tPlan B\tChild Plan",
  "Accidental death\t100,000\t250,000\t50,000", "Fracture benefit for each accident\tup to 1,000\tup to 2,500\tup to 1,000", "Accidental dental treatment\t500\t500\t500",
  "Claims: tell Harbourline General within 30 days of the accident."];
test("P1 a plan table under \"amounts in S$\": the child plan's plain figure is shown in S$", () =>
  shown(ask("Leo Okonkwo", PLAN, "Accidental death\t100,000\t250,000\t50,000", "S$50,000"), "S$50,000"));
test("P2 an \"up to\" cell keeps its \"up to\"", () =>
  shown(ask("Leo Okonkwo", PLAN, "Fracture benefit for each accident\tup to 1,000\tup to 2,500\tup to 1,000", "S$2,500"), "Up to S$2,500"));
test("P3 a whole figure with one cell under each plan column is an amount too", () =>
  shown(ask("Leo Okonkwo", PLAN, "Accidental dental treatment\t500\t500\t500", "S$500"), "S$500"));
// One value column, the currency said in a sentence above the table, in other words and other currencies.
const one = (said: string, extra: string[] = []) => ["Juniper Mutual Assurance", "CERTIFICATE OF INSURANCE", said, "Benefit\tAmount", "Death benefit\t120,000", "Funeral expenses\t3,500", ...extra];
test("P4 \"Amounts are in Singapore dollars.\" above a one-column table", () => shown(ask("Mira Castell", one("Insured: Mira Castell. Amounts are in Singapore dollars."), "Death benefit\t120,000", "S$120,000"), "S$120,000"));
test("P5 \"All figures are shown in US dollars\": US$", () => shown(ask("Mira Castell", one("All figures are shown in US dollars"), "Funeral expenses\t3,500", "US$3,500"), "US$3,500"));
test("P6 \"Limits in Ringgit Malaysia\": RM", () => shown(ask("Mira Castell", one("TABLE OF COVER (Limits in Ringgit Malaysia)"), "Death benefit\t120,000", "RM120,000"), "RM120,000"));
test("P7 \"sums insured are stated in SGD\"", () => shown(ask("Mira Castell", one("The sums insured below are stated in SGD"), "Death benefit\t120,000", "S$120,000"), "S$120,000"));

// Withheld, as before.
test("N1 \"unless otherwise stated\" settles nothing", () => hidden(ask("Mira Castell", one("Amounts are in Singapore dollars unless otherwise stated"), "Death benefit\t120,000", "S$120,000")));
test("N2 another currency anywhere on the page", () => hidden(ask("Mira Castell", one("Amounts are in Singapore dollars.", ["Overseas evacuation\tUS$50,000"]), "Death benefit\t120,000", "S$120,000")));
test("N3 the amount given is in another currency than the table says", () => hidden(ask("Mira Castell", one("Amounts are in Singapore dollars."), "Death benefit\t120,000", "US$120,000")));
test("N4 a second figure under a heading that is not a plan may be a count", () =>
  hidden(ask("Mira Castell", ["Juniper Mutual Assurance", "BENEFITS (amounts in S$)", "Benefit\tLimit\tPoints", "Dental treatment\t1,000\t2,500"], "Dental treatment\t1,000\t2,500", "S$2,500")));
test("N5 prose between the words and the row ends the table", () =>
  hidden(ask("Mira Castell", ["Juniper Mutual Assurance", "PREMIUM SUMMARY (amounts in S$)", "Yearly premium\t1,250.00", "The following section sets out the units and reference values that apply to this certificate.",
    "Benefit\tValue", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000")));
test("N6 the words in a cell of a column heading are that column's, not the table's", () =>
  hidden(ask("Mira Castell", ["Juniper Mutual Assurance", "Benefit\tAmounts in SGD\tUnits", "Death benefit\t120,000\t4,000"], "Death benefit\t120,000\t4,000", "S$4,000")));
test("N7 a unit heading between ends the table", () =>
  hidden(ask("Mira Castell", ["Juniper Mutual Assurance", "BENEFITS (amounts in S$)", "Benefit\tAmount", "Death benefit\t120,000", "Stay limits (Days)", "Benefit\tMost", "Hospital stay\t1,000"], "Hospital stay\t1,000", "S$1,000")));
test("N8 a row whose label names a count is not money", () =>
  hidden(ask("Mira Castell", ["Juniper Mutual Assurance", "BENEFITS (amounts in S$)", "Benefit\tAmount", "Number of visits\t1,000"], "Number of visits\t1,000", "S$1,000")));
// A heading's words never reach the table after theirs, or figures on another scale (Critic 2 on PR 1370).
const J = "Juniper Mutual Assurance";
test("N11 a rate table after the money table", () => hidden(ask("Mira Castell", [J, "Amounts are in Singapore dollars.", "Benefit\tAmount", "Death benefit\t120,000", "PREMIUM RATES", "Age band\tRate per 1,000", "30 to 39\t1.25"], "30 to 39\t1.25", "S$1.25")));
test("N12 a units table after the money table", () => hidden(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tAmount", "Death benefit\t120,000", "UNIT HOLDINGS", "Fund\tUnits", "Global Equity Fund\t4,250.00"], "Global Equity Fund\t4,250.00", "S$4,250")));
test("N13 a table in thousands after a premium table", () => hidden(ask("Mira Castell", [J, "Premiums: amounts in S$", "Yearly premium\t640.00", "Benefits (in thousands)", "Death benefit\t120"], "Death benefit\t120", "S$120")));
test("N14 a premium table's words do not price the next table", () => hidden(ask("Mira Castell", [J, "Premium amounts are in S$", "Yearly premium\t640.00", "SCHEDULE", "Benefit\tSum insured", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000")));
test("N15 a second heading row of cells naming a rate, with no title between", () => hidden(ask("Mira Castell", [J, "Amounts are in Singapore dollars.", "Benefit\tAmount", "Death benefit\t120,000", "Age band\tRate per 1,000", "30 to 39\t1.25"], "30 to 39\t1.25", "S$1.25")));
test("N16 the words carry a scale themselves: S$'000", () => hidden(ask("Mira Castell", [J, "BENEFITS (amounts in S$'000)", "Benefit\tAmount", "Death benefit\t120"], "Death benefit\t120", "S$120")));
test("N17 \"in thousands of Singapore dollars\"", () => hidden(ask("Mira Castell", [J, "Amounts are in thousands of Singapore dollars.", "Benefit\tAmount", "Death benefit\t1,200"], "Death benefit\t1,200", "S$1,200")));
test("N18 a second heading row of cells with no figure, whatever its columns are called (loading)", () => hidden(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tAmount", "Death benefit\t120,000", "Age band\tLoading", "30 to 39\t1.25"], "30 to 39\t1.25", "S$1.25")));
test("N19 a second heading row of cells with no figure (holding)", () => hidden(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tAmount", "Death benefit\t120,000", "Fund\tHolding", "Global Equity Fund\t4,250.00"], "Global Equity Fund\t4,250.00", "S$4,250")));
test("N20 a second heading row whose cell carries a digit (\"Loading 2026\")", () => hidden(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tAmount", "Death benefit\t120,000", "Age band\tLoading 2026", "30 to 39\t1.25"], "30 to 39\t1.25", "S$1.25")));
test("N21 a run of years under numbered plan columns is not money", () => hidden(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tPlan 1\tPlan 2", "Renewal year\t2,026\t2,027"], "Renewal year\t2,026\t2,027", "S$2,027")));
test("P9 equal or unlike figures in the year range are still amounts (2,000 / 2,000; 2,000 / 2,500)", () => {
  shown(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tPlan 1\tPlan 2", "Medical expenses\t2,000\t2,000"], "Medical expenses\t2,000\t2,000", "S$2,000"), "S$2,000");
  shown(ask("Mira Castell", [J, "BENEFITS (amounts in S$)", "Benefit\tPlan 1\tPlan 2", "Medical expenses\t2,000\t2,500"], "Medical expenses\t2,000\t2,500", "S$2,500"), "S$2,500");
});
test("P8 the rows of the words' own table are still shown past its first row", () => shown(ask("Mira Castell", [J, "Amounts are in Singapore dollars.", "Benefit\tAmount", "Death benefit\t120,000", "Funeral expenses\t3,500", "PREMIUM RATES", "Age band\tRate per 1,000"], "Funeral expenses\t3,500", "S$3,500"), "S$3,500"));
test("N9 no words about the currency anywhere: the figure is shown as printed, with no currency added (as before)", () => {
  const r = ask("Mira Castell", one("Insured: Mira Castell."), "Death benefit\t120,000", "S$120,000");
  assert.deepEqual(r.cards, ["120,000"], JSON.stringify(r));
});
test("N10 a currency printed elsewhere on the page but no words for the table: stays out", () =>
  hidden(ask("Mira Castell", one("Insured: Mira Castell.", ["Yearly premium\tS$640.00"]), "Death benefit\t120,000", "S$120,000")));

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`said-currency-table: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
