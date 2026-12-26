/** A sum's card carries the terms printed with it: "S$100 per day, from the 4th day" was shown as S$100 where the model left the
 * rest out, or cut its quote short, and "We do not pay S$5,000 for surgery overseas" as S$5,000 (chat loop probe, 25 Dec).
 * Scripted: made-up documents and a fixed model statement, no real model. */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

type Condition = { text: string; quote: string };
function card(lines: string[], quote: string, amount: string, text: string, conditions: Condition[]): { amount: string; conditions: string[] } | null {
  const doc = { policyId: "p1", name: "p1.pdf", insurer: "Cedar Mutual", productName: "Cedar Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Ama Mensah", linkedPeople: ["Ama Mensah"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Cedar Mutual", ...lines].join("\n") }] };
  const house = { accountId: "66666666-6666-4666-8666-666666666666", currency: null, members: [{ name: "Ama Mensah", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: "Here it is.", nextSteps: [], question: null, statements: [{ kind: "amount", person: "Ama Mensah", document: "D1", quote, text, amount, percentOf: null, conditions, alternativeGroup: null }] };
  const shown = (verifyAnswer(house, readModelAnswer(raw)!, ["What do I get?"]).answer.statements ?? []).find((s) => s.amount);
  return shown ? { amount: shown.amount!.text, conditions: shown.conditions ?? [] } : null;
}
let passed = 0;
const failures: string[] = [];
function expect(name: string, lines: string[], quote: string, amount: string, want: ReturnType<typeof card>, text = "The benefit.", conditions: Condition[] = []) {
  const got = card(lines, quote, amount, text, conditions);
  try { assert.deepEqual(got, want); passed++; } catch { failures.push(`${name}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}
const carries = (name: string, lines: string[], quote: string, amount: string, ...conditions: string[]) => expect(name, lines, quote, amount, { amount, conditions });
const CASH = "Hospital cash\tS$100 per day, from the 4th day";

// From the figure's own cell and the words beside it.
carries("the rest of its cell", [CASH], CASH, "S$100", "per day, from the 4th day");
carries("the rest of its cell, the quote cut short", [CASH], "Hospital cash\tS$100", "S$100", "per day, from the 4th day");
carries("a cell beside it", ["Surgery\tS$5,000\tafter a 90-day waiting period"], "Surgery\tS$5,000", "S$5,000", "after a 90-day waiting period");
carries("in brackets", ["Accidental death\tS$50,000 (public transport only)"], "Accidental death\tS$50,000", "S$50,000", "public transport only");
carries("a waiting period in its own column", ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days"], "Surgery\tS$5,000", "S$5,000", "Waiting period: 30 days");
carries("its own plan's", ["Benefit\tPlan A\tPlan B", "Dental\tS$300 per year\tS$500 per visit"], "Dental\tS$300 per year\tS$500 per visit", "S$500", "per visit");
carries("never another plan's", ["Benefit\tPlan A\tPlan B", "Dental\tNot included in this plan\tS$500"], "Dental\tNot included in this plan\tS$500", "S$500");
carries("its own row's where two rows print the figure", ["Surgery\tS$5,000\tper year", "Dental\tS$5,000\tper visit"], "Dental\tS$5,000", "S$5,000", "per visit");
expect("a limit is a limit", ["Medical expenses\tUp to S$5,000 per accident"], "S$5,000", "S$5,000", { amount: "Up to S$5,000", conditions: ["per accident"] });

// Never another benefit's, person's or plan's.
const TWO = "Surgery\tS$5,000\tonce per year\tDental\tS$300\tper visit";
carries("two benefits on a row, the first", [TWO], "Surgery\tS$5,000", "S$5,000", "once per year");
carries("two benefits on a row, the second", [TWO], "Dental\tS$300", "S$300", "per visit");
for (const [own, other, words] of [["Ama", "Kofi", "per visit only"], ["Adult", "Child", "Not covered under age 5"], ["Classic", "Premier", "Once per year"], ["Singapore", "Overseas", "Only in an emergency"]]) carries(`${other}'s column`, [`Benefit\t${own}\t${other}`, `Dental\tS$300\t${words}`], "Dental\tS$300", "S$300");
const SHARES = ["Benefit\tPlan A\tCo-pay\tPlan B\tCo-pay", "Dental\tS$300\t10%\tS$500\t20%"];
carries("its own plan's co-pay", SHARES, SHARES[1], "S$300", "Co-pay: 10%");
carries("its own plan's co-pay, the second", SHARES, SHARES[1], "S$500", "Co-pay: 20%");
carries("a waiting period for both plans", ["Benefit\tPlan A\tPlan B\tWaiting period", "Dental\tS$300\tS$500\t30 days"], "Dental\tS$300\tS$500\t30 days", "S$300", "Waiting period: 30 days");
carries("a column of conditions", ["Benefit\tLimit\tConditions", "Dental\tS$300\tper visit"], "Dental\tS$300", "S$300", "per visit");
expect("the card says the opposite", ["Dental\tS$300\tnot payable in the first 30 days"], "Dental\tS$300", "S$300", { amount: "S$300", conditions: ["not payable in the first 30 days"] }, "Dental is payable in the first 30 days.");

// From its sentence.
const REFERRED = "We pay S$5,000 for surgery only if a specialist refers you";
carries("the end of its sentence", ["Surgery benefit", REFERRED + "."], "We pay S$5,000 for surgery", "S$5,000", REFERRED);
carries("the start of its sentence", ["If a specialist refers you, we pay S$5,000 for surgery."], "we pay S$5,000 for surgery", "S$5,000", "If a specialist refers you, we pay S$5,000 for surgery");
carries("a sentence over three lines", ["We will pay you S$5,000 for", "surgery, but only if it is done", "within 90 days of the accident."], "We will pay you S$5,000 for", "S$5,000", "We will pay you S$5,000 for surgery, but only if it is done within 90 days of the accident");
carries("its own bullet", ["We pay:", "- S$5,000 for surgery", "- S$300 for dental, only at panel clinics"], "S$300 for dental", "S$300", "S$300 for dental, only at panel clinics");
carries("never the next bullet's", ["We pay:", "- S$5,000 for surgery", "- S$300 for dental, only at panel clinics"], "S$5,000 for surgery", "S$5,000");
carries("never the next sentence's", ["We pay S$5,000 for surgery. Dental is paid only at panel clinics."], "We pay S$5,000 for surgery.", "S$5,000");

// From the footnote its row points to.
carries("a footnote", ["Surgery*\tS$5,000", "* Not payable for cosmetic surgery."], "Surgery*\tS$5,000", "S$5,000", "Not payable for cosmetic surgery.");
carries("a numbered footnote further down", ["Surgery (1)\tS$5,000", "Dental (2)\tS$300", "(1) Payable once in a lifetime.", "(2) Payable per visit."], "Surgery (1)\tS$5,000", "S$5,000", "Payable once in a lifetime.");
carries("no footnote of another row", ["Surgery\tS$5,000", "Dental*\tS$300", "* Payable per visit."], "Surgery\tS$5,000", "S$5,000");

// Said once only.
expect("said by the card", [CASH], CASH, "S$100", { amount: "S$100", conditions: [] }, "Hospital cash is paid per day, from the 4th day.");
expect("said by a condition", [CASH], CASH, "S$100", { amount: "S$100", conditions: ["Paid per day, starting on the 4th day."] }, "Hospital cash.", [{ text: "Paid per day, starting on the 4th day.", quote: "per day, from the 4th day" }]);
carries("nothing to add", ["Surgery\tS$5,000"], "Surgery\tS$5,000", "S$5,000");
carries("a status is no term", ["Surgery\tS$5,000\tIncluded"], "Surgery\tS$5,000", "S$5,000");

// Columns that hold a row to something, lines that only look like one sentence, and a mark on the figure itself.
carries("a co-payment and a deductible column", ["Benefit\tLimit\tCo-pay\tDeductible", "Surgery\tS$5,000\t10%\tS$500"], "Surgery\tS$5,000", "S$5,000", "Co-pay: 10%", "Deductible: S$500");
carries("a column of days", ["Benefit\tLimit\tMaximum days", "Hospital cash\tS$100\t60 days"], "Hospital cash\tS$100", "S$100", "Maximum days: 60 days");
carries("twice a year", ["Benefit\tPlan A\tPlan B", "Dental\tS$300, once a year\tS$600, twice a year"], "Dental\tS$300, once a year\tS$600, twice a year", "S$600", "twice a year");
carries("never the line below in a list", ["Sum assured: S$200,000", "Premium: S$50 per month", "Not covered: war"], "Sum assured: S$200,000", "S$200,000");
carries("never the next label on its line", ["Sum assured: S$200,000 Premium: S$50 per month"], "Sum assured: S$200,000", "S$200,000");
carries("only its own line of a price list", ["Each GP visit S$30", "Each specialist visit S$100", "Maximum each year S$1,000"], "Each GP visit S$30", "S$30", "Each GP visit S$30");
carries("a wrapped line, then a new sentence with no stop", ["You are covered for S$100,000 if you die", "or become totally disabled before age 70", "Your premium is S$45 per month"], "You are covered for S$100,000", "S$100,000", "You are covered for S$100,000 if you die or become totally disabled before age 70");
carries("a mark on the figure", ["Benefit\tLimit", "Dental\tS$300*", "*Panel dentists only."], "Dental\tS$300*", "S$300", "Panel dentists only.");
carries("a first part the household pays", ["We won't pay the first S$500 of any claim."], "S$500 of any claim", "S$500", "We won't pay the first S$500 of any claim");

// A sum said not to be paid.
expect("not paid", ["We do not pay S$5,000 for surgery overseas."], "pay S$5,000 for surgery", "S$5,000", null);
expect("never paid", ["Surgery overseas is never covered for S$5,000."], "covered for S$5,000", "S$5,000", null);
carries("not paid unless", ["We will not pay the S$5,000 surgery benefit unless a doctor refers you."], "S$5,000 surgery benefit", "S$5,000", "We will not pay the S$5,000 surgery benefit unless a doctor refers you");
carries("not more than is a limit", ["We will not pay more than S$5,000 for surgery."], "S$5,000 for surgery", "S$5,000", "We will not pay more than S$5,000 for surgery");
carries("another column's word", ["Benefit\tSGD\tUSD", "Surgery\tNot covered\tUS$5,000"], "Surgery\tNot covered\tUS$5,000", "US$5,000");

// Only the heading of its own table: a title, a blank line, a sentence or another heading ends it (Test engineer, PR 1540).
for (const column of ["Waiting period", "Co-pay", "Deductible", "Maximum days"]) for (const [what, between] of [["a title", ["Premiums"]], ["a blank line", [""]], ["a sentence", ["Premiums are due every year."]], ["another heading", ["Item\tAmount"]]] as [string, string[]][])
  carries(`${column} past ${what}`, [`Benefit\tLimit\t${column}`, "Surgery\tS$5,000\t30 days", ...between, "Annual premium\tS$850\t30 days"], "Annual premium\tS$850", "S$850");
carries("its own table's waiting period, rows down", ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days", "Dental\tAs charged\t60 days", "Scans\tS$850\t90 days"], "Scans\tS$850", "S$850", "Waiting period: 90 days");
// A row told in words is no heading: its "No deductible" is not the next row's (Critic, PR 1540).
for (const words of ["After a 30-day waiting period", "No deductible", "Waiting period waived", "Subject to a 10% co-payment"]) for (const limit of ["As charged", "See page 4"]) {
  carries(`${words}, ${limit}, on the row above`, ["Benefit\tLimit\tConditions", `Dental\t${limit}\t${words}`, "Scans\tS$850\t90 days"], "Scans\tS$850", "S$850");
  carries(`${words}, ${limit}, under a waiting period`, ["Benefit\tLimit\tWaiting period", `Dental\t${limit}\t${words}`, "Scans\tS$850\t90 days"], "Scans\tS$850", "S$850", "Waiting period: 90 days");
}
for (const part of ["Section B", "Hospital benefits", "Outpatient"]) carries(`its own table's waiting period, under ${part}`, ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days", part, "Scans\tS$850\t90 days"], "Scans\tS$850", "S$850", "Waiting period: 90 days");
// What its heading names, in other words.
for (const [column, cells] of Object.entries({ "Waiting period": ["30 consecutive days", "90 calendar days", "30th day"], "Co-pay": ["10%*", "S$50 excess", "10% above S$5,000", "10% co-insurance", "Member pays 10%", "Lower of 10% and S$50"], Excess: ["S$600 all claims", "First S$600"], "Maximum days": ["60 consecutive days", "30 days any one disability"], "Maximum visits": ["12 sessions"] })) for (const cell of cells)
  carries(`${column}: ${cell}`, [`Benefit\tLimit\t${column}`, `Surgery\tS$5,000\t${cell}`], "Surgery\tS$5,000", "S$5,000", `${column}: ${cell}`);
for (const row of ["Accident excess", "Accident cover bonus"]) carries(`${row}, past a gap`, ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days", "", `${row}\tS$850\t30 days`], `${row}\tS$850`, "S$850");
// A title over "(a)" or a small letter is a title, not a label that wraps (Critic, PR 1550).
for (const [title, row] of [["Premiums", "(a) Basic plan"], ["Optional riders", "(a) Dental cash"], ["Fees we charge", "(1) Late payment"], ["Premium due each year", "basic plan"], ["Discounts", "healthy living"]])
  carries(`${title} over ${row}`, ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days", title, `${row}\tS$850\t30 days`], `${row}\tS$850`, "S$850");
for (const [label, rest] of [["Hospital cash for each day in a", "private ward"], ["Daily hospital", "income benefit"], ["Hospital cash", "(private ward)"]])
  carries(`${label} wraps`, ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days", label, `${rest}\tS$850\t90 days`], `${rest}\tS$850`, "S$850", "Waiting period: 90 days");
for (const cell of ["30 days or 2 claims", "30 days (2 visits a day)", "90 days, 3 trips a year"]) carries(`Maximum days: ${cell}`, ["Benefit\tLimit\tMaximum days", `Surgery\tS$5,000\t${cell}`], "Surgery\tS$5,000", "S$5,000", `Maximum days: ${cell}`);
carries("excl. before a capital", ["We pay S$5,000 for surgery excl. Dental surgery, only once a year."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery excl. Dental surgery, only once a year");
// A cell that is not what its heading names says nothing of the sum.
for (const [column, wrong, right] of [["Waiting period", "12 instalments", "3 months"], ["Co-pay", "5% discount", "10% of each bill"], ["Deductible", "2 claims", "S$500 per year"], ["Maximum days", "due 1 March 2027", "60 days per year"]]) {
  carries(`${column} over ${wrong}`, [`Benefit\tLimit\t${column}`, `Surgery\tS$5,000\t${wrong}`], "Surgery\tS$5,000", "S$5,000");
  carries(`${column} over ${right}`, [`Benefit\tLimit\t${column}`, `Surgery\tS$5,000\t${right}`], "Surgery\tS$5,000", "S$5,000", `${column}: ${right}`);
}
// "Not covered" on the line above is another benefit's.
for (const above of [["Cosmetic surgery is not covered"], ["Cosmetic surgery\tNot covered"], ["War and riot are not covered", ""], ["If you were drunk we will not pay"], ["Loss of cash is never paid"]])
  carries(`below: ${above[0]}`, [...above, "S$5,000 for other surgery"], "S$5,000 for other surgery", "S$5,000");
// "We do not pay" that wraps wants the sum on the next line.
for (const above of ["We do not pay", "We will not pay you", "We won't pay for", "Call us first. We do not cover the"]) expect(`not paid, wrapped: ${above}`, [above, "S$5,000 for surgery overseas."], "S$5,000 for surgery", "S$5,000", null);
for (const title of ["What we do not pay", "If you were drunk we do not pay"]) carries(`below: ${title}`, [title, "S$5,000 for other surgery"], "S$5,000 for other surgery", "S$5,000");
carries("not paid unless, wrapped", ["We will not pay", "S$5,000 for surgery unless a doctor refers you."], "S$5,000 for surgery", "S$5,000", "S$5,000 for surgery unless a doctor refers you");
// A mark is answered only by the notes of its own table, and only by one.
const MARKED = ["Benefit\tLimit", "Surgery*\tS$5,000", "Dental\tS$300"];
carries("its own note", [...MARKED, "", "Notes", "* Only at panel hospitals", "** Per visit"], "Surgery*\tS$5,000", "S$5,000", "Only at panel hospitals");
carries("its own note, over two lines", [...MARKED, "* Only at panel hospitals that you", "ask us about first"], "Surgery*\tS$5,000", "S$5,000", "Only at panel hospitals that you ask us about first");
carries("an exclusion's bullet", [...MARKED, "Exclusions", "* We do not pay if you were drunk"], "Surgery*\tS$5,000", "S$5,000");
carries("a duty's number", ["Benefit\tLimit", "Surgery (1)\tS$5,000", "Your duties", "(1) You must tell us within 30 days of any claim."], "Surgery (1)\tS$5,000", "S$5,000");
carries("the next table's note", [...MARKED, "Premiums", "Annual premium*\tS$850", "* Not guaranteed after the first year"], "Surgery*\tS$5,000", "S$5,000");
carries("the next table's note, with a heading", [...MARKED, "Item\tPremium", "Annual premium*\tS$850", "* Not guaranteed after the first year"], "Surgery*\tS$5,000", "S$5,000");
carries("two notes with one mark", [...MARKED, "* Only at panel hospitals", "* Only once a year"], "Surgery*\tS$5,000", "S$5,000");
// A sentence is not cut at "Dr." or "e.g.".
carries("Dr.", ["We pay S$5,000 for surgery if Dr. Tan or another panel surgeon operates, but not overseas. Call us first."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery if Dr. Tan or another panel surgeon operates, but not overseas");
carries("e.g.", ["We pay S$5,000 for surgery, e.g. on a knee, only at panel hospitals. Call us first."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery, e.g. on a knee, only at panel hospitals");
carries("a sentence that ends in no", ["Is dental paid? The answer is no. We pay S$5,000 for surgery only at panel hospitals."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery only at panel hospitals");

// A gap or a wrapped label inside one table keeps its waiting period; "Section B - What you pay" does not (Test engineer, PR 1540).
const WAIT = ["Benefit\tLimit\tWaiting period", "Surgery\tS$5,000\t30 days"];
carries("a blank line between two benefits", [...WAIT, "", "Dental treatment\tS$850\t90 days"], "Dental treatment\tS$850", "S$850", "Waiting period: 90 days");
carries("a wrapped label on the row above", ["Benefit\tLimit\tWaiting period", "Hospital cash for each day in a", "private ward\tS$200\t30 days", "Scans\tS$850\t90 days"], "Scans\tS$850", "S$850", "Waiting period: 90 days");
carries("its own wrapped label", [...WAIT, "Cash for each day in a", "private ward\tS$200\t60 days"], "private ward\tS$200", "S$200", "Waiting period: 60 days");
for (const [what, between] of [["what you pay", ["Section B - What you pay"]], ["a title after a blank line", ["", "Premiums"]], ["another heading after a blank line", ["", "Item\tAmount"]], ["a title that wraps", ["What each person in", "your family pays:"]]] as [string, string[]][])
  carries(`never past ${what}`, [...WAIT, ...between, "Dental treatment\tS$850\t90 days"], "Dental treatment\tS$850", "S$850");
for (const label of ["Annual premium", "Cancer premium", "Policy fee", "Hospital admission charges", "Item 4"]) carries(`${label} past a blank line`, [...WAIT, "", `${label}\tS$850\t90 days`], `${label}\tS$850`, "S$850");
// "Ltd." and "max." end a sentence where a new one starts; "max. 3 visits" and "Pte. Ltd. hospitals" do not.
carries("Ltd. at the end", ["We are Cedar Mutual Ltd. We pay S$5,000 for surgery only at panel hospitals."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery only at panel hospitals");
carries("max. at the end", ["We pay S$5,000 for surgery per year max. Dental care is not covered."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery per year max");
carries("max. before a count", ["We pay S$5,000 for surgery, max. 3 times a year. Call us first."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery, max. 3 times a year");
carries("Dr. in the sentence before", ["Only Dr. Tan may refer you. We pay S$5,000 for surgery only at panel hospitals."], "S$5,000 for surgery", "S$5,000", "We pay S$5,000 for surgery only at panel hospitals");
// "We do not pay" is carried over a line's end in a sentence, never out of a table's row.
carries("a row that says we do not pay", ["Dental\tWe do not pay", "S$5,000\tSurgery"], "S$5,000\tSurgery", "S$5,000");

// Words that make it another sum: a share, a multiple, one end of a range, an old or later sum, an example, a rider not taken.
for (const [row, amount, term] of [
  ["Loss of one eye\t50% of S$100,000", "S$100,000", "50% of S$100,000"], ["Burns\t2 times S$50,000", "S$50,000", "2 times S$50,000"], ["Dental\tThe lower of S$500 and the bill", "S$500", "The lower of S$500 and the bill"],
  ["Dental\tS$500 to S$1,000", "S$1,000", "S$500 to S$1,000"], ["Dental\tS$500 - S$1,000", "S$500", "S$500 - S$1,000"], ["Surgery\tS$5,000 (previously S$3,000)", "S$3,000", "S$5,000 (previously S$3,000)"],
  ["Hospital cash\tS$200/day", "S$200", "per day"], ["Hospital cash\tS$200 daily", "S$200", "daily"], ["Dental rider (declined)\tS$500", "S$500", "declined"], ["Dental (per year)\tS$500", "S$500", "per year"],
  ["Surgery\tS$8,000 from 1 March 2027", "S$8,000", "from 1 March 2027"], ["Surgery\tS$8,000\tStarting March 2027", "S$8,000", "Starting March 2027"],
] as [string, string, string][]) carries(row, [row], row, amount, term);
for (const [line, amount] of [["We pay 80% of the bill up to S$2,000 for dental work.", "S$2,000"], ["Surgery limit increased from S$3,000 to S$5,000.", "S$3,000"], ["Surgery limit increased from S$3,000 to S$5,000.", "S$5,000"], ["Without this rider we pay S$1,000 for surgery.", "S$1,000"], ["We pay S$5,000 in Singapore and S$2,000 elsewhere.", "S$2,000"], ["We pay whichever is lower, S$5,000 or the bill.", "S$5,000"], ["From 1 March 2027 the surgery limit is S$8,000.", "S$8,000"], ["Example: a dental bill of S$900. We pay S$720.", "S$720"]] as [string, string][])
  expect(line, [line], line, amount, { amount: /up to/.test(line) ? `Up to ${amount}` : amount, conditions: [line.replace(/\.$/, "")] });
// Nothing to add: a name in brackets, a sum already said with its words, an example that ended.
for (const row of ["Surgery (day case)\tS$5,000", "Accident (Mira)\tS$5,000", "Daily hospital cash\tS$5,000", "Surgery (1)\tS$5,000", "Hospital (A&E) care\tS$5,000"]) carries(row, [row], row, "S$5,000");
expect("already said", ["Loss of one eye\t50% of S$100,000"], "Loss of one eye\t50% of S$100,000", "S$100,000", { amount: "S$100,000", conditions: [] }, "Loss of one eye pays 50% of S$100,000.");
carries("a limit in the label", ["Dental (S$500 a year)\tS$80"], "Dental (S$500 a year)\tS$80", "S$80", "Dental (S$500 a year)");
carries("a new line after an example", ["Example: a dental bill of S$900.", "We pay S$720 for scans."], "We pay S$720 for scans.", "S$720");

for (const f of failures) console.error("FAIL", f);
console.log(`unsaid terms: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
