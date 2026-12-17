/** New-household score round 14, 15 Dec 2026: a cover's card showed its sum insured, and straight under it its only row
 * showed the same figure on the same page ("Critical Illness - Sum Insured for <person>"), so a new household read two
 * amounts. This suite pins when that row is the card's own figure said again, and, as carefully, every case it is not.
 * Made-up rows; no model key, database or network.
 *   npm run -s benefit-table:restated-sum-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { headLimit, restatesSum, sumConditions, sumLimitPeriod, sumUpTo } from "@/lib/benefit-table/restated-sum";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const src = { documentId: "doc-1", document: "Certificate", page: 1, excerpt: "" };
const cover = { product: "Critical Illness", cover: "Critical Illness", plan: null, sumInsured: 70000, currency: "SGD", source: src };
type R = Parameters<typeof restatesSum>[1][number];
const row = (o: Partial<R> = {}): R => ({ benefit: "Critical Illness - Sum Insured for Ann Example", section: null, pays: "amount",
  figure: { kind: "printed", amount: 70000, currency: "SGD", unit: "lump_sum" }, qualifier: null, fromDay: null, maxDays: null, conditions: [],
  source: src, ...o } as R);
const PERSON = "Ann Example";

test("the only row, same figure, page and document, named with the cover's and person's words: said once", () => {
  assert.equal(restatesSum(cover, [row()], PERSON), true);
  assert.equal(restatesSum(cover, [row({ benefit: "Critical Illness" })], PERSON), true);
  assert.equal(restatesSum(cover, [row({ benefit: "Sum Insured" })], PERSON), true);
  assert.equal(restatesSum(cover, [row({ benefit: "CRITICAL ILLNESS BENEFIT" })], PERSON), true);
  assert.equal(restatesSum({ ...cover, product: "Harbour Shield", cover: "Critical Illness" }, [row({ benefit: "Critical Illness Sum Assured" })], PERSON), true);
  assert.equal(restatesSum({ ...cover, cover: "Death and TPD" }, [row({ benefit: "TPD and Death Sum Insured" })], PERSON), true, "the same words in any order");
});

test("a name that says what it pays beyond the cover's name keeps the row", () => {
  assert.equal(restatesSum({ ...cover, product: "Harbour Life", cover: "Harbour Life" }, [row({ benefit: "Death Benefit" })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ benefit: "Early Critical Illness" })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ benefit: "Critical Illness Sum Insured for Bob Other" })], PERSON), false, "another person's name");
  assert.equal(restatesSum(cover, [row({ benefit: "" })], PERSON), false);
  // A row that names one part of a cover of several pays for that part only (Test engineer on #885).
  assert.equal(restatesSum({ ...cover, product: "Life", cover: "Death and TPD" }, [row({ benefit: "Death" })], PERSON), false);
  assert.equal(restatesSum({ ...cover, product: "Shield", cover: "Death, Disability and Hospital Plan" }, [row({ benefit: "Death Benefit" })], PERSON), false);
  assert.equal(restatesSum({ ...cover, product: "Accident Death Plan", cover: "Personal Accident" }, [row({ benefit: "Accident Death" })], PERSON), false);
  // The product's or plan's name is not the cover's: a row named for it alone is kept.
  assert.equal(restatesSum({ ...cover, product: "Harbour Shield", cover: "Critical Illness" }, [row({ benefit: "Harbour Shield Sum Assured" })], PERSON), false);
});

test("any difference in the figure keeps the row", () => {
  assert.equal(restatesSum(cover, [row({ figure: { kind: "printed", amount: 70001, currency: "SGD", unit: "lump_sum" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ figure: { kind: "printed", amount: 70000, currency: "MYR", unit: "lump_sum" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ figure: { kind: "printed", amount: 70000, currency: null, unit: "lump_sum" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ figure: { kind: "printed", amount: 70000, currency: "SGD", unit: "up_to" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ figure: { kind: "printed", amount: 70000, currency: "SGD", unit: "per_period", period: "month" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ figure: { kind: "worked_out", amount: 70000, currency: "SGD", how: "50% of" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ figure: { kind: "value", amount: 70000, currency: "SGD", asOf: null } })], PERSON), false);
  assert.equal(restatesSum({ ...cover, sumInsured: null }, [row()], PERSON), false);
  assert.equal(restatesSum(cover, [row({ pays: "up_to" })], PERSON), false);
});

test("a cover's one limit printed 'up to' the card's sum: said once, the card saying 'Up to' (TE2 round 40 #4)", () => {
  const hosp = { ...cover, product: "Group Insurance", cover: "Group Hospital and Surgical", sumInsured: 25000 };
  const limit = (o: Partial<R> = {}) => row({ benefit: "Group Hospital and Surgical", pays: "up_to", figure: { kind: "printed", amount: 25000, currency: "SGD", unit: "up_to" }, ...o });
  assert.equal(restatesSum(hosp, [limit()], PERSON), true);
  assert.equal(sumUpTo(hosp, [limit()], PERSON), true);
  assert.equal(sumUpTo(cover, [row()], PERSON), false, "a plain amount keeps the card's figure bare");
  // Anything else still keeps the row: another figure, page or name, a period, a second row.
  assert.equal(restatesSum(hosp, [limit({ figure: { kind: "printed", amount: 20000, currency: "SGD", unit: "up_to" } })], PERSON), false);
  assert.equal(restatesSum(hosp, [limit({ source: { ...src, page: 2 } })], PERSON), false);
  assert.equal(restatesSum(hosp, [limit({ benefit: "Surgical" })], PERSON), false);
  // A limit with a period folds only because the card then says it too: "Up to S$25,000 a year" (TE2 round 43 #2).
  const yearly = limit({ figure: { kind: "printed", amount: 25000, currency: "SGD", unit: "up_to", period: "year" } });
  assert.equal(restatesSum(hosp, [yearly], PERSON), true);
  assert.equal(sumLimitPeriod(hosp, [yearly], PERSON), "a year");
  assert.equal(sumLimitPeriod(hosp, [limit()], PERSON), null);
  assert.equal(sumLimitPeriod(cover, [row()], PERSON), null);
  assert.match(readFileSync("components/benefit-table-coverage.tsx", "utf8"), /\{money\(cover\.sumInsured,cover\.currency\)\}\{upToPeriod\?" "\+upToPeriod:""\}/);
  assert.equal(restatesSum(hosp, [limit(), limit({ benefit: "Ward" })], PERSON), false);
  // A limit shown without "Up to" (an own share: a deductible named as the cover) is never folded.
  const ded = { ...hosp, cover: "Deductible" };
  assert.equal(restatesSum(ded, [limit({ benefit: "Deductible" })], PERSON), false);
  assert.equal(sumUpTo(ded, [limit({ benefit: "Deductible" })], PERSON), false);
  // The card shows "Up to" before its figure when it stands for such a row.
  assert.match(readFileSync("components/benefit-table-coverage.tsx", "utf8"), /\{upTo\?"Up to ":""\}\{money\(cover\.sumInsured,cover\.currency\)\}/);
});

test("another page or document, a condition, or a second row keeps the row", () => {
  assert.equal(restatesSum(cover, [row({ source: { ...src, page: 2 } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ source: { ...src, documentId: "doc-2" } })], PERSON), false);
  assert.equal(restatesSum(cover, [row({ qualifier: "per life" } as Partial<R>)], PERSON), false);
  assert.equal(restatesSum(cover, [row({ fromDay: 1 })], PERSON), false);
  assert.equal(restatesSum(cover, [row(), row({ benefit: "Death" })], PERSON), false);
  assert.equal(restatesSum(cover, [], PERSON), false);
});

test("a row that differs only by its conditions is the card's figure too; its conditions are kept, every word (round 15)", () => {
  const wait = "A waiting period of 90 days applies from the start of cover";
  const long = "The Company will pay the sum insured only if the diagnosis is made by a specialist registered in Singapore and confirmed by tests";
  assert.equal(restatesSum(cover, [row({ conditions: [wait] })], PERSON), true);
  assert.deepEqual(sumConditions(row({ conditions: [wait, long] })), { line: wait, long: [long] });
  assert.deepEqual(sumConditions(row()), { line: "", long: [] });
  // A day limit or a qualifier is not a condition of the sum: the row stays.
  assert.equal(restatesSum(cover, [row({ conditions: [wait], maxDays: 30 })], PERSON), false);
});

test("Coverage's card leaves out only that row: the card's own figure stays, and the notes stay", () => {
  const page = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(page, /const restated=restatesSum\(cover,rows,person\);/);
  assert.match(page, /\{restated\?null:<ul className="cov-key" data-testid="table-key">/);
  assert.match(page, /\{!restated&&rows\.length>key\.length\?<details className="cov-all">/);
  // The figure is always the cover's own sum; only the "not printed" words give way to rows printing amounts (TE2 round 36 #4), and not on a card with a life or CI row (TE2 #955).
  // ...with "Up to" before it only when it stands for a folded row printing it as a limit (round 40 #4), and that limit's
  // own period after it (round 43 #2).
  assert.match(page, /\{cover\.sumInsured!=null\?<b data-testid=\{upTo\?"table-sum-up-to":undefined\}>\{upTo\?"Up to ":""\}\{money\(cover\.sumInsured,cover\.currency\)\}\{upToPeriod\?" "\+upToPeriod:""\}\{sumUnit\?" "\+sumUnit:""\}<\/b>:noSumText\(cover\)==="Sum insured not printed"&&hidesNoSumLine\(rows\)\?null:<b>\{noSumText\(cover\)\}<\/b>\}/, "the card's figure is unchanged");
  assert.match(page, /person=\{person\.name\}\/>/);
  assert.match(page, /const sumIf=restated\?sumConditions\(rows\[0\]\):null;/);
  assert.match(page, /\{sumIf&&\(sumIf\.line\|\|sumIf\.long\.length\)\?<div className="cov-reading" data-testid="table-sum-conditions">\{sumIf\.line\?<p>\{sumIf\.line\}<\/p>:null\}\{sumIf\.long\.length\?<details className="cov-long"/, "the folded row's conditions show under the card's figure");
  assert.match(page, /\{restated&&premium&&cover\.premiumSource&&\(cover\.premiumSource\.documentId!==cover\.source\.documentId\|\|cover\.premiumSource\.page!==cover\.source\.page\)\?<small data-testid="table-sum-page">Sum insured <PageLink source=\{cover\.source\}\/><\/small>:null\}/, "the sum keeps its own page link when the card's link goes to the premium's page");
});

test("a card of several rows whose sum is read from a limit row's own line says 'Up to ... a year' (TE2 on #999)", () => {
  const line = "Hospital and surgical Up to HK$500,000 a year";
  const at = { ...src, excerpt: line }, roomAt = { ...src, excerpt: "Room and board HK$1,200 a day" }, dedAt = { ...src, excerpt: "Deductible HK$2,000" };
  const plan = { ...cover, product: "Jade Hospital Plan", cover: "Jade Hospital Plan", sumInsured: 500000, currency: "HKD", source: at };
  const limit = row({ benefit: "Hospital and surgical", pays: "up_to", figure: { kind: "printed", amount: 500000, currency: "HKD", unit: "up_to", period: "year" }, source: at });
  const room = row({ benefit: "Room and board", pays: "up_to", figure: { kind: "printed", amount: 1200, currency: "HKD", unit: "up_to", period: "day" }, source: roomAt });
  const ded = row({ benefit: "Deductible", pays: "amount", figure: { kind: "printed", amount: 2000, currency: "HKD", unit: "lump_sum", period: "year" }, source: dedAt });
  assert.deepEqual(headLimit(plan, [limit, room, ded]), { period: "a year" });
  assert.deepEqual(headLimit(plan, [{ ...limit, figure: { kind: "printed", amount: 500000, currency: "HKD", unit: "up_to" } } as R, room]), { period: null });
  // Not the same printed line, another amount or currency, a plain amount, two such rows, or one row (restatesSum's): bare.
  assert.equal(headLimit(plan, [{ ...limit, source: { ...src, excerpt: "Overall limit HK$500,000" } } as R, room]), null);
  assert.equal(headLimit(plan, [{ ...limit, source: { ...at, page: 2 } } as R, room]), null);
  assert.equal(headLimit({ ...plan, currency: "USD" }, [limit, room]), null);
  assert.equal(headLimit(plan, [row({ benefit: "Hospital and surgical", figure: { kind: "printed", amount: 500000, currency: "HKD", unit: "lump_sum" }, source: at }), room]), null);
  assert.equal(headLimit(plan, [limit, { ...limit, benefit: "Surgical" } as R]), null);
  assert.equal(headLimit(plan, [limit]), null);
  // Critic #1003: a limit that is itself conditioned keeps the head bare.
  for (const o of [{ perUnit: "per condition" }, { maxDays: 30 }, { fromDay: 3 }, { qualifier: "in a private hospital" }, { percent: 50 }, { combinedLimit: true }, { base: 1 }, { valueAt: { age: 60 } }])
    assert.equal(headLimit(plan, [{ ...limit, ...o } as R, room]), null, JSON.stringify(o));
  assert.equal(headLimit({ ...plan, source: src }, [limit, room]), null, "no printed line for the sum: bare");
  const page = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(page, /const limitHead=restated\?null:headLimit\(cover,rows\);/);
  assert.match(page, /const upTo=sumUpTo\(cover,rows,person\)\|\|!!limitHead;/);
  assert.match(page, /const upToPeriod=sumLimitPeriod\(cover,rows,person\)\?\?limitHead\?\.period\?\?null;/);
});

console.log(`benefit-table restated sum: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
