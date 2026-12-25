/** A daily or periodic figure its line prints as the most it pays keeps "up to" ("Room and board: up to S$500 a day" was
 * shown as "S$500 a day"; TE2 round 157). Made-up documents through the real check and table; no database, model or network.
 *   npm run benefit-table:most-a-day-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, figureText, printedAsMost, sectionKeyOf } from "../../lib/benefit-table/assemble";
import { checkReading } from "../../lib/benefit-table/check";
import { shortFigure, type SummaryRow } from "../../lib/benefit-table/headline";

let checks = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.equal(a, b, m); checks++; };
for (const line of ["Room and board: up to S$500 a day", "Room and board\tMax. S$500 per day", "Room and board, maximum of SGD 500 a day", "Room: not exceeding £500 a day", "Room: capped at RM 500 per day", "Room (up to $500 daily)", "Up to\nS$500 a day"])
  eq(printedAsMost(line, 500), true, line);
for (const line of ["Hospital cash: S$500 a day", "Hospital cash: S$500 a day, up to 60 days each policy year", "Up to 60 days, S$500 a day", "Hospital cash S$500 a day, up to S$500 a day in ICU", "Maximum 30 days\tS$500", "Room: up to S$1,500 a day"])
  eq(printedAsMost(line, 500), false, line);
eq(printedAsMost(null, 500), false, "no line");

const shown = (quote: string, pays: string, value: number, extra: object = {}) => {
  const id = "00000000-0000-4000-8000-000000000001", benefit = quote.split(":")[0];
  const cover = { person: "Hana Aziz", product: "Merlin Hospital Plan", cover: "Merlin Hospital Plan", plan: null, riderOf: null, policyNumber: null, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: "Insured person: Hana Aziz" };
  const b = { section: null, column: null, benefit, pays, value, period: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote, ...extra };
  const r = checkReading({ id, name: "Schedule.pdf", readable: true, pages: [{ page: 1, text: `Policy schedule\nMerlin Hospital Plan\nInsured person: Hana Aziz\n${quote}` }] } as never,
    { document: { kind: "personal_proof", product: "Merlin Hospital Plan", insurer: null, namedPeople: ["Hana Aziz"], plan: null, periodFrom: null, periodTo: null }, covers: [cover], benefits: [b] } as never);
  const t = assembleTable([r], [{ id: "p1", display_name: "Hana Aziz", documents: [id] }] as never, [{ section: sectionKeyOf(id, b as never), cover: coverKeyOf(cover as never), why: "test" }] as never);
  const row = t.people[0].rows[0];
  assert.ok(row, `${quote}: ${JSON.stringify(r.dropped)}`);
  return [shortFigure(row as unknown as SummaryRow).text, figureText(row.figure)].join(" | ");
};
eq(shown("Room and board: up to S$500 a day", "per_day", 500), "Up to S$500 a day | up to S$500 a day", "a daily limit");
eq(shown("Hospital cash: S$150 a day, up to 60 days each policy year", "per_day", 150, { maxDays: 60 }), "S$150 a day | S$150 a day", "a daily amount");
eq(shown("Income benefit: up to S$3,000 a month", "per_period", 3000, { period: "month" }), "Up to S$3,000 a month | up to S$3,000 a month", "a monthly limit");
console.log(`most a day: ${checks} checks passed`);
