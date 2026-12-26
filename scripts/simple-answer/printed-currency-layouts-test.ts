/** Ask shows a sum whose currency its own label or a differently laid out heading prints (chat loop probe, 25 Dec), and still
 * shows none for a count, a rate or another table's row. Scripted: made-up documents and a fixed model statement. */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

function cards(lines: string[], quote: string, amount: string): string[] {
  const doc = { policyId: "p1", name: "p1.pdf", insurer: "Cedar Mutual", productName: "Cedar Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Ama Mensah", linkedPeople: ["Ama Mensah"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Cedar Mutual", "POLICY SCHEDULE", "Insured: Ama Mensah", ...lines].join("\n") }] };
  const house = { accountId: "62626262-6262-4626-8626-626262626262", currency: null, members: [{ name: "Ama Mensah", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here it is.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "What it prints.", person: "Ama Mensah", document: "D1", quote, amount, percentOf: null, conditions: [], alternativeGroup: null }] };
  return ((verifyAnswer(house, readModelAnswer(raw)!, ["How much is it?"]).answer.statements ?? []) as { amount?: { text: string } | null }[]).flatMap((s) => (s.amount ? [s.amount.text] : []));
}
let passed = 0;
const failures: string[] = [];
function expect(name: string, lines: string[], quote: string, claim: string, want: string[]) {
  try { assert.deepEqual(cards(lines, quote, claim), want); passed++; } catch { failures.push(`${name}: got ${JSON.stringify(cards(lines, quote, claim))}, want ${JSON.stringify(want)}`); }
}
const line = (text: string, claim: string, want: string[] = [claim]) => expect(text.replace(/\t/g, " | "), [text], text, claim, want);

// The label gives the currency.
line("Sum insured (S$)\t100,000", "S$100,000");
line("Sum insured (S$): 100,000", "S$100,000");
line("Sum insured in S$: 100,000", "S$100,000");
line("Sum insured (S$)\t: 100,000", "S$100,000");
line("Daily hospital cash (S$)\t90", "S$90");
line("Daily hospital cash (S$): 150 per day", "S$150");
line("Annual premium (S$): 1,200.50", "S$1,200.50");
line("Overseas limit (RM)\t50,000", "RM50,000");
expect("each plan's cell", ["\tPlan A\tPlan B", "Annual limit (S$)\t50,000\t80,000"], "Annual limit (S$)\t50,000\t80,000", "S$80,000", ["S$80,000"]);
expect("the row's own currency, not the page's", ["Currency: SGD", "Overseas limit (RM)\t5,000"], "Overseas limit (RM)\t5,000", "RM5,000", ["RM5,000"]);
expect("never the page's in its place", ["Currency: SGD", "Overseas limit (RM)\t5,000"], "Overseas limit (RM)\t5,000", "S$5,000", []);
for (const [row, claim] of [["Units (S$)\t100", "S$100"], ["Rate per 1,000 (S$)\t3.50", "S$3.50"], ["Sum insured (S$'000)\t500", "S$500"], ["Policy number (S$)\t48,213", "S$48,213"], ["Bonus year (S$)\t2027", "S$2,027"],
  ["Hospital cash (S$): 150 per day for 90 days", "S$90"], ["Hospital cash (S$): 150  Days: 90", "S$90"], ["Exchange rate US$ to S$: 1.35", "S$1.35"], ["Members insured (S$)\t1,200", "S$1,200"], ["Children (S$)\t3", "S$3"], ["Policy term (S$)\t20", "S$20"], ["Issue date (S$)\t2019", "S$2,019"]]) line(row, claim, []);
expect("a labelled row under a column of days", ["Benefit\tDays", "Hospital cash (S$)\t90"], "Hospital cash (S$)\t90", "S$90", []);
expect("the count beside a labelled sum", ["Benefit\tAmount\tDays", "Hospital cash (S$)\t150\t90"], "Hospital cash (S$)\t150\t90", "S$90", []);
expect("a label and a column in two currencies", ["Benefit\tLimit (RM)", "Overseas (S$)\t5,000"], "Overseas (S$)\t5,000", "S$5,000", []);
expect("a scale in a footnote", ["Sum insured (S$)\t500", "Figures in thousands"], "Sum insured (S$)\t500", "S$500", []);

// The heading gives it, past a wrapped name, a sentence, an empty remarks cell or a row of plans.
const HEAD = "Benefit\tLimit (S$)";
const table = (name: string, lines: string[], want: string[] = ["S$5,000"], claim = "S$5,000") => expect(name, lines, lines.at(-1)!, claim, want);
table("the first line of a wrapped name", [HEAD, "Accidental death and", "permanent disablement\t5,000"]);
table("a wrapped name above", [HEAD, "Accidental death and", "permanent disablement\t100,000", "Funeral\t5,000"]);
table("a sentence above", [HEAD, "Death\t100,000", "Payable to the estate.", "Funeral\t5,000"]);
table("an empty remarks cell", ["Benefit\tLimit (S$)\tRemarks", "Death\t100,000\tPer policy year", "Funeral\t5,000"]);
table("an empty cell at the heading's end", ["Benefit\tLimit (S$)\t", "Funeral\t5,000"]);
table("one heading over the plans", [HEAD, "\tPlan A\tPlan B", "Funeral\t5,000\t8,000"]);
table("one heading of days over the plans", ["Benefit\tDays", "\tPlan A\tPlan B", "Hospital cash\t90\t120"], [], "S$90");
table("two headings over the plans", ["Benefit\tLimit (S$)\tDays", "\tPlan A\tPlan B", "Hospital cash\t90\t120"], [], "S$120");
table("an empty cell that may be the sum", ["Benefit\tLimit (S$)\tDays", "Hospital cash\t90"], [], "S$90");
table("an empty cell that may be the days", ["Benefit\tDays\tLimit (S$)", "Hospital cash\t90"], [], "S$90");
for (const title of ["FUND HOLDINGS", "units in the fund", "units held for", "Paid by your units in the fund.", "Policy details", "Overseas benefits paid in RM and", "overseas benefits in baht", "steps walked by", "distance covered in km", "repayments so far"]) table(`past "${title}"`, [HEAD, "Death\t100,000", title, "Global Growth\t5,000"], []);

// A sum printed by the day or the visit, and more covers by name.
for (const [row, sum] of [["Hospital cash\t200 per day", "S$200"], ["Room and board\t500 per day", "S$500"], ["Consultation\t60 per visit", "S$60"], ["Group term life\t100,000", "S$100,000"], ["Life\t100,000", "S$100,000"], ["Laptop\t1,000", "S$1,000"]]) table(`"${row.replace("\t", " | ")}" under a S$ column`, [HEAD, row], [sum], sum);
for (const [row, sum] of [["Home nursing visits\t30 per week", "S$30"], ["Physiotherapy\t12 per month", "S$12"], ["Hospital cash\t90 per year", "S$90"], ["Mileage\t100 per day", "S$100"], ["Mileage (S$)\t15,000 per year", "S$15,000"], ["Whole life\t99", "S$99"]]) table(`"${row.replace("\t", " | ")}" is no sum`, [HEAD, row], [], sum);

// Words quoted with the line above still find the figure's own row.
expect("quoted with its heading", [HEAD, "Funeral\t5,000"], `${HEAD}\nFuneral\t5,000`, "S$5,000", ["S$5,000"]);
expect("quoted with the row above", [HEAD, "Death\t100,000", "Funeral\t5,000"], "Death\t100,000\nFuneral\t5,000", "S$5,000", ["S$5,000"]);
expect("a count quoted with its heading", ["Benefit\tLimit (S$)\tDays", "Hospital cash\t150\t90"], "Benefit\tLimit (S$)\tDays\nHospital cash\t150\t90", "S$90", []);

// A box: a line of names over a line of values.
const BOX = "Sum insured (S$)\tAnnual premium (S$)\tPolicy term (years)";
const box = (name: string, heads: string, values: string, claim: string, want: string[] = [claim]) => expect(`a box, ${name}`, [heads, values], `${heads}\n${values}`, claim, want);
box("the sum", BOX, "100,000\t1,200.50\t20", "S$100,000");
box("the premium", BOX, "100,000\t1,200.50\t20", "S$1,200.50");
box("never the years", BOX, "100,000\t1,200.50\t20", "S$20", []);
box("one name over one value", "Sum insured (S$)", "100,000", "S$100,000");
box("the same figure under two currencies", "Sum insured (S$)\tOverseas limit (RM)", "5,000\t5,000", "S$5,000", []);
box("a value missing", BOX, "100,000\t1,200.50", "S$100,000", []);
box("units", "Units (S$)\tAnnual premium (S$)", "1,000\t1,200.50", "S$1,000", []);
box("a policy number", "Policy number (S$)\tAnnual premium (S$)", "48,213\t1,200.50", "S$48,213", []);
expect("a box quoted by its values alone", [BOX, "100,000\t1,200.50\t20"], "100,000\t1,200.50\t20", "S$100,000", ["S$100,000"]);

// "Limit ($)" names no currency: the figure keeps the sign the document prints, as "$5,000" in the cell does.
for (const claim of ["$5,000", "S$5,000", "5,000"]) table(`under a "$" column, claimed as ${claim}`, ["Benefit\tLimit ($)", "Funeral\t5,000"], ["$5,000"], claim);
table("a \"$\" column on a page in ringgit", ["All amounts are in RM.", "Benefit\tLimit ($)", "Funeral\t5,000"], ["RM5,000"], "RM5,000");
for (const h of ["Days ($)", "Limit ($'000)", "Units ($)", "Limit (NZ$)", "Limit C$"]) table(`under "${h}"`, [`Benefit\t${h}`, "Hospital cash\t90"], [], "$90");

// A currency's code inside a word is no currency: "fraudulent" and "audit" hold "AUD", "Europe" and "neurology" hold "EUR".
for (const words of ["A fraudulent claim ends this policy.", "We may audit any claim.", "Audiology is covered.", "Travel in Europe is covered.", "Neurology clinics", "Amateur sports are covered.", "TRAVEL IN EUROPE", "INSURED: AUDREY TAN", "ANNUAL AUDITS", "MYRTLE COURT"]) {
  expect(`beside "${words}"`, ["Currency: SGD", "Benefit\tLimit", "Funeral\t5,000", words], "Funeral\t5,000", "S$5,000", ["S$5,000"]);
}
for (const words of ["Overseas limits are in AUD.", "Premiums are paid in EUR", "The rider pays in euros.", "Rider sum insured EUR500", "5,000 ringgits", "Limits in USDs", "Figures in EURm", "TEUR 5", "Rate USDSGD", "EURSGD", "EUROPE LIMITS IN EUR", "EUROPE: AUDUSD", "LimitUSD", "USDollars", "The eurozone"]) {
  expect(`never beside "${words}"`, ["Currency: SGD", "Benefit\tLimit", "Funeral\t5,000", words], "Funeral\t5,000", "S$5,000", []);
}

// Two currencies side by side: 365, 2000 and a mark are cells of the row where it keeps the table's own rate.
const TWO = ["Benefit\tSGD\tUSD", "Dental expenses\t800\t600"];
table("365 beside 270", [...TWO, "Hospital cash\t365\t270"], ["S$365"], "S$365");
table("2000 beside 1480", [...TWO, "Annual limit\t2000\t1480"], ["US$1,480"], "US$1,480");
table("a note beside a sum", [...TWO, "Medical expenses\tSee note 1\t3,700"], ["US$3,700"], "US$3,700");
table("a count beside a sum", [...TWO, "Medical expenses\t2\t5,000"], [], "US$5,000");
table("a year beside a sum", [...TWO, "Medical expenses\t2024\t5,000"], [], "US$5,000");

for (const f of failures) console.error("FAIL", f);
if (failures.length) process.exit(1);
console.log(`printed currency layouts: ${passed} checks passed`);
