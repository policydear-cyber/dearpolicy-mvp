/** A currency with no minor unit never shows cents (TE2 round 75 #4: a monthly share of a yearly won premium showed
 * "₩70,416.67"). Currencies with cents keep them exactly as before. Pure; no database or model.
 *   npm run -s format:minor-unit-test */
import assert from "node:assert/strict";
import { formatMoney } from "../../lib/format/currency";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("MU1 won, yen and dong show whole units", () => {
  assert.equal(formatMoney(70416.67, "KRW"), "₩70,417");
  assert.equal(formatMoney(500, "KRW"), "₩500");
  assert.equal(formatMoney(273.33, "JPY"), "JP¥273");
  assert.equal(formatMoney(3280, "JPY"), "JP¥3,280");
  assert.equal(formatMoney(12000.4, "VND"), "₫12,000");
});
test("MU2 currencies with cents are unchanged", () => {
  assert.equal(formatMoney(70416.67, "SGD"), "S$70,416.67");
  assert.equal(formatMoney(1936.5, "SGD"), "S$1,936.50");
  assert.equal(formatMoney(41.1, "USD"), "US$41.10");
  assert.equal(formatMoney(2000, "SGD"), "S$2,000");
  assert.equal(formatMoney(12.5, "EUR"), "€12.50");
  // Rupiah keeps printed cents and drops ",00" as before (Critic on #1174).
  assert.equal(formatMoney(125437.5, "IDR"), "IDR 125,437.50");
  assert.equal(formatMoney(1250000, "IDR"), "IDR 1,250,000");
});

for (const f of failures) console.error("FAIL", f);
console.log(`minor unit: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
