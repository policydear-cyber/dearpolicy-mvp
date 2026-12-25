// The end of a waiting period, an offer or a bill is not the day the policy ends. Made-up papers.
import assert from "node:assert/strict";
import { dateFitsRole } from "../../lib/documents/fact-check";
let pass = 0, fail = 0;
const T = (name: string, fn: () => void) => { try { fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, (e as Error).message); } };
const fits = (text: string, iso: string, role: "start" | "end") => dateFitsRole([{ page_number: 1, text }] as never, iso, role);

T("E1 another date's end is never the policy's end", () => {
  for (const t of ["Waiting period ends:", "Waiting period until", "Free-look period ends", "Cooling-off period ends on", "Previous end date:", "Previous policy expiry date:", "Offer valid until", "This quotation is valid until", "Pay by", "Please pay this bill by", "Next review date:",
    "Next premium due date:", "Premium due date:", "Premiums payable until", "Premium payable to", "Submit claims before", "Moratorium period ends"]) assert.equal(fits(`${t} 30 May 2026`, "2026-05-30", "end"), false, t);
});
T("E2 the policy's own end is kept, however it is said", () => {
  for (const t of ["End date:", "Expiry date:", "Cover ends:", "Cover ends on", "Policy term ends", "Valid until", "Covered until", "Last day of cover:", "Renewal date:", "Renewal premium due date:", "Renewal due on", "Maturity date:", "Period of insurance: 1 June 2025 to", "Your cover continues until", "To:", "Good till",
    "Policy lapse date:", "Benefit period ends", "Expiry date / premium due date:", "Premium due date and expiry date:"]) assert.equal(fits(`${t} 30 May 2026`, "2026-05-30", "end"), true, t);
  assert.equal(fits("Waiting period ends: 1 March 2026. Cover ends: 30 May 2026", "2026-05-30", "end"), true);
  assert.equal(fits("Waiting period: 90 days. Cover until 30 May 2026", "2026-05-30", "end"), true);
  assert.equal(fits("Premium payable monthly. Policy end date: 30 May 2026", "2026-05-30", "end"), true);
});
T("E3 the same date printed as the policy's end elsewhere still counts", () => {
  assert.equal(fits("Premium due date: 30 May 2026\nExpiry date: 30 May 2026", "2026-05-30", "end"), true);
});
T("E4 the day a member joined the scheme is a start", () => {
  for (const t of ["Date joined scheme:", "Date joined the plan:", "Join date:", "Risk commencement date:"]) assert.equal(fits(`${t} 1 March 2026`, "2026-03-01", "start"), true, t);
  assert.equal(fits("Date joined company: 1 March 2026", "2026-03-01", "start"), false);
  assert.equal(fits("Date: 1 March 2026", "2026-03-01", "start"), false);
});
console.log(`not the policy's end: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
