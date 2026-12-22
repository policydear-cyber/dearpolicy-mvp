/** A document DearPolicy matched to a person by plan says "as the wording for their plan" only when it is wording: a
 * premium receipt, a statement or a personal document is used for their plan but is not its wording (TE2 round 54 #2).
 *   node --import tsx scripts/policies/reference-link-note-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isMatchedWording, matchedKind, referenceLinkLine } from "../../lib/policies/reference-link-note";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("wording, summaries, guides, brochures and illustrations are matched wording", () => {
  for (const role of ["policy_wording", "product_summary", "benefit_guide", "brochure", "policy_illustration"]) assert.equal(isMatchedWording(role), true, role);
});
test("every other kind, or one not known, is not called wording (Critic on PR 1064: an allow-list)", () => {
  for (const role of ["premium_receipt", "renewal_statement", "annual_statement", "personal_schedule", "certificate", "endorsement", "claim_form", "welcome_letter",
    "insurer_letter", "claim_decision", "claim_receipt", "medical_bill", "app_screenshot", "personal_notes", "rider", "other", null, undefined]) assert.equal(isMatchedWording(role), false, String(role));
});
test("the open picker's line", () => {
  assert.equal(referenceLinkLine("policy_wording", ["Aiko Tanaka"]), "Also available as matching wording for Aiko Tanaka.");
  // A product summary, guide, brochure or illustration is product information, never "wording" (TE2 round 65).
  for (const role of ["product_summary", "benefit_guide", "brochure", "policy_illustration"]) {
    assert.equal(matchedKind(role), "product information", role);
    assert.equal(referenceLinkLine(role, ["Aiko Tanaka"]), "Also available as matching product information for Aiko Tanaka.", role);
  }
  assert.equal(referenceLinkLine("premium_receipt", ["Aiko Tanaka", "Ren Tanaka"]), "Also used for Aiko Tanaka, Ren Tanaka.");
});
test("the Documents card uses the role, not a fixed wording note", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /isMatchedWording\(policy\.document_role\) && <small className="covers-plan-note"> · as \{matchedKind\(policy\.document_role\) === "wording" \? "the wording" : "product information"\} for their plan<\/small>/);
  assert.match(page, /referenceLinkLine\(policy\.document_role, referenceLinks\)/);
  assert.doesNotMatch(page, /Also available as matching wording for \{/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`reference link note: ${passed} passed`);
