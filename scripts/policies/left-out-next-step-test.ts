/** Payments: when a person's total leaves a premium out, the page says once what the household can do about it (Live
 * tester 12 Dec: the notes named what was left out and gave no next step). It is said only to the household owner (a
 * member cannot upload), and only when the server says an upload could get a premium counted: never for a premium left
 * out on purpose so it is not counted twice, two documents that disagree, a short one-off period, or a record with no
 * currency. Pure: no database.
 *   node --import tsx scripts/policies/left-out-next-step-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { uploadCanHelp, type LeftOutWhy } from "../../lib/policies/left-out-upload";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const page = readFileSync("app/records/page.tsx", "utf8");
const left = (...why: LeftOutWhy[]) => why.map((w) => ({ why: w }));

test("an upload can help when no premium is printed, the frequency is unclear, or the document is old or unread", () => {
  assert.equal(uploadCanHelp(1, 0, []), true);
  assert.equal(uploadCanHelp(0, 1, []), true);
  for (const why of ["not_current", "unclear", "unread", "unread_old"] as const) assert.equal(uploadCanHelp(0, 0, left(why)), true, why);
});
test("an upload cannot help when nothing is left out, or only for reasons a new document does not settle", () => {
  assert.equal(uploadCanHelp(0, 0, []), false);
  assert.equal(uploadCanHelp(0, 0, left("maybe_counted")), false);
  assert.equal(uploadCanHelp(0, 0, left("two_documents")), false);
  assert.equal(uploadCanHelp(0, 0, left("maybe_counted", "two_documents")), false);
  assert.equal(uploadCanHelp(0, 0, left("maybe_counted", "unread")), true);
});
test("the server sets the flag from what it left out; a short period and a record with no currency never set it", () => {
  const summary = readFileSync("lib/policies/premium-summary.ts", "utf8"), counted = readFileSync("lib/policies/counted-premiums.ts", "utf8");
  assert.match(summary, /uploadCanHelp: uploadCanHelp\(missing\.length, unclear\.length, tableLeftOut\) \};/);
  assert.match(counted, /uploadCanHelp: summary\.uploadCanHelp === true \};/);
});
test("the next step is said once for the page, to the owner only, on the server's flag, and links to Documents", () => {
  assert.match(page, /const isOwner = useIsHouseholdOwner\(\);/);
  // Confirmed owner only: never while the role is loading or unknown.
  assert.match(readFileSync("components/household-role.tsx", "utf8"), /export function useIsHouseholdOwner\(\): boolean \{[\s\S]*?return role === "owner";\n\}/);
  assert.ok(page.includes('{isOwner&&people?.some((person)=>person.premiums?.uploadCanHelp===true)&&<p className="note" data-testid="left-out-next-step">To have a premium that is left out counted, upload a document that prints its amount and how often it is paid, such as the latest renewal notice or receipt, on <Link href="/policies" className="text-link">Documents</Link>.</p>}'));
  assert.equal(page.split('data-testid="left-out-next-step"').length - 1, 1);
  // Never keyed on the words of a note, which also appear in notes an upload cannot fix.
  assert.doesNotMatch(page, /note\?\.includes\(/);
  // Outside the per-person section, so it is not repeated under each person.
  const personSection = page.slice(page.indexOf("function PersonPremiums"), page.indexOf("export default"));
  assert.doesNotMatch(personSection, /left-out-next-step/);
});

console.log(`left-out-next-step: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error("  FAIL " + f); process.exit(1); }
