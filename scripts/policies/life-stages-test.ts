/** Life stages (DC 19 Nov 2026, item 4): a person's policies across the stages of their life, only from printed dates and
 * values. Invented household and insurers. Pure; no database, no network.
 *   node --import tsx scripts/policies/life-stages-test.ts */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { endedWords } from "../../lib/policies/ended-card-line";
import { onlyPagesOnFile } from "../../lib/policies/premium-page-missing";
import { readFileSync } from "node:fs";
import { datedCoverWords, timelineHow, timelineWorthDrawing } from "@/lib/policies/timeline-shown";
import { ageOn, currencyOfValue, lifeStages, type LifeCover, type LifeValueRow } from "@/lib/policies/life-stages";
import type { PolicyDate } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const day = (iso: string) => Date.parse(iso + "T00:00:00Z") / 86_400_000;
const TODAY = day("2026-11-19");
const date = (key: string, name: string, documentIds: string[], extra: Partial<PolicyDate> = {}): PolicyDate => ({ key, name, insurer: "Harbourline Assurance", state: "until", documentIds,
  endsOn: null, endsText: null, source: null, daysLeft: null, startedOn: null, sooner: [], renewal: null, ...extra });
const cover = (documentId: string, coverKey: string, extra: Partial<LifeCover> = {}): LifeCover => ({ documentId, coverKey, name: coverKey, page: 2, ...extra });
const value = (coverKey: string, extra: Partial<LifeValueRow>): LifeValueRow => ({ coverKey, benefit: "Surrender value", amount: 1000, currency: "SGD", kind: "value", documentId: "ill", document: "Benefit illustration", page: 4, ...extra });

const DATES = [
  date("life", "Term Protector", ["d1"], { endsOn: "2060-03-01", endsText: "1 Mar 2060" }),
  date("save", "Saver 20", ["d2"], { endsOn: "2050-03-01", endsText: "1 Mar 2050" }),
  date("ci", "Crisis Cover", ["d3"], { state: "no_date" }),
  date("trip", "Single Trip", ["d4"], { state: "renewal_due", endsOn: "2026-10-04", shortTerm: true }),
  date("gone", "Old Hospital", ["d5"], { state: "not_renewed", endsOn: "2026-01-01" }),
];
const COVERS = [cover("d1", "life", { premiumEndDate: "01/03/2045" }), cover("d2", "save", { premiumEndDate: "1-Mar-2036", maturityDate: "01 Mar 2050" }), cover("d3", "ci", { premiumTerm: "to age 65" })];

test("age from a date of birth, a day before and on the birthday", () => {
  assert.equal(ageOn(day("1985-03-01"), day("2026-02-28")), 40);
  assert.equal(ageOn(day("1985-03-01"), day("2026-03-01")), 41);
  assert.equal(ageOn(null, TODAY), null);
});

test("policies the household must answer, or said it did not renew, are left out and named", () => {
  const r = lifeStages({ dates: DATES, covers: COVERS, values: [], dateOfBirth: "1985-03-01", today: TODAY });
  assert.deepEqual(r.policies.map((p) => p.name), ["Term Protector", "Saver 20", "Crisis Cover"]);
  assert.deepEqual(r.renewalDue, ["Single Trip"]); assert.deepEqual(r.notRenewed, ["Old Hospital"]);
  // TE2 round 101 #3: the trip is a one-off, asked "Ended?" on Life stages as on Home; the hospital plan is not.
  assert.deepEqual(r.oneOff, ["Single Trip"]);
  assert.equal(r.age, 41);
});

test("premium end, maturity and cover end as printed; a premium term in words only when no date is printed", () => {
  const r = lifeStages({ dates: DATES, covers: COVERS, values: [], dateOfBirth: "1985-03-01", today: TODAY });
  const [life, save, ci] = r.policies;
  assert.equal(life.premiumsEnd?.onText, "1 Mar 2045"); assert.equal(life.premiumsEnd?.age, 60); assert.equal(life.endAge, 75);
  assert.equal(save.matures?.onText, "1 Mar 2050"); assert.equal(save.premiumsEnd?.age, 51);
  assert.equal(ci.endsOn, null); assert.equal(ci.premiumsEnd, null); assert.equal(ci.premiumTerm, "to age 65");
});

