/**
 * A cover amount printed in an inflation-linked unit (UDIs, UF, UVR, UVA) is told as that, with no "Read again" errand
 * (new-household score r77 #4). Run:
 *   npm run documents:index-unit-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { indexUnitOf, indexUnitSentence } from "@/lib/documents/index-unit";
import { readInPartAdvice } from "@/lib/documents/failure-advice";
import { asksReread } from "@/lib/documents/asks-reread";

test("the unit a line prints its own amount in", () => {
  assert.equal(indexUnitOf({ amount: 1500000, evidenceText: "Suma asegurada: 1,500,000 UDIS" }), "UDIs");
  assert.equal(indexUnitOf({ amount: "1500000", evidence_text: "Suma asegurada\t1.500.000 UDIs" }), "UDIs");
  assert.equal(indexUnitOf({ amount: 3000, evidenceText: "Capital asegurado UF 3.000" }), "UF");
  assert.equal(indexUnitOf({ amount: 3000, evidenceText: "Capital asegurado U.F. 3.000" }), "UF");
  assert.equal(indexUnitOf({ amount: 2500.5, evidenceText: "Indemnización 2.500,5 UVR" }), "UVR");
  assert.equal(indexUnitOf({ amount: 80000, evidenceText: "Suma asegurada 80.000 UVA" }), "UVA");
});
test("a money figure, another figure, or a word that only looks like a unit stays as before", () => {
  assert.equal(indexUnitOf({ amount: 385000, evidenceText: "Suma asegurada: $385,000.00 M.N." }), null);
  assert.equal(indexUnitOf({ amount: 1500000, evidenceText: "Suma asegurada: 1,200,000 UDIS" }), null, "the unit is beside another figure");
  assert.equal(indexUnitOf({ amount: 1500000, evidenceText: "Suma asegurada 1,500,000 MXN (valor UDI 8.1)" }), null, "the unit names a rate, not this figure");
  assert.equal(indexUnitOf({ amount: 3000, evidenceText: "3,000 uf" }), null, "lower case is not the unit");
  assert.equal(indexUnitOf({ amount: 3000, evidenceText: "Benefit 3,000 UFO" }), null);
  assert.equal(indexUnitOf({ amount: 3000, evidenceText: "SUF 3,000" }), null);
  assert.equal(indexUnitOf({ amount: 13000, evidenceText: "Capital 13,000 UF" }), "UF");
  assert.equal(indexUnitOf({ amount: 3000, evidenceText: "Capital 13,000 UF" }), null, "part of a longer figure");
  assert.equal(indexUnitOf({ amount: null, evidenceText: "1,500,000 UDIS" }), null);
});
test("the Documents card says what the unit is and offers no next step", () => {
  const one = "Read in part. " + indexUnitSentence(1, ["UDIs"]);
  assert.equal(one, "Read in part. 1 cover amount is printed in UDIs, an inflation-linked unit rather than a currency, so it is not shown as an amount.");
  const advice = readInPartAdvice(one);
  assert.ok(advice);
  assert.equal(advice.what, "1 cover amount is printed in UDIs, an inflation-linked unit rather than a currency, so it is not shown as an amount.");
  assert.equal(advice.next, "");
  assert.doesNotMatch(JSON.stringify(advice), /Read again|original PDF|upload/i);
  assert.equal(asksReread({ processing_status: "ready", processing_message: one, processing_error: null } as Parameters<typeof asksReread>[0]), false);
  const two = "Read in part. " + indexUnitSentence(2, ["UF", "UF"]);
  assert.equal(readInPartAdvice(two)?.what, "2 cover amounts are printed in UF, an inflation-linked unit rather than a currency, so they are not shown as amounts.");
});
test("with an amount that really could not be checked as well, the usual next step stays", () => {
  const both = "Read in part. 1 cover amount could not be checked word for word against the document's pages, so it is not shown as confirmed. " + indexUnitSentence(1, ["UDIs"]);
  const advice = readInPartAdvice(both);
  assert.ok(advice);
  assert.match(advice.what, /needs a check against the policy pages.*printed in UDIs/);
  assert.match(advice.next, /Read again/);
  assert.equal(asksReread({ processing_status: "ready", processing_message: both, processing_error: null } as Parameters<typeof asksReread>[0]), true);
});
test("the reading writes the unit sentence only for those lines, and the card hides an empty next step", () => {
  const reader = readFileSync("lib/rag/ingest.ts", "utf8"), page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(reader, /const indexUnits = extraction\.insuredPeople\.flatMap\(\(p\) => p\.coverages\)\.filter\(\(c\) => !c\.evidenceVerified\)\.map\(\(c\) => indexUnitOf\(c\)\)/);
  assert.match(reader, /indexUnits\.length \? indexUnitSentence\(indexUnits\.length, indexUnits\) : null/);
  assert.match(page, /\{part\.next && <details className="warning-next"/);
  assert.match(page, /readInPartAdvice\(p\.processing_message\)\?\.next\)\?\.id/);
});
