/**
 * A figure printed beside any ISO currency code, before or after it, is money the document prints: "CAD 42.15",
 * "42.15 CAD", "NZD 500,000", "CHF 1,200", "ZAR 3,500" (TE2 round 67 #1: a Canadian term plan's premium was never
 * confirmed, so Premiums said no premium was printed). Never a word that merely holds a code's letters, never a
 * percentage or a count. Made-up text only. Run: node --import tsx scripts/documents/iso-code-figure-test.ts
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("I1 a code before or after the figure confirms it", () => {
  for (const [text, value] of [
    ["Monthly premium: CAD 42.15.", 42.15], ["Face amount: CAD 500,000.", 500000], ["Monthly premium: 42.15 CAD", 42.15],
    ["Sum insured NZD 250,000", 250000], ["Annual premium CHF 1,200", 1200], ["Hospital cash ZAR 3,500 per claim", 3500],
    ["Premium: JPY 12,000 a month", 12000], ["Sum assured INR 1,000,000", 1000000], ["Premium ¥12,000", 12000], ["Cover ₹500,000", 500000],
  ] as const) assert.equal(moneyPrinted(text, value), true, text);
});
test("I2 never a percentage, a count, part of a longer figure, or letters inside a word", () => {
  for (const [text, value] of [
    ["Co-insurance CAD 20%", 20], ["Waiting period 30 days (CAD plan)", 30], ["Premium CAD 42.155", 42.15],
    ["Arcade 12", 12], ["Cadence 12 months", 12], ["Monthly premium: 42.15", 42.15],
    // Acronyms that share a code's letters, and a code elsewhere on the line, never vouch for a figure (Critic #1137).
    ["Coronary artery disease (CAD) requiring angioplasty: 10% of sum assured, up to 25,000", 25000],
    ["Insurer registered in Hong Kong SAR. Sum insured 500,000", 500000], ["Sum insured 500,000 (Hong Kong SAR)", 500000],
    ["Search and rescue (SAR) up to 50,000", 50000], ["CAD 2 vessels narrowed", 2], ["Hong Kong SAR 2023", 2023],
    ["Use of an AED 1 time", 1], ["INR 3.5 or above", 3.5], ["Cad 100", 100], ["Premium 42.15 cad", 42.15],
  ] as const) assert.equal(moneyPrinted(text, value), false, text);
});
test("I3 a figure with a multiplier word after it is never the amount on its own (Critic #1147)", () => {
  for (const [text, value] of [
    ["Sum assured S$1.5 million", 1.5], ["US$2 mn limit", 2], ["S$500k cover", 500], ["Cover ₹10 lakh", 10], ["Cover ₹10 thousand", 10],
    ["Sum insured INR 10 lakh", 10], ["Sum insured 2 lakh EUR 3", 2], ["Limit S$3 bn", 3], ["Limit 1.500 m EUR", 1.5], ["Limit 1.500 EUR m", 9],
    ["Cover CAD 2 million", 2], ["Cover S$5 K", 5], ["Cover S$10 crores", 10], ["Cover S$4 hundred", 4], ["Cover USD 2 mil", 2], ["Had RM2 juta", 2], ["Cover S$2 MILLION", 2],
  ] as const) assert.equal(moneyPrinted(text, value), false, text);
  // Words that only start with a multiplier's letters still confirm the figure.
  for (const [text, value] of [["Premium S$500 monthly", 500], ["Premium S$1,200 meets the minimum", 1200], ["Cover S$5,000 kept", 5000]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
});
test("I4 Thai baht: the word after or before the figure, as Thai policies print it (TE2 round 70 #1)", () => {
  for (const [text, value] of [["Sum insured: 1,000,000 Baht", 1000000], ["Annual premium 62,400.00 Baht", 62400], ["Premium: BAHT 45,600", 45600],
    ["Premium 18,500 baht per year", 18500], ["Age 65 Baht 10,000", 10000], ["100 Baht per visit", 100],
    // A count or a year after the code is not money: the code stays the earlier figure's (TE2 on #1154).
    ["Room and board: 4,000 Baht 30 days per year", 4000], ["ICU 8,000 Baht 15 days", 8000], ["Daily cash 1,000 Baht 365 days", 1000],
    ["Sum assured: 500,000 THB 1 life assured", 500000], ["Premium 62,400 THB 2569", 62400], ["Premium: 42.15 CAD 12 months", 42.15], ["Premium THB 45,600", 45600], ["Premium ฿45,600", 45600],
    ["Outpatient 500 Baht 30 days", 500], ["Visit 500 Baht 2569", 500],
    // A flattened two-column row: each money-shaped figure keeps its own code (TE2 on #1154).
    ["Benefit: 1,000.00 Baht 2,000.00 Baht", 1000], ["Sum 1,000,000 Baht 1,500 Baht OPD", 1000000]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
  for (const [text, value] of [["Sum insured: 1 million Baht", 1], ["Sum insured: 1,000,000 Bahts", 1000000], ["Bahtiar 500", 500],
    ["Premium 62,400.00 Baht", 6240], ["Room 12 (Baht plan)", 12], ["Sum insured: 2 lakh Baht", 2],
    // A code between two figures is the later one's: a plan number or age in a flattened row is never money (Critic #1154).
    ["Age 65 Baht 10,000", 65], ["Plan 2 THB 500,000", 2], ["Age 65 THB 10,000", 65], ["Plan 2 Baht 500,000", 2],
    // ...and so is a plain later figure: the earlier one must be money-shaped itself (Critic #1154).
    ["Age 65 Baht 500", 65], ["Age 65 Baht 10000", 65], ["Age 65 Baht 10 000", 65], ["Plan 3 Baht 1.5 million", 3]] as const)
    assert.equal(moneyPrinted(text, value), false, text);
});

test("I5 Japanese yen: the word or the 円 sign after the figure, as Japanese policies print it (TE2 round 74 #1)", () => {
  for (const [text, value] of [["Monthly premium: 3,280 yen", 3280], ["Monthly premium: 3,280 Yen", 3280], ["Monthly premium: 3280円", 3280],
    ["Annual premium: 64,200円", 64200], ["Death benefit: 5,000,000 YEN", 5000000], ["Premium: ¥9,850", 9850], ["Annual premium: JPY 64,200", 64200],
    ["Monthly premium: 3,280円/月", 3280], ["Premium 3,280 yen per month", 3280], ["保険料 3,280円", 3280], ["1,000 円", 1000]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
  for (const [text, value] of [["Death benefit: 500万円", 500], ["Sum assured: 1 million yen", 1], ["Yenisei Plan 500", 500],
    ["Monthly premium: 3,280 yen", 328], ["Room 12 (yen plan)", 12], ["Age 65 Yen 500", 65],
    // "Yen" is also a name and a street: never vouches before a capitalised word, a number or a hyphen (TE2 on #1172).
    ["12 Yen Street", 12], ["Lim Yen 1982", 1982], ["Room 3 Yen Ward", 3], ["2 Yen Chi Wong", 2], ["5 yen-denominated", 5], ["Yen 3,280", 3280]] as const)
    assert.equal(moneyPrinted(text, value), false, text);
});

test("I6 Korean won: the 원 sign after the figure, as Korean policies print it (TE2 round 75 #2)", () => {
  for (const [text, value] of [["Monthly premium: 38,500원", 38500], ["월 보험료: 52,300원", 52300], ["Annual premium: 845,000 원", 845000],
    ["Monthly premium: ₩126,000", 126000], ["Annual premium: KRW 845,000", 845000]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
  // A count of 만 (ten thousand) or 억 (hundred million) before 원 never vouches for the bare figure.
  for (const [text, value] of [["Death benefit: 1억원", 1], ["Sum assured: 5천만원", 5], ["Sum assured: 3,000만원", 3000], ["Monthly premium: 38,500원", 3850]] as const)
    assert.equal(moneyPrinted(text, value), false, text);
});

test("I7 Korean won: 원 vouches only after the figure, never as the end of a word before one (TE2 on #1173)", () => {
  for (const [text, value] of [["보험료는 52,300원입니다", 52300], ["매월 10,000원씩 납입", 10000], ["30,000원 이상", 30000]] as const)
    assert.equal(moneyPrinted(text, value), true, text);
  for (const [text, value] of [["입원 3일 이상", 3], ["병원 2곳", 2], ["입원 3", 3], ["원 3,000", 3000], ["제1원칙", 1], ["1원인", 1]] as const)
    assert.equal(moneyPrinted(text, value), false, text);
});

for (const f of failures) console.error("FAIL", f);
console.log(`iso code figure: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
