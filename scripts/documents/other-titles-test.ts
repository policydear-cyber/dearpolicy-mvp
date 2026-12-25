/** A document type the reader named right was thrown away when the paper's title was not one of a few words, and a cover
 * note's or benefit schedule's cover went with it. Made-up papers; pure, no database or model.
 *   node --import tsx scripts/documents/other-titles-test.ts */
import assert from "node:assert/strict";
import { plausibleRole } from "@/lib/documents/fact-check";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const kind = (role: string, text: string, people: string[] = []) => plausibleRole(role as never, text, [{ pageNumber: 1, text }] as never, ["Harbour Shield"], people);
const OWN = "\nHarbour Life Insurance\nPolicy number: HL-20418\nPolicyholder: Ada Lim\nInsured person: Ada Lim\nBenefit    Sum insured\nDeath    S$100,000\nTo make a claim, call us. This cover can be cancelled by either side.";
const TERMS = "\nHarbour Life Insurance\nWe will pay the benefits set out in your schedule.\nSection 1 Accidental death\nWhat we do not cover\nWe will not pay for claims caused by war.";
const both = (title: string) => [title, title.toUpperCase()];

check("T1 a cover note or evidence of cover keeps its kind", () => {
  for (const t of ["Cover Note", "Confirmation of Insurance", "Evidence of Cover", "Proof of Insurance", "Statement of Cover", "Confirmation of Travel Insurance", "Letter of Cover", "Travel Insurance Confirmation", "Member Card"])
    for (const title of both(t)) assert.equal(kind("certificate", title + OWN, ["Ada Lim"]), "certificate", title);
});
check("T2 one person's own Schedule of Benefits is their schedule", () => {
  for (const t of ["Schedule of Benefits", "Table of Benefits", "Your Benefits Schedule"]) for (const title of both(t)) assert.equal(kind("personal_schedule", title + OWN, ["Ada Lim"]), "personal_schedule", title);
  assert.equal(kind("personal_schedule", "Schedule of Benefits" + OWN, ["Ben Tan"]), null, "names somebody else");
  assert.equal(kind("personal_schedule", "Schedule of Benefits" + OWN, []), null, "nobody read");
  assert.equal(kind("personal_schedule", "Schedule of Benefits" + OWN + "\nBenefit    Plan A    Plan B", ["Ada Lim"]), null, "several plans");
  assert.equal(kind("personal_schedule", "Schedule of Benefits" + OWN + "\nGroup policy: 8812", ["Ada Lim"]), null, "a group's");
  const table = (...lines: string[]) => OWN.replace("Benefit    Sum insured\nDeath    S$100,000", lines.join("\n"));
  for (const lines of [["Benefit    Silver    Gold", "Death    S$100,000    S$200,000"], ["Benefit\tEmployee\tSpouse", "Death\t100,000\t50,000"], ["Silver    Gold", "Death    S$100,000    S$200,000"], ["Benefit | Essential | Plus", "Death | S$100,000 | S$200,000"]])
    assert.equal(kind("personal_schedule", "Schedule of Benefits" + table(...lines), ["Ada Lim"]), null, lines[0]);
  for (const lines of [["Benefit    Sum insured    Deductible", "Surgery    S$100,000    S$500"], ["Benefit\tAnnual limit\tPremium (S$)", "Death\t100,000\t300.00"], ["Benefit    Plus plan", "Death    S$100,000"]])
    assert.equal(kind("personal_schedule", "Schedule of Benefits" + table(...lines), ["Ada Lim"]), "personal_schedule", lines[0]);
  for (const title of ["Employee Benefits Guide", "Benefits Booklet", "Staff Schedule of Benefits", "Group Schedule of Benefits", "Schedule of Benefits\nVoid", "Sample Schedule of Benefits"]) assert.equal(kind("personal_schedule", title + OWN, ["Ada Lim"]), null, title);
});
check("T3 wordings, guides, summaries and forms keep theirs", () => {
  const T: Record<string, string[]> = {
    policy_wording: ["Policy Document", "Your Policy Booklet", "Policy Terms", "Terms of Cover", "Conditions of Insurance", "Product Disclosure Statement", "Master Policy", "Home Insurance Policy", "Policy Contract", "Terms & Conditions", "Membership Terms", "Scheme Rules"],
    benefit_guide: ["Member Handbook", "Members' Guide", "Staff Insurance Booklet", "Your Guide to Health Insurance", "Plan Guide", "Enrolment Guide", "Your Group Insurance Explained", "Table of Cover", "Plan Comparison"],
    product_summary: ["Policy Summary", "Summary of Cover", "Fact Sheet", "Product Highlights Sheet", "Outline of Coverage", "Key Features", "Plan Overview"],
    claim_form: ["Claims Form", "Notification of Claim"], brochure: ["Flyer", "Product Guide"],
  };
  for (const [role, titles] of Object.entries(T)) for (const t of titles) for (const title of both(t)) assert.equal(kind(role, title + TERMS), role, `${role}: ${title}`);
});
check("T4 one person's particulars still refuse a reference kind", () => {
  for (const [role, title] of [["policy_wording", "Policy Document"], ["benefit_guide", "Member Handbook"], ["product_summary", "Policy Summary"], ["claim_form", "Claims Form"]]) assert.equal(kind(role, title + OWN, ["Ada Lim"]), null, title);
});
check("T5 a personal kind still needs a person and a number, and a paper that is cover", () => {
  assert.equal(kind("certificate", "Cover Note" + TERMS), null, "nobody's");
  for (const title of ["Proof of Insurance Request Form", "Cover Note Quotation", "Sample Cover Note", "Cancelled Cover Note", "Expired Cover Note", "Cover Note\nVoid", "Cover Note\nSUPERSEDED", "Application for Confirmation of Cover"]) assert.equal(kind("certificate", title + OWN, ["Ada Lim"]), null, title);
  assert.equal(kind("certificate", "Cover Note" + OWN + "\nThis is a quotation and not an insurance policy.", ["Ada Lim"]), null, "says it is a quotation");
});
check("T6 a title that names another kind decides, and a sentence is no title", () => {
  assert.equal(kind("policy_wording", "Product Summary\nPolicy Document" + TERMS), null);
  assert.equal(kind("certificate", "Official Receipt\nCover Note" + OWN, ["Ada Lim"]), null);
  assert.equal(kind("certificate", "Your cover note is enclosed" + OWN, ["Ada Lim"]), null);
  assert.equal(kind("benefit_guide", "Dear customer\nPlease see the member handbook.\nWe look forward to hearing from you."), null);
  assert.equal(kind("policy_wording", "Policy Schedule\nPolicy Contract" + TERMS), null, "a schedule");
  assert.equal(kind("brochure", "Member Handbook" + TERMS), null, "a handbook is no brochure");
  assert.equal(kind("claim_form", "Policy Booklet" + TERMS), null);
});
console.log(`other titles: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
