// TE2 round 109 #1, #3: two documents just uploaded and still being read showed "Document · End date not printed · Why
// no date?" on Home and "No end, premium or maturity date was found in Document" on Life stages, of documents nobody had
// read yet. A policy printing no date whose every document is still being read is left out of the policy dates.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stillBeingRead } from "../../lib/policies/policy-dates-load";

const waiting = new Set(["d1", "d2"]);
assert.equal(stillBeingRead({ state: "no_date", documentIds: ["d1"] }, waiting), true);
assert.equal(stillBeingRead({ state: "no_date", documentIds: ["d1", "d2"] }, waiting), true);
// One of its documents is read: what it printed (or did not) stands.
assert.equal(stillBeingRead({ state: "no_date", documentIds: ["d1", "d3"] }, waiting), false);
// A date found is never hidden, even while another copy is being read.
assert.equal(stillBeingRead({ state: "until", documentIds: ["d1"] }, waiting), false);
assert.equal(stillBeingRead({ state: "renewal_due", documentIds: ["d1"] }, waiting), false);
assert.equal(stillBeingRead({ state: "no_date", documentIds: [] }, waiting), false);
assert.equal(stillBeingRead({ state: "no_date", documentIds: ["d1"] }, new Set()), false);
const load = readFileSync("lib/policies/policy-dates-load.ts", "utf8");
assert.ok(load.includes("for (const d of built.documents ?? []) if (STILL_READING.has(d.state)) waiting.add(d.id);"));
assert.ok(load.includes(".filter((p) => !stillBeingRead(p, waiting));"));
console.log("dates while reading: 9 checks passed");
