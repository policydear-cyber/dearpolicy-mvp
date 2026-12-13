/** Fresh review, 13 Dec 2026: a status the schedule prints on a cover's own row ("Manual Lapse") was read by nothing, so a
 * lapsed rider showed as ordinary cover. This suite pins what counts as such a status and, as carefully, what never does.
 * Made-up rows; no model key, database or network.
 *   npm run -s benefit-table:row-status-test */
import assert from "node:assert/strict";
import { notInForceOnPage, notInForceStatus } from "@/lib/benefit-table/row-status";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("a status cell on the cover's own row is read in the document's own words", () => {
  assert.equal(notInForceStatus("Accident Death rider\tManual Lapse\t10,000.00\t1.53\t23-Nov-2013\t23-Nov-2038"), "Manual Lapse");
  assert.equal(notInForceStatus("Medical Refund rider\tLapsed\t1,000.00\t2.13"), "Lapsed");
  assert.equal(notInForceStatus("Income rider\tTERMINATED\t5,000.00\t12.00"), "TERMINATED");
  assert.equal(notInForceStatus("Hospital Cash\tCancelled\tS$100\tS$33.00"), "Cancelled");
  assert.equal(notInForceStatus("Hospital Cash\tCanceled\tS$100\tS$33.00"), "Canceled");
  assert.equal(notInForceStatus("Term rider\tSurrendered\tUS$50,000\tUS$20.00"), "Surrendered");
  assert.equal(notInForceStatus("Term rider\tNot In Force\tRM 50,000\tRM 20.00"), "Not In Force");
  assert.equal(notInForceStatus("Term rider\tAuto Lapse\t50,000\t20.00"), "Auto Lapse");
  assert.equal(notInForceStatus("Term rider\tPolicy  Lapsed\t50,000\t20.00"), "Policy Lapsed", "inner spaces tidied");
  // The status may sit in any cell but the first, also last.
  assert.equal(notInForceStatus("Term rider\t50,000\t20.00\tLapsed"), "Lapsed");
  // A row laid out with runs of spaces instead of tabs.
  assert.equal(notInForceStatus("Accident Death rider    Manual Lapse    10,000.00    1.53"), "Manual Lapse");
  // A quote of several lines: the row that carries the status.
  assert.equal(notInForceStatus("Benefit\tStatus\tSum assured\tPremium\nAccident Death rider\tManual Lapse\t10,000.00\t1.53"), "Manual Lapse");
});

test("a cover that is in force, or whose row prints no status, has none", () => {
  for (const row of ["Cashless Rider\tInactive\t13,500.00\t101.95", "Bonus Rider\tWithdrawn\t13,500.00\t101.95", "Lantern Cash Plus\tIn Force\t13,500.00\t101.95\t0.00", "Lantern Cash Plus\tInforce\t13,500.00\t101.95", "Lantern Cash Plus\tActive\t13,500.00\t101.95", "Lantern Cash Plus\tPaid Up\t13,500.00\t0.00",
    "Lantern Cash Plus\tPremium Holiday\t13,500.00\t0.00", "Flexi Protect basic plan\tS$100,000\tS$150.00", "", null, undefined])
    assert.equal(notInForceStatus(row), null, String(row));
});

test("a word in a name, a feature or a sentence is never a status", () => {
  for (const row of [
    // The cover's own name, always the first cell.
    "Lapsed Premium Protector\tIn Force\t10,000.00\t1.53", "Cancelled\t10,000.00\t1.53",
    // Policy features and benefit names that contain the words.
    "No Lapse Privilege\tIncluded\t10,000.00", "Rider\tNo Lapse Guarantee\t10,000.00\t1.53", "Travel\tTrip Cancellation\tS$5,000\tS$12.00", "Plan\tSurrender Value\t3,200.00\t0.00",
    "Plan\tPremium waived on termination of employment\t10,000.00\t1.53", "Plan\tCover ceases at age 75\t10,000.00\t1.53", "Plan\tLapse date\t10,000.00\t23-Nov-2038",
    // A sentence, not a table row.
    "This rider will lapse if the premium is not paid within the grace period.", "The policy was terminated", "Lapsed",
    // Two cells only: not a table row with a status column.
    "Accident Death rider\tLapsed",
    // A printed date or expiry is a date, never a status (DC, 31 Oct).
    "Travel Single Trip\tExpired\t01 Jan 2024\t10 Jan 2024", "Term rider\tExpiry 23-Nov-2038\t50,000\t20.00", "Term rider\tMatured\t50,000\t0.00"])
    assert.equal(notInForceStatus(row), null, row);
});

