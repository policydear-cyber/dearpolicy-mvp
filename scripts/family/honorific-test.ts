/** A leading courtesy title is not part of a printed name (lib/family/honorific.ts). Made-up names.
 *   node --import tsx scripts/family/honorific-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { withoutLeadingHonorific } from "@/lib/family/honorific";
import { shownMatchedName } from "@/lib/policies/document-name";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("H1 a leading title is dropped", () => {
  for (const [printed, name] of [["Mr. Arjun Rao", "Arjun Rao"], ["MRS ANITA RAO", "ANITA RAO"], ["Smt. Lata Devi Rao", "Lata Devi Rao"],
    ["Master Dev Rao", "Dev Rao"], ["Ms Priya Rao", "Priya Rao"], ["Shri Vijay Rao", "Vijay Rao"], ["Dr. Meena Rao", "Meena Rao"], ["Mdm Lim Siew Hoon", "Lim Siew Hoon"]] as const)
    assert.equal(withoutLeadingHonorific(printed), name, printed);
});
test("H2 never a word inside the name, a name that only starts with a title's letters, or a bare title", () => {
  for (const printed of ["Arjun Rao Mr", "Mrinal Rao", "Drew Tan", "Mistry Rao", "Masterson Lee", "Mr.", "Mr", "Smita Rao", "Rao, Mr. Arjun"])
    assert.equal(withoutLeadingHonorific(printed), printed, printed);
});
test("H3 Documents: the match note compares the name without its title, so the person's own name is not 'matched by part'", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /new Set\(nameWords\(withoutLeadingHonorific\(printed\)\)\)/);
  assert.match(page, /same = sameName\(who, withoutLeadingHonorific\(p\.name\)\)/);
});
test("H4 the saved name is shown for the person's own name with a title, the printed one for anyone else", () => {
  assert.equal(shownMatchedName("Mr. Arjun Rao", "Arjun Rao"), "Arjun Rao");
  assert.equal(shownMatchedName("SMT LATA DEVI RAO", "Lata Devi Rao"), "Lata Devi Rao");
  assert.equal(shownMatchedName("Mr. Arjun Kumar Rao", "Arjun Rao"), "Mr. Arjun Kumar Rao");
});

for (const f of failures) console.error("FAIL", f);
console.log(`honorific: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
