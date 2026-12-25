// The end of a waiting period, an offer or a bill is not the day the policy ends. Made-up papers.
import assert from "node:assert/strict";
import { dateFitsRole, labelledDate } from "../../lib/documents/fact-check";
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
T("E5 a real start or end beside those words is kept (Critic)", () => {
  for (const t of ["Next premium and expiry date:", "Next payment and end of cover", "Your cover for claims ends before", "The policy you pay for ends by", "Trip: return by", "Return before", "Premium payable: 1 June 2025 to", "Premium payable 01/06/2025 -"]) assert.equal(fits(`${t} 30 May 2026`, "2026-05-30", "end"), true, t);
  for (const t of ["Premium payable: 1 June 2025 to 30 May 2026", "Premium payable 01/06/2025 - 30/05/2026", "Cover starts after the waiting period on 1 June 2025"]) assert.equal(fits(t, "2025-06-01", "start"), true, t);
  for (const t of ["Previous renewal date:", "Please return the form by", "Return your claim form before", "Next premium is due on", "Premium payment end date:"]) assert.equal(fits(`${t} 30 May 2026`, "2026-05-30", "end"), false, t);
  assert.equal(fits("Renewal Notice\nPremium due date: 30 May 2026", "2026-05-30", "end"), true);
  assert.equal(fits("Renewal Notice\nNext premium due date: 30 May 2026", "2026-05-30", "end"), false);
});
T("E6 the day a member joined never displaces the printed start (Critic)", () => {
  const start = (text: string) => labelledDate([{ page_number: 1, text }] as never, "start");
  assert.equal(start("Date joined scheme: 1 March 2015\nPeriod of insurance: 1 June 2025 to 30 May 2026"), "2025-06-01");
  assert.equal(fits("Date joined scheme: 1 March 2015\nStart date: 1 June 2025", "2015-03-01", "start"), false);
  assert.equal(fits("Date joined company: 1 March 2015", "2015-03-01", "start"), false);
});
T("one label for two dates is the end only when what ends is the policy (Critic)", () => {
  for (const t of ["Waiting period end date / review date", "Free-look period end date / premium due date", "Previous policy end date / next review date", "Previous expiry date / premium due date", "Offer expiry date / review date"]) assert.equal(fits(`${t}: 30 May 2026`, "2026-05-30", "end"), false, t);
  for (const t of ["Policy end date / review date", "Policy period end date / review date", "Expiry date / premium due date"]) assert.equal(fits(`${t}: 30 May 2026`, "2026-05-30", "end"), true, t);
});
console.log(`not the policy's end: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
