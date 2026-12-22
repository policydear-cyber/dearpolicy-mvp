/** A cover's end date printed after the age it runs to ("Cover ends at age 65 (14 June 2052)", "Benefit payable to age 65
 * on 14 June 2052") is an end date the fact check keeps (TE2 round 64 #3: income protection lost its end date, and Home
 * said none was printed). A birth or age line, a bare "age 65" with no "at/to" before it, and the age premiums are paid to
 * stay another kind of date. Made-up documents; no database, network or model.
 *   npm run -s documents:end-at-age-test */
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateFitsRole, labelledDate, printedDateKinds } from "@/lib/documents/fact-check";

const pages = (text: string) => [{ pageNumber: 1, text }];
const END = "2052-06-14";

test("an end date printed after the age the cover runs to is an end date", () => {
  for (const text of [
    "Start date: 1 October 2023. Cover ends at age 65 (14 June 2052).",
    "Cover ends at age 65 on 14 June 2052",
    "Expiry: at age 70, 14 June 2052",
    "Cover expires at the age of 65 years (14 June 2052)",
  ]) {
    assert.ok(dateFitsRole(pages(text), END, "end"), text);
    assert.equal(labelledDate(pages(text), "end"), END, text);
  }
  assert.deepEqual(printedDateKinds(pages("Benefit payable to age 65 (14 June 2052)"), END), ["end"]);
  assert.ok(dateFitsRole(pages("Benefit payable to age 65 (14 June 2052)"), END, "end"));
  assert.deepEqual(printedDateKinds(pages("Cover runs until age 65 (14 June 2052)"), END), ["end"]);
});

test("a start date on the same line stays the start", () => {
  const p = pages("Start date: 1 October 2023. Cover ends at age 65 (14 June 2052).");
  assert.equal(labelledDate(p, "start"), "2023-10-01");
  assert.ok(!dateFitsRole(p, END, "start"));
});

test("birth and age lines, and the age premiums are paid to, are not the cover's end", () => {
  assert.deepEqual(printedDateKinds(pages("Date of birth: 14 June 1987 (age 39)"), "1987-06-14"), ["other"]);
  assert.deepEqual(printedDateKinds(pages("Life assured age 65 on 14 June 2052"), END), ["other"]);
  assert.deepEqual(printedDateKinds(pages("Premiums payable to age 65 (14 June 2052)"), END), ["other"]);
  assert.equal(labelledDate(pages("Premiums payable to age 65 (14 June 2052)"), "end"), null);
  assert.deepEqual(printedDateKinds(pages("Contribution term: to age 65 (14 June 2052)"), END), ["other"]);
  assert.deepEqual(printedDateKinds(pages("Pay term: until age 65 (14 June 2052)"), END), ["other"]);
});
