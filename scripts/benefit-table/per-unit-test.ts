/** A limit printed with its unit ("Up to S$25,000 per disability", "S$2,000 per accident") keeps that unit on Coverage: it
 * says what the limit is for (TE2 on PR 983: shown as "Up to S$25,000" alone). Made-up rows; no database, model or network.
 *   npm run -s benefit-table:per-unit-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { printedPerUnit } from "../../lib/benefit-table/per-unit";
import { shortFigure } from "../../lib/benefit-table/headline";

let checks = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.equal(a, b, m); checks++; };
eq(printedPerUnit("Group Hospital and Surgical\tUp to S$25,000 per disability", 25000), "per disability", "per disability");
eq(printedPerUnit("Medical bills S$2,000 per accident", 2000), "per accident", "per accident");
eq(printedPerUnit("Ambulance Cost up to S$500 per incident", 500), "per incident", "per incident");
eq(printedPerUnit("Dental S$800 (per visit)", 800), "per visit", "in brackets");
eq(printedPerUnit("Outpatient S$1,500 any one illness", 1500), "any one illness", "any one");
eq(printedPerUnit("Surgical S$10,000 Per   Surgery", 10000), "Per Surgery", "spacing, own case");
// Not a unit, not right after the figure, another figure, or printed twice: nothing.
eq(printedPerUnit("Hospital cash S$100 per day", 100), null, "a day is the figure's period, shown elsewhere");
eq(printedPerUnit("Death S$100,000 payable to the estate per policy terms", 100000), null, "not right after");
eq(printedPerUnit("Child S$5,000 per child", 5000), null, "who it is for is the per-person/per-child rules' job");
eq(printedPerUnit("Plan A S$2,000 per accident  Plan B S$2,000 per illness", 2000), null, "printed twice: which unit is unknown");
eq(printedPerUnit("Medical bills S$3,000 per accident", 2000), null, "another figure");
eq(printedPerUnit(null, 2000), null, "no text"); eq(printedPerUnit("S$2,000 per accident", null), null, "no amount");
// Shown with the figure on Coverage, Home tiles and claim lines (shortFigure); never on a period or a share.
const row = (unit: "up_to" | "lump_sum" | "per_day", perUnit?: string) => ({ benefit: "Medical bills", section: null, pays: "up_to", figure: { kind: "printed", amount: 2000, currency: "SGD", unit },
  qualifier: null, fromDay: null, maxDays: null, conditions: [], ...(perUnit ? { perUnit } : {}) }) as never;
eq(shortFigure(row("up_to", "per accident")).text, "Up to S$2,000 per accident", "up to");
eq(shortFigure(row("lump_sum", "per disability")).text, "S$2,000 per disability", "lump sum");
eq(shortFigure(row("up_to")).text, "Up to S$2,000", "none: unchanged");
eq(shortFigure(row("per_day", "per accident")).text, "S$2,000 a day", "per day keeps its own words");
// Wired: assemble sets it from the row's own printed line, unless a condition already says it.
const src = readFileSync("lib/benefit-table/assemble.ts", "utf8");
assert.match(src, /\.\.\.perUnitOf\(b\.rowText \?\? b\.source\.excerpt, figure, b\.conditions\)/); checks++;
assert.match(src, /!conditions\.some\(\(c\) => c\.toLowerCase\(\)\.includes\(unit\.toLowerCase\(\)\)\)/); checks++;
console.log(`per-unit-test: ${checks} checks passed`);
