/** Common reference documents keep their kind (TE2 round 55 #2): the EU "Insurance Product Information Document", UK
 * "Key Facts" and Malaysia's "Product Disclosure Sheet" are product summaries; a blank claim form's "Policy number:
 * ____" and "Name of insured person: ____" are no one's particulars. A filled-in field, or a dot leader before a value
 * ("Life Assured ........ Mei Tan"), still is. Made-up text.
 *   node --import tsx scripts/documents/reference-roles-kept-test.ts */
import assert from "node:assert/strict";
import { plausibleRole, withoutBlankFields } from "../../lib/documents/fact-check";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("standard summary sheets are product summaries", () => {
  for (const title of ["Insurance Product Information Document", "Key Facts", "Product Disclosure Sheet", "Key Information Document"])
    assert.equal(plausibleRole("product_summary", `Lindenhof Versicherung\n${title}\nTravel insurance\nWhat is insured? Medical expenses abroad up to 1.000.000 EUR.`), "product_summary", title);
});
test("a personal schedule that opens with a Key Facts box stays a schedule (Critic on PR 1072)", () => {
  assert.equal(plausibleRole("personal_schedule", "Harbour Care\nKey Facts\nPolicyholder: Mei Tan\nPolicy No. P12345\nSum assured S$100,000\nPremium S$500 annual"), "personal_schedule");
  assert.equal(plausibleRole("certificate", "Harbour Care Certificate of Insurance\nKey Facts\nLife Assured: Mei Tan\nPolicy No. P12345"), "certificate");
});
test("a blank claim form keeps its role", () => {
  const form = "Lindenhof Claim Form\nName of insured person: ______________________\nPolicy number: ______________\nDate of birth: [   ]   Signature: ..........\nDescribe what happened:";
  assert.equal(plausibleRole("claim_form", form), "claim_form");
  assert.equal(plausibleRole("certificate", form), null, "and is never a certificate");
});
test("a filled-in claim form or certificate still prints particulars", () => {
  assert.equal(plausibleRole("claim_form", "Claim Form\nName of insured person: Ines Varga\nPolicy number: LV-2201-88"), null);
  assert.equal(plausibleRole("certificate", "Certificate of Insurance\nLife Assured ........ Mei Tan\nPolicy No. ........ PX-1234"), "certificate", "dot leaders before values");
  assert.equal(plausibleRole("certificate", "Certificate of Insurance\nInsured: Mei Tan   Nominee: ________\nPolicy number: PX-1234"), "certificate", "one blank field beside filled ones");
});
test("withoutBlankFields takes out only blanks", () => {
  assert.equal(withoutBlankFields("Policy number: ______").trim(), "");
  assert.equal(withoutBlankFields("Name: ____ Date: ____").trim(), "");
  assert.match(withoutBlankFields("Life Assured ........ Mei Tan"), /Life Assured/);
  assert.match(withoutBlankFields("Insured: Mei Tan"), /Insured: Mei Tan/);
  // TE2 on PR 1072: a label starts its line or column and never spans a gap, so the value before a blank stays.
  assert.match(withoutBlankFields("Insured person: Ines Varga   Signature: ____"), /Insured person: Ines Varga/);
  assert.doesNotMatch(withoutBlankFields("Insured person: Ines Varga   Signature: ____"), /Signature/);
});
test("a schedule with one blank field beside a named person stays a schedule (TE2 on PR 1072)", () => {
  assert.equal(plausibleRole("personal_schedule", "Policy Schedule\nCertificate number: TK-55812\nPerson Covered: Ines Varga  Nominee: ________"), "personal_schedule");
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`reference roles kept: ${passed} passed`);
