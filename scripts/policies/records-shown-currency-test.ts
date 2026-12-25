// TE2 #966: a payment record shows the currency the premiums above resolved for it, never "(currency unknown)" beside
// the same premium counted above; and the settings currency is said on the premium's own row, not under "Not counted".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/records/page.tsx", "utf8");
const summary = readFileSync("lib/policies/premium-summary.ts", "utf8");

test("payment records take the resolved currency of the same record", () => {
  assert.match(page, /const shownCurrency = new Map<string, string>\(\(people \?\? \[\]\)\.flatMap\(\(person\) => \[\.\.\.person\.premiums\.items, \.\.\.person\.premiums\.oneOff\]\.filter\(\(i\) => i\.currencyStated !== false\)/);
  assert.match(page, /recordAmountsShown\(\(records \?\? \[\]\)\.map\(\(r\) => \(\{ id: r\.id, amount: r\.amount, currency: shownCurrency\.get\(r\.id\) \?\? r\.currency \}\)\), \(people \?\? \[\]\)\.map\(\(person\) => person\.premiums\)\)/);
  assert.match(page, /<strong>\{recordAmounts\.get\(r\.id\)\}<\/strong>/);
  // TE2 on PR 1300: a record left out of the total (paid up) keeps the currency the summary resolved for it.
  assert.match(page, /Object\.entries\(person\.premiums\.recordCurrencies \?\? \{\}\)\) if \(!shownCurrency\.has\(id\)\) shownCurrency\.set\(id, c\)/);
});

test("the settings currency goes on the row's own detail, never into the left-out note", () => {
  assert.match(summary, /row\.detail = HOUSEHOLD_CURRENCY_NOTE/);
  assert.doesNotMatch(summary, /currency from your account settings, as/);
});
