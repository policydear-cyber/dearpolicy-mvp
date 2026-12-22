/** TE2 round 71 #1: South African rand figures, a capital "R" right before them, grouped by spaces or commas or with two
 * decimals by a point or a comma. Never an ungrouped figure (a bare "R" is also a label), a figure inside a longer one,
 * another value's digits, a lower-case "r" or an "R" inside a word or a code. Pure; no I/O. */
import assert from "node:assert/strict";
import { moneyPrinted } from "../../lib/documents/fact-check";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const yes: [string, number][] = [["Monthly premium: R 412.50", 412.5], ["Premium R412.50", 412.5], ["Contribution R1 245,80 per month", 1245.8],
  ["Sum assured R2 500 000", 2500000], ["Cover: R30 000", 30000], ["Excess R 12,500", 12500], ["Premium R4 380,00", 4380], ["Premium R4\u00a0380", 4380],
  ["Funeral cover R30 000.", 30000], ["(R2 500 000)", 2500000], ["R 1,250,000.00", 1250000], ["R1,234.50", 1234.5], ["R1 234-00", 1234]];
const no: [string, number][] = [["Cover R30000", 30000], ["Room R 12", 12], ["Plan R1 limit", 1], ["Visit R500", 500], ["Contribution R1 245,80", 1245],
  ["Contribution R1 245,80", 124580], ["R2D2 1,000", 1000], ["r 412.50", 412.5], ["PR 412.50", 412.5],
  ["R2 million", 2], ["R2 500 000", 2500], ["R30 000", 300], ["Plan R 3 500 000", 3500], ["R 1,250,000.00", 1250],
  // Two columns, or any other character, where the decimal point should be (Critic #1157).
  ["R1,234 50", 1234.5], ["R1,234x50", 1234.5],
  // A dash as the cents mark: only "-00" closes a whole figure (Critic #1157).
  ["R1,234-50", 1234], ["R1 234-50", 1234]];
check("RZ1 rand figures are printed money", () => { for (const [t, v] of yes) assert.equal(moneyPrinted(t, v), true, `${t} = ${v}`); });
check("RZ2 never a bare, partial or other figure", () => { for (const [t, v] of no) assert.equal(moneyPrinted(t, v), false, `${t} != ${v}`); });
console.log(`rand figure: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
