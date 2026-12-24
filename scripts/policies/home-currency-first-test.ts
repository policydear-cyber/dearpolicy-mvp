/** Premiums lists the household's currency first in a person's totals (lib/policies/home-currency-first.ts; TE2 round 142 #2).
 * Made-up figures. Run: node --import tsx scripts/policies/home-currency-first-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homeCurrencyFirst } from "@/lib/policies/home-currency-first";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const usd = { currency: "USD", monthly: 540, annual: 6480 }, sgd = { currency: "SGD", monthly: 38.4, annual: 460.8 }, hkd = { currency: "HKD", monthly: 104.17, annual: 1250 };

test("H1 the household's currency leads, the rest keep their order", () => {
  assert.deepEqual(homeCurrencyFirst([usd, hkd, sgd], "SGD"), [sgd, usd, hkd]);
});
test("H2 no household currency, one total, or none in its currency: unchanged", () => {
  assert.deepEqual(homeCurrencyFirst([usd, sgd], null), [usd, sgd]);
  assert.deepEqual(homeCurrencyFirst([usd, sgd], undefined), [usd, sgd]);
  assert.deepEqual(homeCurrencyFirst([usd], "SGD"), [usd]);
  assert.deepEqual(homeCurrencyFirst([usd, hkd], "SGD"), [usd, hkd]);
});
test("H3 figures are never changed", () => {
  const out = homeCurrencyFirst([usd, sgd], "SGD");
  assert.equal(out.length, 2); assert.equal(out[0], sgd); assert.equal(out[1], usd);
});
test("H4 the Premiums summary orders each person's totals by the household's currency", () => {
  const route = readFileSync("app/api/premiums/summary/route.ts", "utf8");
  assert.match(route, /const home = people\.some\(\(x\) => x\.premiums\.totals\.length > 1\) \? await householdCurrencyOf\(accountId\) : null;/);
  assert.match(route, /totals: homeCurrencyFirst\(x\.premiums\.totals, home\)/);
});

console.log(`home currency first: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(f); process.exit(1); }
