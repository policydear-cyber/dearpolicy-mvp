/** TE2 round 69 #1/#2: rupee figures, grouped in lakhs and crores or the international way, with "Rs.", "Rs", "INR" or ₹
 * right before them, "/-" after, or in words ("₹10 lakh"). Never a bare Indian-grouped figure, another value's digits, or a
 * mark inside a word. Pure; no I/O. */
import assert from "node:assert/strict";
import { moneyPrinted } from "../../lib/documents/fact-check";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const yes: [string, number][] = [["Sum insured ₹10,00,000", 1000000], ["Premium ₹6,40,000", 640000], ["INR 10,00,000", 1000000], ["Rs. 1,00,00,000", 10000000],
  ["₹1,18,250", 118250], ["Rs. 18,250", 18250], ["Rs 24,500", 24500], ["Rs. 18,250/-", 18250], ["Annual premium Rs.18,250.50", 18250.5],
  ["₹10 lakh", 1000000], ["Rs 1 crore", 10000000], ["Rs 1.5 crore", 15000000], ["Sum Insured: ₹ 5 Lakhs", 500000], ["INR 10 lakh", 1000000], ["INR 24,500", 24500], ["Sum assured: ₹2 Cr", 20000000], ["Sum assured: Rs 1.5 Cr.", 15000000], ["₹2 Lacs", 200000], ["Rs 3 Lac", 300000]];
const no: [string, number][] = [["10,00,000", 1000000], ["₹10,00,000", 100000], ["hrs 24,500", 24500], ["Rs. 18,250", 1825], ["₹1,18,250", 11825],
  ["10 lakh", 1000000], ["₹10 lakh", 100000], ["Rs. 18,250.50", 18250], ["Members 24,500", 24500], ["RS 24,500", 24500],
  // A multiplier word, or another amount, after the figure: the figure alone is never the amount (Critic #1147).
  ["₹10 lakh", 10], ["INR 10 lakh", 10], ["INR 5 lakhs", 5], ["Rs 1.5 crore", 1.5], ["Rs 2 crores", 2], ["Rs 2 lakh 50 thousand", 200000],
  ["₹10 thousand", 10], ["Rs 5 k", 5], ["INR 3.5", 3.5], ["INR24500", 24500], ["INR 10 lakh 25,000", 1000000], ["inr 10 lakh", 1000000],
  ["Sum assured: ₹2 Cr", 2], ["₹2 Lacs", 2], ["₹2 LAKHS", 2], ["Rs 2 Cr.", 2], ["₹2 Cr 50 Lakh", 20000000], ["₹2 Crane", 20000000]];
check("R1 rupee figures are printed money", () => { for (const [t, v] of yes) assert.equal(moneyPrinted(t, v), true, `${t} = ${v}`); });
check("R2 never another figure or a bare one", () => { for (const [t, v] of no) assert.equal(moneyPrinted(t, v), false, `${t} != ${v}`); });
console.log(`rupee figure: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
