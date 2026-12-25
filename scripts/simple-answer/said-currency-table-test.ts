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
/** `more`: other pages of the same document (the row is on the last page given, `page`), or another document's page. */
function ask(person: string, lines: string[], quote: string, amount: string, currency: string | null = null, more: { before?: string[]; otherDocument?: string[] } = {}) {
  const doc = { policyId: "p", name: "p.pdf", insurer: "Made-up Insurer", productName: "Made-up Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule",
    effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: person, linkedPeople: [person], supersededAt: null, processingStatus: "ready",
    pages: more.before ? [{ page: 1, text: more.before.join("\n") }, { page: 2, text: lines.join("\n") }] : [{ page: 1, text: lines.join("\n") }] } as unknown as Doc;
  const other = more.otherDocument ? [{ ...doc, policyId: "q", name: "q.pdf", productName: "Other Made-up Plan", pages: [{ page: 1, text: more.otherDocument.join("\n") }] } as unknown as Doc] : [];
  const house = { accountId: "61616161-6161-4616-8616-616161616161", currency, members: [{ name: person, relationship: "self" }], documents: [doc, ...other] } as unknown as Household;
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

// The Test engineer's pages on PR 1370: words that look like a currency heading but do not state one for whole amounts.
const H = "SCHEDULE (amounts in S$)";
const under = (heading: string | string[], head: string, row: string, amount: string) => ask("Mira Castell", [J, ...[heading].flat(), head, row], row, amount);
for (const [k, heading] of ["SCHEDULE (amounts in S$ (000))", "SCHEDULE (amounts in S$000)", "SCHEDULE (amounts in SGD 000)", "SCHEDULE (amounts in S$ x 1,000)", "SCHEDULE (amounts in S$ hundreds)", "Amounts are expressed in S$, in multiples of 1,000"].entries())
  test(`N22.${k + 1} a scale after the currency: ${heading}`, () => hidden(under(heading, "Benefit\tAmount", "Death benefit\t1,250", "S$1,250")));
for (const [k, head] of ["Benefit\tAmount (k)", "Benefit\tLimit (mil)", "Benefit\tLimit (S$m)"].entries())
  test(`N23.${k + 1} a scale in the column heading: ${head.replace("\t", " | ")}`, () => hidden(under(H, head, "Death benefit\t1,250", "S$1,250")));
for (const [k, [head, row, amount]] of [["Benefit\tExpiry age", "Death cover\t65", "S$65"], ["Benefit\tYears", "Death cover\t20", "S$20"], ["Benefit\tDays", "Hospital stay\t1,000", "S$1,000"], ["Benefit\tMaximum nights", "Hospital stay\t1,000", "S$1,000"], ["Benefit\tPremium term years", "Death cover\t1,000", "S$1,000"]].entries())
  test(`N24.${k + 1} a column of counts or times is not money: ${head.replace("\t", " | ")}`, () => hidden(under(H, head, row, amount)));
for (const [k, title] of ["Waiting periods in days", "Number of visits allowed", "FUND HOLDINGS"].entries())
  test(`N25.${k + 1} a title between the words and the first row is another table's: ${title}`, () => hidden(under([H, title], "Item\tAmount", "Equity cover\t4,000", "S$4,000")));
for (const [k, heading] of ["Amounts are not in S$", "Amounts in US$ or RM equivalent", "Amounts in S$ or Thai Baht as elected", "Surcharge applies to sums in USD policies", "Amounts are no longer in S$"].entries())
  test(`N26.${k + 1} words that do not state the currency: ${heading}`, () => hidden(under(heading, "Benefit\tAmount", "Death benefit\t120,000", /US/.test(heading) ? "US$120,000" : "S$120,000")));
for (const [k, [head, row, amount]] of [["Benefit\tPlan A\tPlan B\tPlan C", "Cover ends\t2,026\t2,028\t2,030", "S$2,028"], ["Benefit\tPlan A\tPlan B", "Cover ends\t2,049\t2,049", "S$2,049"], ["Benefit\tAmount", "Cover ends\t2,049", "S$2,049"], ["Benefit\tAmount", "Expiry age\t1,000", "S$1,000"], ["Benefit\tAmount", "Maximum nights\t1,000", "S$1,000"]].entries())
  test(`N27.${k + 1} a row whose label names a time or a count: ${row.replace(/\t/g, " | ")}`, () => hidden(under(H, head, row, amount)));
test("P10 a limit for each policy year is still money", () => shown(under(H, "Benefit\tAmount", "Outpatient limit per policy year\t2,000", "S$2,000"), "S$2,000"));
test("P11 a page that declares its currency is read as before: a sum assured beside its premium", () =>
  shown(ask("Mira Castell", [J, "All amounts are in Singapore dollars", "Cover\tSum assured\tYearly premium", "Term life\t300,000.00\t1,012.00"], "Term life\t300,000.00\t1,012.00", "S$300,000"), "S$300,000"));
test("P12 a column heading that starts with a year but names a limit is still shown (2026 limit)", () =>
  shown(under(H, "Benefit\t2026 limit", "Death benefit\t120,000", "S$120,000"), "S$120,000"));
// Each rule on its own (the Test engineer's surviving mutants).
test("N28 the words on an earlier page do not head a table on the next page", () =>
  hidden(ask("Mira Castell", [J, "Benefit\tAmount", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000", null, { before: [J, H, "Benefit\tAmount", "Funeral expenses\t3,500"] })));
test("N29 the words in another document do not head this one's table", () =>
  hidden(ask("Mira Castell", [J, "Benefit\tAmount", "Death benefit\t120,000", "Yearly premium\tS$640.00"], "Death benefit\t120,000", "S$120,000", null, { otherDocument: [J, H, "Benefit\tAmount", "Funeral expenses\t3,500"] })));
test("N30 a sum beside a second figure under headings that are not plans (no rate, unit or count word anywhere)", () =>
  hidden(under(H, "Cover\tSum assured\tYearly premium", "Term life\t300,000.00\t1,012.00", "S$300,000")));
// Left out until the figure's own column was read: the heading prints SGD over this very figure.
test("P31 the words in a cell of the heading row are that column's", () =>
  shown(ask("Mira Castell", [J, "Benefit\tAmounts in SGD", "Funeral expenses\t3,500", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000"), "S$120,000"));
test("N32 \"Plan 250 | Plan 500\" may be figures, not plan names: a row under them is not priced by column", () =>
  hidden(under(H, "Benefit\tPlan 250\tPlan 500", "Death\t100,000\t250,000", "S$250,000")));
test("N33 a title after the table's rows ends it, with nothing else on the next table to stop it", () =>
  hidden(ask("Mira Castell", [J, H, "Benefit\tAmount", "Death benefit\t120,000", "OTHER DETAILS", "Paid-up sum\t4,000"], "Paid-up sum\t4,000", "S$4,000")));
test("N34 a unit row inside the table ends it for the rows below", () =>
  hidden(ask("Mira Castell", [J, H, "Benefit\tAmount", "Death benefit\t120,000", "Bonus units\t250", "Paid-up sum\t4,000"], "Paid-up sum\t4,000", "S$4,000")));
test("N35 a scale row inside the table ends it for the rows below", () =>
  hidden(ask("Mira Castell", [J, H, "Benefit\tAmount", "Death benefit\t120,000", "Figures below in thousands\t1", "Reference value\t4,000"], "Reference value\t4,000", "S$4,000")));
test("N36 a wrapped heading that never closes its bracket heads nothing", () =>
  hidden(ask("Mira Castell", [J, "SCHEDULE (amounts in S$, for each insured", "Benefit\tAmount", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000")));
test("N37 a multiple after a comma, with no scale word: \"S$, x 1,000\"", () => hidden(under("SCHEDULE (amounts in S$, x 1,000)", "Benefit\tAmount", "Death benefit\t1,250", "S$1,250")));
test("N38 a scale after a comma: \"S$, in thousands\"", () => hidden(under("Amounts are in S$, in thousands", "Benefit\tAmount", "Death benefit\t1,250", "S$1,250")));
test("N39 a scale on the heading's wrapped line", () => hidden(under(["SCHEDULE (amounts in S$, shown", "in thousands)"], "Benefit\tAmount", "Death benefit\t1,250", "S$1,250")));
test("N40 a run of years under plan columns, whatever the row is called", () => hidden(under(H, "Benefit\tPlan 1\tPlan 2", "Bonus payable\t2,026\t2,027", "S$2,027")));
test("P13 a table with no heading row: its first row is shown too", () => shown(ask("Mira Castell", [J, H, "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000"), "S$120,000"));
test("N41 an unclosed bracket straight above the row", () => hidden(ask("Mira Castell", [J, "SCHEDULE (amounts in S$, for each insured", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000")));
// The Test engineer's second round: allow-lists in place of deny-lists.
test("N42 a scale anywhere on the page, as a footnote under the table", () => hidden(ask("Mira Castell", [J, H, "Benefit\tAmount", "Death benefit\t1,250", "* Figures are in thousands."], "Death benefit\t1,250", "S$1,250")));
for (const [k, head] of ["Benefit\tS$000", "Benefit\t000", "Benefit\tAmount (x1000)", "Benefit\tAmount (hundreds)", "Benefit\tMultiple of salary"].entries())
  test(`N43.${k + 1} a scale as the column heading: ${head.replace("\t", " | ")}`, () => hidden(under(H, head, "Death benefit\t1,250", "S$1,250")));
for (const [k, [head, v]] of [["Hours", "1,000"], ["Shares", "1,000"], ["Ward class", "1,000"], ["Code", "1,250"], ["Frequency", "1,000"], ["Members", "1,000"], ["Standard", "1,000"]].entries())
  test(`N44.${k + 1} a column not named as money or as a plan heads no money: ${head}`, () => hidden(under(H, `Benefit\t${head}`, `Hospital cover\t${v}`, `S$${v}`)));
test("N45 a title in a cell of its own is not a heading row of money columns", () => hidden(ask("Mira Castell", [J, H, "FUND VALUE\t", "Equity fund\t4,000"], "Equity fund\t4,000", "S$4,000")));
for (const [k, [row, amount]] of [["Physiotherapy\t10", "S$10"], ["Room and board\t90", "S$90"], ["Interest\t3.50", "S$3.50"], ["Loss of one limb\t50.00", "S$50"], ["Maturity\t2,049", "S$2,049"], ["Commencement\t2,026", "S$2,026"],
  ["Benefit year\t2,026", "S$2,026"], ["Certificate\t123,456", "S$123,456"], ["Benefit multiple\t3.00", "S$3"], ["Policy no\t88,412", "S$88,412"], ["Number of claims benefit\t1,000", "S$1,000"]].entries())
  test(`N46.${k + 1} a small or year-like figure, or a label that is never money: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, heading] of ["Amounts are never in S$", "Amounts aren't in S$", "Amounts are approximately in S$", "Amounts may be in S$", "Amounts previously in S$", "SCHEDULE (amounts in S$, subject to conversion)", "Not all amounts are in S$"].entries())
  test(`N47.${k + 1} hedged or denied words: ${heading}`, () => hidden(under(heading, "Benefit\tAmount", "Death benefit\t120,000", "S$120,000")));
test("N48 a heading row quoted as if it were a row of the table", () => hidden(ask("Mira Castell", [J, H, "Benefit\t250", "Death\t100,000"], "Benefit\t250", "S$250")));
for (const [k, heading] of ["SCHEDULE (amounts in S$ for each insured person)", "Amounts are in Singapore dollars (S$).", "SCHEDULE (amounts in SGD.)", "All amounts in S$ for each life assured", "Figures in S$ - each insured", "Amounts in S$ per person per accident"].entries())
  test(`P14.${k + 1} the words may go on to say only whom each amount is for: ${heading}`, () => shown(under(heading, "Benefit\tAmount", "Death benefit\t120,000", "S$120,000"), "S$120,000"));
for (const [k, head] of ["Limit per policy year", "Per year limit", "Amount per night", "Long-term limit", "Sum insured", "What we pay", "Cover"].entries())
  test(`P15.${k + 1} a column named as money, however often it applies: ${head}`, () => shown(under(H, `Benefit\t${head}`, "Hospital cover\t12,500", "S$12,500"), "S$12,500"));
for (const [k, label] of ["Term life", "Mortgage term assurance", "Long-term care benefit", "Emergency dental", "Medical expenses for each accident"].entries())
  test(`P16.${k + 1} a cover's own name, or how often a sum applies, is not a count: ${label}`, () => shown(under(H, "Benefit\tAmount", `${label}\t12,500`, "S$12,500"), "S$12,500"));
test("P17 a figure under 1,000 is money when the head of its label says so; a plain label needs 1,000 or more", () => {
  shown(under(H, "Benefit\tAmount", "Ambulance fees\t50", "S$50"), "S$50");
  shown(under(H, "Benefit\tAmount", "Death benefit\t2,000", "S$2,000"), "S$2,000");
  shown(under(H, "Benefit\tAmount", "Accidental death\t100,000", "S$100,000"), "S$100,000");
  hidden(under(H, "Benefit\tAmount", "Accidental dental treatment\t500", "S$500"));
  hidden(under(H, "Benefit\tAmount", "Room and board\t365", "S$365"));
  hidden(under(H, "Benefit\tAmount", "Death\t100", "S$100"));
});
for (const [k, [row, amount]] of [["Shares\t1,000", "S$1,000"], ["Engine capacity\t1,600", "S$1,600"], ["Account\t118,204", "S$118,204"], ["Policy\t774,102", "S$774,102"], ["Benefit period\t1,095", "S$1,095"], ["Benefit multiple\t1,500", "S$1,500"]].entries())
  test(`N54.${k + 1} a label that is never money, whatever the figure: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, head] of ["Limit (days)", "Co-pay %", "Benefit (weeks)"].entries())
  test(`N56.${k + 1} a money column with a unit or a share in it: ${head}`, () => hidden(under(H, `Benefit\t${head}`, "Hospital cover\t1,250", "S$1,250")));
test("N55 \"Plan no\" is not a plan column", () => hidden(under(H, "Benefit\tPlan no", "Hospital cover\t1,250", "S$1,250")));
test("P20 a limit for each disability is a money column", () => shown(under(H, "Benefit\tLimit per disability", "Hospital cover\t12,500", "S$12,500"), "S$12,500"));
test("N49 the words name one currency and a sign after them another", () => hidden(under("All figures are shown in US dollars (S$)", "Benefit\tAmount", "Death benefit\t120,000", "US$120,000")));
test("N50 the wrapped line says more than whom each amount is for", () => hidden(under(["SCHEDULE (amounts in S$, for each", "bond held)"], "Benefit\tAmount", "Death benefit\t120,000", "S$120,000")));
test("N51 a year-like figure with no money word in its label", () => hidden(under(H, "Benefit\tAmount", "Special bonus\t2,026", "S$2,026")));
test("P18 a small figure under each plan column is that plan's amount", () =>
  shown(ask("Leo Okonkwo", [J, "SCHEDULE OF BENEFITS (amounts in S$)", "Benefit\tPlan A\tPlan B\tChild Plan", "Accidental dental treatment\t50\t80\t50"], "Accidental dental treatment\t50\t80\t50", "S$80"), "S$80"));
// The Test engineer's third round: the money word must be the head of the label or heading.
for (const [k, [row, amount]] of [["Benefit age\t65", "S$65"], ["Benefit days\t90", "S$90"], ["Benefit period\t24", "S$24"], ["Benefit %\t50", "S$50"], ["Premium paying years\t20", "S$20"], ["Premium term years\t20", "S$20"],
  ["Sum assured multiplier\t3", "S$3"], ["Benefit age\t1,000", "S$1,000"], ["Deferment\t365", "S$365"], ["Insured members\t120", "S$120"], ["Customer id\t774,102", "S$774,102"]].entries())
  test(`N52.${k + 1} a money word that is not the head of the label gives nothing: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, head] of ["Benefit duration", "Benefit factor", "Benefit ratio", "Limit multiplier", "Benefit instalments", "Payout frequency", "Amount of claims", "Plan code", "Per", "Each", "Per day"].entries())
  test(`N53.${k + 1} a column whose head word is not money: ${head}`, () => hidden(under(H, `Benefit\t${head}`, "Hospital cover\t1,365", "S$1,365")));
test("P19 a page that names an illness with \"multiple\" in it still shows its table", () =>
  shown(ask("Mira Castell", [J, H, "Benefit\tAmount", "Multiple sclerosis benefit\t120,000"], "Multiple sclerosis benefit\t120,000", "S$120,000"), "S$120,000"));
// The Test engineer's fourth round: a word of count, time, share or rate anywhere in the label, whatever money word is there.
for (const [k, [row, amount]] of [["Days of benefit\t90", "S$90"], ["Percentage of sum assured\t50", "S$50"], ["Years of premium\t20", "S$20"], ["Term of cover\t25", "S$25"], ["Start of cover\t2,026", "S$2,026"], ["Benefit (days)\t90", "S$90"],
  ["Benefit, days\t90", "S$90"], ["Benefit for 90 days\t90", "S$90"], ["Benefit at age\t65", "S$65"], ["Benefit per cent\t50", "S$50"], ["Premium (years payable)\t20", "S$20"], ["Time limit\t30", "S$30"], ["Trip limit\t90", "S$90"],
  ["Weight limit\t20", "S$20"], ["Co-insurance amount\t10", "S$10"], ["Bonus rate benefit\t3.50", "S$3.50"], ["Days of benefit\t12,500", "S$12,500"], ["Old age benefit\t12,500", "S$12,500"], ["Lump sum at age 18\t12,500", "S$12,500"],
  ["Premium due date amount\t12,500", "S$12,500"], ["Singapore\t048,583", "S$48,583"]].entries())
  test(`N57.${k + 1} a count, time, share or rate word anywhere in the label: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, [row, amount]] of [["Proportion of sum assured\t25", "S$25"], ["Level of cover\t2", "S$2"], ["Type of cover\t3", "S$3"], ["Loading on premium\t50", "S$50"], ["Renewal premium\t2,027", "S$2,027"],
  ["Maturity benefit\t2,049", "S$2,049"], ["Delay limit\t6", "S$6"], ["Extent of cover\t250", "S$250"], ["Odometer\t45,000", "S$45,000"], ["Fund holdings\t12,500", "S$12,500"]].entries())
  test(`N58.${k + 1} the money word is not what the figure is: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, [row, amount]] of [["Children benefit\t2", "S$2"], ["Plan benefit\t2", "S$2"], ["Bonus benefit\t3.50", "S$3.50"], ["Sum assured\t2049", "S$2,049"], ["Premium\t2027", "S$2,027"], ["Renewal premium\t2,027", "S$2,027"], ["Final benefit\t2,049", "S$2,049"], ["Cover (persons)\t250", "S$250"], ["Premium invoice\t448,201", "S$448,201"]].entries())
  test(`N63.${k + 1} a tiny benefit, a year-like figure or a paper's number: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
test("P22 a limit or a benefit of 100 or more is money; under 100 a cost's own name is", () => {
  shown(under(H, "Benefit\tAmount", "Outpatient limit\t300", "S$300"), "S$300");
  shown(under(H, "Benefit\tAmount", "Daily hospital benefit\t150", "S$150"), "S$150");
  shown(under(H, "Benefit\tAmount", "Daily hospital cash\t50", "S$50"), "S$50");
  shown(under(H, "Benefit\tAmount", "Medical expenses\t2,000", "S$2,000"), "S$2,000");
  shown(under(H, "Benefit\tAmount", "Maturity benefit\t12,500", "S$12,500"), "S$12,500");
});
for (const [k, label] of ["Death benefit (any cause)", "Accidental death (public transport)", "Medical expenses (accident)", "Level term benefit", "Surgical benefit, class A ward"].entries())
  test(`P23.${k + 1} a bracket or a plan word in a cover's name is not a unit: ${label}`, () => shown(under(H, "Benefit\tAmount", `${label}\t120,000`, "S$120,000"), "S$120,000"));
for (const [k, [row, amount]] of [["Benefit (days)\t1,090", "S$1,090"], ["Benefit (% of sum)\t1,050", "S$1,050"], ["Cover level\t1,200", "S$1,200"], ["Ward class 2\t1,200", "S$1,200"], ["Level of cover\t1,200", "S$1,200"]].entries())
  test(`N59.${k + 1} a unit in a label's bracket, or a level or class at its end: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, [row, amount]] of [["Overseas limit (RM)\t5,000", "S$5,000"], ["Overseas limit (Malaysia, RM)\t5,000", "S$5,000"], ["Overseas limit (JPY)\t5,000", "S$5,000"], ["Overseas limit (Rp)\t5,000", "S$5,000"],
  ["Benefit (x salary)\t3", "S$3"], ["Benefit (multiple)\t3", "S$3"], ["Benefit (mths)\t24", "S$24"], ["Benefit (wks)\t52", "S$52"], ["Benefit (pct)\t50", "S$50"], ["Limit (kg)\t20", "S$20"], ["Limit (000)\t250", "S$250"],
  ["Benefit (x salary)\t3,000", "S$3,000"], ["Limit (000)\t2,500", "S$2,500"], ["Term benefit\t20", "S$20"], ["Level 3 benefit\t3", "S$3"], ["Option benefit\t3", "S$3"]].entries())
  test(`N60.${k + 1} a code, a sign or a unit in a label's bracket, or a tiny figure beside a term or a level: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
test("N61 another currency's code in a bracket elsewhere on the page", () =>
  hidden(ask("Mira Castell", [J, H, "Benefit\tAmount", "Overseas limit (RM)\t5,000", "Death benefit\t120,000"], "Death benefit\t120,000", "S$120,000")));
for (const [k, [row, amount]] of [["Benefit (pounds)\t5,000", "S$5,000"], ["Cover (sq ft)\t1,200", "S$1,200"], ["Cover (persons)\t4", "S$4"], ["Limit (people)\t4", "S$4"], ["Limit (pieces)\t3", "S$3"], ["Benefit (us dollars)\t5,000", "S$5,000"],
  ["Cover (cu m)\t1,200", "S$1,200"], ["Death benefit (any cause)\t65", "S$65"]].entries())
  test(`N62.${k + 1} a currency word, a short unit or a tiny figure with a bracketed label: ${row.replace("\t", " | ")}`, () => hidden(under(H, "Benefit\tAmount", row, amount)));
for (const [k, label] of ["Death benefit (any cause)", "Accidental death (public transport)", "Medical expenses (accident)", "Daily income (in hospital)"].entries())
  test(`P25.${k + 1} plain words in a bracket: ${label}`, () => shown(under(H, "Benefit\tAmount", `${label}\t1,500`, "S$1,500"), "S$1,500"));
test("P26 plain words in a bracket with a sum of 100 or more under a money label", () => shown(under(H, "Benefit\tAmount", "Death benefit (any cause)\t150", "S$150"), "S$150"));
test("P27 a sum near 2,000 printed with its comma or cents is money", () => {
  shown(under(H, "Benefit\tAmount", "Annual premium\t2,049.00", "S$2,049"), "S$2,049");
  shown(under(H, "Benefit\tAmount", "Death benefit\t2,050", "S$2,050"), "S$2,050");
  shown(under(H, "Benefit\tAmount", "Funeral expenses\t2,025", "S$2,025"), "S$2,025");
  shown(under(H, "Benefit\tAmount", "Hospital cash benefit per day\t50", "S$50"), "S$50");
});
test("P24 the table's own currency in a label's bracket", () => shown(under(H, "Benefit\tAmount", "Overseas limit (S$)\t5,000", "S$5,000"), "S$5,000"));
test("P21 a deductible or an excess is a sum of money", () => {
  shown(under(H, "Benefit\tAmount", "Deductible\t500", "S$500"), "S$500");
  shown(under(H, "Benefit\tAmount", "Policy excess\t250", "S$250"), "S$250");
});

for (const f of failures) console.error(`FAIL ${f}`);
console.log(`said-currency-table: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
