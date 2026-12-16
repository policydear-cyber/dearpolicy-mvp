import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { riderNamesNumber } from "@/lib/benefit-table/rider-number";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("a rider printed 'of policy no. X' names its number once (TE2 round 36 #7)", () => {
  assert.equal(riderNamesNumber("policy no. CRL-77120", "CRL-77120"), true);
  assert.equal(riderNamesNumber("Coral Life Plan (Policy CRL 77120)", "CRL-77120"), true);
  assert.equal(riderNamesNumber("Coral Life Plan", "CRL-77120"), false);
  assert.equal(riderNamesNumber("policy no. CRL-771201", "CRL-77120"), false);
  assert.equal(riderNamesNumber("policy no. 9CRL-77120", "CRL-77120"), false);
  assert.equal(riderNamesNumber("plan 12", "12"), false);
  assert.equal(riderNamesNumber("policy no. CRL-77120-01", "CRL-77120"), false);
  assert.equal(riderNamesNumber("policy no. CRL-77120 dated 1 May 2026", "CRL-77120"), true);
  assert.equal(riderNamesNumber(null, "CRL-77120"), false);
  assert.equal(riderNamesNumber("policy no. CRL-77120", null), false);
});

test("Coverage's cover line drops 'policy X' only when the rider words print it", () => {
  const page = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(page, /c\.policyNumber&&!riderNamesNumber\(c\.riderOf,c\.policyNumber\)\?`policy \$\{c\.policyNumber\}`:null/);
});

console.log(`benefit-table rider number: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
