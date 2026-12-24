/** The folder's offer names a renewal notice or endorsement by its kind when its title is the policy's own name (TE2
 * round 137 #2). Invented names; pure.
 *   node --import tsx scripts/policies/folder-offer-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { folderOfferLine } from "@/lib/policies/folder-offer";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; console.log("  ok  " + name); };
t("a renewal notice titled with the plan's name leads with its kind", () => {
  assert.equal(folderOfferLine("Harbour Shield Plus (Private)", "renewal_notice"), "The renewal notice for Harbour Shield Plus (Private) prints this policy’s number. Add it here?");
  assert.equal(folderOfferLine("Harbour Shield Plus", "renewal_statement"), "The renewal notice for Harbour Shield Plus prints this policy’s number. Add it here?");
  assert.equal(folderOfferLine("Example MumCare Maternity", "endorsement"), "The endorsement for Example MumCare Maternity prints this policy’s number. Add it here?");
});
t("a title that already says its kind, or an unknown kind, keeps the short line", () => {
  assert.equal(folderOfferLine("Harbour Shield Plus Renewal Notice", "renewal_notice"), "Harbour Shield Plus Renewal Notice prints this policy’s number. Add it here?");
  assert.equal(folderOfferLine("Harbour Shield Plus", null), "Harbour Shield Plus prints this policy’s number. Add it here?");
  assert.equal(folderOfferLine("Harbour Shield Plus", "other"), "Harbour Shield Plus prints this policy’s number. Add it here?", "never \"The other for\"");
  assert.equal(folderOfferLine("Harbour Shield Plus", "insurer_letter"), "Harbour Shield Plus prints this policy’s number. Add it here?");
  assert.equal(folderOfferLine("Harbour Schedule", "personal_schedule"), "Harbour Schedule prints this policy’s number. Add it here?", "the kind's last word already said");
  assert.equal(folderOfferLine("Harbour Shield Plus", "certificate"), "The certificate for Harbour Shield Plus prints this policy’s number. Add it here?");
});
t("the folder card uses it", () => {
  assert.match(readFileSync("components/policy-folders.tsx", "utf8"), /<>\{folderOfferLine\(name\(d\), d\.document_role\)\}<\/>/);
});
console.log(`folder offer: ${passed} passed`);
