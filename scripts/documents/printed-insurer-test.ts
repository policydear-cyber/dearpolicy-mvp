/** The insurer of a document read by plain code (policy wordings, product summaries, a failed reading) is the one the
 * document prints, never a name matched from a fixed list (TE2 round 50 #1). Made-up insurers in several markets; pure.
 *   node --import tsx scripts/documents/printed-insurer-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildDeterministicReferenceExtraction, printedInsurer } from "@/lib/ai/extract-policy";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const pages = (...texts: string[]) => texts.map((text, i) => ({ pageNumber: i + 1, text }));

test("a letterhead not on any list is named", () => {
  assert.equal(printedInsurer(pages("Puffin General Insurance Ltd\nTravel Policy Wording\nSection 1 Medical expenses")), "Puffin General Insurance Ltd");
  assert.equal(buildDeterministicReferenceExtraction(pages("Puffin General Insurance Ltd\nTravel Policy Wording"), "policy_wording").insurer, "Puffin General Insurance Ltd");
});
test("a regulator or assistance service named in the text is never the insurer", () => {
  const wording = pages("Harbour Mutual Insurance Society\nHome Policy Wording\nHarbour Mutual is authorised by the Prudential Regulation Authority.\nFor help abroad call AIA Assist on 0800 000.");
  assert.equal(printedInsurer(wording), "Harbour Mutual Insurance Society");
  const noHead = pages("Home Policy Wording\nWe are authorised by the Prudential Regulation Authority.\nEmergency help: AIA Assist.");
  assert.equal(printedInsurer(noHead), null, "nothing printed as the insurer: none, not Prudential or AIA");
});
test("an Issued by or Underwritten by line names the insurer when there is no letterhead", () => {
  assert.equal(printedInsurer(pages("Product Summary\nKereta Plus Motor Cover\nUnderwritten by: Lembah Takaful Berhad")), "Lembah Takaful Berhad");
  assert.equal(printedInsurer(pages("Product Summary\nThis policy is issued by Northgate Assurance plc.")), "Northgate Assurance plc");
  assert.equal(printedInsurer(pages("Product Summary\nInsurer: Kowhai Health Fund")), "Kowhai Health Fund");
});
test("the fixed list of insurer names is gone", () => {
  const src = readFileSync("lib/ai/extract-policy.ts", "utf8");
  assert.doesNotMatch(src, /function inferInsurer/);
  assert.doesNotMatch(src, /\/\\bprudential\\b\/i/);
});

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`printed insurer: ${passed} passed`);
