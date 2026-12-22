/** TE2 round 68 #2: a printed name with or without "bin"/"binti"/"a/l" and the father's name is the same person, and a
 * given name only stands for the whole name when the other side prints no father's name. Pure. */
import assert from "node:assert/strict";
import { findFamilyMatchWithKind, swappedPatronymic } from "@/lib/policies/linking";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const p = (id: string, display_name: string, preferred_name: string | null = null) => ({ id, display_name, preferred_name });
const who = (name: string, family: ReturnType<typeof p>[]) => { const m = findFamilyMatchWithKind(name, family); return m ? `${m.member.id}:${m.kind}` : null; };

const malay = [p("father", "Ahmad Faizal bin Rahman", "Ahmad"), p("grand", "Yusof bin Hassan", "Yusof"), p("son", "Aiman Faizal", "Aiman")];
// Joiner matches are partial (the owner confirms), never exact (Critic on PR 1140).
check("P1 given name alone is the father", () => assert.equal(who("Ahmad Faizal", malay), "father:partial"));
check("P2 no joining word", () => assert.equal(who("YUSOF HASSAN", malay), "grand:partial"));
check("P3 son's full patronymic name is the son's profile", () => assert.equal(who("Aiman Faizal bin Ahmad Faizal", malay), "son:partial"));
check("P4 printed exactly is still exact", () => assert.equal(who("Ahmad Faizal bin Rahman", malay), "father:exact"));
check("P5 binti / a/l / s/o", () => {
  assert.equal(who("Nur Aisyah", [p("d", "Nur Aisyah binti Ahmad Faizal")]), "d:partial");
  assert.equal(who("Kumar Selvam", [p("k", "Kumar Selvam a/l Raju")]), "k:partial");
  assert.equal(who("Kumar Selvam", [p("k", "Kumar Selvam s/o Raju")]), "k:partial");
});
// Never a different person.
check("N1 a different father's name is not the same person", () => assert.equal(who("Ahmad Faizal bin Ali", malay), null));
check("N2 one given word alone is no match", () => assert.equal(who("Yusof", [p("g", "Yusof bin Hassan"), p("c", "Yusof Hakimi bin Yusof")]), null));
check("N3 two people with the same given name stay unguessed", () => assert.equal(who("Ahmad Faizal", [p("a", "Ahmad Faizal bin Rahman"), p("b", "Ahmad Faizal bin Ali")]), null));
check("N4 bin vs binti with the same words is not merged", () => assert.equal(who("Nur binti Hassan", [p("x", "Nur bin Hassan")]), null));
check("N5 non-patronymic names unchanged", () => {
  assert.equal(who("Tan Wei Jie", [p("t", "Wei Jie")]), "t:partial");
  assert.equal(who("Wei Jie", [p("t", "Tan Wei Jie")]), null);
  assert.equal(who("Mr Tan Wei Jie", [p("t", "Tan Wei Jie")]), "t:partial");
});
check("N6 the son's given name never matches the father", () => assert.equal(who("Aiman Faizal bin Ahmad Faizal", [p("father", "Ahmad Faizal bin Rahman")]), null));

// Critic on PR 1140: "Bin" is also a Chinese given name; a name printed as it is always wins.
check("C1 a capitalised or all-capitals Bin is a name word, not a joiner", () => {
  assert.equal(who("Lee Wei", [p("bro", "Lee Bin Wei")]), null);
  assert.equal(who("Lee Wei", [p("bro", "Lee Bin Wei"), p("m", "Lee Wei Ming")]), null);
  assert.equal(who("LEE BIN WEI", [p("l", "Lee Wei")]), "l:partial", "as main");
  assert.equal(who("AIMAN FAIZAL BIN AHMAD FAIZAL", malay), "son:partial", "a tie (the son, and the father by his preferred name) is broken by the words before BIN (Critic on PR 1143)");
  assert.equal(who("LEE BIN WEI", [p("a", "Lee Wei"), p("b", "Bin Wei")]), null, "a tie no one breaks by the words before Bin stays unguessed");
  assert.equal(who("TAN WEI BIN", [p("a", "Tan Wei"), p("b", "Tan Bin")]), null, "a trailing BIN joins nothing: the tie stays");
  assert.equal(who("NUR AISYAH BINTI AHMAD", [p("d", "Nur Aisyah")]), "d:partial", "binti is a joiner in any case");
});
check("C2 a trailing Bin joins nothing", () => assert.equal(who("Zhang Wei Bin", [p("z", "Zhang Wei")]), "z:partial"));
check("C3 a verbatim name beats the joiner rule", () => assert.equal(who("Siti Aminah", [p("a", "Siti Aminah binti Yusof"), p("b", "Siti Aminah")]), "b:exact"));
check("C4 the son's patronymic is the son, not the father it names", () => {
  assert.equal(who("Muhammad Aiman bin Ahmad Faizal", [p("dad", "Ahmad Faizal"), p("son", "Muhammad Aiman")]), "son:partial");
  assert.equal(who("Tan Bin Wei", [p("w", "Wei")]), "w:partial", "no one fits the given name: the whole printed name is used, as before");
});

// TE2 on PR 1143: a patronymic name with its given name and father's name swapped is another person (father and son).
check("S1 a swapped patronymic is never the profile", () => {
  assert.equal(who("HASSAN BIN YUSOF", [p("dad", "Yusof bin Hassan", "Yusof")]), null);
  assert.equal(who("Hassan bin Yusof", [p("dad", "Yusof bin Hassan")]), null);
  assert.equal(who("Muthu a/l Ravi", [p("r", "Ravi a/l Muthu")]), null);
  assert.equal(who("Muhammad Hassan bin Muhammad Ali", [p("dad", "Muhammad Ali bin Muhammad Hassan")]), null, "both generations' Muhammad (TE2 on PR 1145)");
  assert.equal(who("MOHD HASSAN BIN HAJI MOHD ALI", [p("dad", "Mohd Ali bin Mohd Hassan")]), null, "a title on the father's name");
  assert.equal(who("Muhammad Ali bin Muhammad Hassan", [p("dad", "Muhammad Ali bin Muhammad Hassan")]), "dad:exact", "printed as it is");
  assert.equal(who("HASSAN BIN YUSOF", [p("dad", "Yusof bin Hassan", "Yusof"), p("son", "Hassan bin Yusof", "Hassan")]), "son:exact");
});
check("S3 a title before the given name is no swap (Critic on PR 1145)", () => {
  for (const printed of ["Haji Yusof bin Hassan", "Encik Yusof bin Hassan", "Mr Yusof bin Hassan", "Dato' Yusof bin Hassan"]) assert.notEqual(who(printed, [p("dad", "Yusof bin Hassan")]), null, printed);
  assert.notEqual(who("Puan Siti Aminah binti Yusof", [p("s", "Siti Aminah binti Yusof")]), null);
  assert.equal(swappedPatronymic("Yusof bin Hassan", "Haji Yusof bin Hassan"), false, "a title on the profile is no swap (main finds no match for it either)");
});
check("S2 free word order is kept where nothing is swapped", () => {
  assert.equal(who("Ming Wei Tan", [p("t", "Tan Wei Ming")]), "t:exact");
  assert.equal(who("YUSOF BIN HASSAN", [p("dad", "Yusof bin Hassan")]), "dad:exact");
  assert.equal(who("Faizal Ahmad bin Rahman", [p("f", "Ahmad Faizal bin Rahman")]), "f:exact", "the given name's own words in another order");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
