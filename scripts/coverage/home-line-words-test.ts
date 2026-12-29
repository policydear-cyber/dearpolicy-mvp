/** Home's amount keeps the words its own line prints beside it, or gives none (Critic on #1625: "S$3,000 a month" for a line
 * that says "only for accidents"). Pure: no database, model or network. */
import { mkdtempSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
import { categoryRows, tableDisplay, tileRows } from "@/lib/coverage/table-figures";
import type { SummaryRow } from "@/lib/benefit-table/headline";

type Row = SummaryRow & { coverKey: string };
const income = (more: Partial<Row> = {}): Row => ({ coverKey: "a", benefit: "Disability income", section: null, pays: "per_period", qualifier: null, fromDay: null, maxDays: null, conditions: [],
  figure: { kind: "printed", amount: 3000, currency: "SGD", unit: "per_period", period: "month" }, ...more } as Row);
const cash = (more: Partial<Row> = {}): Row => income({ benefit: "Hospital cash", pays: "per_day", figure: { kind: "printed", amount: 150, currency: "MYR", unit: "per_day" } as Row["figure"], ...more });
const home = (category: string, rows: Row[]) => tableDisplay(tileRows(categoryRows(category, rows)));
let passed = 0; const failures: string[] = [];
const test = (name: string, run: () => void) => { try { run(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("the line's own words stand beside the figure", () => {
  for (const [line, words] of [["S$3,000 a month, only for accidents", "only for accidents"], ["S$3,000 a month after 90 days off work", "after 90 days off work"], ["Up to S$3,000 per month or 75% of salary, whichever is lower", "or 75% of salary, whichever is lower"], ["S$3,000 monthly (max 24 months)", "(max 24 months)"]])
    assert.equal(home("Disability Income", [income({ besideAmount: line })]), `S$3,000 a month · ${words}`);
  assert.equal(home("Hospital Cash", [cash({ besideAmount: "RM 150 a day, double in ICU", conditions: ["max 6 claims"] })]), "MYR 150 a day · double in ICU · max 6 claims");
});
test("the figure keeps the currency the row was given, whatever the line prints (Critic on #1626)", () => {
  for (const line of ["$3,000 a month, only for accidents", "3,000 a month, only for accidents", "SGD 3,000 per month, only for accidents"]) assert.equal(home("Disability Income", [income({ besideAmount: line })]), "S$3,000 a month · only for accidents", line);
});
test("two papers that say the same, or one that is silent, give the words once", () => {
  const a = "S$3,000 a month until age 65";
  assert.equal(home("Disability Income", [income({ besideAmount: a }), income({ coverKey: "b", besideAmount: "SGD 3,000 per month until age 65." })]), "S$3,000 a month · until age 65");
  assert.equal(home("Disability Income", [income({ besideAmount: a }), income({ coverKey: "b" })]), "S$3,000 a month · until age 65");
  assert.equal(home("Disability Income", [income({ besideAmount: "S$3,000 a month, max 24 months", conditions: ["max 24 months"] })]), "S$3,000 a month · max 24 months");
});
test("words too long for a card, or that differ between documents, leave no amount", () => {
  assert.equal(home("Disability Income", [income({ besideAmount: "S$3,000 a month if you cannot do your own job for the first two years and any job after that" })]), null);
  assert.equal(home("Disability Income", [income({ besideAmount: "S$3,000 a month, only for accidents" }), income({ coverKey: "b", besideAmount: "S$3,000 a month until age 65" })]), null);
});
test("days the row already gives are not said twice", () => {
  const days = { fromDay: 4, maxDays: 180 }, plain = home("Hospital Cash", [cash(days)]);
  for (const besideAmount of ["RM 150 per day from day 4, up to 180 days", "RM 150 a day from the 4th day, for up to 180 days", undefined]) assert.equal(home("Hospital Cash", [cash({ ...days, besideAmount })]), plain, besideAmount);
  assert.equal(home("Hospital Cash", [cash({ ...days, besideAmount: "RM 150 per day from day 4, up to 180 days, double in ICU" })]), `${plain} · double in ICU`);
  assert.match(home("Hospital Cash", [cash({ ...days, besideAmount: "RM 150 per day from day 8, up to 180 days" })]) ?? "", /from day 8/);
});
test("a sum in millions keeps its words, however it is written (Critic on #1635)", () => {
  const death = (besideAmount: string) => home("Death", [income({ benefit: "Death benefit", pays: "amount", besideAmount, figure: { kind: "printed", amount: 1500000, currency: "SGD" } as Row["figure"] })]);
  for (const sum of ["S$1,500,000", "S$1.5 mil", "S$1.5 million", "S$1.5m"]) for (const words of ["until age 65", "if death is by accident"]) assert.equal(death(`${sum}, ${words}`), `S$1,500,000 · ${words}`, sum);
});
test("a plain amount is as before", () => { assert.match(home("Disability Income", [income()]) ?? "", /3,000 a month$/); });
if (failures.length) console.error(failures.join("\n"));
console.log(`home line words: ${passed} passed, ${failures.length} failed`);
// Isolate each child. Never forward ambient environment variables or arbitrary
// parent flags. Only the outer host needs tsx. Both guarded children use native loaders.
if (!failures.length) {
  const home = mkdtempSync(join(tmpdir(), "ordinary-check-"));
  try {
    const env = { PATH: dirname(process.execPath), HOME: home, PG_TEST_BINDIR: "/not-used",
      NODE_ENV: "test" as const, LANG: "C", LC_ALL: "C", TZ: "UTC" };
    const run = (suite: string, loader: string[]) => execFileSync(process.execPath, [
      "--unhandled-rejections=strict", "--import", "./scripts/reading-quality/daily-learning-pg-no-network.mjs",
      ...loader, "scripts/coverage/ordinary-suite.mjs", suite
    ], { env, stdio: "inherit" });
    run("proof", ["--experimental-transform-types", "--import",
      "./scripts/reading-quality/daily-learning-native-types.mjs"]);
    run("routes", ["--experimental-strip-types"]);
  } finally {
    rmdirSync(home);
  }
}
process.exit(failures.length ? 1 : 0);
