/** An accident-only medical benefit is personal accident cover, never Outpatient (TE2 round 110 #1): lineCoverageCategory
 * in lib/insurance.ts, used where cover lines are stored (linking.ts) and where Home reads them (dashboard).
 *   npm run -s policies:accident-not-outpatient-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineCoverageCategory } from "@/lib/insurance";

let passed = 0; const failures: string[] = [];
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };

t("accident medical expenses read as Outpatient are personal accident", () => {
  assert.equal(lineCoverageCategory("Outpatient", "Accident medical expenses", null, "Accident medical expenses: up to S$3,000 per accident"), "Personal Accident");
  assert.equal(lineCoverageCategory("outpatient", null, "Medical expenses due to injury", null), "Personal Accident");
  assert.equal(lineCoverageCategory("Outpatient", "Medical reimbursement (accidental injury)"), "Personal Accident");
});
t("a line naming outpatient, a clinic, a GP, a specialist, dental care or illness keeps Outpatient", () => {
  for (const text of ["Outpatient treatment for accident and illness", "Clinic visits after an accident", "GP consultation (accident)",
    "Specialist visits following injury", "Accidental dental treatment", "Accident & sickness medical expenses"])
    assert.equal(lineCoverageCategory("Outpatient", text), "Outpatient", text);
  assert.equal(lineCoverageCategory("Outpatient", "GP visits S$30 per visit"), "Outpatient");
});
t("other categories are never moved", () => {
  assert.equal(lineCoverageCategory("Hospitalisation", "Accident hospitalisation"), "Hospitalisation");
  assert.equal(lineCoverageCategory("Personal Accident", "Accidental death"), "Personal Accident");
  assert.equal(lineCoverageCategory("Death", "Accidental death"), "Death");
});
t("stored and read with the line's own words", () => {
  assert.match(readFileSync("lib/policies/linking.ts", "utf8"), /lineCoverageCategory\(coverage\.category\|\|coverage\.productName\|\|"Other",coverage\.productName,coverage\.notes,coverage\.evidenceText\)/);
  assert.match(readFileSync("app/api/dashboard/route.ts", "utf8"), /const category=lineCoverageCategory\(row\.category,row\.coverage_product_name,row\.notes,row\.evidence_text\);/);
});
if (failures.length) { console.error(failures.join("\n")); console.error(`${failures.length} failed, ${passed} passed`); process.exit(1); }
console.log(`accident not outpatient: ${passed} passed`);
