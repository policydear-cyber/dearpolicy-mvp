/** A certificate photographed with its top cut off has no policy number, so its cover is not counted. Its card said only
 * "Ready"; now it says what is missing and what helps. Made-up papers and names. No model, no database.
 *   npm run -s documents:no-policy-number-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { onlyNumberMissing, plausibleRole } from "@/lib/documents/fact-check";
import { NO_NUMBER_NOTE, longListAdvice, noNumberAdvice } from "@/lib/documents/failure-advice";
import { buildCodeOnlyExtraction, type PolicyExtraction } from "@/lib/ai/extract-policy";
import { readyNote, verifiedExtraction } from "@/lib/rag/ingest";
import type { PdfPage } from "@/lib/documents/pdf";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : String(e)); } };
const page = (text: string) => [{ pageNumber: 1, text, width: 595, height: 842 } as unknown as PdfPage];
const missing = (text: string, role: PolicyExtraction["documentRole"] = "certificate", names = ["Oriel Tamsin"]) => onlyNumberMissing(role, text, page(text), names);
const REST = "Insured person: Oriel Tamsin\nAccidental death: S$75,000\nMedical expenses after an accident: up to S$3,000\nValid until 30/06/2027\nCall us before you make a claim.";

T("N1 a certificate whose top is cut off is told apart, whether the reader called it a certificate or a schedule", () => {
  for (const top of ["cate of Insurance", "Certificate of Insurance", "Personal Accident Plan", ""]) for (const role of ["certificate", "personal_schedule"] as const)
    assert.equal(missing(`${top}\n${REST}`, role), true, `${top} as ${role}`);
});
T("N2 its kind is indeed not kept, so its cover is not counted", () => {
  const pages = page(`cate of Insurance\n${REST}`);
  const x = verifiedExtraction({ ...buildCodeOnlyExtraction(pages), documentRole: "certificate", personalCoverageConfirmed: true, insuredPeople: [{ name: "Oriel Tamsin", relationshipHint: null, coverages: [] }] }, pages);
  assert.equal(x.documentRole, null); assert.equal(x.personalCoverageConfirmed, false); assert.deepEqual(x.insuredPeople.map((p) => p.name), ["Oriel Tamsin"]);
});
T("N3 a page with its number is not one of these", () => {
  for (const number of ["Policy number: HB-20931", "Certificate No. 88123", "Membership number: 5512093", "Policy #: HB-20931", "Policy Ref: HB-20931", "Member ID: HB-20931", "Certificate # 88123"]) assert.equal(missing(`Certificate of Insurance\n${number}\n${REST}`), false, number);
});
T("N4 a quotation, a sample, a paper that gives no cover, a guide or a receipt is never told its number is missing", () => {
  for (const text of [`Insurance Quotation\n${REST}`, `Sample Certificate of Insurance\n${REST}`, `Certificate of Insurance\nSPECIMEN\n${REST}`, `Certificate of Insurance\nThis policy has been cancelled.\n${REST}`,
    `Product Summary\n${REST}`, `Official Receipt\n${REST}`, `Application for Insurance\n${REST}`, `Welcome to Harbour Life\n${REST}`, `Example Certificate of Insurance\n${REST}`, `Harbour Life\nDear Oriel Tamsin\n${REST}`]) assert.equal(missing(text), false, text.split("\n").slice(0, 2).join(" / "));
  for (const role of ["premium_receipt", "policy_wording", "medical_bill", "other", null] as const) assert.equal(missing(`cate of Insurance\n${REST}`, role), false, String(role));
  assert.equal(missing(`cate of Insurance\n${REST}`, "certificate", []), false, "nobody named");
});
T("N6 a paper whose number is printed under any other label is never told that none was found", () => {
  for (const top of ["Policy: HB-20931", "Policy\nHB-20931", "Cert No: 88123", "Policy Ref: HB20931", "Reference: HB20931", "Member ID: 5512093", "Cover note number CN88231"]) assert.equal(missing(`Certificate of Insurance\n${top}\n${REST}`), false, top);
  for (const top of ["Policy period: 01/07/2026 to 30/06/2027", "Policy number: to be advised", "Plan: Harbour Care 2026", "Policy date 1 July 2026"]) assert.equal(missing(`Certificate of Insurance\n${top}\n${REST}`), true, top);
});
T("N7 a paper that gives no cover, or is no insurer's, is never told its number is missing", () => {
  for (const top of ["Letter of Offer\nCover starts when you accept", "Your estimate", "Your indicative premium", "We are pleased to offer you cover on these terms", "Plan recommended for you", "Financial Needs Analysis", "Certificate of Insurance\nStatus: Cancelled", "Certificate of Insurance\nFor illustration only", "Certificate of Insurance\nPro forma", "Conditional acceptance", "Warranty Certificate", "Certificate of Vaccination", "Birth Certificate", "Hospital bill"])
    for (const role of ["certificate", "personal_schedule"] as const) assert.equal(missing(`${top}\n${REST}`, role), false, top);
});
T("N5 the document's card says what is missing and what helps", () => {
  const pages = page(REST), note = readyNote({ ...buildCodeOnlyExtraction(pages), documentRole: null }, pages, [NO_NUMBER_NOTE]);
  const advice = noNumberAdvice(`Ready. ${note}`);
  assert.equal(advice?.what, NO_NUMBER_NOTE); assert.match(advice!.next, /whole page showing, then delete this one/);
  assert.equal(noNumberAdvice("Ready."), null); assert.equal(noNumberAdvice(null), null); assert.equal(longListAdvice(`Ready. ${note}`), null);
  assert.match(readFileSync("app/policies/page.tsx", "utf8"), /data-testid="no-policy-number"><span>\{noNumber\.what\}/);
  assert.match(readFileSync("lib/rag/ingest.ts", "utf8"), /if \(!extraction\.documentRole && !extraction\.policyNumber && !extraction\.groupPolicyNumber && !pages\.some\(\(p\) => p\.unreadable \|\| p\.unchecked\) && onlyNumberMissing\(raw\.documentRole,[\s\S]{0,200}messyNotes\.push\(NO_NUMBER_NOTE\)/);
});
const kind = (text: string, role: PolicyExtraction["documentRole"], names = ["Oriel Tamsin"]) => plausibleRole(role, text, page(text), [], names);
T("N10 a number under a shorter label keeps the kind; a label with no number does not", () => {
  for (const n of ["Policy #: HB-20931", "Policy Ref: HB-20931", "Member ID: HB-20931"]) { assert.equal(kind(`Personal Accident Plan\n${n}\n${REST}`, "personal_schedule"), "personal_schedule", n); assert.equal(kind(`Certificate of Insurance\n${n}\n${REST}`, "certificate"), "certificate", n); }
  for (const n of ["Quote your policy ref when you call", "Policy ID", "Member ID: ______", "Policy # to follow"]) assert.equal(kind(`Certificate of Insurance\n${n}\n${REST}`, "certificate"), null, n);
});
const STAFF = "\nGrebe Group\nPolicy Number: GG-BS-3302\nEmployee: Oriel Tamsin\nInsured spouse: Corvin Tamsin\nPeriod of cover: 01/01/2026 to 31/12/2026\nDeath benefit: S$80,000";
T("N12 a wording, summary or guide that prints its own edition as a policy reference keeps its kind; a year or a date is no number", () => {
  for (const [role, text] of [["policy_wording", "Harbour Shield\nPolicy Wording\nGeneral conditions\nPolicy Ref: HPW/2024/01\nInsured person: the person named in the schedule"], ["product_summary", "Harbour Shield\nProduct Summary\nPolicy Reference: PS-2024-07\nLife assured: the person covered"], ["benefit_guide", "Employee Benefits Guide\nPolicy ref: GG-2024\nInsured person: any employee"]] as const) assert.equal(kind(text, role), role, role);
  for (const n of ["Policy Ref: 2026", "Member Ref 01/07/2026"]) assert.equal(kind(`Certificate of Insurance\n${n}\n${REST}`, "certificate"), null, n);
});
T("N11 an employee benefits certificate is a certificate; an employee benefits guide is still not one", () => {
  for (const t of ["Employee Benefits Certificate", "Certificate of Employee Benefits", "Employee Benefits Insurance Certificate"]) assert.equal(kind(t + STAFF, "certificate"), "certificate", t);
  for (const t of ["Employee Benefits Guide", "Employee Benefits Booklet", "Employee Benefits", "Employee Benefits Summary Guide"]) assert.equal(kind(t + STAFF, "certificate"), null, t);
});
console.log(`no policy number: ${failed} failed`);
if (failed) process.exit(1);
