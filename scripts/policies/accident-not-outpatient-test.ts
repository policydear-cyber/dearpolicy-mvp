/** An accident-only benefit is personal accident cover, never Outpatient (TE2 round 110 #1 and on #1289):
 * lineCoverageCategory in lib/insurance.ts, used where cover lines are stored (linking.ts) and where Home reads them
 * (dashboard). Only the line's own printed words count, never the product's name; the line must tie itself to an
 * accident, and any word of illness keeps it Outpatient (Critic on #1289).
 *   npm run -s policies:accident-not-outpatient-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineCoverageCategory } from "@/lib/insurance";

let passed = 0; const failures: string[] = [];
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };

t("a line tying its care to an accident, read as Outpatient, is personal accident, wherever the care is given", () => {
  for (const line of ["Accident medical expenses: up to S$3,000 per accident", "Medical expenses resulting from an accident, up to S$2,000",
    "Medical reimbursement due to accidental injury: S$1,500", "Treatment costs arising from an injury",
    "Outpatient treatment following an accident: up to S$2,000", "Medical expenses due to accidental injury, including GP and specialist visits: S$3,000",
    "Accidental medical reimbursement (clinic, A&E and physiotherapy): S$2,500 per accident", "Dental treatment due to accident: up to S$500",
    "Physiotherapy following an accident", "Per accident: dentist and optician fees", "Medical expenses following an accident or injury, per accident"])
    assert.equal(lineCoverageCategory("Outpatient", line), "Personal Accident", line);
});
t("a line with no accident tie keeps Outpatient, whatever the product is called", () => {
  for (const line of ["Doctor visits: S$60 per visit", "Medical reimbursement", "Telemedicine consult", "Physiotherapy and TCM, S$40 per visit, up to 20 visits",
    "Clinic visits: S$20 co-payment", "Accident and emergency treatment, S$500 per visit", "Accidental dental treatment", "GP and specialist outpatient visits: up to S$1,000 a year"])
    assert.equal(lineCoverageCategory("Outpatient", line), "Outpatient", line);
});
t("a line naming illness, sickness or disease keeps Outpatient, even beside an accident", () => {
  for (const line of ["Outpatient treatment for illness or accident", "Outpatient treatment following an accident or illness", "Accident & sickness medical expenses per accident",
    "Medical expenses reimbursement for injury or disease, per accident", "Accident and emergency visits for any medical condition, per accident",
    // The accident joined to another cause (Critic on #1289): never only accident cover.
    "Medical expenses for treatment following an injury or flu, S$50 per visit", "Medical expenses due to an accident or infection",
    "Medical treatment following an injury or cancer diagnosis", "Treatment following an accident or an attack of asthma",
    "Medical expenses arising from injury or sprain, e.g. a clinic visit for a cold", "Clinic visits for flu or injury, per accident"])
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
