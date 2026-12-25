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

for (const f of failures) console.error("FAIL", f);
console.log(`unsaid terms: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
