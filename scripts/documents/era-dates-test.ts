/** A date printed in a named era is read as its common-era date (TE2 round 74: "Maturity date: 1 May Reiwa 15" was never
 * read, so Home said "End date not printed" and the maturity was hidden). Japan's Reiwa (1 = 2019), Heisei (1 = 1989) and
 * Showa (1 = 1926), and the Republic of China's Minguo year (1 = 1912), in Latin or Chinese characters; never shown as an
 * era year. Made-up text only. */
import assert from "node:assert/strict";
import { parsePrintedDate, printedDates } from "@/lib/documents/evidence";
import { printedDateKinds } from "@/lib/documents/fact-check";

const cases: [string, string][] = [
  ["Maturity date: 1 May Reiwa 15", "2033-05-01"],
  ["Contract date: May 1, Reiwa 3", "2021-05-01"],
  ["Start: 1 April Reiwa gannen", "2019-04-01"],
  ["満期日：令和15年5月1日", "2033-05-01"],
  ["契約日 令和元年5月1日", "2019-05-01"],
  ["Issued 30 April Heisei 31", "2019-04-30"],
  ["平成31年4月30日", "2019-04-30"],
  ["Date of birth: 7 January Showa 64", "1989-01-07"],
  ["生日 民國112年5月1日", "2023-05-01"],
  ["Effective ROC 112/05/01", "2023-05-01"],
];
for (const [text, iso] of cases) assert.deepEqual(printedDates(text), [iso], text);
// Not a date: a month that does not exist, an era year out of range, or a plain word.
for (const text of ["31 February Reiwa 5", "Reiwa 15 units", "令和15年13月1日", "1 May Reiwa 999"]) assert.deepEqual(printedDates(text), [], text);
// The old forms stand.
assert.deepEqual(printedDates("1 May 2033 and 31/03/2570 and 2027-01-02"), ["2033-05-01", "2027-03-31", "2027-01-02"]);
assert.equal(parsePrintedDate("1 May Reiwa 15"), "2033-05-01");
// Its role is read from its label, as for any date (TE2 probe te2-r74-reiwa.ts).
const page = (text: string) => [{ pageNumber: 1, text }] as unknown as Parameters<typeof printedDateKinds>[0];
assert.ok(printedDateKinds(page("Contract date: 1 May 2021\nMaturity date: 1 May Reiwa 15"), "2033-05-01").includes("maturity"));
assert.ok(printedDateKinds(page("契約日：令和3年5月1日\n満期日：令和15年5月1日\nContract date: 1 May Reiwa 3"), "2021-05-01").length > 0);
// A year past its era's end is a misprint, never a date (Critic on #1170): Heisei ended in its 31st year, Showa in its 64th.
assert.equal(parsePrintedDate("平成31年4月30日"), "2019-04-30");
assert.equal(parsePrintedDate("昭和64年1月7日"), "1989-01-07");
assert.equal(parsePrintedDate("1 May Heisei 40"), null);
assert.equal(parsePrintedDate("昭和70年1月1日"), null);
// A reference shaped like an ROC date that runs on ("ROC 112/05/01-778", a policy number) is not a date (TE2 on #1170).
assert.deepEqual(printedDates("Policy number: ROC 112/05/01-778"), []);
assert.deepEqual(printedDates("Issued ROC 112/05/01."), ["2023-05-01"]);
console.log("era-dates-test: pass");