test("the status is read from the page's own line: a located excerpt has lost its cells", () => {
  const PAGE = ["LANTERN CASH PLUS - POLICY SCHEDULE", "Benefit\tStatus\tSum assured\tPremium", "Lantern Cash Plus\tIn Force\t13,500.00\t101.95", "Accident Death rider\tManual Lapse\t10,000.00\t1.53\t23-Nov-2038",
    "Medical Refund rider\tIn Force\t1,000.00\t2.13", "This rider will lapse if the premium is not paid within 30 days."].join("\n");
  // The excerpt as the checker holds it: one space between cells. Alone it shows no cells, so it says nothing.
  const collapsed = "Accident Death rider Manual Lapse 10,000.00 1.53 23-Nov-2038";
  assert.equal(notInForceStatus(collapsed), null, "a collapsed excerpt is not a table row");
  assert.equal(notInForceOnPage(PAGE, collapsed), "Manual Lapse");
  // An excerpt that is only part of the row still finds its row.
  assert.equal(notInForceOnPage(PAGE, "Accident Death rider Manual Lapse 10,000.00"), "Manual Lapse");
  // Rows in force, and the sentence about lapsing, give none.
  assert.equal(notInForceOnPage(PAGE, "Lantern Cash Plus In Force 13,500.00 101.95"), null);
  assert.equal(notInForceOnPage(PAGE, "Medical Refund rider In Force 1,000.00 2.13"), null);
  assert.equal(notInForceOnPage(PAGE, "This rider will lapse if the premium is not paid within 30 days."), null);
  // An excerpt that is not on the page, is empty, or is too short to place on one row: none.
  assert.equal(notInForceOnPage(PAGE, "Hospital Cash rider Lapsed 5,000.00 3.00"), null);
  assert.equal(notInForceOnPage(PAGE, ""), null); assert.equal(notInForceOnPage(PAGE, null), null); assert.equal(notInForceOnPage(null, collapsed), null);
  assert.equal(notInForceOnPage(PAGE, "Lapse"), null); assert.equal(notInForceOnPage(PAGE, "10,000"), null);
  // The reader's quote cannot make a status: here its words are on the page only as a sentence, whatever cells the quote had.
  assert.equal(notInForceOnPage("Plan summary\nAccident rider will lapse 10,000.00 after 30 days unpaid", "Accident rider\twill lapse\t10,000.00"), null);
});
test("the same row printed twice with different statuses names no status; printed twice the same, it does", () => {
  const twice = ["Accident Death rider\tManual Lapse\t10,000.00\t1.53", "Accident Death rider\tIn Force\t10,000.00\t1.53"];
  assert.equal(notInForceOnPage(twice.join("\n"), "Accident Death rider"), null, "the excerpt fits both rows, and they disagree");
  assert.equal(notInForceOnPage(twice.join("\n"), "Accident Death rider Manual Lapse 10,000.00 1.53"), "Manual Lapse", "an excerpt that fits only its own row");
  assert.equal(notInForceOnPage([twice[0], "Summary of riders", twice[0]].join("\n"), "Accident Death rider Manual Lapse"), "Manual Lapse");
  assert.equal(notInForceOnPage(["Accident Death rider\tManual Lapse\t10,000.00\t1.53", "Accident Death rider\tTerminated\t10,000.00\t1.53"].join("\n"), "Accident Death rider"), null, "two different statuses");
});

