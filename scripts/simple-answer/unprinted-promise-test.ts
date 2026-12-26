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

// A place the page leaves out (Critic, PR 1566).
const NO_USA = ["Area of cover\tWorldwide excluding USA and Canada"];
for (const said of ["You are covered worldwide, including the USA.", "Yes, surgery is covered in Canada.", "Surgery in the United States is covered.", "Your plan covers you in the US."]) { goes(said, NO_USA); goes(said, ["Worldwide (except the United States of America & Canada)"]); }
for (const said of ["You are covered worldwide, excluding the USA.", "Surgery is covered in Japan.", "Your cover will help us plan.", "Surgery is not covered in the USA."]) stays(said, NO_USA);
stays("Yes, surgery is covered in Canada.", ["Area of cover\tWorldwide excluding USA"]);
// Another plan, another area or a line of its own may cover that place: a true sentence is never cut.
stays("Your travel plan covers you in the USA.", [...NO_USA, "Harbour Travel\nArea of cover\tWorldwide including USA"]);
stays("Your travel plan covers you in the USA.", [...NO_USA, "Harbour Travel\nArea: Worldwide"]);
stays("You are covered in Canada.", ["Option 1\tWorldwide excluding USA and Canada\nOption 2\tWorldwide including USA and Canada"]);
stays("Hospital stays in Singapore are covered.", ["Travel\nWorldwide excluding Singapore", "Harbour Shield\nHospital stays in Singapore"]);
stays("Emergency treatment in the USA is covered for up to 30 days.", ["Worldwide excluding USA\nEmergency treatment in the USA\t30 days"]);
for (const said of ["You are covered for trips from Singapore.", "The travel plan covers trips that start in Singapore."]) stays(said, ["Travel\nWorldwide excluding Singapore"]);
for (const said of ["The plan pays in US dollars.", "The USA is left out of your cover.", "Treatment in the USA has no cover.", "Cover is worldwide without the USA."]) stays(said, NO_USA);
stays("You are covered for treatment.", ["Worldwide excluding treatment, tests"]);
for (const page of ["Worldwide excl. USA", "Worldwide (excl USA)", "Worldwide cover excluding the USA", "World-wide, excluding U.S.A.", "Worldwide excluding\nUSA"]) goes("You are covered in the USA.", [page]);

// The excluded place itself must be said to be covered (Test engineer, PR 1578).
const NO_US = ["Area of cover\tWorldwide excluding USA"];
for (const said of ["You are covered in South America.", "You are covered in Latin America.", "You are covered everywhere, with the exception of the USA.", "You are covered everywhere besides the USA.", "To be covered in the USA you need the add-on.", "Your flight to the USA is covered for delay."]) stays(said, NO_US);
for (const [said, row] of [["Travel delay is covered in the USA.", "Travel delay\tany country"], ["Accidents in the USA are covered.", "Accidents\tanywhere in the world"], ["You are covered in the USA.", "Harbour Travel\tGlobal"], ["You are covered in the USA.", "Countries: Canada, USA, Japan"]]) stays(said, [`${NO_US[0]}\n${row}`]);
stays("Accidents in the USA are covered.", ["Worldwide excluding USA other than for accidents"]);
stays("Your cover is with Cedar (Singapore).", ["Worldwide excluding Singapore"]);
goes("You are covered in the USA.", [`${NO_US[0]}\nTreatment in the USA is not covered.`]);
goes("You are covered in the USA.", [`${NO_US[0]}\nOffice: New York, USA`]);
for (const page of ["Normal birth\tS$3,000", "Birth allowance\tS$500", "Premature birth\tS$1,000", "Birth of child\tS$500", "C-section\tS$4,000", "Childbirth\tS$3,000"]) stays("Yes, maternity is covered.", [page]);
for (const page of ["Date of birth of the life insured\t12/03/1988", "Birth date: 12 March 1988", "Birth\t12/03/1988", "Place of birth\tSingapore", "Birth certificate needed"]) goes("Yes, maternity is covered.", [page]);

for (const f of failures) console.error("FAIL", f);
console.log(`unprinted promise: ${passed} checks passed${failures.length ? `, ${failures.length} failed` : ""}`);
if (failures.length) process.exit(1);
