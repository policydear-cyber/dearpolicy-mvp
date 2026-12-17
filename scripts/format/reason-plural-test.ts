/** The reading-failure reason said once after several documents' names reads as plural (TE2 round 52 #5).
 *   node --import tsx scripts/format/reason-plural-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reasonForMany } from "../../lib/format/reason-plural";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("every stored reason reads for several documents", () => {
  assert.equal(reasonForMany("Reading this document took too long and was stopped."), "Reading these documents took too long and was stopped.");
  assert.equal(reasonForMany("The reading service was unavailable when DearPolicy tried to read this document."), "The reading service was unavailable when DearPolicy tried to read these documents.");
  assert.equal(reasonForMany("DearPolicy could not make sense of what was read from this document."), "DearPolicy could not make sense of what was read from these documents.");
  assert.equal(reasonForMany("This document has no readable pages stored. Use Read again on the Documents page."), "These documents have no readable pages stored. Use Read again on the Documents page.");
  assert.equal(reasonForMany("DearPolicy could not finish reading this document."), "DearPolicy could not finish reading these documents.");
});
test("every reason in READ_FAILURE_REASON is covered: none still says 'this document' after the change", () => {
  const src = readFileSync("lib/policies/read-failures.ts", "utf8");
  const reasons = [...src.slice(src.indexOf("READ_FAILURE_REASON"), src.indexOf("};", src.indexOf("READ_FAILURE_REASON"))).matchAll(/:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(reasons.length >= 5, String(reasons.length));
  for (const r of reasons) assert.doesNotMatch(reasonForMany(r), /\bthis document\b|\bThis document\b/, r);
});
test("the banner uses it only for the reason said once after several names", () => {
  const src = readFileSync("components/reading-status.tsx", "utf8");
  assert.ok(src.includes("const one = shared ? reasonOf(stuck[0]) : null;"));
  assert.ok(src.includes("const reason = one ? reasonForMany(one) : null,"));
  assert.ok(src.includes("{!shared && reasonOf(d) ? <span>{reasonOf(d)}</span> : null}"), "a reason under one name stays singular");
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`reason plural: ${passed} passed`);
