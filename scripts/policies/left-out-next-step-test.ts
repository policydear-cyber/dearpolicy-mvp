/** Payments: when a person's total leaves a premium out, the page says once what the household can do about it (Live
 * tester 12 Dec: the notes named what was left out and gave no next step). The line is keyed on the words every such
 * note carries, so this pins those words in the two places that write the notes. Pure: reads source only.
 *   node --import tsx scripts/policies/left-out-next-step-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const page = readFileSync("app/records/page.tsx", "utf8");

test("the next step is said once for the page, only when some total leaves a premium out, and links to Documents", () => {
  assert.match(page, /const LEFT_OUT="leaves out";/);
  assert.match(page, /\{people\?\.some\(\(person\)=>person\.premiums\?\.note\?\.includes\(LEFT_OUT\)\)&&<p className="note" data-testid="left-out-next-step">To have a premium that is left out counted, upload a document that prints its amount and how often it is paid, such as the latest renewal notice or receipt, on <Link href="\/policies" className="text-link">Documents<\/Link>\.<\/p>\}/);
  assert.equal(page.split('data-testid="left-out-next-step"').length - 1, 1);
  // Outside the per-person section, so it is not repeated under each person.
  const personSection = page.slice(page.indexOf("function PersonPremiums"), page.indexOf("export default"));
  assert.doesNotMatch(personSection, /left-out-next-step/);
});
test("every note that leaves a premium out carries the words the page looks for", () => {
  const summary = readFileSync("lib/policies/premium-summary.ts", "utf8"), counted = readFileSync("lib/policies/counted-premiums.ts", "utf8");
  // Each left-out note starts "The total [also ]leaves out" or "It also leaves out".
  for (const name of ["missingNote", "shortNote", "unclearNote"]) assert.match(summary, new RegExp(`const ${name} = [^;]*?leaves out `, "s"), name);
  assert.match(summary, /"leaves out " : "It also leaves out "/);
  assert.match(counted, /const unstatedNote = [^;]*?leaves out /s);
  // The note about a premium counted under another person is not a left-out premium and does not carry them.
  assert.doesNotMatch(summary.match(/const elsewhereNote = [\s\S]*?: null;/)![0], /leaves out/);
});

console.log(`left-out-next-step: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
