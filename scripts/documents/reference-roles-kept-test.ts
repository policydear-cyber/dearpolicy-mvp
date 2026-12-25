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
test("an Australian Product Disclosure Statement summary that says it is not a schedule stays a summary (TE2 round 65)", () => {
  const pds = "Wattle Insurance\nAccident Plus\nProduct Disclosure Statement summary\nThis summary is not your policy schedule. Read the full PDS before you buy.\nBroken bones: up to $3,000 for each adult";
  assert.equal(plausibleRole("product_summary", pds, [{ pageNumber: 1, text: pds }], ["Accident Plus"]), "product_summary");
  assert.equal(plausibleRole("personal_schedule", pds, [{ pageNumber: 1, text: pds }], ["Accident Plus"]), null, "and is never a schedule");
  assert.equal(plausibleRole("product_summary", "Wattle Insurance\nProduct Disclosure Statement\nAccident Plus\nWhat is covered? Broken bones up to $3,000."), "product_summary");
});
test("a schedule that points to itself as \"your policy schedule\" keeps its kind", () => {
  const s = "Accident Plus Policy Schedule\nThis is your policy schedule.\nPolicyholder: Thanh Nguyen\nPolicy No. AP-55123\nPremium A$38.40 a fortnight";
  assert.equal(plausibleRole("personal_schedule", s, [{ pageNumber: 1, text: s }], ["Accident Plus"]), "personal_schedule");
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
test("a quotation or an insurance proposal keeps its kind (TE2 round 160)", () => {
  const kind = (text: string, role = "policy_illustration" as Parameters<typeof plausibleRole>[0], products: string[] = []) => plausibleRole(role, text, [{ pageNumber: 1, text }], products);
  const rest = "\nTern General (fictitious)\nTern Hospital Select\nPrepared for: Priscilla Ng\nHospital room and board: S$300 a day";
  for (const title of ["Quotation", "QUOTE", "Your personalised quote", "Insurance Proposal", "Quote and Summary of Cover", "Travel insurance quotation", "Motor Insurance Quote Summary", "Benefit Illustration"]) assert.equal(kind(title + rest), "policy_illustration", title);
  for (const said of ["This is a quotation, not a policy. No cover is in force.", "This quote is not a contract of insurance.", "This is only a proposal and not an insurance policy."]) assert.equal(kind("Tern Hospital Select" + rest + "\n" + said), "policy_illustration", said);
  // Never from a field or a sentence that only mentions one, a title of another kind, or a person's policy with its number.
  for (const other of ["Tern Hospital Select\nQuotation no.: Q-1234", "Thank you for asking us for a quote", "Marriage Proposal", "Quote your membership number when you call"]) assert.equal(kind(other + rest), null, other);
  assert.equal(kind("Policy Schedule\nQuotation" + rest), null, "the title names a schedule");
  assert.equal(kind("Quotation\nPolicyholder: Priscilla Ng\nPolicy number: TG-5512\nPremium S$40 monthly"), null, "a person's own numbered policy");
  for (const title of ["Renewal Quotation", "Your quote at a glance", "Personalised Quote for Priscilla Ng", "QUOTATION FOR HOSPITAL CASH", "Travel Insurance Quotation for Mr. Ben O'Hara"]) assert.equal(kind(title + rest), "policy_illustration", title);
  for (const other of ["Quote for your policy is ready", "Quotation for Priscilla is attached", "Thank you for your quote for Hospital Cash", "Price per Quote for Members"]) assert.equal(kind(other + rest), null, other);
  assert.equal(kind("Renewal Quotation\nPolicyholder: Priscilla Ng\nPolicy number: TG-5512\nPremium S$40 monthly"), null, "a renewal of her own numbered policy");
  const schedule = "Policy Schedule\nPolicyholder: Priscilla Ng\nPolicy number: TG-5512\nThis replaces your quotation Q-12.\nSum assured S$100,000";
  assert.equal(kind(schedule, "personal_schedule"), "personal_schedule");
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`reference roles kept: ${passed} passed`);
