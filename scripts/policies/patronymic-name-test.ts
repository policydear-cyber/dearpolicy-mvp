/** TE2 round 68 #2: a printed name with or without "bin"/"binti"/"a/l" and the father's name is the same person, and a
 * given name only stands for the whole name when the other side prints no father's name. Pure. */
import assert from "node:assert/strict";
import { findFamilyMatchWithKind } from "@/lib/policies/linking";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const p = (id: string, display_name: string, preferred_name: string | null = null) => ({ id, display_name, preferred_name });
const who = (name: string, family: ReturnType<typeof p>[]) => { const m = findFamilyMatchWithKind(name, family); return m ? `${m.member.id}:${m.kind}` : null; };

const malay = [p("father", "Ahmad Faizal bin Rahman", "Ahmad"), p("grand", "Yusof bin Hassan", "Yusof"), p("son", "Aiman Faizal", "Aiman")];
check("P1 given name alone is the father", () => assert.equal(who("Ahmad Faizal", malay), "father:exact"));
check("P2 no joining word", () => assert.equal(who("YUSOF HASSAN", malay), "grand:exact"));
check("P3 son's full patronymic name is the son's profile", () => assert.equal(who("AIMAN FAIZAL BIN AHMAD FAIZAL", malay), "son:exact"));
check("P4 printed exactly is still exact", () => assert.equal(who("Ahmad Faizal bin Rahman", malay), "father:exact"));
check("P5 binti / a/l / s/o", () => {
  assert.equal(who("Nur Aisyah", [p("d", "Nur Aisyah binti Ahmad Faizal")]), "d:exact");
  assert.equal(who("Kumar Selvam", [p("k", "Kumar Selvam a/l Raju")]), "k:exact");
  assert.equal(who("Kumar Selvam", [p("k", "Kumar Selvam s/o Raju")]), "k:exact");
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

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
