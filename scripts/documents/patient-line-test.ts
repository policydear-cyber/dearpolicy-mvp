/** A bill is filed with the person printed on its "Patient:" line. The reader is asked who is insured, so for a clinic
 * bill it often names nobody, and the bill stayed with whoever it was uploaded for. Made-up papers and names.
 *   npm run -s documents:patient-line-test */
import assert from "node:assert/strict";
import { patientsNamed } from "@/lib/documents/messy";
import { sanitizePolicyExtraction } from "@/lib/documents/intelligence";
import { buildCodeOnlyExtraction } from "@/lib/ai/extract-policy";
import { verifiedExtraction } from "@/lib/rag/ingest";
import type { PdfPage } from "@/lib/documents/pdf";

let failed = 0;
function test(name: string, fn: () => void) {
  try { fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, e instanceof Error ? e.message : String(e)); }
}
const page = (text: string): PdfPage[] => [{ pageNumber: 1, text, width: 595, height: 842 } as unknown as PdfPage];
const read = (text: string, people: string[] = [], role: string | null = null) => {
  const pages = page(text);
  const raw = { ...buildCodeOnlyExtraction(pages), documentRole: role as never, insuredPeople: people.map((name) => ({ name, relationshipHint: null, coverages: [] })) };
  return sanitizePolicyExtraction(raw, pages);
};
const names = (text: string) => patientsNamed(page(text));
const BILL = (who: string) => `Harbour Lane Clinic\nTax invoice 7781\n${who}\nConsultation: S$38.00\nMedicine: S$22.50\nTotal: S$60.50\nPaid by card. Thank you.`;

test("P1 a clinic bill the reader found nobody on is its patient's, with no cover or amount", () => {
  const x = read(BILL("Patient: Oriel Tamsin"));
  assert.equal(x.documentRole, "medical_bill");
  assert.deepEqual(x.insuredPeople, [{ name: "Oriel Tamsin", relationshipHint: null, coverages: [] }]);
  assert.equal(x.personalCoverageConfirmed, false);
});
test("P2 the label and name as bills print them", () => {
  for (const [line, want] of [
    ["Patient Name: Mdm Oriel Tamsin", "Oriel Tamsin"], ["Name of patient : TAMSIN, ORIEL", "TAMSIN, ORIEL"], ["Patient's name\tOriel Tamsin\tVisit date\t3 May 2026", "Oriel Tamsin"],
    ["Patient Name\nOriel Tamsin", "Oriel Tamsin"], ["Patient: Oriel Tamsin (NRIC S****123A)", "Oriel Tamsin"], ["Patient: Oriel Tamsin NRIC: S****123A", "Oriel Tamsin"],
    ["Bill date: 3 May 2026   Patient: Oriel Tamsin   Ward: 5B", "Oriel Tamsin"], ["Patient: Søren Østergård", "Søren Østergård"], ["Patient: Dilan a/l Koriel", "Dilan a/l Koriel"],
  ]) assert.deepEqual(names(BILL(line)), [want], line);
});
test("P3 what is not a person's name names nobody", () => {
  for (const line of ["Patient: Private Paying", "Patient: Day Surgery", "Patient type: Class A", "Patient: Self", "Patient:", "Patient pays: S$60.50", "Patient responsibility\tS$20.00", "Patient: Refer To Page 2",
    "Patient: Foreign Resident", "Patient No: A12345", "Amount payable by patient\tS$60.50", "Patient copy", "Patient Information\nHarbour Lane Clinic", "Patient: XXXX 1234", "The patient Oriel Tamsin came in"])
    assert.deepEqual(names(BILL(line)), [], line);
});
test("P4 the person who pays is not the patient", () => {
  const x = read(BILL("Bill to: Corvin Tamsin\nPatient: Oriel Tamsin"), ["Corvin Tamsin"]);
  assert.deepEqual(x.insuredPeople.map((p) => p.name), ["Oriel Tamsin"]);
});
test("P5 a bill whose patient cannot be read keeps the people the reader found", () => {
  const x = read(BILL("Patient No: A12345\nOriel Tamsin"), ["Oriel Tamsin"]);
  assert.deepEqual(x.insuredPeople.map((p) => p.name), ["Oriel Tamsin"]);
});
test("P6 two patients on one bill are both kept, each once", () => {
  assert.deepEqual(names(BILL("Patient: Oriel Tamsin\nPatient: Corvin Tamsin\nPatient: ORIEL TAMSIN")).map((n) => n.toLowerCase()), ["oriel tamsin", "corvin tamsin"]);
});
test("P7 a claim decision that named nobody is its patient's; one that named someone is left alone", () => {
  const text = "Claim Decision\nClaim No. C-20931\nPatient: Oriel Tamsin\nWe regret that this claim is not payable.";
  assert.deepEqual(read(text).insuredPeople.map((p) => p.name), ["Oriel Tamsin"]);
  assert.deepEqual(read(text + "\nMember: Corvin Tamsin", ["Corvin Tamsin"]).insuredPeople.map((p) => p.name), ["Corvin Tamsin"]);
});
test("P8 a policy's own sentence about a patient names nobody and gives no person", () => {
  const x = read("Policy wording\nHospital benefit\nPatient: Any Insured Person admitted to a ward.\nWe pay the charges.", [], "policy_wording");
  assert.deepEqual(x.insuredPeople, []);
});
test("P9 the name goes through the document check and is kept", () => {
  const pages = page(BILL("Patient: Oriel Tamsin"));
  const x = verifiedExtraction({ ...buildCodeOnlyExtraction(pages), documentRole: "medical_bill" }, pages);
  assert.deepEqual(x.insuredPeople.map((p) => p.name), ["Oriel Tamsin"]);
});
console.log(`patient line: ${failed} failed`);
if (failed) process.exit(1);