test("a status with a date, a bracket or a reason after it, or beside another script, is still the status (TE pr725 F2)", () => {
  for (const [cell, want] of [["Lapsed 01/03/2025", "Lapsed 01/03/2025"], ["Lapsed - non payment", "Lapsed - non payment"], ["Terminated (death)", "Terminated (death)"], ["Fully Surrendered", "Fully Surrendered"],
    ["失效 Lapsed", "Lapsed"], ["Lapsed 失效", "Lapsed"], ["Lapsed / 失效", "Lapsed"], ["终止 Terminated", "Terminated"]] as const)
    assert.equal(notInForceStatus(`Accident Rider\t${cell}\t10,000.00`), want, cell);
  // More words after the status are a name or a sentence, never a status; "Suspended" and "Reinstated" are not read.
  for (const cell of ["Cancelled flights", "Lapse benefit", "Lapse notice", "Reinstated after lapse", "Terminated employment cover", "Suspended", "Reinstated", "Revived", "Non-cancellable", "失效"])
    assert.equal(notInForceStatus(`Accident Rider\t${cell}\t10,000.00`), null, cell);
});

test("a row with its cells one space apart: read only on a page that prints a status for each row, straight after the cover's own name (TE pr725 F2)", () => {
  const HEAD = "Benefit Status Sum assured Premium", PLAN = "Lantern Cash Plus In Force 13,500.00 101.95", ROW = "Accident Rider Manual Lapse 10,000.00 1.53";
  const on = (lines: string[], row: string, names: string[]) => notInForceOnPage(lines.join("\n"), row, names);
  assert.equal(on([HEAD, PLAN, ROW], ROW, ["Accident Rider"]), "Manual Lapse");
  // Either sign of a status column is enough: the heading, or another row in force.
  assert.equal(on([HEAD, ROW], ROW, ["Accident Rider"]), "Manual Lapse");
  assert.equal(on([PLAN, ROW], ROW, ["Accident Rider"]), "Manual Lapse");
  // A name the page prints with no spaces is the same name; a currency before the figure is still a figure.
  assert.equal(on([PLAN, "AccidentDeath&DismembermentIII Manual Lapse 10,000.00 1.53"], "AccidentDeath&DismembermentIII Manual Lapse 10,000.00 1.53", ["Accident Death & Dismemberment III"]), "Manual Lapse");
  assert.equal(on([PLAN, "Accident Rider Lapsed S$10,000.00"], "Accident Rider Lapsed S$10,000.00", ["Accident Rider"]), "Lapsed");
  // No sign of a status column on the page: a word before a figure is not read.
  assert.equal(on(["LANTERN CASH PLUS", ROW], ROW, ["Accident Rider"]), null);
  // Not straight after the cover's own name, or no name known: a word of a sentence or of a benefit's name.
  assert.equal(on([HEAD, PLAN, "Accident Rider Reinstated after lapse 10,000.00"], "Accident Rider Reinstated after lapse 10,000.00", ["Accident Rider"]), null);
  assert.equal(on([HEAD, PLAN, "Trip Terminated 5,000.00"], "Trip Terminated 5,000.00", ["Voyager Travel Plan"]), null);
  assert.equal(on([HEAD, PLAN, ROW], ROW, []), null);
  // In force, and the looser words, are never read this way.
  assert.equal(on([HEAD, PLAN, "Accident Rider In Force 10,000.00"], "Accident Rider In Force 10,000.00", ["Accident Rider"]), null);
  assert.equal(on([HEAD, PLAN, "Accident Rider Cancelled 10,000.00"], "Accident Rider Cancelled 10,000.00", ["Accident Rider"]), null);
  // What follows must be a money figure, never a word or a bare whole number (Critic, PR 725).
  for (const [row, name] of [["Critical Illness Rider Terminated at 65 100,000", "Critical Illness Rider"], ["Premium Waiver Lapsed 12 months of premiums", "Premium Waiver"], ["Accident Rider Lapse 30 days grace period applies", "Accident Rider"]])
    assert.equal(on([HEAD, PLAN, row], row, [name]), null, row);
  assert.equal(on([HEAD, PLAN, "Accident Rider Lapsed SGD 10,000"], "Accident Rider Lapsed SGD 10,000", ["Accident Rider"]), "Lapsed");
  assert.equal(on([HEAD, PLAN, "Accident Rider Lapsed 1,000"], "Accident Rider Lapsed 1,000", ["Accident Rider"]), "Lapsed");
  assert.equal(on([HEAD, PLAN, "Accident Rider Lapsed 250.00 1.53"], "Accident Rider Lapsed 250.00 1.53", ["Accident Rider"]), "Lapsed");
  // Capital letters that are not a currency, and a number with a unit, are not a money figure (TE pr725 F4).
  const CAPS = ["BENEFIT STATUS SUM ASSURED PREMIUM", "BASIC PLAN IN FORCE 100,000.00 50.00"];
  for (const row of ["CRITICAL ILLNESS RIDER TERMINATED AT 65 100,000", "CRITICAL ILLNESS RIDER LAPSED IN 2025 10,000", "CRITICAL ILLNESS RIDER TERMINATED AT 65", "CRITICAL ILLNESS RIDER TERMINATED BY 12 MONTHS NOTICE",
    "CRITICAL ILLNESS RIDER TERMINATED IN 5 YEARS", "CRITICAL ILLNESS RIDER NOT IN FORCE TO 65", "CRITICAL ILLNESS RIDER SURRENDERED TO 5,000", "CRITICAL ILLNESS RIDER LAPSED NO 5,000", "CRITICAL ILLNESS RIDER TERMINATED PA 5,000"])
    assert.equal(on([...CAPS, row], row, ["CRITICAL ILLNESS RIDER"]), null, row);
  for (const row of ["Accident Rider Terminated FY 2025", "Accident Rider Terminated Q3 2025", "Accident Rider Lapse 1,000 days", "Accident Rider Lapsed B2B 10,000", "Accident Rider Lapsed 3,000.00 months", "Accident Rider Expired 1,000.00"])
    assert.equal(on([HEAD, PLAN, row], row, ["Accident Rider"]), null, row);
  // A schedule in capitals is read like any other; known currency codes and signs count.
  assert.equal(on([...CAPS, "CRITICAL ILLNESS RIDER MANUAL LAPSE 10,000.00 1.53"], "CRITICAL ILLNESS RIDER MANUAL LAPSE 10,000.00 1.53", ["Critical Illness Rider"]), "MANUAL LAPSE");
  for (const fig of ["SGD 10,000", "RM 5,000", "S$1,000", "US$ 2,500.00", "HK$80,000", "$500"]) assert.equal(on([HEAD, PLAN, `Accident Rider Surrendered ${fig}`], `Accident Rider Surrendered ${fig}`, ["Accident Rider"]), "Surrendered", fig);
  // A unit in any case, and a currency with a lone digit, are not money (TE pr725 retest A).
  for (const row of ["Accident Rider LAPSED 5,000 DAYS", "Accident Rider LAPSED S$ 5 YEARS", "Accident Rider LAPSED SGD 5 YEARS", "Accident Rider TERMINATED CAD 5", "Accident Rider Lapsed S$ 500 Years", "Accident Rider Lapsed 10000", "Accident Rider Lapsed 1,000km radius", "Accident Rider LAPSED SGD 12,000 %", "Accident Rider Lapsed 5,000.00 % of premium"])
    assert.equal(on([HEAD, PLAN, row], row, ["Accident Rider"]), null, row);
  // A currency before digits with no commas is still a figure, for the row and for the sign of a status column (retest B).
  for (const fig of ["S$10000", "SGD 10000", "$10000.00", "RM10000", "S$50.00", "$500"]) assert.equal(on([HEAD, PLAN, `Accident Rider Lapsed ${fig}`], `Accident Rider Lapsed ${fig}`, ["Accident Rider"]), "Lapsed", fig);
  assert.equal(on(["Lantern Cash Plus In Force SGD 13500", ROW], ROW, ["Accident Rider"]), "Manual Lapse");
  // The sign of a status column needs a figure too, and a name of a letter or two places nothing.
  assert.equal(on(["This policy is In Force at age 65", ROW], ROW, ["Accident Rider"]), null);
  assert.equal(on([HEAD, PLAN, "AD Lapsed 1,000.00"], "AD Lapsed 1,000.00", ["AD"]), null);
  assert.equal(on([HEAD, PLAN, "ADDR Lapsed 1,000.00"], "ADDR Lapsed 1,000.00", ["ADDR"]), "Lapsed");
  // No figure after it: not a row of the table.
  assert.equal(on([HEAD, PLAN, "Accident Rider Manual Lapse"], "Accident Rider Manual Lapse", ["Accident Rider"]), null);
});

console.log(`benefit-table row status: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
