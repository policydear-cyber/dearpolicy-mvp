/**
 * Live recheck 22 Dec: a group term life card listed "Advance Payment Benefit … Up to S$400,000" twice, once from the
 * scheme's Benefit Summary with its conditions and once from its Product Summary with none. One exact copy on another
 * document is now one row, the one printing the conditions, naming the other document. Any difference keeps both.
 * Made-up rows; no model, database or network.   npm run benefit-table:copied-rows-test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { foldCopiedRows } from "@/lib/benefit-table/copied-rows";

let passed = 0;
function t(name: string, fn: () => void) { fn(); passed++; console.log("  ok  " + name); }
const src = (documentId: string, page: number) => ({ documentId, document: documentId, page, excerpt: "" });
const figure = { kind: "worked_out", amount: 400000, currency: "SGD", how: "100% of S$1,000,000, capped", capped: true };
const row = (over: Record<string, unknown> = {}) => ({ personId: "p1", coverKey: "group term life", benefit: "Advance Payment Benefit", pays: "percent",
  figure, conditions: [] as string[], fromDay: null, maxDays: null, qualifier: null, percent: 100, base: 1000000, percentOf: "sum_insured",
  source: src("product-summary", 5), ...over });
const withTerms = row({ source: src("benefit-summary", 4), section: "Inpatient", column: "Plan A", conditions: ["the Company may at its sole discretion pay an advance payment",
  "highly probable to lead to death within the next twelve (12) months", "provided no other Benefit has been paid to the Insured Person"] });

const shown = (rows: { source: { documentId: string; page: number }; alsoPrintedIn?: { documentId: string; page: number }[] }[]) =>
  rows.map((r) => `${r.source.documentId}:${r.source.page}` + (r.alsoPrintedIn ? ` (also ${r.alsoPrintedIn.map((s) => `${s.documentId}:${s.page}`).join(", ")})` : ""));
t("the copy with no conditions folds into the one that prints them, which names the other document", () => {
  const out = foldCopiedRows([withTerms, row()]);
  assert.equal(out.length, 1);
  assert.equal(out[0].conditions.length, 3);
  assert.deepEqual(out[0].alsoPrintedIn?.map((s) => `${s.documentId}:${s.page}`), ["product-summary:5"]);
});
t("whichever is read first, the row with the conditions is shown, in the first one's place", () => {
  const other = row({ benefit: "Death Benefit", figure: { kind: "printed", amount: 1000000, currency: "SGD", unit: "lump_sum" }, pays: "amount", percent: null, base: null, percentOf: null });
  const out = foldCopiedRows([row(), other, withTerms]);
  assert.deepEqual(out.map((r) => [r.benefit, r.source.documentId]), [["Advance Payment Benefit", "benefit-summary"], ["Death Benefit", "product-summary"]]);
});
t("any difference keeps both rows as read", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["another amount", { figure: { ...figure, amount: 300000 } }],
    ["another currency", { figure: { ...figure, currency: "USD" } }],
    ["another person", { personId: "p2" }],
    ["another cover", { coverKey: "group critical illness" }],
    ["another held policy", { holding: "G1" }],
    ["another benefit name", { benefit: "Advance Payment Benefit (Terminal Illness)" }],
    ["a day limit", { maxDays: 30 }],
    ["a waiting period", { fromDay: 90 }],
    ["a qualifier", { qualifier: "child" }],
    ["a per-unit", { perUnit: "per life" }],
    ["the same document", { source: src("benefit-summary", 6) }],
    ["not in force", { notInForce: "Lapsed" }],
    ["another printed section", { section: "Accident" }],
    ["another printed column", { column: "Plan B" }],
    ["an amount in the set currency, not printed", { fromSettings: true }],
  ];
  for (const [why, over] of cases) assert.equal(foldCopiedRows([withTerms, row(over)]).length, 2, why);
});
t("live recheck 22 Dec: a worked amount capped on each document's own page, under headings naming only the cover, is one row", () => {
  const capped = (page: number) => ({ kind: "worked_out", amount: 400000, currency: "SGD", how: `100% of S$1,000,000 is more than the most it pays, so up to S$400,000 (printed with it on p${page})`, capped: true });
  const a = row({ source: src("benefit-summary", 4), figure: capped(4), product: "MINDEF Scheme", cover: "Group Term Life", coverKey: "group term life", section: "BENEFIT 1: GROUP TERM LIFE", conditions: withTerms.conditions });
  const b = row({ figure: capped(5), product: "MINDEF Scheme", cover: "Group Term Life", coverKey: "group term life", section: "Group Term Life Insurance Benefits" });
  assert.deepEqual(shown(foldCopiedRows([a, b])), ["benefit-summary:4 (also product-summary:5)"]);
  assert.equal(foldCopiedRows([a, row({ ...b, figure: { ...capped(5), amount: 300000 } })]).length, 2);
  assert.equal(foldCopiedRows([row({ ...a, section: "Terminal Illness" }), row({ ...b, section: "Accident" })]).length, 2);
  assert.equal(foldCopiedRows([row({ ...a, section: "Group Term Life: Terminal Illness" }), row({ ...b, section: "Terminal Illness Benefit" })]).length, 1);
  // TE2 on #1112: two places that share a word, a cover-only heading against a placing one, two lettered sections.
  for (const [x, y] of [["Hospitalisation due to Accident", "Hospitalisation due to Illness"], ["Group Term Life", "Infectious Disease Extension"], ["Section A", "Section B"], ["Plan 1", "Plan 2"]])
    assert.equal(foldCopiedRows([row({ ...a, section: x }), row({ ...b, section: y })]).length, 2, `${x} / ${y}`);
  // Only the place mark leaves the working: "per life" and "per event" stay apart.
  const how = (h: string) => ({ kind: "worked_out", amount: 400000, currency: "SGD", how: h, capped: true });
  assert.equal(foldCopiedRows([row({ ...a, figure: how("100% of S$1,000,000, up to S$400,000 per life (printed with it on p4)") }), row({ ...b, figure: how("100% of S$1,000,000, up to S$400,000 per event (printed with it on p5)") })]).length, 2);
});
t("live recheck 22 Dec, as stored: a list letter before one copy's name and an adult's child note do not keep copies apart", () => {
  const capped = (page: number) => ({ kind: "worked_out", amount: 400000, currency: "SGD", how: `100% of S$1,000,000 is more than the most it pays, so up to S$400,000 (printed with it on p${page})`, capped: true });
  const at = { product: "Example Scheme", cover: "Group Term Life", coverKey: "group term life" };
  const bs = row({ ...at, source: src("benefit-summary", 4), figure: capped(4), benefit: "C. Advance Payment Benefit", section: "BENEFIT 1: GROUP TERM LIFE", conditions: withTerms.conditions });
  const ps = row({ ...at, figure: capped(5), section: "Group Term Life", childNote: { adult: true, age: null, days: ["2026-12-22"] } });
  assert.deepEqual(shown(foldCopiedRows([ps, bs])), ["benefit-summary:4 (also product-summary:5)"]);
  // A child note the person's line does not settle, or another benefit letter's name, keeps both.
  assert.equal(foldCopiedRows([row({ ...ps, childNote: { adult: false, age: 18, days: [] } }), bs]).length, 2);
  assert.equal(foldCopiedRows([ps, row({ ...bs, benefit: "C. Advance Payment Benefit (Child)" })]).length, 2);
});
t("a heading printed on only one copy does not keep them apart; repeated years are kept", () => {
  const out = foldCopiedRows([row({ section: null, repeatedAt: [2] }), withTerms]);
  assert.deepEqual(shown(out), ["benefit-summary:4 (also product-summary:5)"]);
  assert.deepEqual((out[0] as { repeatedAt?: number[] }).repeatedAt, [2]);
});
t("a copy printing a condition the other lacks keeps both: no condition is dropped or borrowed", () => {
  assert.equal(foldCopiedRows([withTerms, row({ conditions: ["payable once only"] })]).length, 2);
  assert.equal(foldCopiedRows([row({ conditions: ["payable once only"] }), row({ source: src("benefit-summary", 4), conditions: ["payable once only"] })]).length, 1, "equal conditions fold");
});
t("two copies on one other document, or a cover's own schedule line, are never folded, in any order", () => {
  const ps7 = row({ source: src("product-summary", 7) });
  const orders = [[withTerms, row(), ps7], [row(), ps7, withTerms], [ps7, withTerms, row()]];
  for (const o of orders) assert.deepEqual(shown(foldCopiedRows(o)), shown(o), "each row shown once, as read");
  assert.equal(foldCopiedRows([withTerms, row({ coverLine: true })]).length, 2);
});
t("assembleTable folds each person's rows after collapsing repeats", () => {
  const assemble = readFileSync("lib/benefit-table/assemble.ts", "utf8");
  assert.match(assemble, /p\.rows = collapseRepeats\(p\.rows\);\n[^\n]*\n\s+p\.rows = foldCopiedRows\(p\.rows\);/);
});
console.log(`copied rows: ${passed} passed`);
