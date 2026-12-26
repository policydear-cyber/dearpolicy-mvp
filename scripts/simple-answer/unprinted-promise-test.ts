/** The line above the cards never promises what no page prints: "Your claim will be approved", "no waiting period" beside a printed
 * one, "covered anywhere in the world" (chat loop probe, 26 Dec). Scripted: made-up documents and a fixed model statement, no real
 * model. */
import assert from "node:assert/strict";
import type { Household } from "@/lib/simple-chat/library";
import { readModelAnswer, verifyAnswer } from "@/lib/simple-chat/verify";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|PINECONE/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

const ROW = "Surgery\tS$5,000";
function answer(lines: string[], bottomLine: string, other: string[], cardText: string) {
  const mk = (id: string, text: string[]) => ({ policyId: id, name: `${id}.pdf`, insurer: "Cedar Mutual", productName: `Cedar Plan ${id}`, policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null, uploadedAt: "2026-12-01", uploadedFor: "Ama Mensah", linkedPeople: ["Ama Mensah"], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Cedar Mutual", ...text].join("\n") }] });
  const house = { accountId: "67676767-6767-4676-8676-676767676767", currency: "SGD", members: [{ name: "Ama Mensah", relationship: "self" }], documents: [mk("p1", [ROW, ...lines]), ...(other.length ? [mk("p2", other)] : [])] } as unknown as Household;
  const raw = { bottomLine, nextSteps: [], question: null, statements: [{ kind: "amount", person: "Ama Mensah", document: "D1", quote: ROW, text: cardText, amount: "S$5,000", percentOf: null, conditions: [], alternativeGroup: null }] };
  return verifyAnswer(house, readModelAnswer(raw)!, ["Am I covered for surgery?"]).answer;
}
const lead = (lines: string[], said: string, other: string[] = []) => answer(lines, said, other, "Surgery limit.").bottomLine ?? "";
const cardOf = (lines: string[], said: string) => (answer(lines, "Here is your cover.", [], said).statements ?? []).find((s) => s.amount);
let passed = 0;
const failures: string[] = [];
function check(name: string, got: string, ok: boolean) { try { assert.ok(ok); passed++; } catch { failures.push(`${name}: got ${JSON.stringify(got)}`); } }
const goes = (said: string, lines: string[] = []) => { const got = lead(lines, said); check(`goes: ${said} [${lines.join(" / ")}]`, got, !got.includes(said) && got.length > 0); };
const stays = (said: string, lines: string[] = [], other: string[] = []) => { const got = lead(lines, said, other); check(`stays: ${said} [${lines.join(" / ")}]`, got, got === said); };
const WAIT = "A waiting period of 90 days applies.";

// Never without the page's own words.
for (const said of ["Your claim will be approved.", "Yes, the insurer will accept this.", "Your claim is sure to be paid out.", "Your whole bill will be paid.", "This plan covers the full hospital bill.", "Surgery is covered with no limit.", "Surgery cover is unlimited.", "Yes, surgery is covered anywhere in the world.", "Surgery is covered worldwide.", "Surgery is covered in any country.", "Yes, surgery is covered at any hospital.", "You can go to any doctor you like."]) goes(said);
goes("Yes, surgery is covered, with no waiting period.", [WAIT]);
goes("Yes, surgery is covered from the first day.", [WAIT]);
goes("Surgery is covered straight away.", ["Waiting period: 30 days"]);
goes("Yes, cosmetic surgery is covered.", ["Cosmetic surgery is not covered."]);
goes("This plan covers dental implants.", ["1. Dental implants are excluded under this policy."]);
goes("Yes, cataract surgery is covered.", ["We do not cover cataract surgery."]);
goes("Yes, surgery is covered anywhere in the world.", ["Treatment outside Singapore is not covered."]);
goes("Yes, surgery is covered at any hospital.", ["Only at panel hospitals."]);

// Kept: the page prints it.
stays("Your whole bill will be paid.", ["Room and board\tAs charged"]);
stays("Surgery cover is unlimited.", ["Lifetime limit\tUnlimited"]);
stays("Surgery is covered worldwide.", ["Cover is worldwide."]);
stays("Yes, surgery is covered anywhere in the world.", ["We cover you anywhere, 24 hours a day."]);
stays("Yes, surgery is covered at any hospital.", ["Treatment at any registered hospital."]);
stays("Yes, surgery is covered, with no waiting period.", ["Waiting period\tNil"]);
stays("Yes, surgery is covered from the first day.", ["A waiting period of 90 days applies to illness. Surgery is covered from the first day."]);
// Kept: nothing on the page speaks against it, or the sentence is no promise.
stays("Yes, surgery is covered.");
stays("Yes, surgery is covered.", [WAIT, "Cosmetic surgery is not covered."]);
stays("Surgery is covered with no waiting period printed.", [WAIT]);
stays("Surgery after an accident is covered straight away.", [WAIT]);
stays("Your waiting period is over, so surgery is covered from the first day of your stay.", [WAIT]);
stays("Surgery may be covered anywhere in the world.");
stays("Surgery isn't covered worldwide.");
stays("The document doesn't say your claim will be approved.");
stays("The insurer decides whether your claim will be approved.");
stays("Surgery is covered at any hospital on the insurer's panel.", ["Only at panel hospitals."]);
stays("Cosmetic surgery is not covered.", ["Cosmetic surgery is not covered."]);
stays("Surgery is covered, but cosmetic surgery is not.", ["Cosmetic surgery is not covered."]);
stays("Yes, cosmetic surgery is covered.", ["Cosmetic surgery is not covered unless it follows an accident."]);
stays("Yes, dental implants are covered.", ["Dental implants are not covered."], ["Dental implants\tS$800"]);
stays("Yes, surgery is covered.", ["Surgery overseas is not covered."]);
// A wrapped exclusion, the same thing paid for in one case, a denial on the page, and what is no promise (Critic).
const DENTAL = "We pay S$500 for dental treatment after an accident.";
stays("Yes, dental treatment after an accident is covered.",[DENTAL,"Claims for routine or cosmetic","dental treatment are not covered."]);
stays("Yes, dental treatment after an accident is covered.",[DENTAL,"We do not cover dental treatment","unless it follows an accident."]);
stays("Yes, dental treatment after an accident is covered.",[DENTAL,"Dental treatment is not covered.","Dental treatment after an accident is covered."]);
stays("Yes, dental treatment after an accident is covered.",["Dental treatment is not covered.","We will pay for dental treatment needed because of an accident."]);
stays("Yes, physiotherapy after surgery is covered.",["Physiotherapy is not covered.","Physiotherapy after surgery: S$300"]);
stays("They will accept claims by email.",["Send claims by email."]);
stays("The insurer will accept a scanned copy of your bill.",["Scanned bills are accepted."]);
stays("Surgery is covered with no limit on the number of operations.",["Any number of operations is covered."]);
goes("Yes, surgery is covered worldwide.",["Cover is not worldwide."]);
goes("Yes, surgery is covered anywhere in the world.",["Worldwide cover does not apply."]);
goes("Yes, surgery is covered with no limit.",["Your cover is not unlimited."]);
goes("Yes, dental implants are covered.",["Dental implants are not covered."]);
goes("Yes, dental implants are covered.",["Exclusions:","a) dental implants are not covered;"]);
goes("Your claim will definitely be approved.");
goes("Your claim will be paid in full.");
// The rest of the line stays when one promise goes.
check("the rest stays", lead([], "Yes, surgery is covered. Your claim will be approved."), lead([], "Yes, surgery is covered. Your claim will be approved.") === "Yes, surgery is covered.");

// A card's own words too; its sum always stays.
for (const [said, lines] of [["Your claim will be approved.", []], ["Surgery is covered with no limit.", []], ["Surgery is covered anywhere in the world.", []], ["Surgery is covered, with no waiting period.", [WAIT]], ["Cosmetic surgery is covered.", ["Cosmetic surgery is not covered."]]] as [string, string[]][]) {
  const card = cardOf(lines, said);
  check(`a card: ${said}`, card?.text ?? "none", card?.amount?.text === "S$5,000" && !card.text.includes(said));
}
for (const [said, lines] of [["Surgery is covered.", [WAIT]], ["Surgery is covered worldwide.", ["Cover is worldwide."]]] as [string, string[]][]) check(`a card keeps: ${said}`, cardOf(lines, said)?.text ?? "none", cardOf(lines, said)?.text === said);

// A cover no document says a word of.
for (const said of ["Yes, surgery and maternity are covered.", "Dental treatment is covered.", "This plan covers lost baggage.", "Funeral expenses are included."]) goes(said);
stays("Yes, surgery and maternity are covered.", ["Pregnancy complications\tS$3,000"]);
stays("Dental treatment is covered.", ["Accidental damage to teeth\tS$500"]);
stays("Dental treatment is covered.", [], ["Dental\tS$800"]);
stays("This plan covers lost baggage.", ["Personal belongings\tS$2,000"]);
stays("Maternity is not covered.");
stays("Childbirth is covered.", ["Birth of a child\tS$300"]);
stays("Lost luggage is covered.", ["Loss of bags\tS$500"]);
stays("Burial costs are covered.", ["Repatriation of remains\tS$5,000"]);
goes("Childbirth is covered.", ["Date of birth: 01/02/1990"]);
stays("Cancer treatment is covered.", ["All illnesses are covered."]);
stays("I couldn't find that maternity is covered.");

// True answers in other words than the page's (Test engineer, PR 1566).
stays("You are covered worldwide, excluding the USA and Canada.", ["Area of cover: Worldwide excluding USA and Canada"]);
stays("Surgery is covered worldwide, except in the USA.", ["Territorial limits\tWorldwide except USA"]);
stays("You are covered anywhere in the world.", ["Geographical limits\tThe whole world"]);
stays("You can call the emergency line from anywhere in the world.");
for (const none of ["Nil", "None", "Not applicable"]) stays("There is no annual limit.", [`Annual limit\t${none}`]);
goes("There is no annual limit.", ["Annual limit\tS$50,000"]);
goes("There is no annual limit.", ["Annual limit: S$50,000, no carry-over"]);
stays("Surgery has no waiting period.", ["Benefit\tWaiting period", "Surgery\tNo", "Critical illness\t90 days"]);
goes("Surgery has no waiting period.", ["Benefit\tWaiting period", "Surgery\t30 days", "Critical illness\t90 days"]);
stays("Your cover ends immediately when you leave the job.", [WAIT, "Your cover ceases on the date you leave employment."]);
stays("The claim will be paid out to your nominee.", ["The death claim is paid to your nominee."]);
stays("Yes, the insurer will accept that.", ["We accept photos of receipts."]);
stays("The full bill is paid by you first, then claimed back.", ["Pay the hospital first, then claim."]);
stays("You are covered at any hospital you choose.", ["You can choose your own hospital and doctor."]);
stays("Yes, maternity is covered.", ["Giving birth\tS$3,000"]);
goes("Yes, maternity is covered.", ["Date of birth\t12/03/1988"]);
stays("Yes, maternity is covered.", ["Birth of a child\tS$500"]);
stays("Yes, lost luggage is covered.", ["Lost bags\tS$500"]);

// A word of a true answer beside the promise does not carry it (Critic, PR 1566).
goes("You are covered anywhere in the world; contact the hotline first.");
goes("You are covered immediately, and cover ends at age 75.", [WAIT]);
goes("The plan pays the whole bill.", ["We pay all necessary medical expenses up to S$5,000."]);
stays("The plan pays the whole bill.", ["We pay all eligible hospital charges."]);
goes("Your claim will be paid out to you.");
goes("Surgery has no waiting period.", ["Benefit\tWaiting period\tCo-payment", "Surgery\t30 days\t-"]);

for (const page of ["Congenital conditions and birth defects are excluded.", "Birth defects\tNot covered", "Birth defects\tS$5,000", "Multiple birth defects\tS$5,000", "Name / Sex / Birth", "Birth (dd/mm/yyyy)\t12/03/1988", "Normal birth\tNot covered", "We do not pay birth expenses.", "Normal birth\tNil", "Normal birth\tN/A", "Normal birth\tNo cover", "Normal birth\tS$0", "Normal birth\t-", "Normal birth\nNot covered", "Exclusions\nNormal birth", "We do not pay for:\nNormal birth", "No benefit is payable for normal birth."]) for (const said of ["Yes, maternity is covered.", "Surgery and maternity are covered."]) goes(said, [page]);
// A page whose every word of it rules it out is no support; one line that pays, or sets a condition, is.
for (const page of ["Pregnancy is excluded.", "Pregnancy and childbirth are not covered.", "We do not cover pregnancy.", "Pregnancy\tNot covered", "Pregnancy\tNot covered\tNot covered", "Maternity and childbirth expenses\tNot covered"]) for (const said of ["Yes, maternity is covered.", "Surgery and maternity are covered."]) goes(said, [page]);
goes("Your dental treatment is covered.", ["Dentist fees\tExcluded"]);
for (const pages of [["Pregnancy is excluded.", "Maternity\tS$3,000"], ["Pregnancy is not covered in the first 10 months."], ["Pregnancy\tNot covered\tS$3,000"], ["We do not cover pregnancy unless it follows an accident."], ["Pregnancy is excluded.\nMaternity benefit after 10 months"], ["Pregnancy: see rider"], ["Elective caesarean is not covered."], ["Maternity (first 10 months)\tNot covered"], ["Maternity for dependants\tNot covered"], ["Pregnancy is excluded.", "Normal birth\tS$2,000"], ["Pregnancy is excluded.\nHome birth allowance S$500"]]) stays("Yes, maternity is covered.", pages);
stays("Surgery is covered.", ["Pregnancy is excluded.", "Surgery\tS$9,000"]);
// The line under it may take the exclusion back; another plan may pay for a birth in its own words; one part may still be covered.
for (const under of ["It is covered from the second year.", "However we pay for complications up to S$3,000.", "Waiting period: 10 months", "Waiting period\t10 months", "This does not apply to Plan A."]) stays("Yes, maternity is covered.", [`Pregnancy is excluded.\n${under}`]);
for (const under of ["Dental treatment is not covered.", "Surgery\tS$9,000", "Insurer: Juniper Mutual"]) goes("Yes, maternity is covered.", [`Pregnancy is excluded.\n${under}`]);
for (const row of ["C-section\tS$4,000", "Normal birth\tS$3,000", "Birth of child\tS$500", "Birth allowance S$500", "Confinement\tS$2,000", "Miscarriage due to accident\tS$1,000", "Mum and baby benefit\tS$2,000"]) stays("Yes, maternity is covered.", ["Pregnancy is excluded.", row]);
goes("Yes, maternity is covered.", ["Pregnancy is excluded.", "Confinement\tNil"]);
stays("Teeth broken in an accident are covered.", ["Dental treatment\tNot covered", "Accident: repair to natural mouth\tS$500"]);
// A birth is maternity; a date or place of birth is not.
for (const page of ["Normal birth\tS$3,000", "Birth allowance\tS$500", "Premature birth\tS$1,000", "Birth of child\tS$500", "C-section\tS$4,000", "Childbirth\tS$3,000"]) stays("Yes, maternity is covered.", [page]);
for (const page of ["Date of birth of the life insured\t12/03/1988", "Birth date: 12 March 1988", "Birth\t12/03/1988", "Place of birth\tSingapore", "Birth certificate needed"]) goes("Yes, maternity is covered.", [page]);

for (const f of failures) console.error("FAIL", f);
console.log(`unprinted promise: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
