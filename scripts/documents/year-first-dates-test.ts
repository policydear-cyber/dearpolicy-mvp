/**
 * Round 75 (TE2 #1): dates printed year first ("2026.04.01", "2026. 4. 1.", "2026/04/01") or in Korean or Chinese
 * characters ("2026년 5월 10일", "2026年5月10日"), and a period written with "~", are read as the dates they print. Before
 * this, no policy in a Korean household stored a date: Home said "End date not printed" and Life stages was empty.
 */
import assert from "node:assert/strict";
import { parsePrintedDate, printedDates } from "@/lib/documents/evidence";
import { printedDateKinds } from "@/lib/documents/fact-check";

const parse: [string, string | null][] = [
  ["2026.04.01", "2026-04-01"], ["2027.03.31", "2027-03-31"], ["2026. 4. 1.", "2026-04-01"], ["2026/04/01", "2026-04-01"],
  ["2026년 5월 10일", "2026-05-10"], ["2026年5月10日", "2026-05-10"], ["2026.02.30", null], ["2026.13.01", null],
  // Unchanged: day first and the era forms.
  ["01/04/2026", "2026-04-01"], ["01.04.2026", "2026-04-01"], ["令和8年4月1日", "2026-04-01"],
];
for (const [raw, iso] of parse) assert.equal(parsePrintedDate(raw), iso, raw);
assert.deepEqual(printedDates("Period of insurance: 2026.04.01 ~ 2027.03.31"), ["2026-04-01", "2027-03-31"]);
assert.deepEqual(printedDates("Period: 2026년 5월 10일 ~ 2027년 5월 10일"), ["2026-05-10", "2027-05-10"]);
// A range written with a hyphen and no spaces gives both dates, never a day-first date made from its middle (Critic on #1177).
assert.deepEqual(printedDates("Period 2026.04.01-2027.03.31"), ["2026-04-01", "2027-03-31"]);
assert.deepEqual(printedDates("Period 2026/04/01-2027/03/31"), ["2026-04-01", "2027-03-31"]);
// Never part of a longer figure or a version number.
assert.deepEqual(printedDates("Version 1.2026.04.01; Ref 12026.04.01; 2026.04.015; Version 2026.04.01-beta; Sum 1,2026.04.01; Ref 2026/04/01-77"), []);
const page = (text: string) => [{ pageNumber: 1, text }] as unknown as Parameters<typeof printedDateKinds>[0];
// The end of a period written with "~" is its expiry, in English or Korean labels.
for (const [text, iso] of [["Period of insurance: 2026.04.01 ~ 2027.03.31", "2027-03-31"], ["Period: 2026년 5월 10일 ~ 2027년 5월 10일", "2027-05-10"], ["보험기간: 2026.04.01 ~ 2027.03.31", "2027-03-31"], ["Period of insurance: 01/04/2026 ~ 31/03/2027", "2027-03-31"]] as const)
  assert.ok(printedDateKinds(page(text), iso).includes("expiry"), text);
assert.ok(printedDateKinds(page("Contract date: 2019.11.15"), "2019-11-15").includes("start"));
for (const label of ["계약일", "契約日"]) assert.ok(printedDateKinds(page(label + ": 2019.11.15"), "2019-11-15").includes("start"), label);
assert.ok(printedDateKinds(page("보험기간: 2026.04.01"), "2026-04-01").includes("period"));
assert.ok(printedDateKinds(page("만기일: 2046.09.01"), "2046-09-01").includes("maturity"));
console.log("year-first-dates-test: pass");