test("stages break at each printed event; a policy with no printed end is never shown as ending", () => {
  const r = lifeStages({ dates: DATES, covers: COVERS, values: [], dateOfBirth: "1985-03-01", today: TODAY });
  assert.deepEqual(r.stages.map((s) => s.from.age), [41, 51, 60, 65, 75]);
  assert.deepEqual(r.stages[0].inPlace, ["Term Protector", "Saver 20"]);
  assert.deepEqual(r.stages[0].paying, ["Term Protector", "Saver 20"]);
  assert.deepEqual(r.stages[1].paying, ["Term Protector"]);
  assert.deepEqual(r.stages[3].events.map((e) => [e.policy, e.kind]), [["Saver 20", "matures"], ["Saver 20", "cover_ends"]]);
  assert.deepEqual(r.stages[3].inPlace, ["Term Protector"]);
  assert.deepEqual(r.stages[4].inPlace, []);
  for (const s of r.stages) assert.deepEqual(s.endNotPrinted, ["Crisis Cover"]);
  assert.ok(!r.stages.some((s) => s.events.some((e) => e.policy === "Crisis Cover")));
});

test("cover that has not started says its first day beside its end (TE2 round 149 #3)", () => {
  const trip = date("trip2", "Single Trip", ["t1"], { endsOn: "2027-01-24", endsText: "24 Jan 2027", startsText: "10 Jan 2027", shortTerm: true, periodTerm: true });
  const running = date("home", "Home Contents", ["h1"], { endsOn: "2027-06-02", endsText: "2 Jun 2027", periodTerm: true });
  const r = lifeStages({ dates: [trip, running, ...DATES], covers: COVERS, values: [], dateOfBirth: "1985-03-01", today: TODAY });
  const words = (key: string) => datedCoverWords(r.policies.find((p) => p.key === key)!);
  assert.equal(words("trip2"), "From 10 Jan 2027 until 24 Jan 2027");
  assert.equal(words("home"), "Until 2 Jun 2027", "cover already running: its end only");
  assert.equal(words("life"), "Until 1 Mar 2060 (age 75)");
  // A long plan that has not started keeps its end age.
  const later = lifeStages({ dates: [date("term", "Term Later", ["l1"], { endsOn: "2060-03-01", endsText: "1 Mar 2060", startsText: "1 Dec 2026" })], covers: [], values: [], dateOfBirth: "1985-03-01", today: TODAY });
  assert.equal(datedCoverWords(later.policies[0]!), "From 1 Dec 2026 until 1 Mar 2060 (age 75)");
  // A renewed policy's end is the receipt's: no start is said beside it.
  const renewed = lifeStages({ dates: [date("rn", "Yearly Health", ["r1"], { state: "renewed", startsText: "1 Dec 2026", renewal: { until: "2027-12-01", untilText: "1 Dec 2027" } as PolicyDate["renewal"] })], covers: [], values: [], dateOfBirth: null, today: TODAY });
  assert.equal(datedCoverWords(renewed.policies[0]!), "Until 1 Dec 2027, from the renewal receipt");
  // No printed end: no start is carried, so it is never said alone.
  const open = lifeStages({ dates: [date("op", "Open Plan", ["o1"], { startsText: "1 Dec 2026", lifeTerm: "Whole life" } as Partial<PolicyDate>)], covers: [], values: [], dateOfBirth: null, today: TODAY });
  assert.equal(open.policies[0]!.startsText, undefined);
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.ok(page.includes("  return datedCoverWords(p);"), "the page's dated line is these words");
  assert.equal(page.match(/\{endWords\(p\)\}/g)?.length, 2, "the timeline and the card use the same words");
});
test("no date of birth: dates only, no ages", () => {
  const r = lifeStages({ dates: DATES, covers: COVERS, values: [], dateOfBirth: null, today: TODAY });
  assert.equal(r.age, null); assert.ok(r.stages.every((s) => s.from.age === null)); assert.equal(r.stages[1].from.onText, "1 Mar 2036");
});

