// A rider's premium row is named after the rider the page names, never just "Rider" (TE2 round 137 #1: "Rider premium:
// S$420.00 per year" was stored as product "Rider" although the page prints "Rider: Bayleaf Co-pay Rider").
import assert from "node:assert/strict";
import { earlierRiderName, printedPremiumTable } from "@/lib/rag/ingest";

let n = 0;
const table = (text: string, plan: string | null = "Bayleaf Shield Plan A") => printedPremiumTable(text, 1200, plan).riders;
// Name and figure only; whether a row was named after the plan is checked on its own below.
const riders = (text: string, plan: string | null = "Bayleaf Shield Plan A") => table(text, plan).map(({ name, amount }) => ({ name, amount }));
const base = "Plan: Bayleaf Shield Plan A\nAnnual premium: S$1,200.00\n";
assert.deepEqual(riders(base + "Rider: Bayleaf Co-pay Rider (attached 1 Apr 2026)\nRider premium: S$420.00 per year"), [{ name: "Bayleaf Co-pay Rider", amount: 420 }]); n++;
assert.deepEqual(riders(base + "Rider name - Hospital Cash Rider\nAnnual rider premium: S$96.00"), [{ name: "Hospital Cash Rider", amount: 96 }]); n++;
// Two riders named: which one is not guessed; the plan's rider.
assert.deepEqual(riders(base + "Rider: Co-pay Rider\nRider: Hospital Cash Rider\nRider premium: S$420.00"), [{ name: "Rider of Bayleaf Shield Plan A", amount: 420 }]); n++;
// None named: the plan's rider.
assert.deepEqual(riders(base + "Rider premium: S$420.00 per year"), [{ name: "Rider of Bayleaf Shield Plan A", amount: 420 }]); n++;
// A label that names the rider keeps its own name, as before.
assert.deepEqual(riders(base + "Rider: Other Rider\nCo-pay Rider premium: S$420.00"), [{ name: "Co-pay Rider", amount: 420 }]); n++;
// "Rider: None" is no rider name; no plan name: the label as printed, as before.
assert.deepEqual(riders(base + "Rider: None\nRider premium: S$420.00", null), [{ name: "Rider", amount: 420 }]); n++;
assert.deepEqual(riders(base + "Rider: None\nRider premium: S$420.00"), [{ name: "Rider of Bayleaf Shield Plan A", amount: 420 }]); n++;
// Critic on #1332: a status is no name; a list is no one rider; one named rider never names one of two unnamed lines.
for (const v of ["Not selected", "Not attached", "Waived", "Optional", "Available on request", "Details below", "Hospital Cash Rider, Co-pay Rider", "Hospital Cash Rider and Co-pay Rider", "No rider attached", "Rider not selected", "Rider waived", "Rider details below", "Rider (if selected)"]) {
  assert.deepEqual(riders(base + "Rider: " + v + "\nRider premium: S$420.00"), [{ name: "Rider of Bayleaf Shield Plan A", amount: 420 }], v); n++;
}
assert.deepEqual(riders(base + "Riders: Hospital Cash Rider, Co-pay Rider\nRider premium: S$420.00"), [{ name: "Rider of Bayleaf Shield Plan A", amount: 420 }]); n++;
assert.deepEqual(riders(base + "Rider: Hospital Cash Rider\nRider premium: S$420.00\nRider premium: S$150.00"),
  [{ name: "Rider of Bayleaf Shield Plan A (S$420.00)", amount: 420 }, { name: "Rider of Bayleaf Shield Plan A (S$150.00)", amount: 150 }]); n++;
// TE2 LOW on #1332: a row named after the plan is marked, so a renewal can take the rider name its schedule printed.
const flags = (text: string, plan: string | null = "Bayleaf Shield Plan A") => table(text, plan).map((r) => r.namedAfterPlan === true);
assert.deepEqual(flags(base + "Rider premium: S$420.00 per year"), [true]); n++;
assert.deepEqual(flags(base + "Rider: Bayleaf Co-pay Rider\nRider premium: S$420.00"), [false]); n++;
assert.deepEqual(flags(base + "Co-pay Rider premium: S$420.00"), [false]); n++;
assert.deepEqual(flags(base + "Rider premium: S$420.00", null), [false]); n++;
assert.deepEqual(flags(base + "Rider premium: S$420.00\nRider premium: S$150.00"), [true, true]); n++;
const one = table(base + "Rider premium: S$468.00 per year");
assert.equal(earlierRiderName(one, ["Bayleaf Co-pay Rider"]), "Bayleaf Co-pay Rider"); n++;
assert.equal(earlierRiderName(one, ["Bayleaf Co-pay Rider", "bayleaf  co-pay rider", null]), "Bayleaf Co-pay Rider"); n++;
// Two different riders on the schedule, or none named: no guess.
assert.equal(earlierRiderName(one, ["Bayleaf Co-pay Rider", "Hospital Cash Rider"]), null); n++;
assert.equal(earlierRiderName(one, []), null); n++;
// A plan-named row, a bare "Rider", a status or a name without its own word before "rider" never names it.
assert.equal(earlierRiderName(one, ["Rider of Bayleaf Shield Plan A"]), null); n++;
assert.equal(earlierRiderName(one, ["Rider"]), null); n++;
assert.equal(earlierRiderName(one, ["Rider Plus"]), null); n++;
assert.equal(earlierRiderName(one, ["Bayleaf Shield Plan A"]), null); n++;
assert.equal(earlierRiderName(one, ["Rider of Bayleaf Shield Plan A", "Bayleaf Co-pay Rider"]), "Bayleaf Co-pay Rider"); n++;
// Two unnamed rows on the renewal: which is which is unknown, so neither takes the name.
assert.equal(earlierRiderName(table(base + "Rider premium: S$420.00\nRider premium: S$150.00"), ["Bayleaf Co-pay Rider"]), null); n++;
// A row the page already names, or no plan-named row: nothing to reuse.
assert.equal(earlierRiderName(table(base + "Rider: Hospital Cash Rider\nRider premium: S$420.00"), ["Bayleaf Co-pay Rider"]), null); n++;
console.log(`rider-premium-name-test: ${n} passed`);
