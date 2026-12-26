// TE2 round 109 #1, #3: two documents just uploaded and still being read showed "Document · End date not printed · Why
// no date?" on Home and "No end, premium or maturity date was found in Document" on Life stages, of documents nobody had
// read yet. A policy printing no date whose every document is still being read is left out of the policy dates.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stillBeingRead } from "../../lib/policies/policy-dates-load";
import { moreBeingReadLine, readingDatesLine } from "../../lib/format/read-no-dates";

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
assert.ok(load.includes("const policies = dated.filter((p) => !stillBeingRead(p, waiting));"));
// Life stages says the policies are being read, never "No policies on file… Upload" (TE2 on #1287).
assert.ok(load.includes("const reading = dated.length - policies.length;"));
assert.equal(readingDatesLine("Jonathan", 1), "Jonathan’s policy is still being read. Its dates show here once it is read.");
assert.equal(readingDatesLine("Jonathan", 2), "Jonathan’s 2 policies are still being read. Their dates show here once they are read.");
const route = readFileSync("app/api/policies/life-stages/route.ts", "utf8"), page = readFileSync("app/life-stages/page.tsx", "utf8");
// The count is sent whether or not other policies are shown: a policy still being read is never just missing (TE2 round 147 #4).
assert.ok(route.includes("const reading = loaded.reading ?? 0;") && route.includes("...stages, onFile, reading }"));
assert.equal(moreBeingReadLine("Ramesh", 1), "Another policy of Ramesh’s is still being read. Its dates show here once it is read.");
assert.equal(moreBeingReadLine("Ramesh", 3), "3 more of Ramesh’s policies are still being read. Their dates show here once they are read.");
// Still being read comes before "No other policies to show", which is untrue while one is being read; beside an ended
// policy named above it is "another policy".
assert.ok(page.includes(': data.reading ? <span data-testid="life-still-reading">{namedAbove ? moreBeingReadLine(data.member!.name ?? "this person", data.reading) : readingDatesLine(data.member!.name ?? "This person", data.reading)}</span> : namedAbove ? <>No other policies to show for'));
// An ended policy named above ("Not shown: …") counts as named: never "no end date could be confirmed" beside its own end (TE2 on #1464).
assert.ok(page.includes("const namedAbove = renewalDue.length + notRenewed.length + (data.ended ?? []).length + (data.tripsOver ?? []).length > 0;"));
assert.ok(page.indexOf(": namedAbove ? <>No other policies to show for") > 0 && page.indexOf(": namedAbove ? <>No other policies to show for") < page.indexOf('data-testid="life-read-no-dates"'));
assert.ok(page.indexOf('data-testid="life-still-reading"') < page.indexOf("No other policies to show for"));
// Beside policies that are shown or named, the rest still being read is said once.
assert.ok(page.includes('{!!data.reading && (!!policies.length || !!noDates.length || !!maturing.length) && <p className="muted" data-testid="life-more-reading">{moreBeingReadLine(data.member!.name ?? "this person", data.reading)}</p>}'));
// A policy still being read is checked for the insurer's letter (surrendered, cancelled) BEFORE it is left out as unread:
// its premium must not count while its schedule is read (TE2 on PR 1351). An ended policy is never "still being read".
assert.ok(load.includes('const passed = dated.filter((p) => !p.severalPolicies && p.state !== "ended");'));
assert.ok(load.indexOf('p.state = "ended"; p.endedPrinted') > 0 && load.indexOf('p.state = "ended"; p.endedPrinted') < load.indexOf("const policies = dated.filter((p) => !stillBeingRead(p, waiting));"));
assert.equal(stillBeingRead({ state: "ended", documentIds: ["d1"] }, waiting), false);
console.log("dates while reading: 22 checks passed");
