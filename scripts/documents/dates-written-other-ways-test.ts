// A date written another common English way ("01-Mar-2026", "1ST MARCH 2026", "01/03/26") is seen as printed. Made-up papers.
import assert from "node:assert/strict";
import { parsePrintedDate, printedDateAppears, printedDateMatches, printedDates } from "../../lib/documents/evidence";
import { printedDateKinds } from "../../lib/documents/fact-check";
let pass = 0, fail = 0;
const T = (name: string, fn: () => void) => { try { fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, (e as Error).message); } };
const page = (text: string) => [{ page_number: 1, text }] as any;

T("D1 every common way of writing one day is that day", () => {
  for (const t of ["01-Mar-2026", "01-MAR-2026", "1-Mar-2026", "01/Mar/2026", "01.Mar.2026", "01 - Mar - 2026", "01-March-2026", "1ST MARCH 2026", "1st of March 2026", "1st day of March 2026", "01MAR2026",
    "2026-Mar-01", "2026 Mar 01", "Mar-01-2026", "Mar. 1, 2026", "01 / 03 / 2026", "01 . 03 . 2026", "01-Mar-26", "1 Mar 26", "1 Mar '26", "1 Mar ’26", "01/03/26",
    "1 March 2026", "March 1, 2026", "01/03/2026", "2026-03-01"]) {
    assert.deepEqual(printedDates(`Start date: ${t}`), ["2026-03-01"], t);
    assert.deepEqual(printedDates(`(${t}).`), ["2026-03-01"], t);
    assert.equal(parsePrintedDate(t), "2026-03-01", t);
  }
  assert.deepEqual(printedDates("1 Sept. 2026"), ["2026-09-01"]);
  assert.deepEqual(printedDates("30-Sept-2026"), ["2026-09-30"]);
});
T("D2 the start and end of a period written that way are kept in their places", () => {
  for (const t of ["01-Mar-2026 to 28-Feb-2027", "01/Mar/2026-28/Feb/2027", "01-Mar-26 to 28-Feb-27", "01/03/26 - 28/02/27", "1ST MARCH 2026 TO 28TH FEBRUARY 2027", "01 / 03 / 2026 to 28 / 02 / 2027"]) {
    const pages = page(`Period of insurance: ${t}`);
    assert.ok(printedDateAppears(pages, "2026-03-01") && printedDateAppears(pages, "2027-02-28"), t);
    assert.deepEqual([printedDateKinds(pages, "2026-03-01"), printedDateKinds(pages, "2027-02-28")], [["start"], ["expiry"]], t);
  }
});
T("D3 what is not a date stays no date", () => {
  for (const t of ["Policy no. 01032026", "Sort code 12-03-26", "Claim 3 may 26 times", "You 2 may 10 of them", "Cover 24/7/365", "Section 1.3.26", "S$1/3/26", "1 Mar 26%", "1 Mar 26 days", "31-Feb-2026", "31/02/26", "45/12/26",
    "Ref AB01-Mar-2026X", "10 Marina 26", "12 Decks-2026", "Form 9/01/03/26", "3 Augustus 26", "01-Mar-20261", "1 Mar 1,000"]) assert.deepEqual(printedDates(t), [], t);
});
T("D3b a count, a time, a list of ages or a paper's number is no date (Critic)", () => {
  for (const t of ["6/12/24-month plans", "6/12/24 mths", "10/11/12 sessions", "Ages 5/10/15", "Terms of 5/10/15 or 20 years", "Policy no. 01/03/26", "Policy number: 01/03/26", "Section 3/4/05", "5 Jan 10 am", "by 5 Jan 12 noon", "1 Jan 20 per cent", "1 May 26 persons", "2026 May 12 months", "2025 Jan 10%"]) assert.deepEqual(printedDates(t), [], t);
  for (const t of ["Page 1 March 30, 2026", "Page 1 Mar 30 2026"]) assert.deepEqual(printedDates(t), ["2026-03-30"], t);
  for (const t of ["Start date 01/03/26 at noon", "1 Mar 26 12:00", "From 01/03/26 to 31/03/26"]) assert.equal(printedDates(t)[0], "2026-03-01", t);
});
T("D4 a period without its first year is never read as a two-digit year", () => {
  for (const t of ["1 Mar - 31 Mar 2026", "1 Mar 31 Mar 2026", "1 Mar to 31 Mar 2026", "1-Mar-31-Mar-2026"]) assert.deepEqual(printedDates(t).filter((d) => !d.startsWith("2026")), [], t);
});
T("D5 a two-digit year that could be a birth or a maturity is left unread", () => {
  assert.deepEqual(printedDates("03-Apr-80"), ["1980-04-03"]);
  assert.deepEqual(printedDates("03-Apr-39"), ["2039-04-03"]);
  assert.deepEqual(printedDates("03-Apr-46"), []);
});
T("D6 the place of a date on its line is the printed text", () => {
  const line = "Expiry date: 28-Feb-2027 (noon)";
  const [m] = printedDateMatches(line);
  assert.equal(line.slice(m.index, m.index + m.length), "28-Feb-2027");
});
console.log(`dates written other ways: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