test("a renewal receipt's own period end is the policy's end; with none, it is said once as renewed with no end printed", () => {
  const dates = [date("a", "Hospital Plan", ["h1"], { state: "renewed", endsOn: "2026-06-30", renewal: { paidOn: "2026-06-20", paidText: "20 Jun 2026", until: "2027-06-30", untilText: "30 Jun 2027", documentId: "r1" } }),
    date("b", "Home Plan", ["h2"], { state: "renewed", endsOn: "2026-06-30", renewal: { paidOn: "2026-06-20", paidText: "20 Jun 2026", until: null, untilText: null, documentId: "r2" } })];
  const r = lifeStages({ dates, covers: [], values: [], dateOfBirth: null, today: TODAY });
  assert.equal(r.policies[0].endsText, "30 Jun 2027"); assert.equal(r.policies[1].endsOn, null);
  assert.deepEqual(r.stages[0].inPlace, ["Hospital Plan"]);
  assert.deepEqual(r.stages[0].renewedNoEnd, ["Home Plan"]);
  assert.deepEqual(r.stages[1].inPlace, []);
  assert.deepEqual(r.stages[1].renewedNoEnd, [], "never carried into a later stage (Critic MED-4)");
  assert.deepEqual(r.stages[1].endNotPrinted, []);
});

test("values are placed on the policy whose schedule holds the cover; only rows printed for an age or policy year", () => {
  const values = [value("save", { age: 55, policyYear: 14, amount: 38410 }), value("save", { age: 55, policyYear: 14, amount: 52900, kind: "projected", basis: "non_guaranteed", rate: "4.25%" }),
    value("save", { amount: 999 }), value("other", { age: 60, amount: 5 })];
  const r = lifeStages({ dates: DATES, covers: COVERS, values, dateOfBirth: null, today: TODAY });
  const save = r.policies.find((p) => p.name === "Saver 20")!;
  assert.deepEqual(save.values.map((v) => [v.amount, v.projected, v.rate]), [[38410, false, null], [52900, true, "4.25%"]]);
  assert.ok(r.policies.every((p) => p.name === "Saver 20" || !p.values.length));
});

