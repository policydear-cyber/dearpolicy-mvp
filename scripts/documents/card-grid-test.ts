/** Benefits printed as cards side by side, or as a list in two columns: each name keeps its own amount. A table under plan,
 * person or period headings is never taken for cards. Made-up pages; pure, no database or model.
 * npm run -s documents:card-grid-test */
import assert from "node:assert/strict";
import { benefitRowsFromText, renderPageLayout, type TextItem } from "@/lib/documents/layout";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message.split("\n").slice(0, 14).join(" ")); } };
const wide = (t: string) => t.length * 5.5;
/** Lines as [y, [x, text], ...]; `middle` sets each text around its x. */
const page = (lines: [number, ...[number, string][]][], middle = false) => {
  const items: TextItem[] = [{ text: "Schedule of cover for the policy printed below, please read it with your booklet", x: 40, y: 780, w: 440 }];
  for (const [y, ...cells] of lines) for (const [x, text] of cells) items.push({ text, x: middle ? x - wide(text) / 2 : x, y, w: wide(text) });
  return renderPageLayout(items, 612).text.split("\n").slice(1).join("\n");
};
const A = 40, B = 220, C = 400;
const pairs = (text: string) => benefitRowsFromText(text).map((r) => `${r.label}=${r.value}`);

T("G1 names over amounts, three to a row", () => {
  const got = page([[700, [A, "Accidental death"], [B, "Hospital cash"], [C, "Medical expenses"]], [684, [A, "S$100,000"], [B, "S$150 per day"], [C, "S$5,000"]], [650, [A, "Lost baggage"], [B, "Travel delay"]], [634, [A, "S$1,200"], [B, "S$400"]]]);
  assert.equal(got, "Accidental death\tS$100,000\nHospital cash\tS$150 per day\nMedical expenses\tS$5,000\nLost baggage\tS$1,200\nTravel delay\tS$400");
  assert.equal(pairs(got).length, 5);
});
T("G2 a name of two lines never takes its neighbour's amount", () => {
  assert.equal(page([[700, [A, "Accidental death and"], [B, "Hospital cash"]], [684, [A, "permanent disablement"], [B, "S$150 per day"]], [668, [A, "S$100,000"]], [630, [A, "Medical evacuation"], [B, "Dental"]], [614, [A, "and repatriation"], [B, "RM800"]], [598, [A, "RM500,000"]]]),
    "Accidental death and permanent disablement\tS$100,000\nHospital cash\tS$150 per day\nMedical evacuation and repatriation\tRM500,000\nDental\tRM800");
});
T("G3 amounts over names", () => {
  assert.equal(page([[700, [A, "US$100,000"], [B, "US$150"]], [684, [A, "Accidental death"], [B, "Hospital cash"]], [650, [A, "US$1,200"], [B, "US$400"]], [634, [A, "Lost baggage"], [B, "Travel delay"]]]),
    "Accidental death\tUS$100,000\nHospital cash\tUS$150\nLost baggage\tUS$1,200\nTravel delay\tUS$400");
});
T("G4 words set in the middle of each card", () => {
  assert.equal(page([[700, [110, "Accidental death"], [300, "Hospital cash"], [490, "Dental"]], [684, [110, "€100,000"], [300, "€150"], [490, "€90"]], [650, [110, "Lost baggage"], [300, "Travel delay"], [490, "Optical"]], [634, [110, "€1,200"], [300, "€400"], [490, "Not covered"]]], true),
    "Accidental death\t€100,000\nHospital cash\t€150\nDental\t€90\nLost baggage\t€1,200\nTravel delay\t€400\nOptical\tNot covered");
});
T("G5 a unit under the amount stays with it, and the words after the cards are lines of their own", () => {
  assert.equal(page([[700, [A, "Hospital cash"], [B, "Intensive care"]], [684, [A, "S$150"], [B, "S$300"]], [668, [A, "per day"], [B, "per day"]], [610, [A, "Limits apply for each policy year."]]]),
    "Hospital cash\tS$150 per day\nIntensive care\tS$300 per day\nLimits apply for each policy year.");
});
T("G6 a list set in two columns keeps both", () => {
  const got = page([[700, [A, "Dental"], [150, "S$500"], [300, "Optical"], [430, "S$200"]], [684, [A, "Physiotherapy"], [150, "S$90"], [300, "Vaccination"], [430, "S$60"]], [668, [A, "Health screening"], [150, "S$250"]]]);
  assert.equal(got, "Dental\tS$500\nPhysiotherapy\tS$90\nHealth screening\tS$250\nOptical\tS$200\nVaccination\tS$60");
});
const same = (name: string, lines: [number, ...[number, string][]][], want: string) => T(name, () => assert.equal(page(lines), want));
same("G7 plans over their amounts are a table's columns", [[700, [A, "Plan A"], [B, "Plan B"]], [684, [A, "S$100"], [B, "S$200"]]], "Plan A\tPlan B\nS$100\tS$200");
same("G8 so are named plans, classes of person and periods", [[700, [A, "Silver"], [B, "Gold"], [C, "Platinum"]], [684, [A, "S$100"], [B, "S$200"], [C, "S$300"]], [640, [A, "Adult"], [B, "Child"], [C, "Family"]], [624, [A, "S$10"], [B, "S$20"], [C, "S$30"]]], "Silver\tGold\tPlatinum\nS$100\tS$200\tS$300\nAdult\tChild\tFamily\nS$10\tS$20\tS$30");
T("G9 a benefit table with its headings reads as before", () => {
  const got = page([[700, [A, "Benefit"], [B, "Plan A"], [C, "Plan B"]], [680, [A, "Death"], [B, "S$100"], [C, "S$200"]], [660, [A, "Burns"], [B, "S$10"], [C, "S$20"]]]);
  assert.equal(got, "Benefit\tPlan A\tPlan B\nDeath\tS$100\tS$200\nBurns\tS$10\tS$20");
});
same("G10 two rows of figures under the names are a table", [[700, [A, "Hospital cash"], [B, "Surgery"]], [684, [A, "S$150"], [B, "S$9,000"]], [668, [A, "S$300"], [B, "S$18,000"]]], "Hospital cash\tSurgery\nS$150\tS$9,000\nS$300\tS$18,000");
same("G11 what an amount is, over one row of amounts, is a small table", [[700, [A, "Sum insured"], [B, "Annual premium"], [C, "Excess"]], [684, [A, "S$100,000"], [B, "S$420.50"], [C, "S$500"]]], "Sum insured\tAnnual premium\tExcess\nS$100,000\tS$420.50\tS$500");
same("G12 a name without an amount pairs nothing", [[700, [A, "Accidental death"], [B, "Hospital cash"], [C, "Dental"]], [684, [A, "S$100,000"], [C, "S$90"]]], "Accidental death\tHospital cash\tDental\nS$100,000\t\tS$90");
same("G13 the same names on both sides are two people's lists", [[700, [A, "Death"], [150, "S$500"], [300, "Death"], [430, "S$200"]], [684, [A, "Burns"], [150, "S$90"], [300, "Burns"], [430, "S$60"]]], "Death\tS$500\tDeath\tS$200\nBurns\tS$90\tBurns\tS$60");
same("G14 names no nearer to the amounts under them than to the ones above pair nothing", [[700, [A, "Hospital cash"], [B, "Surgery"]], [680, [A, "S$150"], [B, "S$9,000"]], [668, [A, "Dental"], [B, "Optical"]], [648, [A, "S$90"], [B, "S$70"]]], "Hospital cash\tSurgery\nS$150\tS$9,000\nDental\tOptical\nS$90\tS$70");

