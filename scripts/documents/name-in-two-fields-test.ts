// A person printed as "Surname: Lim" over "Given name: Ada" is that person. Made-up papers.
import assert from "node:assert/strict";
import { personNamed, personPrinted } from "../../lib/documents/fact-check";
import { stackedNames } from "../../lib/documents/intelligence";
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
console.log(`name in two fields: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