test("the module adds up nothing: no sum, total or projection of its own", () => {
  const src = readFileSync("lib/policies/life-stages.ts", "utf8").replace(/\/\*\*[\s\S]*?\*\//g, "");
  assert.ok(!/reduce\(|\btotal\b|\*\s*\(1\s*\+/.test(src));
});

test("a bare $ never takes its cover's currency; a lettered sign states its own", () => {
  const v = (column: string, benefit = "Value") => currencyOfValue({ benefit, column, currency: null });
  for (const c of ["Guaranteed ($)", "Total premiums paid ($)", "Value (Yuan $)", "Value in TWD ($)", "Yuan value ($)", "Value RM ($)", "Value (US Dollar $)", "Value (S $)", "Value ($S)", "Value (S$ and US$)"]) assert.equal(v(c), null, c);
  assert.equal(v("Value", "Death benefit ($ per $1,000)"), null);
  assert.equal(v("Value (US$)"), "USD"); assert.equal(v("Value (S$)"), "SGD"); assert.equal(v("Value (A$)"), "AUD"); assert.equal(v("Value (HK$)"), "HKD"); assert.equal(v("Value (NZ$)"), "NZD");
  assert.equal(currencyOfValue({ benefit: "Value", column: "Guaranteed ($)", currency: "SGD" }), "SGD");
});
test("dated states stay shown, and the end-not-printed list is the same at every stage", () => {
  const r = lifeStages({ dates: [DATES[0]!, date("e", "Ends soon", ["e1"], { state: "ends_soon", endsOn: "2026-12-01" }), date("n", "No end", ["n1"], { state: "no_date" })], covers: [cover("n1", "n", { premiumEndDate: "01/03/2040" }), ...COVERS], values: [], dateOfBirth: null, today: TODAY });
  assert.deepEqual(r.policies.map((p) => p.name).sort(), ["Ends soon", "No end", "Term Protector"]);
  assert.deepEqual(r.noDates, []);
  assert.ok(r.stages.every((s) => JSON.stringify(s.endNotPrinted) === JSON.stringify(["No end"])));
});
test("repeatedAt keeps only later whole years, once each and in order, and names its axis", () => {
  const r = lifeStages({ dates: [DATES[1]!], covers: COVERS, values: [value("save", { policyYear: 10, repeatedAt: [20, 5, 20, 10, 15, Number.NaN, 2.5] }), value("save", { age: 45, repeatedAt: [50, 55] })], dateOfBirth: null, today: TODAY });
  const vs = r.policies[0]!.values;
  assert.deepEqual(vs.find((x) => x.policyYear === 10)!.repeatedAt, [15, 20]);
  assert.equal(vs.find((x) => x.policyYear === 10)!.repeatedAxis, "policy year");
  assert.equal(vs.find((x) => x.age === 45)!.repeatedAxis, "age");
});
test("a policy the insurer's letter ended is named with how, as Documents says it", () => {
  const how = (o: object) => lifeStages({ dates: [date("k", "Term Classic", ["k1"], { state: "ended", endedPrinted: { sentences: [], matured: false, documentId: "l", ...o } })], covers: [], values: [], dateOfBirth: null, today: TODAY }).ended![0]!.kind!;
  assert.deepEqual([how({ cancelled: true, lapsed: true }), how({ cancelled: true, surrendered: true }), how({ cancelled: true }), how({ matured: true }), how({})].map(endedWords),
    ["has lapsed", "was surrendered", "was cancelled", "has matured", "has ended"]);
});
test("a policy that prints no date, term or value is named once and not drawn", () => {
  const r = lifeStages({ dates: [date("w", "Policy wording", ["w1"], { state: "no_date" }), ...DATES.slice(0, 1)], covers: COVERS, values: [], dateOfBirth: null, today: TODAY });
  assert.deepEqual(r.noDates, ["Policy wording"]);
  assert.deepEqual(r.noDatesPart, [], "every page on file, or none counted");
  // Only some of its pages are on file: said beside its name (TE2 round 154 #3); one that prints a value is shown, so not said.
  const part = lifeStages({ dates: [date("c", "Critical Care", ["c9"], { state: "no_date", pagesOnFile: { have: [1, 2], total: 4 } }), date("t", "Termed", ["t1"], { state: "no_date", pagesOnFile: { have: [1], total: 2 } })], covers: [cover("t1", "t", { premiumTerm: "72" })], values: [], dateOfBirth: null, today: TODAY });
  assert.deepEqual(part.noDatesPart, [{ name: "Critical Care", have: [1, 2], total: 4 }]);
  assert.equal(onlyPagesOnFile(part.noDatesPart[0]!), "only pages 1 and 2 of 4 are on file");
  assert.equal(onlyPagesOnFile({ have: [1], total: 3 }, "Critical Care"), "only page 1 of 3 of Critical Care is on file");
  assert.deepEqual(r.policies.map((p) => p.name), ["Term Protector"]);
  assert.ok(r.stages.every((s) => !s.endNotPrinted.includes("Policy wording")));
});
test("a policy known only from its renewal notice carries the day it asks to be paid by (TE2 round 192 #1)", () => {
  const of = (extra: Partial<PolicyDate>) => lifeStages({ dates: [date("a", "Harbour Shield", ["a1"], { state: "no_date", ...extra }), date("b", "Policy wording", ["b1"], { state: "no_date" })], covers: [], values: [], dateOfBirth: null, today: TODAY });
  const r = of({ renewalPayBy: { payByText: "31 Dec 2026" } });
  assert.deepEqual(r.noDates, ["Harbour Shield", "Policy wording"]);
  assert.deepEqual(r.noDatesPay, [{ name: "Harbour Shield", payByText: "31 Dec 2026" }]);
  assert.equal(of({}).noDatesPay, undefined);
  assert.match(readFileSync("app/api/policies/life-stages/route.ts", "utf8"), /loaded\.policies = await withRenewalPayBy\(ctx\.householdId, loaded\.policies, /);
  assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /The renewal notice for \$\{x\.name\} asks for payment \$\{x\.payBefore \? "before" : "by"\} \$\{x\.payByText\}\./);
});
test("control: a renewed policy with no new end, and one with a premium term, are still shown", () => {
  const r = lifeStages({ dates: [date("r", "Renewed one", ["r1"], { state: "renewed" }), date("t", "Termed", ["t1"], { state: "no_date" })], covers: [cover("t1", "t", { premiumTerm: "72" })], values: [], dateOfBirth: null, today: TODAY });
  assert.deepEqual(r.policies.map((p) => p.name).sort(), ["Renewed one", "Termed"]);
  assert.deepEqual(r.noDates, []);
});

test("a running total printed again at later years is passed through to the page", () => {
  const r = lifeStages({ dates: [DATES[1]!], covers: COVERS, values: [value("save", { policyYear: 10, repeatedAt: [15, 20] })], dateOfBirth: null, today: TODAY });
  assert.deepEqual(r.policies[0]!.values[0]!.repeatedAt, [15, 20]);
  assert.deepEqual(lifeStages({ dates: [DATES[1]!], covers: COVERS, values: [value("save", { policyYear: 10 })], dateOfBirth: null, today: TODAY }).policies[0]!.values[0]!.repeatedAt, []);
});

test("the page's stage table never reads as contradicting itself, and the timeline says what it shows (Live tester 13 Dec)", () => {
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  // A stage where a policy's premiums stop said "No premium end printed after this point" beside "premiums stop".
  assert.doesNotMatch(page, /No premium end printed after this point/);
  assert.match(page, /s\.paying\.length \? `Still being paid, by the end dates printed: \$\{s\.paying\.join\(", "\)\}` : "None still being paid, by the end dates printed"/);
  // A Premiums column with no premium end in any stage, and a card's "End not printed" premiums beside a printed cover
  // end, say nothing: left out (TE2 round 48 #7).
  assert.match(page, /const anyPaying = stages\.some\(\(s\) => s\.paying\.length > 0\);/);
  assert.match(page, /\{anyPaying && <th scope="col">Premiums<\/th>\}/);
  assert.match(page, /\{anyPaying && <td data-label="Premiums">/);
  assert.match(page, /\{\(p\.premiumsEnd \|\| p\.premiumTerm \|\| \(!p\.endsOn && !p\.lapsed\)\) && <div><dt>Premiums<\/dt>/);
  // No bare dash for a stage where nothing changes.
  assert.match(page, /<\/li>\)\}<\/ul> : "No change printed"\}<\/td>/);
  assert.doesNotMatch(page, /: "—"\}<\/td>/);
  // The bars and the numbers under them are explained; ages are named only when the person's age is known.
  assert.match(page, /\{!!timelineHow\(drawn\.open, age != null\) && <p className="muted" data-testid="life-timeline-how">\{timelineHow\(drawn\.open, age != null\)\}<\/p>\}/);
  assert.equal(timelineHow(true, true), "A dashed bar has no end printed. Ages along the bottom.");
  assert.equal(timelineHow(true, false), "A dashed bar has no end printed.");
  // No dashed bar drawn: never a sentence about one (TE2 round 81 #2).
  assert.equal(timelineHow(false, true), "Ages along the bottom.");
  assert.equal(timelineHow(false, false), "");
});

test("the timeline is drawn only when a bar reaches past two years or has no printed end (TE2 round 81 #2)", () => {
  const now = Date.parse("2026-12-23T00:00:00Z");
  const p = (endsOn: string | null, extra: Partial<{ lifeTerm: "Whole life"; premiumsEnd: { on: string; onText: string; age: null }; matures: { on: string; onText: string; age: null } }> = {}) => ({ endsOn, premiumsEnd: null, matures: null, ...extra });
  // Three one-year covers: slivers on a ten-year scale; the cards give each date.
  assert.equal(timelineWorthDrawing([p("2027-06-30"), p("2027-11-30"), p("2027-12-31")], now), false);
  assert.equal(timelineWorthDrawing([p("2028-12-01")], now), false);
  assert.equal(timelineWorthDrawing([p("2027-06-30"), p("2029-01-31")], now), true);
  // A cover with no printed end runs to the edge; whole life is drawn; a later premium end or maturity counts.
  assert.equal(timelineWorthDrawing([p("2027-06-30"), p(null)], now), true);
  assert.equal(timelineWorthDrawing([p(null, { lifeTerm: "Whole life" })], now), true);
  assert.equal(timelineWorthDrawing([p("2027-06-30", { matures: { on: "2040-01-01", onText: "1 Jan 2040", age: null } })], now), true);
  assert.equal(timelineWorthDrawing([p("2027-06-30", { premiumsEnd: { on: "2035-01-01", onText: "1 Jan 2035", age: null } })], now), true);
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.ok(page.includes("const anyDate = policies.some((p) => p.endsOn || p.premiumsEnd || p.matures || p.lifeTerm);"), "whole life counts as a printed term");
  assert.ok(page.includes("{(!anyDate || timelineWorthDrawing(policies, Date.now())) && <section className=\"section life-section\" aria-labelledby=\"life-timeline-title\">"));
});

test("a renewal notice on file is named beside the cover's own end, never carries it on; a payment does (TE2 #1081 LOW, round 86 #2)", () => {
  const next = { from: "2027-03-01", fromText: "1 Mar 2027", until: "2028-02-29", untilText: "29 Feb 2028", documentId: "n1" };
  const r = lifeStages({ dates: [date("g", "Garuda Sehat", ["g1"], { endsOn: "2027-02-28", endsText: "28 Feb 2027", nextTerm: next }), date("p", "Plain Plan", ["p1"], { endsOn: "2027-02-28", endsText: "28 Feb 2027" })], covers: [], values: [], dateOfBirth: "1985-03-01", today: TODAY });
  const g = r.policies.find((p) => p.key === "g")!, plain = r.policies.find((p) => p.key === "p")!;
  assert.equal(g.endsOn, "2027-02-28"); assert.deepEqual(g.renewalOnFile, { untilText: "29 Feb 2028" });
  assert.equal(plain.endsOn, "2027-02-28"); assert.equal(plain.renewalOnFile, undefined);
  const paid = lifeStages({ dates: [date("g", "Garuda Sehat", ["g1"], { state: "renewed", endsOn: "2027-02-28", nextTerm: next, renewal: { paidOn: "2027-02-20", paidText: "20 Feb 2027", until: "2028-02-29", untilText: "29 Feb 2028", documentId: "r1" } })], covers: [], values: [], dateOfBirth: null, today: TODAY });
  assert.equal(paid.policies[0].renewalOnFile, undefined); assert.equal(paid.policies[0].endsOn, "2028-02-29");
  // The words themselves (they moved from the page to datedCoverWords, which both places on the page call).
  assert.equal(datedCoverWords(g), "Until 28 Feb 2027 (age 41), renewal notice for cover to 29 Feb 2028");
  // Under one year old, no "(age 0)" beside the date: the heading says the age in words (Critic on #1427).
  assert.equal(datedCoverWords({ ...g, endAge: 0 }), "Until 28 Feb 2027, renewal notice for cover to 29 Feb 2028");
  assert.equal(datedCoverWords(plain), "Until 28 Feb 2027 (age 41)");
  assert.equal(datedCoverWords(paid.policies[0]), "Until 29 Feb 2028, from the renewal receipt");
  // Today's end worked out as the day before a renewal on file is not printed: the lead never says "as printed" (TE2 round 138 #2).
  assert.ok(readFileSync("app/life-stages/page.tsx", "utf8").includes('<p className="lead">End dates, when premiums stop and maturity payouts, from your documents.</p>'));
});

test("a plan printed for a year or less is not placed in a stage: no 'cover ends' event and no stage after it (TE2 round 62 #2)", () => {
  const dates = [
    date("vhis", "VHIS Standard Plan", ["v1"], { endsOn: "2027-06-30", endsText: "30 Jun 2027", periodTerm: true }),
    date("pa", "Commuter Accident Plan", ["v2"], { endsOn: "2027-02-28", endsText: "28 Feb 2027", periodTerm: true }),
    date("life", "Term Protector", ["d1"], { endsOn: "2060-03-01", endsText: "1 Mar 2060" }),
  ];
  const r = lifeStages({ dates, covers: [cover("d1", "life", { premiumEndDate: "01/03/2045" })], values: [], dateOfBirth: "1983-05-03", today: TODAY });
  assert.deepEqual(r.periodOnly, ["VHIS Standard Plan", "Commuter Accident Plan"]);
  assert.deepEqual(r.policies.map((p) => p.name), ["VHIS Standard Plan", "Commuter Accident Plan", "Term Protector"], "their cards stay");
  assert.ok(r.policies.find((p) => p.name === "VHIS Standard Plan")?.endsText === "30 Jun 2027", "the card keeps its printed date");
  // Its end is a renewal date, not an age: no "(age 44)" beside it, while a long plan keeps its age (TE2 round 66 #5).
  assert.equal(r.policies.find((p) => p.name === "VHIS Standard Plan")?.endAge, null);
  assert.equal(r.policies.find((p) => p.name === "Commuter Accident Plan")?.endAge, null);
  assert.equal(r.policies.find((p) => p.name === "Term Protector")?.endAge, 76);
  const events = r.stages.flatMap((s) => s.events.map((e) => e.policy));
  assert.ok(!events.includes("VHIS Standard Plan") && !events.includes("Commuter Accident Plan"));
  assert.ok(r.stages.every((s) => !s.inPlace.includes("VHIS Standard Plan")));
  assert.ok(r.stages.every((s) => s.inPlace.length > 0 || s.to === null && s.events.length > 0), "no stage of None made by a period end");
  // Only yearly plans: no stages to tell apart.
  const only = lifeStages({ dates: dates.slice(0, 2), covers: [], values: [], dateOfBirth: "1983-05-03", today: TODAY });
  assert.equal(only.stages.length, 1); assert.deepEqual(only.stages[0].events, []);
  // A long plan whose schedule prints only the current policy year keeps its premiums-stop and maturity stages (Critic on PR 1109).
  const endow = lifeStages({ dates: [date("end", "Endowment Plan", ["e1"], { endsOn: "2027-06-30", endsText: "30 Jun 2027", periodTerm: true }), dates[2]],
    covers: [cover("e1", "end", { premiumEndDate: "01/07/2040", maturityDate: "01/07/2045" }), cover("d1", "life", { premiumEndDate: "01/03/2045" })], values: [], dateOfBirth: "1983-05-03", today: TODAY });
  assert.deepEqual(endow.periodOnly, []);
  const endowEvents = endow.stages.flatMap((s) => s.events).filter((e) => e.policy === "Endowment Plan").map((e) => e.kind);
  assert.ok(endowEvents.includes("premiums_end") && endowEvents.includes("matures"), endowEvents.join());
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.ok(page.includes("{policies.length - periodOnly.length > 1 && <section"), "the stage table counts staged policies only");
  assert.ok(page.includes('data-testid="life-period-only"'));
});
console.log(`life-stages: ${passed} passed${failures.length ? `, ${failures.length} failed\n${failures.join("\n")}` : ""}`);
if (failures.length) process.exit(1);
