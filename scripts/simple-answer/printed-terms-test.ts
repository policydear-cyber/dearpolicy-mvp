/** Ask never says a length of time, a share or a cover that the words it quotes contradict ("a 90-day waiting period" on "30
 * days", "is covered" on "is not covered"): the card says what the document prints (chat loop probe, 25 Dec). Scripted:
 * made-up documents and a fixed model statement, no real model. */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

type Shown = { line: string; steps: string[]; texts: string[]; conditions: string[] };
function answered(page: string[], statement: Record<string, unknown>, line = "Here it is.", asked = "What does my plan say?", nextSteps: string[] = []): Shown {
  const doc = { policyId: "p1", name: "p1.pdf", insurer: "Cedar Mutual", productName: "Cedar Plan", policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Ama Mensah", linkedPeople: ["Ama Mensah"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Cedar Mutual", "POLICY SCHEDULE", "Insured: Ama Mensah", ...page].join("\n") }] };
  const house = { accountId: "63636363-6363-4636-8636-636363636363", currency: null, members: [{ name: "Ama Mensah", relationship: "self" }], documents: [doc] } as unknown as Household;
  const raw = { bottomLine: line, nextSteps, question: null, statements: [{ kind: "fact", person: "Ama Mensah", document: "D1", amount: null, percentOf: null, conditions: [], alternativeGroup: null, ...statement }] };
  const { answer } = verifyAnswer(house, readModelAnswer(raw)!, [asked]);
  return { line: answer.bottomLine ?? answer.summary ?? "", steps: answer.nextSteps ?? [], texts: (answer.statements ?? []).map((s) => s.text), conditions: (answer.statements ?? []).flatMap((s) => s.conditions ?? []) };
}
let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message.split("\n").slice(0, 6).join(" ") : e}`); } }
const plain = (quote: string) => quote.replace(/\t/g, " ");
/** The sentence goes from the card and from the line above it, and the card says what is printed. */
const refused = (text: string, quote: string, asked?: string) => test(`refused: "${text}" on "${plain(quote)}"`, () => {
  const r = answered([quote], { text, quote }, text, asked);
  assert.deepEqual(r.texts, [`Cedar Plan prints: “${plain(quote)}”`]);
  assert.ok(!r.line.includes(text), r.line);
});
const kept = (text: string, quote: string, asked?: string) => test(`kept: "${text}" on "${plain(quote)}"`, () => {
  const r = answered([quote], { text, quote }, text, asked);
  assert.deepEqual(r.texts, [text]);
  assert.equal(r.line, text);
});
refused("There is a 90-day waiting period.", "Waiting period\t30 days");
refused("There is a 30-week waiting period.", "Waiting period\t30 days");
refused("There is no waiting period.", "Waiting period\t30 days");
refused("You wait 30 months.", "Waiting period\t30 days");
kept("It pays for up to 26 weeks.", "Paid for up to 6 months");
kept("It pays for up to 3 months.", "Paid for up to 90 days");
kept("There is a 365-day wait.", "Waiting period: 12 months");
kept("The survival period is 7 days.", "You must survive for a week.");
kept("It pays every 3 months.", "Income is paid quarterly; the waiting period is 30 days.");
kept("It pays every 6 months.", "Income is paid twice a year for 10 years.");
kept("Your policy renews in 20 days.", "Period of insurance: 12 months");
refused("There is a 29-day wait.", "Waiting period: 30 days");
refused("It pays every 6 months.", "Income is paid quarterly for 10 years.");
kept("There is no waiting period for accidents.", "Waiting period\t30 days");
kept("There is no waiting period.", "Waiting period\tNil");
refused("It pays for up to 60 days a year.", "Hospital cash is paid for up to 90 days a year.");
refused("Send the claim within 60 days.", "Notify us within 30 days of the event.");
refused("You need to be in hospital for at least twelve hours.", "Confinement of at least 6 hours");
refused("The plan pays 90% of the bill.", "Co-insurance: 20% of the bill");
refused("You pay premiums for 5 years.", "Premium term: 24 months");
refused("Dental treatment is covered.", "Dental treatment is not covered.");
refused("Your plan covers cosmetic surgery.", "We will not pay for cosmetic surgery.");
refused("Skydiving is covered.", "Skydiving is excluded.");
refused("Skydiving is paid.", "Exclusions: skydiving, scuba diving");
refused("Surgery is not covered.", "Surgery\t5,000");
refused("Your plan does not cover ambulance fees.", "Ambulance fees are covered.");
refused("Your 5-day stay is past the 7-day wait.", "Paid after a wait of 3 days", "What if I stay?");
kept("There is a 30-day waiting period.", "Waiting period\t30 days");
kept("You wait one month before cover starts.", "Waiting period\t30 days");
kept("You wait thirty days.", "Waiting period\t30 days");
test("kept: a second length the page prints elsewhere", () => { const text = "The waiting period is 30 days, or 90 days for heart attack."; assert.deepEqual(answered(["Waiting period\t30 days", "Heart attack: 90 days"], { text, quote: "Waiting period\t30 days" }).texts, [text]); });
refused("The waiting period is 30 days, or 90 days for heart attack.", "Waiting period\t30 days");
kept("Cover ends at 65 years.", "Expiry age\t65");
kept("You pay premiums for 2 years.", "Premium term: 24 months");
kept("It pays for up to 365 days.", "Up to 1 year");
kept("You can cancel within 14 days.", "Free-look period: fourteen (14) days");
kept("The plan pays 80% of the bill.", "Co-insurance: 20% of the bill");
kept("It pays for up to 90 days.", "Maximum days\t90");
kept("The 30 days ended 12 days ago.", "Waiting period\t30 days");
test("kept, with \"Early stage: 50% of the sum insured\" on the page: Paid at 50% for 30 days.", () => assert.deepEqual(answered(["Waiting period\t30 days", "Early stage: 50% of the sum insured"], { text: "Paid at 50% for 30 days.", quote: "Waiting period\t30 days" }).texts, ["Paid at 50% for 30 days."]));
kept("Dental treatment is not covered.", "Dental treatment is not covered.");
kept("Emergency dental is covered.", "Dental treatment is not covered, but emergency dental after an accident is covered.");
kept("Dental is covered if it follows an accident.", "Dental treatment is not covered unless it follows an accident.");
kept("Dental after an accident is covered.", "Dental treatment is not covered unless it follows an accident.");
kept("Hospital treatment is covered.", "Hospital treatment excluding maternity");
kept("Cosmetic surgery is not covered.", "Surgery\t5,000");
kept("The plan runs for 10 years.", "Policy period: 01/01/2020 to 31/12/2029, renewable every 12 months");
kept("Claims are paid to the policyholder.", "Benefits are not payable to creditors.");
kept("The insurer pays the hospital directly.", "No payment is made to you where the insurer settles the bill.");
kept("Cosmetic treatment stays out of cover.", "Cosmetic treatment is not covered.");
refused("War injuries are covered.", "This policy does not cover injury caused by war.");
test("kept, with \"Waiting period: 30 days\" on the page: Surgery is not covered in the first 30 days.", () => assert.deepEqual(answered(["Surgery\t5,000", "Waiting period: 30 days"], { text: "Surgery is not covered in the first 30 days.", quote: "Surgery\t5,000" }).texts, ["Surgery is not covered in the first 30 days."]));
kept("Surgery is not covered.", "Surgery\tNot applicable");
kept("Your 5-day stay is past the wait.", "Paid after a wait of 3 days", "I was in hospital for 5 days. Is it paid?");
test("under a list of exclusions, a row is not covered", () => assert.deepEqual(answered(["What is not covered", "Surgery abroad\t5,000"], { text: "Surgery abroad is not covered.", quote: "Surgery abroad\t5,000" }).texts, ["Surgery abroad is not covered."]));
test("only the wrong sentence goes", () => assert.deepEqual(answered(["Waiting period\t30 days"], { text: "A waiting period applies. It lasts 90 days.", quote: "Waiting period\t30 days" }).texts, ["A waiting period applies."]));
test("a condition its own words contradict is said in those words", () => assert.deepEqual(answered(["Hospital cash\tS$100 per day", "Waiting period\t30 days"], { kind: "amount", text: "Hospital cash.", quote: "Hospital cash\tS$100 per day", amount: "S$100", conditions: [{ text: "After a 90-day wait.", quote: "Waiting period\t30 days" }] }).conditions, ["Waiting period: 30 days", "per day"]));
test("a true condition keeps its words", () => assert.deepEqual(answered(["Hospital cash\tS$100 per day", "Waiting period\t30 days"], { kind: "amount", text: "Hospital cash.", quote: "Hospital cash\tS$100 per day", amount: "S$100", conditions: [{ text: "After a 30-day wait.", quote: "Waiting period\t30 days" }] }).conditions, ["After a 30-day wait.", "per day"]));

// Next steps, the line above the cards and cautions: a deadline no page prints is never said.
const NOTICE = ["Hospital cash\tS$100 per day", "Notify us within 30 days of the event."];
const CASH = { kind: "amount", text: "Hospital cash.", quote: "Hospital cash\tS$100 per day", amount: "S$100" };
const steps = (step: string, page = NOTICE, asked = "What do I do?") => answered(page, CASH, "Here it is.", asked, [step]).steps;
for (const [step, said] of [["Send the claim within 45 days.", ["Send the claim."]], ["Send the bill to the insurer within 60 days of discharge, with the receipt.", ["Send the bill to the insurer, with the receipt."]], ["Send the claim within one month.", ["Send the claim within one month."]], ["Tell the insurer within 30 days.", ["Tell the insurer within 30 days."]],
  ["Call the 24-hour line.", ["Call the 24-hour line."]], ["Keep the bill.", ["Keep the bill."]], ["You must wait 45 days.", []]] as [string, string[]][]) test(`a step: "${step}"`, () => assert.deepEqual(steps(step), said));
test("a deadline printed in other words", () => assert.deepEqual(steps("Tell the insurer within 2 weeks.", ["Hospital cash\tS$100 per day", "Notice must reach us within fourteen (14) days."]), ["Tell the insurer within 2 weeks."]));
test("a length the household gave", () => assert.deepEqual(steps("Say that the stay was 6 days.", NOTICE, "I was in hospital for 6 days. What do I do?"), ["Say that the stay was 6 days."]));
test("the line above the cards", () => assert.ok(!answered(NOTICE, CASH, "You have 45 days to claim.").line.includes("45")));
test("a caution", () => assert.ok(!answered(NOTICE, { kind: "uncertainty", text: "Claims later than 45 days may be refused.", quote: null }).texts.join(" ").includes("45")));
test("what is said not to be shown may name a length", () => assert.deepEqual(answered(NOTICE, { kind: "not_found", text: "A 14-day waiting period isn't shown.", quote: null }).texts, ["A 14-day waiting period isn't shown."]));

for (const f of failures) console.error("FAIL", f);
if (failures.length) process.exit(1);
console.log(`printed terms: ${passed} checks passed`);
