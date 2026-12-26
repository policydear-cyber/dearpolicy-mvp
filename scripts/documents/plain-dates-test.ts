/** A paper that writes "02/19/2026" writes its other dates month first too; "5-19 February 2026" prints two dates; so does
 * "05.02.26 to 19.02.26". Their start or end was thrown away as "not printed", so a trip had no start and a policy no end.
 * Made-up papers and names.   npm run -s documents:plain-dates-test */
import assert from "node:assert/strict";
import { buildCodeOnlyExtraction } from "@/lib/ai/extract-policy";
import { plainDates, writesMonthFirst } from "@/lib/documents/plain-dates";
import { printedMaturityOn } from "@/lib/policies/maturity-date";
import { maturityNoticeOf } from "@/lib/policies/maturity-notice";
import { renewalPremiumStart, verifiedExtraction } from "@/lib/rag/ingest";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : String(e)); } };
const read = (lines: string, startDate: string | null, renewalOrExpiryDate: string | null) => {
  const pages = [{ pageNumber: 1, text: `Blue Heron Assistance\nCertificate of Insurance\nPolicy number: TCG-88314\nInsured: Tobias Quill\n${lines}\nEmergency medical: US$100,000` }];
  const x = verifiedExtraction({ ...buildCodeOnlyExtraction(pages), documentRole: "certificate", policyNumber: "TCG-88314", startDate, renewalOrExpiryDate,
    insuredPeople: [{ name: "Tobias Quill", relationshipHint: null, coverages: [] }] } as never, pages);
  return [x.startDate, x.renewalOrExpiryDate];
};
const FEB = ["2026-02-05", "2026-02-19"];

T("D1 month first where the paper itself shows it", () => {
  assert.deepEqual(read("Trip dates: 02/05/2026 - 02/19/2026", "2026-02-05", "2026-02-19"), FEB);
  assert.deepEqual(read("Effective date: 02/05/2026\nExpiration date: 02/19/2026", "2026-02-05", "2026-02-19"), FEB);
  assert.deepEqual(read("Date issued: 01-28-2026\nEffective date: 02-05-2026\nExpiration date: 03-04-2026", "2026-02-05", "2026-03-04"), ["2026-02-05", "2026-03-04"]);
});
T("D2 there, a date read day first is not one the paper prints", () =>
  assert.equal(read("Date issued: 01/28/2026\nEffective date: 02/05/2026", "2026-05-02", null)[0], null));
T("D3 day first everywhere else: nothing to show otherwise, or both ways seen", () => {
  assert.deepEqual(read("Cover period: 05/02/2026 to 04/03/2026", "2026-02-05", "2026-03-04"), ["2026-02-05", "2026-03-04"]);
  assert.deepEqual(read("Cover period: 05/02/2026 to 19/02/2026", "2026-02-05", "2026-02-19"), FEB);
  assert.equal(writesMonthFirst("Issued 02/19/2026\nPeriod 05/02/2026 to 28/02/2026"), false);
  assert.deepEqual(read("Cover period: 05/02/2026 to 04/03/2026\nForm HX-1 (Rev. 10/25/2024)", "2026-02-05", "2026-03-04"), ["2026-02-05", "2026-03-04"]);
  assert.equal(writesMonthFirst("Liability limits 10/20/10 and 05/02/2026"), false);
  assert.equal(writesMonthFirst("Policy No: 10-20-2012\nPeriod 05/02/2026 to 04/03/2026"), false);
});
T("D4 two dates printed with one year", () => {
  for (const l of ["Cover: 5-19 February 2026", "Cover: 5 to 19 February 2026", "Cover: 5 Feb – 19 Feb 2026", "Travel dates: February 5-19, 2026", "Travel dates: Feb 5 - Feb 19, 2026", "Period of insurance: 5th to 19th February 2026"]) assert.deepEqual(read(l, "2026-02-05", "2026-02-19"), FEB, l);
  assert.deepEqual(read("Trip: 28 Dec to 4 Jan 2026", "2025-12-28", "2026-01-04"), ["2025-12-28", "2026-01-04"]);
  assert.equal(read("Trip: 28 Dec to 4 Jan 2026", "2026-12-28", null)[0], null, "never the wrong year");
});
T("D5 a page, a clause or a count beside a date is not a date", () => {
  for (const l of ["Page 1 - 5 February 2026", "Clause 3 to 5 February 2026", "S$5-19 February 2026", "Ages 5 to 19 February 2026", "Ref 88-19 February 2026", "19 - 5 February 2026"]) assert.equal(plainDates(l), l);
});
T("D6 a short dotted pair is a period, one alone is not a date", () => {
  assert.deepEqual(read("Valid 05.02.26 to 19.02.26", "2026-02-05", "2026-02-19"), FEB);
  for (const l of ["Clause 05.02.26 applies", "Clauses 05.02.26 to 05.03.26", "Version 1.2.26"]) assert.equal(plainDates(l), l);
});
T("D7 a renewal notice's new premium starts on the day it prints, month first", () =>
  assert.equal(renewalPremiumStart("Notice date: 01/20/2027\nNew premium US$412.00 effective from 03/01/2027", 412, "USD"), "2027-03-01"));
