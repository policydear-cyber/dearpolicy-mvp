/** Family: a person's age in words; a baby is never "0 years old" (TE2 round 91 #4). Pure; any household. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ageWords } from "@/lib/family/age-words";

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
  assert.equal(ageWords("2026-12-23", "2026-12-23"), "0 days old");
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
console.log(`age words: ${passed} passed`);
