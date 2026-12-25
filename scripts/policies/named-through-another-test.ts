/** A printed name that only says whose child, spouse, helper or company the insured is ("B/O Mei Tan", "Aiman bin Ahmad
 * Faizal", "Ben Tan Pte Ltd") was linked to the person it mentions, and that cover showed as theirs. Made-up names; pure.
 *   node --import tsx scripts/policies/named-through-another-test.ts */
import assert from "node:assert/strict";
import { nameOnPage } from "@/lib/benefit-table/lives";
import { ownNamePart } from "@/lib/family/name-words";
import { familyNameCandidates, findFamilyMatchWithKind, namedOnlyThrough } from "@/lib/policies/linking";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
type P = [string, string];
const people = (family: P[]) => family.map(([display_name, preferred_name], i) => ({ id: String(i), display_name, preferred_name }));
const who = (name: string, ...family: P[]) => { const m = findFamilyMatchWithKind(name, people(family)); return m ? `${m.member.display_name}:${m.kind}` : null; };
const MEI: P = ["Tan Mei Ling", "Mei Ling"], JOHN: P = ["John Smith", "John"], MARY: P = ["Mary Smith", "Mary"];

check("N1 somebody's child, spouse or helper is not that somebody", () => {
  for (const printed of ["Child of Tan Mei Ling", "B/O TAN MEI LING", "B / O Tan Mei Ling", "B.O. Tan Mei Ling", "Tan Mei Ling Baby Boy", "Tan Mei Ling (Baby Girl)", "Baby of Tan Mei Ling", "Baby Boy of Tan Mei Ling", "Newborn of Tan Mei Ling", "New-born son of Tan Mei Ling",
    "Baby Girl Tan Mei Ling", "Infant Tan Mei Ling", "Tan Mei Ling's child", "Tan Mei Ling\u2019s newborn son", "Spouse of Tan Mei Ling", "Dependants of Tan Mei Ling", "Helper of Tan Mei Ling", "The domestic helper of Tan Mei Ling",
    "Employees of Tan Mei Ling", "Estate of Tan Mei Ling", "Beneficiary of Tan Mei Ling", "Nominee of Tan Mei Ling", "Legal guardian of Tan Mei Ling", "Fianc\u00e9e of Tan Mei Ling", "Daughter-in-law of Tan Mei Ling", "Nephew of Tan Mei Ling", "Maid employed by Tan Mei Ling"]) {
    assert.equal(who(printed, MEI), null, printed);
    assert.equal(familyNameCandidates(printed, people([MEI])).members.length, 0, printed);
  }
});
check("N2 the person named first is the insured; the one after \"of\" is not", () => {
  assert.equal(who("Mary Smith, wife of John Smith", JOHN), null);
  assert.equal(who("Mary Smith (wife of John Smith)", JOHN, MARY), "Mary Smith:partial");
  assert.equal(who("John Smith (Husband of Mary Smith)", JOHN, MARY), "John Smith:partial");
  assert.equal(who("Mary Smith c/o John Smith", JOHN, MARY), "Mary Smith:partial");
  assert.equal(who("Tom Smith (Child of John Smith)", JOHN, MARY), null);
  for (const printed of ["Employee of Acme Ltd: John Smith", "Child of policyholder - John Smith", "Spouse of Mary Smith: John Smith"]) assert.equal(who(printed, JOHN, MARY), "John Smith:partial", printed);
  assert.equal(who("Child of John Smith: Tom Smith", JOHN), null);
  assert.equal(who("Tom Smith Jr, son of John Smith", JOHN), null);
});
check("N3 a father's name after bin, binti, s/o or a/l does not make the insured the father", () => {
  for (const [printed, father] of [["Aiman bin Ahmad Faizal", ["Ahmad Faizal", "Ahmad"]], ["AIMAN BIN AHMAD FAIZAL", ["Ahmad Faizal", "Faizal"]], ["Muhammad Aiman bin Muhammad Faizal", ["Muhammad Faizal", "Faizal"]],
    ["Ravi s/o Muthu Kumar", ["Muthu Kumar", "Muthu"]], ["RAVI A/L MUTHU KUMAR", ["Muthu Kumar", "Kumar"]], ["Siti binti Hassan Ali", ["Hassan Ali", "Hassan"]]] as [string, P][]) assert.equal(who(printed, father), null, printed);
});
check("N4 the person whose own name it is still matches", () => {
  assert.equal(who("Siti Aminah binti Hassan", ["Siti Hassan", "Siti"]), "Siti Hassan:partial");
  assert.equal(who("Ravi s/o Muthu Kumar", ["Ravi Kumar", "Ravi"], ["Muthu Kumar", "Muthu"]), "Ravi Kumar:partial");
  assert.equal(who("Encik Yusof bin Hassan", ["Yusof Hassan", "Yusof"]), "Yusof Hassan:partial");
  assert.equal(who("Hassan bin Hassan", ["Hassan", "Hassan"]), "Hassan:partial");
  assert.equal(who("TAN BIN WEI", ["Tan Bin Wei", "Bin Wei"]), "Tan Bin Wei:exact");
  for (const printed of ["John Smith (Self)", "John Smith (Husband)", "John Smith, Spouse", "Spouse: John Smith", "Child: John Smith", "John Smith & family", "Mr John Smith (Employee)", "John Smith (Employee of Acme Pte Ltd)", "John Smith, Acme Pte Ltd", "John Smith - Acme Limited"])
    assert.equal(who(printed, JOHN), "John Smith:partial", printed);
  assert.equal(who("BO TAN", ["Bo Tan", "Bo"]), "Bo Tan:exact");
  assert.equal(who("Bo Wen Tan", ["Tan Bo Wen", "Bo Wen"]), "Tan Bo Wen:exact");
  assert.equal(who("BO WEN TAN MR", ["Tan Bo Wen", "Bo Wen"]), "Tan Bo Wen:partial");
  assert.equal(who("Baby Tan", ["Baby Tan", "Baby"]), "Baby Tan:exact", "a profile that carries the printing itself");
  assert.equal(who("Baby: Tan Mei Ling", MEI), "Tan Mei Ling:partial", "a label, not a name");
});
check("N5 a company with a person's name is not the person", () => {
  for (const printed of ["John Smith Pte Ltd", "JOHN SMITH PTE. LTD.", "Smith John Limited", "John Smith Sdn Bhd", "John Smith Inc", "John Smith LLC"]) assert.equal(who(printed, JOHN), null, printed);
  for (const printed of ["John Smith Trading", "John Smith Family Trust"]) assert.equal(who(printed, JOHN), null, printed);
  assert.equal(who("Mary-Ann Lee Pte Ltd", ["Mary-Ann Lee", "Mary"]), null);
  assert.equal(who("Mei Ling Ltd", MEI), null);
});
check("N6 the son's mark counts wherever it stands, and as a number in words", () => {
  for (const printed of ["Jr. John Smith", "John Jr Smith", "John Smith 2nd", "John Smith the Third", "John Smith 3rd"]) assert.equal(who(printed, JOHN), null, printed);
  assert.equal(who("John Smith the Third", JOHN, ["John Smith III", "Trey"]), "John Smith III:exact");
  assert.equal(who("John Smith (Second)", JOHN), "John Smith:partial", "the second insured, not a second John");
  assert.equal(nameOnPage("John Smith", "Life assured: John Smith the Third"), false);
  assert.equal(nameOnPage("John Smith", "Life assured: John Smith\nSecond life assured: Mary Smith"), true);
  assert.equal(who("JR Tan", ["James Tan", "JR"]), "James Tan:partial", "initials");
});
check("N7 ordinary names are left whole", () => {
  for (const n of ["John Smith", "Sean O'Brien", "Maya D'Souza", "Tan Wei Ming", "SMITH, JOHN", "Ravi s/o Muthu", "Babyface Lee", "Boo Tan", "Partner Lim", "Vincent Lim"]) assert.equal(ownNamePart(n), n, n);
});
check("N8 the person chosen at upload is not linked when the document only mentions them", () => {
  const through = (printed: string, [display_name, preferred_name]: P) => namedOnlyThrough(printed, { id: "a", display_name, preferred_name });
  for (const printed of ["B/O Tan Mei Ling", "Child of Tan Mei Ling", "Baby Girl Tan Mei Ling", "Tan Mei Ling's helper", "Tan Mei Ling Pte Ltd"]) assert.equal(through(printed, MEI), true, printed);
  assert.equal(through("Aiman bin Ahmad Faizal", ["Ahmad Faizal", "Ahmad"]), true);
  assert.equal(through("Tom Smith Jr, son of John Smith", JOHN), true);
  // A nickname, a married name, a child whose profile it is, or a "Jr" the household left out: the choice stands.
  for (const [printed, own] of [["Robert Smith", ["Bob Smith", "Bob"]], ["Mary Jones", MARY], ["John Smith Jr", JOHN], ["John Smith", ["John Smith Jr", "John"]], ["John Smith Jr", ["John Smith Sr", "John"]], ["Child of Tan Mei Ling", ["Tan Xiao Ming", "Xiao Ming"]], ["Aiman bin Ahmad Faizal", ["Aiman Faizal", "Aiman"]], ["B/O Tan Mei Ling", ["Baby Tan", "Baby"]]] as [string, P][])
    assert.equal(through(printed, own), false, printed);
  assert.equal(namedOnlyThrough("B/O Tan Mei Ling", undefined), false);
});
console.log(`named through another: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
