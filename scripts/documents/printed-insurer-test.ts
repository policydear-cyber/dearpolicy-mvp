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
test("a defined term, a reference or a document title is never the insurer (Critic, PR 1040)", () => {
  for (const line of ["Insurer means the company named in the Schedule", "Insurer shall pay the benefit", "Insurer reserves the right to change the premium rates from time to time",
    "Insurer: see page 4", "Insurer: Not applicable", "Issued by the Monetary Authority of Singapore guidelines apply", "Insurer: The Company", "Issued by: Head Office"])
    assert.equal(printedInsurer(pages("Travel Policy Wording\n" + line)), null, line);
  assert.equal(printedInsurer(pages("Group Life Insurance Certificate\nCertificate no. 12")), null, "a title in the letterhead");
  for (const head of ["Life Insurance Premium Table", "Term Life Insurance Quotation", "Life Insurance Claim Form", "Insurance Claims Procedure",
    "Health Insurance Agent Contact List", "Life Insurance", "Term Life Assurance", "Home Insurance Cover Note", "Insurance Benefit Illustration"])
    assert.equal(printedInsurer(pages(head + "\nPage text")), null, head);
  for (const [head, name] of [["Income Insurance Limited", "Income Insurance Limited"], ["Great Eastern Life", "Great Eastern Life"], ["Kowhai Mutual", "Kowhai Mutual"],
    ["Etiqa General Takaful Berhad", "Etiqa General Takaful Berhad"], ["Product Summary\nIssued by AIA Singapore Private Limited", "AIA Singapore Private Limited"]])
    assert.equal(printedInsurer(pages(head + "\nPage text")), name, head);
  assert.equal(printedInsurer(pages("Group Life Insurance Certificate\nIssued by Tasman Life Limited")), "Tasman Life Limited", "the title is skipped, the issuer line is read");
  assert.equal(printedInsurer(pages("Motor Product Summary\nIssued by Kestrel Underwriting Pte. Ltd.")), "Kestrel Underwriting Pte. Ltd");
});
test("the big insurers' own letterheads, and Malaysian and long names, are read (TE2, PR 1040)", () => {
  for (const [text, name] of [["The Great Eastern Life Assurance Company Limited\nPolicy Wording", "Great Eastern Life Assurance Company Limited"],
    ["Tokio Marine Insurans (Malaysia) Berhad\nPolisi", "Tokio Marine Insurans (Malaysia) Berhad"],
    ["Lembah Takaful Berhad (Company No. 12345-X)\nProduct Disclosure", "Lembah Takaful Berhad"],
    ["Kenanga Assurance Berhad (199701234567)\nWording", "Kenanga Assurance Berhad"],
    ["Kestrel Life Insurance Company of Canada\nWording", "Kestrel Life Insurance Company of Canada"]] as const)
    assert.equal(printedInsurer(pages(text)), name, text);
  // A role word inside a sentence is not a role heading (TE2, PR 1040).
  assert.equal(printedInsurer(pages("Kenanga Insurans Berhad\nSection 1. Hospital benefits: we pay the hospital bill.")), "Kenanga Insurans Berhad");
  // A name with no insurer word is never taken from the page alone, whatever repeats or registration numbers it has: an
  // employer or broker prints the same (Critic, PR 1040). Its "Issued by" line still names it.
  assert.equal(printedInsurer(pages("AIA Singapore Private Limited\nPolicy Wording\nPage 1 of 9 AIA Singapore Private Limited (Reg. No. 201106386R)")), null);
  assert.equal(printedInsurer(pages("Policy Wording\nIssued by AIA Singapore Private Limited")), "AIA Singapore Private Limited");
  // Still none: a title, a cover kind, "The Company" alone.
  for (const text of ["Contents\nGeneral Definitions\nPart A Benefits", "Insurer: The Company", "Group Term Life Insurance\nSchedule",
    // A company named once at the top with no insurer word is not proof of the insurer (Critic, PR 1040).
    "AIA Singapore Private Limited\nPolicy Wording",
    "Group Term Life Certificate of Cover\nPolicyholder\nAcme Trading Pte Ltd\nAcme Trading Pte Ltd",
    "Mount Alvernia Hospital Pte Ltd\nTax Invoice\nMount Alvernia Hospital Pte Ltd", "Aon Singapore Pte Ltd\nInsurance Broker\nQuotation\nAon Singapore Pte Ltd",
    "Acme Trading Pte Ltd\nEmployee Benefits Summary\nAcme Trading Pte Ltd", "Larkspur Freight Pte Ltd\nBenefits overview",
    // A repeat with no registration cue, or after "Issued to", is the policyholder (Critic, PR 1040).
    "Sunbird Bakery Pte Ltd\nCertificate of Insurance\nMember: Ann Tan\nLife 100,000\nSunbird Bakery Pte Ltd",
    "Sunbird Bakery Pte Ltd\nGroup Term Life\nIssued to Sunbird Bakery Pte Ltd\nMember: Ann Tan",
    "Sunbird Bakery Pte Ltd\nGroup Term Life\nIssued to Sunbird Bakery Pte Ltd (UEN 201912345K)",
    "Sunbird Bakery Pte Ltd\nCertificate of Insurance\nPolicyholder: Sunbird Bakery Pte Ltd (UEN 201912345K)",
    "Sunbird Bakery Pte Ltd\nGroup Term Life\nMember: Ann\nContract holder Sunbird Bakery Pte Ltd UEN 201912345K",
    "Sunbird Bakery Pte Ltd\nGroup Term Life\nMember Ann\nSunbird Bakery Pte Ltd | Page 1 of 3",
    // An intermediary is never the insurer (Critic, PR 1040).
    "Sunbird Bakery Insurance Brokers Pte Ltd\nQuotation", "Marsh Insurance Brokers Pte Ltd\nBroker Slip", "Policy Wording\nIssued by Tern Insurance Agency Pte Ltd",
    "Policy Wording\nInsurer: Kite Life Insurance Advisers Ltd"])
    assert.equal(printedInsurer(pages(text)), null, text);
});
test("the fixed list of insurer names is gone", () => {
  const src = readFileSync("lib/ai/extract-policy.ts", "utf8");
  assert.doesNotMatch(src, /function inferInsurer/);
  assert.doesNotMatch(src, /\/\\bprudential\\b\/i/);
});

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`printed insurer: ${passed} passed`);
