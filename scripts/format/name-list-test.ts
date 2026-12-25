import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listOfNames } from "../../lib/format/name-list";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`  ok  ${name}`); };

t("one, two and three names", () => {
  assert.equal(listOfNames([]), "");
  assert.equal(listOfNames(["A"]), "A");
  assert.equal(listOfNames(["A", "B"]), "A and B");
  assert.equal(listOfNames(["A", "B", "C"]), "A, B and C");
});
t("a repeated title is named once with its count, in first-seen order", () => {
  assert.equal(listOfNames(["CareShield Life", "Policy wording", "Home Protection Scheme", "Policy wording"]), "CareShield Life, Policy wording (2 documents) and Home Protection Scheme");
  assert.equal(listOfNames(["Policy wording", "Policy wording"]), "Policy wording (2 documents)");
  assert.equal(listOfNames(["X", "X", "X", "Y"]), "X (3 documents) and Y");
});
t("names differing only in case stay separate (titles are shown as printed)", () => {
  assert.equal(listOfNames(["Policy Wording", "Policy wording"]), "Policy Wording and Policy wording");
});
t("titles that look the same merge; a blank title never leaves a gap", () => {
  assert.equal(listOfNames(["Policy wording", "Policy wording ", " Policy  wording"]), "Policy wording (3 documents)");
  assert.equal(listOfNames(["Caf\u00e9 plan", "Cafe\u0301 plan"]), "Caf\u00e9 plan (2 documents)");
  assert.equal(listOfNames(["", "A"]), "a document with no title and A");
  assert.equal(listOfNames(["A", " ", ""]), "A and 2 documents with no title");
});
t("Life stages names its document lists with listOfNames", () => {
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.match(page, /found in \{listOfNames\(noDates\)\}/);
  assert.match(page, /end date of \{listOfNames\(names\)\}/);
  assert.match(page, /Not shown: \{listOfNames\(notRenewedNames\)\}/);
  assert.match(page, /Not shown: \{listOfNames\(endedNames\)\}/);
  assert.match(page, /End date not printed: \{listOfNames\(stages\[0\]\.endNotPrinted\)\}/);
  // Several undated policies fold to a count; their names open on a tap (DC 15 Dec: cluttered); one stays a plain line.
  assert.match(page, /\{!!policies\.length && noDates\.length > 1 && <details className="life-nodates" data-testid="life-nodates"><summary>\{noDates\.length\} policies aren’t shown below<\/summary><p className="muted">No end, premium or maturity date was found in \{listOfNames\(noDates\)\}/);
  assert.match(page, /\{!!policies\.length && noDates\.length === 1 && <p className="muted">No end, premium or maturity date was found in/);
  // With no dated policy, the empty card says it once, by name, instead of a second line saying the same (TE2 round 61 #5).
  assert.match(page, /\{noDates\.length \? <>No end, premium or maturity date was found in \{listOfNames\(noDates\)\}\.\{missingPages\}<\/>/);
  assert.doesNotMatch(page, /No date or value was found/);
});
console.log(`name list: ${passed} passed`);