T("D8 only the dates are written out: every other line is as printed", () => {
  const t = "Policy 10-20-3000\nFracture 1/2 of S$5,000\nTel 6555-1234\n2026-02-05 to 2026-02-19\nPlan 5-19\n1 March 2026 to 28 February 2027";
  assert.equal(plainDates(t), t);
});
T("D11 a maturity printed month first is that day, on a notice and on a schedule, and the notice's own words are quoted", () => {
  const notice = (line: string) => maturityNoticeOf([{ page: 1, text: `Harbour Life\nNotice date: 01/20/2027\n${line}` }]);
  assert.deepEqual([notice("Your policy will mature on 03/01/2027.")?.on, notice("Your policy will mature on 03/01/2027.")?.sentence], ["2027-03-01", "Your policy will mature on 03/01/2027."]);
  assert.equal(maturityNoticeOf([{ page: 1, text: "Your policy will mature on 03/01/2027." }])?.on, "2027-01-03");
  assert.equal(printedMaturityOn(["Issue date: 01/20/2017\nMaturity date: 03/01/2037"], "2037-03-01"), true);
  assert.equal(printedMaturityOn(["Issue date: 01/20/2017\nMaturity date: 03/01/2037"], "2037-01-03"), false);
});
T("D9 a stamp, a form or somebody else's date never turns a day-first paper round (Critic)", () => {
  const own = "Date of issue: 05/01/2026\nPeriod of insurance: 05/02/2026 to 04/02/2027", S = ["2026-02-05", "2027-02-04"];
  for (const l of ["2/19/2026, 10:22 AM", "Coverage period details 2/19/2026, 10:22 AM", "Generated on 02/19/2026", "Page 1 of 3   2/19/2026", "02/19/2026", "HX-1 10/25/2024", "Hospital: admitted 02/19/2026", "US licence issue date 02/19/2020", "https://portal.example/02/19/2026", "Effective date: 02/19/2026\nPaid 19/02/26"])
    for (const t of [`${own}\n${l}`, `${l}\n${own}`]) { assert.equal(writesMonthFirst(t), false, l); assert.deepEqual(read(t, S[0], S[1]), S, l); }
});
T("D10 its own dates still show it, labelled on the line or over a row of dates", () => {
  for (const l of ["Effective Date\tExpiration Date\n02/05/2026\t02/19/2026", "Policy period: 02/05/2026 - 02/19/2026", "Expires 02/19/2026", "Travel dates\n02/05/2026 - 02/19/2026"]) assert.equal(writesMonthFirst(l), true, l);
});
T("D-short a short year shows the month first as well, under the paper's own label", () => {
  const Y = ["2026-03-15", "2027-03-15"], A = ["2026-03-01", "2027-03-01"];
  assert.deepEqual(read("Policy Period: 03/15/26 to 03/15/27", ...(Y as [string, string])), Y);
  assert.deepEqual(read("Effective Date: 03-15-26\nExpiration Date: 03-15-27", ...(Y as [string, string])), Y);
  assert.deepEqual(read("Issue Date: 02/20/26\nEffective Date: 03/01/26\nExpiration Date: 03/01/27", ...(A as [string, string])), A);
  assert.deepEqual(read("Issue Date: 02/20/26\nEffective Date: 03/01/26\nExpiration Date: 03/01/27", "2026-01-03", "2027-01-03"), [null, null]);
  assert.deepEqual(read("Period of insurance: 05/03/26 to 04/03/27", "2026-03-05", "2027-03-04"), ["2026-03-05", "2027-03-04"]);
  for (const other of ["Liability limits 10/20/10", "Date of birth: 02/20/84", "Printed 02/20/26", "Form HX-1 (Rev. 10/25/24)", "Policy No: 10-20-12", "Effective 02/20/26, 10:22 AM", "Period 15/03/26 to 14/03/27\nIssue date 02/20/26"]) assert.equal(writesMonthFirst(other + "\nPeriod of insurance: 05/03/26 to 04/03/27"), false, other);
});
T("D-lists a list of choices under a word for a period is no date, and turns nothing round", () => {
  for (const l of ["Premium payment period: 10/15/20 years", "Waiting period: 7/14/28 days", "Elimination period 7/14/28", "Cover period (days): 7/14/27", "Benefit period | 12/24/26", "Period: 5/25/30", "Expiry 12/24/26 months", "Maturity: 10/15/25-year options", "Effective cover 10/20/30"])
    assert.deepEqual([writesMonthFirst(`${l}\nPeriod of insurance: 05/03/26 to 04/03/27`), ...read(`${l}\nPeriod of insurance: 05/03/26 to 04/03/27`, "2026-03-05", "2027-03-04")], [false, "2026-03-05", "2027-03-04"], l);
  for (const l of ["Effective Date: 03/15/26", "Policy period: 03/15/26 - 03/15/27", "Issued on 02/20/26\nYour cover starts in March 2026"]) assert.equal(writesMonthFirst(l), true, l);
});
T("D-boxes the boxes of a form, and a date run together after its label", () => {
  const Y = ["2026-03-15", "2027-03-14"] as [string, string];
  for (const text of ["Start date: 1 5 0 3 2 0 2 6\nEnd date: 1 4 0 3 2 0 2 7", "Start date | 1 | 5 | 0 | 3 | 2 | 0 | 2 | 6 |\nEnd date | 1 | 4 | 0 | 3 | 2 | 0 | 2 | 7 |", "Start date (DD/MM/YYYY): 1 5 / 0 3 / 2 0 2 6\nEnd date (DD/MM/YYYY): 1 4 / 0 3 / 2 0 2 7", "Start date: 20260315\nEnd date: 20270314"]) assert.deepEqual(read(text, ...Y), Y, text);
  for (const text of ["Policy no 1 5 0 3 2 0 2 6", "Policy number: 20260315", "Sum insured from 20260315.50", "Up to 20260315", "Claims from 1 5 0 3 2 0 2 6 4", "Start code 20260315A"]) assert.equal(plainDates(text), text);
});
T("D-spaces a long run of spaces or digits is read quickly", () => { const at = Date.now(); for (const l of ["Start date" + " ".repeat(30000) + "x", "from ".repeat(8000), "date: " + "1 ".repeat(15000)]) plainDates(l); assert.ok(Date.now() - at < 1500, String(Date.now() - at)); });
console.log(`plain dates: ${failed} failed`);
if (failed) process.exit(1);
