/** Family: a person's age in words; a baby is never "0 years old" (TE2 round 91 #4). Pure; any household. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ageWords, headingAge } from "@/lib/family/age-words";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log(`ok - ${name}`); };
t("adults and children in whole years", () => {
  assert.equal(ageWords("1990-05-10", "2026-12-23"), "36 years old");
  assert.equal(ageWords("1990-12-24", "2026-12-23"), "35 years old", "birthday tomorrow");
  assert.equal(ageWords("2025-12-23", "2026-12-23"), "1 year old");
});
t("a baby in days, weeks or months", () => {
  assert.equal(ageWords("2026-11-02", "2026-12-23"), "7 weeks old");
  assert.equal(ageWords("2026-12-16", "2026-12-23"), "1 week old");
  assert.equal(ageWords("2026-12-22", "2026-12-23"), "1 day old");
  assert.equal(ageWords("2026-12-23", "2026-12-23"), "born today");
  assert.equal(ageWords("2026-07-10", "2026-12-23"), "5 months old");
  assert.equal(ageWords("2026-10-23", "2026-12-23"), "2 months old");
  assert.equal(ageWords("2026-10-24", "2026-12-23"), "8 weeks old", "a day short of two months");
  assert.equal(ageWords("2025-12-24", "2026-12-23"), "11 months old");
});
t("nothing shown for a missing, future or unbelievable date", () => {
  assert.equal(ageWords(null, "2026-12-23"), null);
  assert.equal(ageWords("2026-12-23", undefined), null);
  assert.equal(ageWords("2027-01-05", "2026-12-23"), null);
  assert.equal(ageWords("1850-01-01", "2026-12-23"), null);
  assert.equal(ageWords("23/12/2020", "2026-12-23"), null);
});
t("Family uses it", () => {
  const page = readFileSync("app/family/page.tsx", "utf8");
  assert.match(page, /ageWords\(baseline\[member\.id\]\?\.date_of_birth \?\? null, today\),/);
  assert.doesNotMatch(page, /function ageToday/);
});
t("a page heading says a baby's age in words, never \"age 0\" (TE2 round 150 #3)", () => {
  assert.equal(headingAge(34), ", age 34");
  assert.equal(headingAge(1), ", age 1");
  assert.equal(headingAge(0, "3 weeks old"), ", 3 weeks old");
  assert.equal(headingAge(0, "born today"), ", born today");
  assert.equal(headingAge(34, "3 weeks old"), ", age 34", "only for a baby");
  assert.equal(headingAge(null), "");
  assert.equal(headingAge(undefined, null), "");
  assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /\$\{name\}\$\{headingAge\(data\?\.age, data\?\.babyAge\)\}/);
  assert.match(readFileSync("app/api/policies/life-stages/route.ts", "utf8"), /const babyAge = stages\.age === 0 \? ageWords\(/);
});
console.log(`age words: ${passed} passed`);