T("G17 an excess, a share or a limit beside a benefit stays on that benefit's line (Test engineer)", () => {
  for (const [a, b] of [["Deductible", "Co-payment"], ["Excess", "You pay"], ["Limit each year", "Limit each trip"], ["Maximum payout", "Waiting period cash"], ["Annual premium", "Monthly premium"]])
    assert.equal(page([[700, [A, "Hospital bills"], [150, "S$90,000"], [300, a], [430, "S$1,500"]], [684, [A, "Dental"], [150, "S$500"], [300, b], [430, "S$20"]]]), `Hospital bills\tS$90,000\t${a}\tS$1,500\nDental\tS$500\t${b}\tS$20`);
});
T("G15 amounts that are not known to be a name's are never moved to it", () => {
  // Two rows of figures, then cards: the second row is not the cards'.
  assert.equal(page([[700, [A, "Hospital cash"], [B, "Surgery"]], [684, [A, "S$150"], [B, "S$9,000"]], [668, [A, "S$300"], [B, "S$18,000"]], [640, [A, "Dental"], [B, "Optical"]], [624, [A, "S$90"], [B, "S$70"]]]), "Hospital cash\tSurgery\nS$150\tS$9,000\nS$300\tS$18,000\nDental\tS$90\nOptical\tS$70");
  // Amounts over names, where the first row isn't all amounts, or is short: the next row's amounts are not theirs.
  for (const first of [[[A, "As agreed"], [B, "US$150"]], [[A, "US$150"]]] as [number, string][][]) assert.doesNotMatch(page([[700, ...first], [684, [A, "Accidental death"], [B, "Hospital cash"]], [650, [A, "US$1,200"], [B, "US$400"]], [634, [A, "Lost baggage"], [B, "Travel delay"]]]), /(?:death|cash)\tUS\$/);
  // Row names set lower than their figures.
  assert.doesNotMatch(page([[720, [B, "Accident"], [C, "Illness"]], [700, [B, "S$5,000"], [C, "S$9,000"]], [692, [A, "Death"]], [684, [B, "S$50"], [C, "S$90"]], [676, [A, "Burns"]]]), /Accident\tS/);
  // A card with no amount never takes the card under it, name and amount.
  assert.doesNotMatch(page([[700, [A, "Accidental death"], [B, "Hospital cash"]], [684, [A, "S$100,000"]], [660, [B, "Dental"]], [644, [B, "S$90"]]]), /Hospital cash Dental/);
});
T("G16 four columns under headings of their own are one row each", () => {
  const four = (heads: string[]) => page([[720, [A, heads[0]], [150, heads[1]], [300, heads[2]], [430, heads[3]]], [700, [A, "Dental"], [150, "S$500"], [300, "Any clinic"], [430, "S$20"]], [684, [A, "Optical"], [150, "S$200"], [300, "Any shop"], [430, "S$10"]]]);
  assert.match(four(["Benefit", "Limit", "Where", "Co-pay"]), /Dental\tS\$500\tAny clinic\tS\$20/);
  assert.match(four(["Benefit", "Limit", "Benefit", "Limit"]), /\nDental\tS\$500\n/);
});
T("G18 a benefit paid per day or per visit is a benefit of its own, and one line of details leaves its whole list as printed", () => {
  const list = (first: string) => page([[700, [A, "Accidental death"], [150, "S$90,000"], [300, first], [430, "S$150"]], [684, [A, "Medical expenses"], [150, "S$5,000"], [300, "Trip cancellation"], [430, "S$3,000"]], [668, [A, "Lost baggage"], [150, "S$1,200"], [300, "Travel delay"], [430, "S$400"]]]);
  for (const own of ["Hospital cash per day", "Cash each visit", "Care overseas"]) assert.match(list(own), new RegExp(`\\n${own}\\tS\\$150\\nTrip cancellation\\tS\\$3,000\\nTravel delay\\tS\\$400$`));
  assert.match(list("Per day"), /\tPer day\tS\$150\nMedical expenses\tS\$5,000\tTrip cancellation\tS\$3,000\n/);
});

// DP-BETA-ACC X06: assert the extracted benefit rows, not only the layout text.
T("G19 wrapped disability card and adjacent hospital cash stay distinct through benefit row parsing", () => {
  const got = page([[700, [A, "Accidental death and"], [B, "Hospital cash"]],
    [684, [A, "permanent disablement"], [B, "S$150 per day"]],
    [668, [A, "S$100,000"]]]);
  assert.deepEqual(pairs(got), ["Accidental death and permanent disablement=S$100,000", "Hospital cash=S$150 per day"]);
});

console.log(`card grid: ${failed} failed`);
if (failed) process.exit(1);
