/** A limit printed with its unit ("Up to S$25,000 per disability", "S$2,000 per accident") keeps that unit on Coverage: it
 * says what the limit is for (TE2 on PR 983: shown as "Up to S$25,000" alone). Made-up rows; no database, model or network.
 *   npm run -s benefit-table:per-unit-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { printedPerUnit } from "../../lib/benefit-table/per-unit";
import { checkReading, limitPeriodPrinted } from "../../lib/benefit-table/check";
import { carriesOn } from "../../lib/benefit-table/assemble";
import { printedTimesPay, shortFigure } from "../../lib/benefit-table/headline";
import { perUnitOf } from "../../lib/benefit-table/assemble";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage } from "../../components/benefit-table-coverage";

let checks = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.equal(a, b, m); checks++; };
eq(printedPerUnit("Group Hospital and Surgical\tUp to S$25,000 per disability", 25000), "per disability", "per disability");
eq(printedPerUnit("Medical bills S$2,000 per accident", 2000), "per accident", "per accident");
eq(printedPerUnit("Ambulance Cost up to S$500 per incident", 500), "per incident", "per incident");
eq(printedPerUnit("Dental S$800 (per visit)", 800), "per visit", "in brackets");
eq(printedPerUnit("Outpatient S$1,500 any one illness", 1500), "any one illness", "any one");
eq(printedPerUnit("Surgical S$10,000 Per   Surgery", 10000), "Per Surgery", "spacing, own case");
// Not a unit, not right after the figure, another figure, or printed twice: nothing.
eq(printedPerUnit("Overseas medical: S$1M per trip", 1_000_000), "per trip", "after a sum in millions");
eq(perUnitOf("Overseas medical: S$2 million a year", { kind: "printed", amount: 2_000_000, currency: "SGD", unit: "lump_sum" }, []).perUnit, "a year", "a year after millions");
eq(printedPerUnit("Hospital cash S$100 per day", 100), null, "a day is the figure's period, shown elsewhere");
eq(printedPerUnit("Death S$100,000 payable to the estate per policy terms", 100000), null, "not right after");
eq(printedPerUnit("Child S$5,000 per child", 5000), null, "who it is for is the per-person/per-child rules' job");
eq(printedPerUnit("Plan A S$2,000 per accident  Plan B S$2,000 per illness", 2000), null, "printed twice: which unit is unknown");
eq(printedPerUnit("Medical bills S$3,000 per accident", 2000), null, "another figure");
eq(printedPerUnit(null, 2000), null, "no text"); eq(printedPerUnit("S$2,000 per accident", null), null, "no amount");
// Critic LOW: a unit that runs on is not cut short.
eq(printedPerUnit("S$25,000 per event of terrorism excluded", 25000), null, "per event of …");
eq(printedPerUnit("S$2,000 per accident or illness", 2000), null, "per accident or illness");
// TE2 round 176: what the limit is for is any printed unit, not only the ones listed.
for (const u of ["each article", "per article", "any one article", "per item", "each item", "any one item", "per pair or set", "per tooth", "each vehicle", "per pregnancy", "per baby", "each eye", "each bag", "per bill", "each way", "for each window", "per lost key", "each glass panel"])
  eq(perUnitOf(`Valuables: up to S$1,500 ${u}`, { kind: "printed", amount: 1500, currency: "SGD", unit: "up_to" }, []).perUnit, u, u);
for (const u of ["each person", "per person", "each insured person", "each child", "per employee", "per person per trip", "per insured person per accident"])
  eq(perUnitOf(`Medical expenses: up to S$1,000 ${u}`, { kind: "printed", amount: 1000, currency: "SGD", unit: "up_to" }, []).perUnit, u, u);
for (const u of ["each with an excess", "per policy terms", "each policy year", "every six months", "per night", "in all", "each time we agree to pay you", "per person or family", "each S$500 excess", "as per schedule", "per person aged 70+", "per child under 18", "per person excluding children", "per person after 60 days", "each child named below", "each member's dependant", "per item if stolen", "per bag lost by an airline", "per bill after the first S$50", "any one article, S$5,000 in total", "per article up to S$5,000 in all", "per person (maximum S$5,000 per family)", "per attached list", "per clause 4", "per our approval", "each time you renew"])
  eq(perUnitOf(`Valuables: up to S$1,500 ${u}`, { kind: "printed", amount: 1500, currency: "SGD", unit: "up_to" }, []).perUnit, undefined, u);
eq(printedPerUnit("Valuables\tS$1,500 per article\tS$3,000", 1500), "per article", "its own cell"); eq(printedPerUnit("Valuables S$1,500 per lost key Baggage S$3,000", 1500), null, "runs into the next name"); eq(printedPerUnit("Items | S$1,500 | each claim S$300", 1500), null, "the next cell's own words");
eq(shortFigure({ benefit: "Medical", section: null, pays: "up_to", figure: { kind: "printed", amount: 1000, currency: "SGD", unit: "up_to" }, qualifier: "per insured", fromDay: null, maxDays: null, conditions: [], perUnit: "each person" } as never).text, "Up to S$1,000", "the row's qualifier already says whose");
// Shown with the figure on Coverage, Home tiles and claim lines (shortFigure); never on a period or a share.
const row = (unit: "up_to" | "lump_sum" | "per_day", perUnit?: string) => ({ benefit: "Medical bills", section: null, pays: "up_to", figure: { kind: "printed", amount: 2000, currency: "SGD", unit },
  qualifier: null, fromDay: null, maxDays: null, conditions: [], ...(perUnit ? { perUnit } : {}) }) as never;
eq(shortFigure(row("up_to", "per accident")).text, "Up to S$2,000 per accident", "up to");
eq(shortFigure(row("lump_sum", "per disability")).text, "S$2,000 per disability", "lump sum");
eq(shortFigure(row("up_to")).text, "Up to S$2,000", "none: unchanged");
eq(shortFigure(row("per_day", "per accident")).text, "S$2,000 a day", "per day keeps its own words");
// TE2 on PR 988: #983 folds a cover's one restating row into the card head; the head carries the unit too.
{
  const source = { documentId: "00000000-0000-4000-8000-000000000001", document: "Certificate of Insurance", page: 1, excerpt: "Group Hospital and Surgical  Up to S$25,000 per disability" };
  const cover = { personId: "p1", coverKey: "hospital|group|", product: "Group Hospital and Surgical", cover: "Group Hospital and Surgical", plan: null, riderOf: null, policyNumber: "KG-4410",
    sumInsured: 25000, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source };
  const r = { coverKey: "hospital|group|", benefit: "Group Hospital and Surgical", section: null, pays: "up_to", figure: { kind: "printed", amount: 25000, currency: "SGD", unit: "up_to" },
    qualifier: null, fromDay: null, maxDays: null, conditions: [], source, perUnit: "per disability" };
  const html = (rows: unknown[]) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [{ id: "p1", name: "Mei Tan", covers: [cover], rows }],
    documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] } as never }));
  const folded = html([r]);
  assert.match(folded, /Up to S\$25,000 per disability<\/b>/, folded); checks++;
  const yearHead = html([{ ...r, figure: { ...r.figure, period: "year" }, perUnit: undefined }]);
  // A row whose limit is a year's keeps its "a year" (TE2 LOW on PR 988): since #999 the one row is folded into the head,
  // which says the whole limit once, "Up to S$25,000 a year" (TE2 round 43 #2), never a bare figure.
  assert.match(yearHead, /Up to S\$25,000 a year<\/b>/, yearHead); checks++;
  assert.equal((yearHead.match(/a year/g) ?? []).length, 1, "the period said once"); checks++;
  assert.doesNotMatch(yearHead, />S\$25,000<\/b>/, "never a bare head"); checks++;
  assert.equal((folded.match(/per disability/g) ?? []).length, 1, "said once"); checks++;
  assert.doesNotMatch(html([{ ...r, perUnit: undefined }]), /per disability/); checks++;
}
// TE2 round 41 #1: "up to $20,000 a year" is an annual limit, never a total: its printed period stays with it.
eq(limitPeriodPrinted("year", "Hospital and surgical: up to $20,000 a year", 20000), true, "a year");
eq(limitPeriodPrinted("year", "Annual limit S$20,000", 20000), true, "annual");
eq(limitPeriodPrinted("year", "Outpatient up to S$1,000 per policy year", 1000), true, "per policy year");
eq(limitPeriodPrinted("year", "Up to S$20,000 p.a.", 20000), true, "p.a.");
eq(limitPeriodPrinted("year", "Hospital and surgical: up to $20,000", 20000), false, "no period printed: the reader's say-so is not enough");
eq(limitPeriodPrinted("month", "Up to S$500 a year", 500), false, "another period");
eq(limitPeriodPrinted("month", "Up to S$500 six-monthly", 500), false, "six-monthly is not monthly");
eq(limitPeriodPrinted("half_year", "Up to S$500 six-monthly", 500), true, "six-monthly");
// Critic on #988: the period must qualify THIS figure, not sit anywhere in the row.
eq(limitPeriodPrinted("month", "S$300 monthly benefit up to S$20,000", 20000), false, "another figure's period");
eq(limitPeriodPrinted("year", "Death S$20,000 payable yearly after claim", 20000), false, "payable yearly: not the limit's period");
eq(limitPeriodPrinted("year", "S$20,000; premium payable yearly", 20000), false, "premium's period");
eq(limitPeriodPrinted("year", "Annual Premium waiver; S$20,000", 20000), false, "annual names a premium, not a limit");
eq(limitPeriodPrinted("year", "Up to S$20,000 per year of age", 20000), false, "per year of age");
eq(limitPeriodPrinted("month", "Up to S$5,000 every month after the first", 5000), false, "every month after the first");
eq(limitPeriodPrinted("year", "Up to S$20,000 a year; S$20,000 lifetime", 20000), false, "figure printed twice");
eq(limitPeriodPrinted("year", "Annual limit: S$20,000", 20000), true, "label with colon");
eq(limitPeriodPrinted("year", "Outpatient (annual limit) S$2,000 per visit S$100", 2000), true, "bracketed label");
eq(limitPeriodPrinted("year", "Up to S$20,000 (per policy year)", 20000), true, "bracketed period");
eq(limitPeriodPrinted("year", "Up to $20,000 a year", null), false, "no figure");
eq(limitPeriodPrinted("decade", "Up to S$500 a year", 500), false, "unknown period");
const yearly = { benefit: "Hospital and surgical", section: null, pays: "up_to", figure: { kind: "printed", amount: 20000, currency: "SGD", unit: "up_to", period: "year" },
  qualifier: null, fromDay: null, maxDays: null, conditions: [] } as never;
eq(shortFigure(yearly).text, "Up to S$20,000 a year", "shown with the limit");
eq(shortFigure({ ...(yearly as object), perUnit: "per disability" } as never).text, "Up to S$20,000 a year per disability", "with a unit too");
// TE2 on PR 988: a "per year" limit label before the figure.
eq(limitPeriodPrinted("year", "Limit per policy year: S$20,000", 20000), true, "limit per policy year label");
eq(limitPeriodPrinted("year", "Maximum per year S$20,000", 20000), true, "maximum per year label");
eq(limitPeriodPrinted("year", "Maximum per year of age S$20,000", 20000), false, "of age in the label: not a year limit");
eq(limitPeriodPrinted("year", "Annual limit for age S$20,000", 20000), false, "a word before the figure is no currency code");
eq(limitPeriodPrinted("year", "Annual limit SGD 20,000", 20000), true, "code apart from the figure");
eq(limitPeriodPrinted("year", "ANNUAL LIMIT OF NON S$20,000", 20000), false, "three capitals that are no currency code (Critic LOW on #996)");
// TE2 round 42 #2: a deductible or excess stored as a plain amount keeps the period printed for that figure.
const amt = (amount: number, unit: "lump_sum" | "up_to" = "lump_sum", period: string | null = null) => ({ kind: "printed", amount, currency: "HKD", unit, period }) as never;
// "a visit" is the unit as "per visit" is, and a multiple of pay is said in its own words (TE2 round 188).
for (const [line, unit] of [["Outpatient GP visits: up to S$45 a visit", "a visit"], ["Hospital: up to S$900 a stay", "a stay"], ["Dental: up to S$200 a claim form", undefined], ["Dental: up to S$200 a visitor", undefined], ["Dental: up to S$200 a visit or consultation", undefined]] as const)
  eq(perUnitOf(line, { kind: "printed", amount: Number(/S\$(\d+)/.exec(line)![1]), currency: "SGD", unit: "up_to" }, []).perUnit, unit, line);
const words = (benefit: string, excerpt: string) => printedTimesPay({ benefit, figure: { kind: "none", why: "no figure printed" }, source: { excerpt } } as never);
eq(words("Group life cover", "Group life cover: 24 times your monthly salary"), "24 times your monthly salary", "times salary");
eq(printedTimesPay({ benefit: "Group life cover", figure: { kind: "none", why: "no figure printed" }, moreBelow: true, source: { excerpt: "Group life cover: 24 times your monthly salary" } } as never), null, "a cap on the line below is part of it");
for (const [below, on] of [["up to S$500,000", true], ["Up to S$500,000", true], ["Maximum S$500,000", true], ["(capped at S$500,000)", true], ["Maxwell House: S$100", false], ["Death benefit: S$100,000", false], [undefined, false]] as const) eq(carriesOn(below), on, String(below));
eq(words("Group life cover", "Group life cover\tup to 36x last drawn basic monthly salary."), "Up to 36x last drawn basic monthly salary", "up to, x, a tab");
for (const line of ["Group life cover: 24 times your monthly salary, up to S$500,000", "Group life cover: 24 times your monthly salary if you are under 60", "Critical illness: 24 times your monthly salary", "Group life cover: 24 times"]) eq(words("Group life cover", line), null, line);
// A limit for one day keeps the day (TE2 round 187).
for (const [line, unit] of [["Private ward: up to S$900 a day", "a day"], ["Room and board: up to S$450 per day, up to 60 days", "per day"], ["Ward: up to S$900 (per day)", "per day"], ["Ward: up to S$900 a day for the first 10 days", undefined], ["Ward: up to S$900 a day, then S$450 a day", undefined], ["Delay: up to S$900 per day of delay", undefined], ["Surgery: up to S$900 per day surgery", undefined], ["Surgery: up to S$900 per day-surgery case", undefined], ["Nurse: up to S$900 every day except weekends", undefined], ["Ward: up to S$900 per day less 10% co-insurance", undefined], ["Ward: up to S$900 a day (max 60 days)", "a day"], ["Ward: up to S$900", undefined]] as const)
  eq(perUnitOf(line, { kind: "printed", amount: Number(/S\$(\d+)/.exec(line)![1]), currency: "SGD", unit: "up_to" }, []).perUnit, unit, line);
eq(perUnitOf("Ward: up to S$900 a day", { kind: "printed", amount: 900, currency: "SGD", unit: "up_to", period: "year" }, []).perUnit, undefined, "a period already said");
eq(perUnitOf("Hospital cash: S$100 a day", { kind: "printed", amount: 100, currency: "SGD", unit: "per_day" }, []).perUnit, undefined, "a daily amount says it itself");
eq(perUnitOf("Deductible: HK$2,000 per policy year", amt(2000), [], "Deductible").perUnit, "a year", "deductible per policy year");
eq(perUnitOf("Annual deductible HK$2,000", amt(2000), [], "Annual deductible").perUnit, "a year", "annual deductible label");
eq(perUnitOf("Excess: S$500 per claim", amt(500), [], "Excess").perUnit, "per claim", "excess per claim keeps its unit");
eq(perUnitOf("Co-payment cap S$3,000 per policy year", amt(3000), [], "Co-payment cap").perUnit, "a year", "co-pay cap");
eq(perUnitOf("Deductible: HK$2,000", amt(2000), [], "Deductible").perUnit, undefined, "no period printed: nothing");
eq(perUnitOf("Deductible HK$2,000; premium payable yearly", amt(2000), [], "Deductible").perUnit, undefined, "the premium's period");
eq(perUnitOf("Death benefit S$20,000 a year", amt(20000), [], "Death benefit").perUnit, "a year", "a payout read as one sum keeps the period printed after it");
eq(perUnitOf("Rental vehicle excess S$500 per year", amt(500), [], "Rental vehicle excess").perUnit, "a year", "an excess the insurer pays, as printed");
eq(perUnitOf("Deductible: HK$2,000 per policy year", amt(2000, "lump_sum", "year"), [], "Deductible").perUnit, undefined, "a stored period is shown by shortFigure");
const ded = (period: string | null, perUnit?: string) => ({ benefit: "Deductible", section: null, pays: "amount", figure: amt(2000, "lump_sum", period), qualifier: null, fromDay: null, maxDays: null, conditions: [], ...(perUnit ? { perUnit } : {}) }) as never;
eq(shortFigure(ded(null, "a year")).text, "HK$2,000 a year", "deductible shows a year");
eq(shortFigure(ded("year")).text, "HK$2,000 a year", "stored period on an own share is shown");
eq(shortFigure(ded(null)).text, "HK$2,000", "none: unchanged");
// TE2 on #996: a limit the reader left with no period takes the one printed for that figure (checkReading), only when one is.
{
  const page = (line: string) => ["Willow Health (fictitious)", "HOSPITAL PLAN - POLICY SCHEDULE", "Insured person: Amira Chen", "Plan sum insured HK$500,000", "Benefit\tLimit", line].join("\n");
  const read = (line: string, value: number, period: string | null = null) => checkReading({ id: "00000000-0000-4000-8000-0000000000a1", name: "Schedule", readable: true, pages: [{ page: 1, text: page(line) }] },
    { document: { kind: "personal_proof", product: "Willow Hospital Plan", insurer: "Willow Health", namedPeople: ["Amira Chen"], plan: null, periodFrom: null, periodTo: null },
      covers: [{ person: "Amira Chen", product: "Willow Hospital Plan", cover: "Willow Hospital Plan", plan: null, riderOf: null, policyNumber: null, premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: 500000, quote: "Plan sum insured HK$500,000" }],
      benefits: [{ section: null, column: null, benefit: line.split("\t")[0], pays: "up_to", value, period, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: line }] } as never);
  const per = (r: ReturnType<typeof read>) => { const b = r.benefits[0] as { period?: string | null; pays?: string } | undefined; return b ? `${b.pays}:${b.period ?? "none"}` : "dropped"; };
  eq(per(read("Hospital and surgical\tUp to HK$300,000 a year", 300000)), "up_to:year", "printed a year, reader left none");
  eq(per(read("Outpatient\tUp to HK$20,000 per policy year", 20000)), "up_to:year", "per policy year");
  eq(per(read("Annual limit\tHK$40,000", 40000)), "up_to:year", "a row named Annual limit");
  eq(per(read("Annual health screening\tUp to HK$2,000", 2000)), "up_to:none", "annual names the screening, not the limit");
  eq(per(read("Physiotherapy\tUp to HK$5,000", 5000)), "up_to:none", "none printed");
  eq(per(read("Room\tUp to HK$5,000 per year of age", 5000)), "up_to:none", "per year of age");
  eq(per(read("Room\tUp to HK$3,000 monthly", 3000, "year")), "up_to:none", "the reader's period not printed: dropped, never swapped");
}
const chk = readFileSync("lib/benefit-table/check.ts", "utf8");
assert.match(chk, /pays === "up_to" && limitPeriodPrinted\(b\.period!, ownRow\.text \?\? source\.excerpt, value\)/); checks++;
// Critic on #1529: a unit is not cut short at a line break or a comma, whether the quote holds both lines or only the first.
const VAL = { kind: "printed", amount: 1500, currency: "SGD", unit: "up_to" } as never;
for (const [u, below, want] of [
  ["per person", "aged 70+", undefined], ["per person", "(maximum S$5,000 per family)", undefined], ["per article", "up to S$5,000 in all", undefined],
  ["per article", "Up to S$5,000 in all", undefined], ["per person,", "aged 70 and above", undefined],
  ["per person, aged 70 and above", "", undefined], ["per article, limited to 3 articles", "", undefined], ["per pair or set, limited to 3", "", undefined],
  ["per person", "Baggage: up to S$800", "per person"], ["per article", "Baggage: up to S$800", "per article"], ["(per article).", "3. Baggage S$800", "per article"], ["per person", "", "per person"],
] as const) {
  eq(perUnitOf(`Valuables: up to S$1,500 ${u}`, VAL, [], "Valuables", below).perUnit, want, `${u} / ${below}, next line apart`);
  eq(perUnitOf(`Valuables: up to S$1,500 ${u}\n${below}`, VAL, [], "Valuables").perUnit, want, `${u} / ${below}, both lines quoted`);
}
// Wired: assemble sets it from the row's own printed line, unless a condition already says it.
const src = readFileSync("lib/benefit-table/assemble.ts", "utf8");
assert.match(src, /\.\.\.perUnitOf\(b\.rowText \?\? b\.source\.excerpt, figure, b\.conditions, b\.benefit, b\.nextLine\)/); checks++;
assert.match(src, /!conditions\.some\(\(c\) => c\.toLowerCase\(\)\.includes\(unit\.toLowerCase\(\)\)\)/); checks++;
console.log(`per-unit-test: ${checks} checks passed`);
