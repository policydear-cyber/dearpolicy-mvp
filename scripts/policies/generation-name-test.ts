/** A parent and child of one name, told apart only by "Jr", "Sr" or a numeral, are two people: "John Smith Jr" was linked to
 * the household's "John Smith" and the son's cover showed under his father. And "O'Brien" is "OBrien". Made-up names; pure.
 *   node --import tsx scripts/policies/generation-name-test.ts */
import assert from "node:assert/strict";
import { nameOnPage, otherLife, printedAs } from "@/lib/benefit-table/lives";
import { familyNameCandidates, findFamilyMatchWithKind, generationOf } from "@/lib/policies/linking";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
type P = string | [string, string];
const who = (name: string, ...family: P[]) => {
  const m = findFamilyMatchWithKind(name, family.map((f, i) => ({ id: String(i), display_name: Array.isArray(f) ? f[0] : f, preferred_name: Array.isArray(f) ? f[1] : null })));
  return m ? `${m.member.display_name}:${m.kind}` : null;
};

check("G1 a marked name is never the profile without the mark", () => {
  for (const printed of ["John Smith Jr", "JOHN SMITH JR.", "John Smith, Jr.", "Smith Jr, John", "Mr John Smith Jnr", "John Smith Junior", "John Smith (Junior)", "John Smith Sr", "John Smith Senior", "John Smith II",
    "John Smith III", "John Smith IV", "John Smith Jr (S****567A)", "Luis Garc\u00eda Jr", "John Smith Jr 12/03/1990", "John Smith Jr S1234567A", "John Smith Jr - Employee"]) {
    assert.equal(who(printed, "John Smith", "Ann Smith", "Luis Garc\u00eda"), null, printed);
    assert.equal(familyNameCandidates(printed, [{ id: "a", display_name: "John Smith" }]).members.length, 0, printed);
  }
});
check("G2 it is the profile with the same mark, however either is written", () => {
  for (const printed of ["John Smith Jr", "JOHN SMITH JUNIOR", "Smith Jnr, John", "John Smith, Jr."]) for (const own of ["John Smith Jr", "John Smith Junior", "Smith Jr, John"])
    assert.match(who(printed, "John Smith", own) ?? "", new RegExp(`^${own}:`), `${printed} for ${own}`);
  assert.equal(who("John Smith Snr", "John Smith Senior", "John Smith Junior"), "John Smith Senior:exact");
  assert.equal(who("John Michael Smith Jr", "John Smith", "John Smith Junior"), "John Smith Junior:partial");
  assert.equal(who("John Smith Jr", ["John Smith", "Junior"]), "John Smith:exact", "the name they go by says it");
  assert.equal(who("John Smith Jr", ["John Smith", "John Jr"]), "John Smith:exact");
});
check("G3 another mark is another person", () => {
  assert.equal(who("John Smith Jr", "John Smith Sr"), null);
  assert.equal(who("John Smith III", "John Smith Jr", "John Smith"), null);
  assert.equal(who("Peter Smith Jr", "John Smith Jr"), null);
  assert.equal(who("John Smith Jr", ["John Smith Sr", "Junior"]), null, "the full name's own mark decides");
});
check("G4 a name with no mark is matched as before", () => {
  assert.equal(who("John Smith", "John Smith", "John Smith Jr"), "John Smith:exact");
  assert.equal(who("John Smith", "John Smith Jr"), null);
  assert.equal(who("Mr John Michael Smith", "John Smith"), "John Smith:partial");
});
check("G5 a given name is no mark", () => {
  assert.equal(who("Tan Junior", "Junior Tan"), "Junior Tan:exact");
  assert.equal(who("Junior Tan Wei", "Junior Tan"), "Junior Tan:partial");
  assert.equal(who("Tan Junior Wei", "Tan Wei"), "Tan Wei:partial");
  assert.equal(who("Wei Tan Jr", "Junior Tan"), null);
  for (const n of ["Junior", "Junior Tan", "Seniora Lopez", "Ivy Tan", "Tan Iv\u00e1n", "John Smith (Senior Engineer)", "", null]) assert.equal(generationOf(n), null, String(n));
});
check("A1 an apostrophe left out is the same name", () => {
  for (const [printed, own] of [["O'Brien, Sean", "Sean OBrien"], ["SEAN O\u2019BRIEN", "Sean OBrien"], ["Sean OBrien", "Sean O'Brien"], ["O'BRIEN SEAN PATRICK", "Sean OBrien"], ["Ana Dsouza", "Ana D'Souza"]]) assert.equal(who(printed, own, "Mary Lim"), `${own}:partial`, printed);
  // With the name they go by set, which every profile has (Test engineer: a real upload still asked).
  for (const [printed, own, short] of [["O'Brien, Sean", "Sean OBrien", "Sean"], ["Sean O'Brien", "Sean OBrien", "Sean"], ["Sean OBrien", "Sean O'Brien", "Sean"], ["Maria D'Souza", "Maria DSouza", "Maria"]])
    assert.equal(who(printed, [own, short], ["Sean Lim", "Sean"], ["Maria Tan", "Maria"]), `${own}:partial`, `${printed}, goes by ${short}`);
  assert.equal(who("Sean O'Connor", ["Sean OBrien", "Sean"]), null);
  assert.equal(who("Sean O'Brien", "Sean OBrien", ["Sean Patrick", "Sean"], "Sean Obrien"), null, "two who fit are never guessed between");
  assert.equal(who("Sean O'Brien", "Sean O'Brien", "Sean OBrien"), "Sean O'Brien:exact");
  assert.equal(who("Sean O'Brien", "Mary OBrien"), null);
  assert.equal(who("Sean O'Brien Jr", "Sean OBrien"), null);
});
check("L1 a page about the son is not about the father, nor the other way round", () => {
  for (const line of ["Life assured: John Smith Jr", "Life Assured\tJOHN SMITH JR.", "Insured person: Smith, John Jr", "Insured: Smith Jr, John", "Life assured: John Smith Junior", "Life assured: John Smith III", "Life assured: John Smith Jr (S****567A)", "Life assured: John Smith Jr, age 12"]) {
    const page = `Policy Schedule\n${line}\nDeath benefit\tS$100,000`;
    assert.equal(nameOnPage("John Smith", page), false, line);
    assert.equal(otherLife(page, "John Smith", ["John Smith"]), true, line);
  }
  const son = "Policy Schedule\nLife assured: John Smith Junior\nDeath benefit\tS$100,000";
  assert.equal(nameOnPage("John Smith Junior", son), true);
  assert.equal(otherLife(son, "John Smith Jr", ["John Smith Jr"]), false, "Jr and Junior are one mark");
  assert.equal(otherLife("Life assured: John Michael Smith Jr", "John Smith", []), true);
  assert.equal(otherLife("Life assured: John Smith and John Smith Jr", "John Smith", []), true, "both lives on one line");
  assert.equal(nameOnPage("John Smith Jr", "Life assured: John Smith Sr"), false);
});
check("L2 a page that prints the plain name too is still his, unless the son is in the household", () => {
  const page = "Life assured: John Smith\nBeneficiary: John Smith Jr\nAnnual premium S$420.00";
  assert.equal(nameOnPage("John Smith", page), true);
  assert.equal(otherLife(page, "John Smith", ["John Smith"]), false);
  assert.equal(otherLife(page, "John Smith", ["John Smith", "John Smith Jr"]), true, "as for any other member named on the page");
  for (const plain of ["Life assured: Ann Lee\nSenior plan", "Insured: Ann Lee, Senior Clerk", "Life assured: Ann Lee\nPlan II"]) { assert.equal(nameOnPage("Ann Lee", plain), true, plain); assert.equal(otherLife(plain, "Ann Lee", ["Ann Lee"]), false, plain); }
});
check("L3 a document linked to him that names only \"John Smith Jr\" is his, however his profile is written", () => {
  const his = "Policy Schedule\nLife assured: John Smith Junior\nSum assured S$100,000";
  assert.equal(printedAs("John Smith", his, ["John Smith", "Mary Smith"]), "John Smith Jr");
  assert.equal(otherLife(his, printedAs("John Smith", his, ["John Smith"]), ["John Smith"]), false);
  for (const [text, people] of [["Policyholder: John Smith\n" + his, ["John Smith"]], [his, ["John Smith", "John Smith Jr"]], [his + "\nPayer: John Smith Sr", ["John Smith"]]] as [string, string[]][])
    assert.equal(otherLife(his, printedAs("John Smith", text, people), people), true, text);
});
check("L4 \"Senior\" or \"Junior\" as the age group a travel or group paper prints beside a name is no mark (Test engineer on #1485)", () => {
  for (const page of ["Name  Category  Age\nMary Tan  Senior  68", "Name\tCategory\tAge\nMary Tan\tSenior\t68", "Mary Tan Senior 68", "Mary Tan Junior 8", "Insured person: Mary Tan (Senior)", "Insured person: Mary Tan, Senior, aged 68",
    "Insured person: Mary Tan Senior (68 years)", "Insured person: Mary Tan (Senior, 68)", "Insured person: Mary Tan\tJunior", "Mary Tan  II  S$50,000"]) {
    assert.equal(nameOnPage("Mary Tan", page), true, page);
    assert.equal(otherLife(page, "Mary Tan", ["Mary Tan"]), false, page);
  }
  for (const printed of ["Mary Tan (Senior)", "Mary Tan, Senior", "Mary Tan, Senior, aged 68", "Mary Tan Senior 68", "Mary Tan Junior 8", "Mary Tan (Senior, 68)"]) assert.equal(who(printed, "Mary Tan"), "Mary Tan:partial", printed);
  for (const printed of ["Mary Tan Senior", "MARY TAN SENIOR", "Mary Tan Senior S1234567A", "Tan Senior, Mary", "Mary Tan Junior 12/03/1990"]) assert.equal(who(printed, "Mary Tan"), null, printed);
  assert.equal(nameOnPage("Mary Tan", "Insured person: Mary Tan Senior"), false);
  for (const son of ["John Smith Junior, aged 12", "John Smith Junior, age 12", "John Smith Senior, aged 68"]) {
    assert.equal(who(son, "John Smith"), null, son);
    assert.equal(otherLife(`Policyholder: John Smith\nLife assured: ${son}\nSum assured S$100,000`, "John Smith", ["John Smith"]), true, son);
  }
});
console.log(`generation names: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
