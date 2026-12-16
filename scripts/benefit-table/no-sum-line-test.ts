/**
 * Coverage: a card with no sum insured does not say "Sum insured not printed" directly above rows that print what the cover
 * pays (TE2 round 36, item 4: "Sum insured not printed" over "Hospital and Surgical Benefit: Up to S$150,000"). A sum not
 * checked against its page, a waiver rider, and a cover whose rows print no amount keep their line. Pure.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { noSumLine } from "@/lib/benefit-table/headline";

const printed = (amount: number, unit: "lump_sum" | "up_to" | "per_day" | "per_period" = "up_to") => ({ figure: { kind: "printed" as const, amount, currency: "SGD", unit } });
const none = (why = "paid as charged, no limit printed on this row") => ({ figure: { kind: "none" as const, why } });
const cover = (name: string, excerpt = "Hospital and Surgical Benefit") => ({ cover: name, source: { excerpt } });

test("rows that print what the cover pays: no 'Sum insured not printed' line", () => {
  assert.equal(noSumLine(cover("Hospital and Surgical"), [printed(150000), none()]), null);
  assert.equal(noSumLine(cover("Co-pay Rider"), [printed(3000)]), null, "a rider's cap");
  assert.equal(noSumLine(cover("Group Hospital and Surgical"), [printed(500, "per_day")]), null);
  assert.equal(noSumLine(cover("Hospital plan"), [{ figure: { kind: "worked_out" as const, amount: 900, currency: "SGD", how: "3 x 300" } }]), null);
});

test("anything else keeps its line", () => {
  assert.equal(noSumLine(cover("Hospital plan"), [none(), none("printed as not covered")]), "Sum insured not printed", "rows print no amount");
  assert.equal(noSumLine(cover("Hospital plan"), []), "Sum insured not printed", "no rows yet");
  assert.equal(noSumLine(cover("Savings plan"), [{ figure: { kind: "value" as const, amount: 12000, currency: "SGD", asOf: null } }]), "Sum insured not printed", "a policy value is not what a cover pays");
  assert.equal(noSumLine(cover("Rider", "Rider [amount not checked]"), [printed(3000)]), "Sum insured not checked against the page");
  assert.equal(noSumLine(cover("Payor Premium Waiver Rider"), [printed(3000)]), "Waives premiums: no sum of its own");
});

test("the card uses noSumLine for its figure and shows a printed sum as before", () => {
  const page = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.ok(page.includes("{cover.sumInsured!=null?<b>{money(cover.sumInsured,cover.currency)}</b>:noSumLine(cover,rows)?<b>{noSumLine(cover,rows)}</b>:null}"));
  // The rows it looks at are the card's benefit rows (premium rows left out), declared before the header.
  assert.ok(page.indexOf("const rows=allRows.filter(r=>!isPremiumRow(r));") < page.indexOf("noSumLine(cover,rows)"));
});
