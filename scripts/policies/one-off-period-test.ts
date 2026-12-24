/** A premium paid once says the period it is for on Premiums (TE2 round 105 #2: "S$310.00 for 26 months" read only "paid
 * once"). Its record's own printed period, else its document's cover period, never one end from each; nothing when neither
 * is printed. Made-up values; no database, no network, no model.
 *   node --import tsx scripts/policies/one-off-period-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { oneOffPeriodWords } from "@/lib/format/one-off-period";

let n = 0;
const ok = (fn: () => void) => { fn(); n++; };
ok(() => assert.equal(oneOffPeriodWords({ period_start: "2026-02-01", period_end: "2028-03-31" }), "for 1 February 2026 to 31 March 2028"));
ok(() => assert.equal(oneOffPeriodWords({ payment_date: "2015-03-01" }), "on 1 March 2015", "no period: the date it was paid (TE2 round 129 #4)"));
ok(() => assert.equal(oneOffPeriodWords({ period_start: "2026-02-01", payment_date: "2015-03-01" }), null, "one period end printed: no date mixed in"));
ok(() => assert.equal(oneOffPeriodWords({ document_start: "2026-02-01", document_end: "2028-03-31" }), "for 1 February 2026 to 31 March 2028", "the document's cover period when the record prints none"));
ok(() => assert.equal(oneOffPeriodWords({ period_start: "2026-02-01", period_end: "2026-02-14", document_start: "2026-01-01", document_end: "2028-03-31" }), "for 1 February 2026 to 14 February 2026", "the record's own period wins"));
ok(() => assert.equal(oneOffPeriodWords({ period_start: "2026-02-01", document_start: "2026-01-01", document_end: "2028-03-31" }), null, "never one end from the record and one from the document"));
ok(() => assert.equal(oneOffPeriodWords({}), null));
ok(() => assert.equal(oneOffPeriodWords({ period_start: "2028-03-31", period_end: "2026-02-01" }), null, "an end before its start is not shown"));
ok(() => assert.equal(oneOffPeriodWords({ period_start: "2026-02-01T00:00:00Z", period_end: "2028-03-31T00:00:00Z" }), "for 1 February 2026 to 31 March 2028"));
const page = readFileSync("app/records/page.tsx", "utf8");
ok(() => assert.match(page, /\{oneOffPeriodWords\(item\)\?`paid once, \$\{oneOffPeriodWords\(item\)\}`:"paid once"\}/));
console.log(`one-off-period-test: ${n} passed`);
