// A rider's premium row is named after the rider the page names, never just "Rider" (TE2 round 137 #1: "Rider premium:
// S$420.00 per year" was stored as product "Rider" although the page prints "Rider: Bayleaf Co-pay Rider").
import assert from "node:assert/strict";
import { printedPremiumTable } from "@/lib/rag/ingest";

let n = 0;
const riders = (text: string, plan: string | null = "Bayleaf Shield Plan A") => printedPremiumTable(text, 1200, plan).riders;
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
console.log(`rider-premium-name-test: ${n} passed`);
