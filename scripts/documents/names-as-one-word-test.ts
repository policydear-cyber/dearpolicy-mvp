// A plan or insurer printed as one word ("HarbourShield") and read as two is printed. Made-up names.
import assert from "node:assert/strict";
import { namePrinted } from "../../lib/documents/fact-check";
let pass = 0, fail = 0;
const T = (name: string, fn: () => void) => { try { fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, (e as Error).message); } };
T("O1 one word on the page, two in the reading, and the other way round", () => {
  for (const [page, name] of [["HarbourShield Plus\nPolicy schedule", "Harbour Shield"], ["Plan: HARBOURSHIELD", "Harbour Shield"], ["Plan: Harbour Shield", "HarbourShield"], ["Underwritten by Harbourlife", "Harbour Life"], ["Visit www.harbourlife.com", "Harbour Life"], ["Plan: MyHarbourCare", "My Harbour Care"], ["Harbour-Shield", "HarbourShield"]]) assert.equal(namePrinted(page, name), true, `${page} / ${name}`);
});
T("O2 another name, part of a word or words on two lines is not it", () => {
  for (const [page, name] of [["HarbourShields", "Harbour Shield"], ["NewHarbourShield", "Harbour Shield"], ["Harbour House\nShield Street", "HarbourShield"], ["HarbourCare", "Harbour Shield"], ["Plan: HarbourShield 2", "Harbour Shield 3 Extra"], ["income is paid", "In Come"], ["Shield Harbour", "HarbourShield"]]) assert.equal(namePrinted(page, name), false, `${page} / ${name}`);
});
T("O3 words of two sentences, cells or list items, and an agent's own address, print no name (Critic)", () => {
  for (const [page, name] of [["Care at your home. Care plan is separate", "HomeCare"], ["Nursing home\tCare", "HomeCare"], ["Nursing home  Care", "HomeCare"], ["accident and health, care", "HealthCare"], ["Email: ben@cedarbrokers.com", "Cedar Brokers"], ["Your adviser: Ben Tan, www.cedarpartners.com", "Cedar Partners"]]) assert.equal(namePrinted(page, name), false, `${page} / ${name}`);
  for (const [page, name] of [["https://www.harbour-life.com/claims", "Harbour Life"], ["Your agent: Ben Tan of HarbourLife", "Harbour Life"]]) assert.equal(namePrinted(page, name), true, `${page} / ${name}`);
});
console.log(`names as one word: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
