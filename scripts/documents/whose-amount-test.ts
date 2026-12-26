/** On a paper for several people, an amount the page prints for one of them is never confirmed for another: swapped rows,
 * columns and blocks used to pass, because the figure and the name were both somewhere on the page. An amount that is the
 * person's own, or everyone's, stays confirmed. Made-up text; pure.
 *   node --import tsx scripts/documents/whose-amount-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";
import { printedForAnother } from "@/lib/documents/whose-amount";

let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS " + name); } catch (e) { failed++; console.error("FAIL " + name + ": " + (e instanceof Error ? e.message : e)); } };
const O = "Oriel Tamsin", K = "Corvin Tamsin";
type Cover = [string, number, string];
const confirmed = (body: string, people: Record<string, Cover[]>) => Object.fromEntries(factCheckExtraction(PolicyExtractionSchema.parse({
  documentType: null, documentRole: "personal_schedule", documentNotes: [], insurer: null, productName: null, productsMentioned: [], policyNumber: "H-44120", groupPolicyNumber: null, policyType: null, policyholder: null,
  personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null, referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
  insuredPeople: Object.entries(people).map(([name, covers]) => ({ name, relationshipHint: null, coverages: covers.map(([category, amount, evidenceText]) => ({ category, amount, currency: "SGD", productName: null, policyNumber: null, notes: null, sourcePage: 1, evidenceText, evidenceVerified: true })) })),
}), [{ pageNumber: 1, text: `POLICY SCHEDULE\nPolicy No: H-44120\n${body}\nPeriod of insurance: 01/03/2026 to 28/02/2027` }], { roleFromReader: true }).extraction.insuredPeople.map((p) => [p.name, p.coverages.map((c) => c.evidenceVerified)]));

const ROWS = "Insured Persons\nName\tRelationship\tSum Insured\nOriel Tamsin\tSelf\tS$100,000\nCorvin Tamsin\tSpouse\tS$50,000";
const COLUMNS = "Insured person\tOriel Tamsin\tCorvin Tamsin\nAccidental death\tS$100,000\tS$50,000\nHospital cash\tS$200.00\tS$200.00";
const BLOCKS = "Insured person 1: Oriel Tamsin\nAccidental death S$100,000\nHospital cash S$200.00\nInsured person 2: Corvin Tamsin\nAccidental death S$50,000\nHospital cash S$200.00";
const row = (n: string) => ROWS.split("\n").find((l) => l.startsWith(n))!, AD = COLUMNS.split("\n")[1]!, HC = COLUMNS.split("\n")[2]!;

T("W1 each person's own row, column and block stays confirmed", () => {
  assert.deepEqual(confirmed(ROWS, { [O]: [["Sum insured", 100000, row(O)]], [K]: [["Sum insured", 50000, row(K)]] }), { [O]: [true], [K]: [true] });
  assert.deepEqual(confirmed(COLUMNS, { [O]: [["Accidental death", 100000, AD], ["Hospital cash", 200, HC]], [K]: [["Accidental death", 50000, AD], ["Hospital cash", 200, HC]] }), { [O]: [true, true], [K]: [true, true] });
  assert.deepEqual(confirmed(BLOCKS, { [O]: [["Accidental death", 100000, "Accidental death S$100,000"], ["Hospital cash", 200, "Hospital cash S$200.00"]], [K]: [["Accidental death", 50000, "Accidental death S$50,000"], ["Hospital cash", 200, "Hospital cash S$200.00"]] }), { [O]: [true, true], [K]: [true, true] });
});
T("W2 an amount swapped between two people is not confirmed for either", () => {
  assert.deepEqual(confirmed(ROWS, { [O]: [["Sum insured", 50000, row(K)]], [K]: [["Sum insured", 100000, row(O)]] }), { [O]: [false], [K]: [false] });
  assert.deepEqual(confirmed(COLUMNS, { [O]: [["Accidental death", 50000, AD]], [K]: [["Accidental death", 100000, AD]] }), { [O]: [false], [K]: [false] });
  assert.deepEqual(confirmed(BLOCKS, { [O]: [["Accidental death", 50000, "Accidental death S$50,000"]], [K]: [["Accidental death", 100000, "Accidental death S$100,000"]] }), { [O]: [false], [K]: [false] });
});
T("W3 both people's amounts given to one: only their own is confirmed", () => {
  assert.deepEqual(confirmed(BLOCKS, { [O]: [["Accidental death", 100000, "Accidental death S$100,000"], ["Accidental death", 50000, "Accidental death S$50,000"]], [K]: [] })[O], [true, false]);
});
T("W4 one table for everyone, under a list of names, stays everyone's", () => {
  for (const list of ["Insured persons: Oriel Tamsin, Corvin Tamsin", "Insured persons\nOriel Tamsin\nCorvin Tamsin", "Name: Oriel Tamsin\nDate of birth: 04/05/1984\nName: Corvin Tamsin\nDate of birth: 09/10/1986", "Oriel Tamsin\tPremium S$20.00\nCorvin Tamsin\tPremium S$15.00", "Insured: Oriel Tamsin and Corvin Tamsin", "Insured person: Oriel Tamsin\nPremium S$20.00\nInsured person: Corvin Tamsin\nPremium S$15.00"])
    assert.deepEqual(confirmed(`${list}\nBenefits\nAccidental death S$100,000`, { [O]: [["Accidental death", 100000, "Accidental death S$100,000"]], [K]: [["Accidental death", 100000, "Accidental death S$100,000"]] }), { [O]: [true], [K]: [true] }, list);
});
T("W5 a policyholder, a payer or a nominee named above the covers takes nothing from the insured", () => {
  for (const line of ["Policyholder: Corvin Tamsin", "Nominee: Corvin Tamsin", "Payer: Corvin Tamsin", "Beneficiary: Corvin Tamsin (100%)"])
    assert.equal(printedForAnother(`Insured: Oriel Tamsin\nAccidental death S$20,000\n${line}\nAccidental death S$100,000`, "Accidental death S$100,000", 100000, O, [O, K]), false, line);
});
T("W6 names that hold one another, a column with no figure and a figure on no line decide nothing", () => {
  assert.equal(printedForAnother("Tan Mei\nDeath S$1,000\nTan Mei Ling\nDeath S$2,000", "Death S$2,000", 2000, "Tan Mei", ["Tan Mei", "Tan Mei Ling"]), false);
  assert.equal(printedForAnother("Insured\tOriel Tamsin\tCorvin Tamsin\nDeath\tas spouse\tS$50,000", "Death\tas spouse\tS$50,000", 50000, O, [O, K]), false);
  assert.equal(printedForAnother(BLOCKS, "Accidental death", 70000, O, [O, K]), false);
});
T("W7 a long page is read quickly", () => { const at = Date.now(); printedForAnother((BLOCKS + "\n" + " ".repeat(500) + "\n").repeat(300), "Accidental death S$50,000", 50000, O, [O, K]); assert.ok(Date.now() - at < 1500, String(Date.now() - at)); });
console.log(`whose amount: ${failed} failed`);
if (failed) process.exit(1);
