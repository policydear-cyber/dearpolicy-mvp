/** An accident-only medical benefit is personal accident cover, never Outpatient (TE2 round 110 #1): lineCoverageCategory
 * in lib/insurance.ts, used where cover lines are stored (linking.ts) and where Home reads them (dashboard). Only the
 * line's own printed words count, never the product's name, and any word of outpatient care keeps it (Critic on #1289).
 *   npm run -s policies:accident-not-outpatient-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineCoverageCategory } from "@/lib/insurance";

let passed = 0; const failures: string[] = [];
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };

t("a line tying medical expenses to an accident, read as Outpatient, is personal accident", () => {
  for (const line of ["Accident medical expenses: up to S$3,000 per accident", "Medical expenses resulting from an accident, up to S$2,000",
    "Medical reimbursement due to accidental injury: S$1,500", "Medical expenses up to S$5,000 per accident", "Treatment costs arising from an injury"])
    assert.equal(lineCoverageCategory("Outpatient", line), "Personal Accident", line);
});
t("a line that never ties itself to an accident keeps Outpatient, whatever the product is called", () => {
  for (const line of ["Doctor visits: S$60 per visit", "Medical reimbursement", "Telemedicine consult", "Physiotherapy and TCM, S$40 per visit, up to 20 visits"])
    assert.equal(lineCoverageCategory("Outpatient", line), "Outpatient", line);
});
t("a line naming any outpatient care, illness or emergency keeps Outpatient (Critic on #1289)", () => {
  for (const line of ["Outpatient treatment for accident and illness", "Clinic visits following an accident", "GP consultation per accident",
    "Specialist visits following injury", "Accidental dental treatment", "Accident & sickness medical expenses", "Accident and emergency treatment, S$500 per visit",
    "Medical expenses reimbursement for injury or disease, per accident", "Medical expenses incurred at a physician or hospital per accident",
    "Doctor visits resulting from an accident", "Physiotherapy following an accident", "TCM treatment per accident", "Medication due to injury", "Per accident: dentist and optician fees"])
    assert.equal(lineCoverageCategory("Outpatient", line), "Outpatient", line);
});
t("other categories are never moved", () => {
  assert.equal(lineCoverageCategory("Hospitalisation", "Accident medical expenses per accident"), "Hospitalisation");
  assert.equal(lineCoverageCategory("Death", "Accidental death"), "Death");
});
t("stored and read with the line's own words only, never the product's name", () => {
  assert.match(readFileSync("lib/policies/linking.ts", "utf8"), /lineCoverageCategory\(coverage\.category\|\|coverage\.productName\|\|"Other",coverage\.notes,coverage\.evidenceText\)/);
  assert.match(readFileSync("app/api/dashboard/route.ts", "utf8"), /const category=lineCoverageCategory\(row\.category,row\.evidence_text\);/);
});
if (failures.length) { console.error(failures.join("\n")); console.error(`${failures.length} failed, ${passed} passed`); process.exit(1); }
console.log(`accident not outpatient: ${passed} passed`);
