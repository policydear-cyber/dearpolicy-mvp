/** A condition printed on the line under a benefit's amount is shown with it, where the reading kept no word of it. Made-up lines; no model,
 * database or network.
 *   npm run -s benefit-table:line-below-test */
import assert from "node:assert/strict";
import { lineBelow } from "@/lib/benefit-table/line-below";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const HEAD = "Fallow Funeral Plan\nInsured: Noor Aziz\n";
/** `rows` are the printed rows' names; the row asked about is the first. */
const below = (text: string, rows: string[], more: { conditions?: string[]; column?: string } = {}) => {
  const rowText = text.split("\n").find((l) => l.startsWith(rows[0]))!;
  return lineBelow({ benefit: rows[0], column: more.column ?? null, conditions: more.conditions ?? [], rowText, source: { page: 1, excerpt: rowText } }, [{ page: 1, text: HEAD + text }], rows, ["Noor Aziz", "Hana Aziz"]);
};
const FUNERAL = "Funeral benefit: S$8,000", AFTER = "Payable only if death happens after the first 12 months.";

test("the only benefit's condition on the next line", () => {
  for (const l of [AFTER, "This benefit is not paid in the first year.", "We pay half if you die in the first two years.", "Paid once only.", "Not payable in the first 90 days.", "Payments start after 90 days off work.", "Payments stop at age 65.", "The first three days are not paid.", "We will only pay if a doctor sends you.", "Paid for at most 30 days a year.", "You can claim only once."]) assert.equal(below(`${FUNERAL}\n${l}\nPremium: S$24.00 a month`, ["Funeral benefit"]), l, l);
  const later = "Payable from 1 March 2099."; assert.equal(below(`${FUNERAL}\n${later}`, ["Funeral benefit"]), later);
  assert.equal(below(`${FUNERAL}\nPayable from 1 March 2020.`, ["Funeral benefit"]), null);
  assert.equal(below(`${FUNERAL}\nPayable only if death happens after\nthe first 12 months.`, ["Funeral benefit"]), AFTER);
});
test("between two rows it is the upper one's; under the last of several only when it says this benefit", () => {
  const rows = ["Funeral benefit", "Hospital cash"], cash = "Hospital cash: S$100 a day";
  assert.equal(below(`${FUNERAL}\n${AFTER}\n${cash}`, rows), AFTER);
  assert.equal(below(`${cash}\n${FUNERAL}\n${AFTER}`, rows), null);
  assert.equal(below(`${cash}\n${FUNERAL}\nThis benefit is not paid in the first year.`, rows), "This benefit is not paid in the first year.");
});
test("nothing where it may be about something else, or is said already", () => {
  for (const l of ["Premiums are payable monthly.", "Paid monthly by GIRO", "Payable only if all premiums are paid.", "Payable for all benefits after 30 days.", "Payable only if Hana Aziz is also insured.", "Payable only if your spouse is covered.", "Paid up to S$2,000 for each claim.", "We pay claims by bank transfer.", "Payable only if the policy is in force.", "Call us if you have questions.", "Payable if these limits are used.", "Paid for by your employer.", "Payable in Singapore dollars.", "Payable within 14 days of the date of this letter.", "Payable from 1 June 2026 by GIRO.", "Payable when you die.", "Payable only if death happens after", "Payable after 30 days. See section 4."]) assert.equal(below(`${FUNERAL}\n${l}`, ["Funeral benefit"]), null, l);
  assert.equal(below(`${FUNERAL}\n${AFTER}`, ["Funeral benefit"], { conditions: [AFTER] }), null);
  assert.equal(below(`${FUNERAL}\n${AFTER}`, ["Funeral benefit"], { conditions: ["only if death is after the first 12 months"] }), null);
  for (const kept of ["Payable only if death happens", "Payable only if death happens after the first 24 months"]) assert.equal(below(`${FUNERAL}\n${AFTER}`, ["Funeral benefit"], { conditions: [kept] }), AFTER, kept);
  assert.equal(below(`${FUNERAL}\n${AFTER}`, ["Funeral benefit"], { column: "Plan A" }), null);
  assert.equal(below(`${FUNERAL}\n${AFTER}\n${FUNERAL}`, ["Funeral benefit"]), null, "the row is printed twice");
  assert.equal(below(`${FUNERAL}\nPayable only if the hospital cash is claimed.\nHospital cash: S$100 a day`, ["Funeral benefit", "Hospital cash"]), null);
});
console.log(`line below: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log(` - ${f}`);
if (failures.length) process.exitCode = 1;
