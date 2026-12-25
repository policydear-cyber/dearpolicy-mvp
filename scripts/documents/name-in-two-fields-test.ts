// A person printed as "Surname: Lim" over "Given name: Ada" is that person. Made-up papers.
import assert from "node:assert/strict";
import { personNamed, personPrinted } from "../../lib/documents/fact-check";
import { formNames, stackedNames } from "../../lib/documents/intelligence";
let pass = 0, fail = 0;
const T = (name: string, fn: () => void) => { try { fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, (e as Error).message); } };
const HEAD = "Harbour Travel Insurance\nPolicy No.: HT-20418\n", TAIL = "\nDate of birth: 3 April 1980\nPlan: Gold";

T("N1 two fields, one under the other, are one name", () => {
  for (const t of ["Surname: Lim\nGiven name: Ada", "Given names: Ada\nFamily name: Lim", "First name: Ada\nLast name: Lim", "Surname\tLim\nGiven Name(s)\tAda", "Surname\nLim\nGiven name\nAda", "SURNAME :\nLIM\nGIVEN NAME :\nADA", "Title: Ms\nFirst name: Ada\nLast name: Lim",
    "Insured's surname: Lim\nInsured's given name: Ada", "Surname / Family name: Lim\nFirst name / Given name: Ada", "Surname (as in passport): Lim\nGiven name (as in passport): Ada"]) assert.equal(personNamed(HEAD + t + TAIL, "Ada Lim"), true, t);
  for (const t of ["First name: Ada\nMiddle name: Mei\nLast name: Lim", "Last name: Lim\nFirst name: Ada\nMiddle name: Mei"]) for (const name of ["Ada Mei Lim", "Ada Lim"]) assert.equal(personNamed(HEAD + t + TAIL, name), true, t);
});
T("N2 two people listed that way are two names, never a mix of them", () => {
  const two = HEAD + "Surname: Lim\nGiven name: Ada\nSurname: Tan\nGiven name: Ben" + TAIL;
  assert.deepEqual(stackedNames(two), ["ada lim", "ben tan"]);
  for (const [name, want] of [["Ada Lim", true], ["Ben Tan", true], ["Ada Tan", false], ["Ben Lim", false]] as const) assert.equal(personNamed(two, name), want, name);
  const apart = HEAD + "Surname: Lim\nGiven name: Ada\nDate of birth: 3 April 1980\nSurname: Tan\nGiven name: Ben" + TAIL;
  for (const [name, want] of [["Ada Lim", true], ["Ada Tan", false], ["Ben Lim", false]] as const) assert.equal(personNamed(apart, name), want, name);
});
T("N3 fields that do not pair up name no one", () => {
  for (const t of ["Given name: Zed\nSurname: Lim\nGiven name: Ada", "Surname: Lim\nGiven name: Ada\nGiven name: Ben\nSurname: Tan", "Surname: Lim\nPlan: Gold\nGiven name: Ada", "Surname:\nGiven name:", "Surname\nGiven name", "Surname: Lim\nGiven name:", "Surname: please print\nGiven name: Ada", "Surname\tGiven name\nLim\tTan"]) assert.deepEqual(stackedNames(HEAD + t + TAIL), [], t);
});
T("N3b two people's fields are never one name, and another role's block names no insured (Critic)", () => {
  for (const t of ["Surname\t\tTan\nGiven name\tAda\tBen", "Proposer's surname: Lim\nInsured's given name: Ada", "Emergency contact\nSurname: Lim\nGiven name: Ada", "Your financial adviser:\nSurname: Lim\nGiven name: Ada", "Beneficiary\nSurname: Lim\nGiven name: Ada"]) assert.deepEqual(stackedNames(HEAD + t + TAIL), [], t);
  for (const t of ["Proposer's surname: Lim\tInsured's given name: Ada", "Proposer surname: Lim  Life assured given name: Ada"]) assert.deepEqual(formNames(t), [], t);
  assert.deepEqual(formNames("Insured's surname: Lim\tInsured's given name: Ada"), ["ada lim"]);
  assert.deepEqual(stackedNames("Emergency contact\nSurname: Tan\nGiven name: Ben\nInsured person\nSurname: Lim\nGiven name: Ada"), ["ada lim"]);
  for (const t of ["Broker: Cedar Partners\nSurname: Lim\nGiven name: Ada", "Agent code\tC20\nSurname: Lim\nGiven name: Ada", "Insured's surname: Lim\nGiven name: Ada"]) assert.deepEqual(stackedNames(t), ["ada lim"], t);
  assert.deepEqual(stackedNames("Your contact details\nSurname: Lim\nGiven name: Ada"), ["ada lim"]);
});
T("N4 someone the paper does not name stays unnamed", () => {
  assert.equal(personNamed(HEAD + "Surname: Lim\nGiven name: Ada" + TAIL, "Ada Lin"), false);
  assert.equal(personNamed(HEAD + "Surname: Lim\nGiven name: Ada" + TAIL, "Ben Lim"), false);
});
T("N4b an emergency contact, adviser or beneficiary is not who the paper names; an ID between the fields changes nothing (Test engineer)", () => {
  const form = HEAD + "Traveller details\nSurname: Lim\nPassport number: E1234567\nGiven name: Ada\n";
  for (const heading of ["Emergency contact", "Emergency contact:", "Your adviser", "Beneficiary", "Next of kin details", "Emergency contact\nRelationship: Husband"]) {
    const text = form + heading + "\nSurname: Rao\nGiven name: Dev" + TAIL;
    assert.equal(personNamed(text, "Ada Lim"), true, heading); assert.equal(personNamed(text, "Dev Rao"), false, heading);
  }
  const first = HEAD + "Emergency contact\nSurname: Rao\nGiven name: Dev\nInsured person\nSurname: Lim\nDate of birth: 3 April 1980\nGiven name: Ada" + TAIL;
  assert.deepEqual(stackedNames(first), ["ada lim"]);
});
T("N5 it says who the paper names, and proves no figure (TE #561)", () => {
  assert.equal(personPrinted(HEAD + "Surname: Lim\nGiven name: Ada" + TAIL, "Ada Lim"), false);
});
T("N4c the insured under a numbered heading, or after the adviser's block, is still named (Critic)", () => {
  const FIELDS = "\nSurname: Lim\nGiven name: Ada", names = (h: string) => stackedNames("Harbour Travel\n" + h + FIELDS);
  for (const h of ["Your adviser\nBen Tan\nInsured person 1", "Emergency contact\nDev Rao\nTraveller 2", "Your agent\nBen Tan\nPerson covered", "Your agent\nBen Tan\nSpouse", "Your agent\nBen Tan\nMain life", "Your agent\nBen Tan\nSection B: Insured person", "Your agent\nBen Tan\nDetails of dependants", "Policyholder / payer", "Policy owner (payer)", "Call your agent with any question.", "Insured person\nPlease ask your adviser for help."]) assert.deepEqual(names(h), ["ada lim"], h);
  for (const h of ["Emergency contact 1", "Beneficiary 2", "Section C: Beneficiary", "Beneficiaries of the insured", "Insured person's emergency contact", "Payer", "Emergency contact\nRelationship: Husband", "Emergency contact\nRelationship\nSpouse"]) assert.deepEqual(names(h), [], h);
  assert.deepEqual(stackedNames("Your adviser\nBen Tan\nInsured's surname: Lim\nInsured's given name: Ada"), ["ada lim"]);
});
console.log(`name in two fields: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
