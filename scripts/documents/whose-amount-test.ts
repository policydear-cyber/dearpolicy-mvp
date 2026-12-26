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
T("W8 a true or shared amount is not taken from the person", () => {
  const his = (page: string, amount: number, evidence: string, everyone = [O, K]) => printedForAnother(page, evidence, amount, O, everyone);
  const blocks = `${O}\nDeath S$100,000\n${K}\nDeath S$50,000`, D = (n: string) => `Death S$${n}`;
  assert.equal(his(`${blocks}\nFamily total\n${D("150,000")}`, 150000, D("150,000")), false, "family total");
  assert.equal(his(`${blocks}\nAll insured persons\n${D("300,000")}`, 300000, D("300,000")), false, "everyone's limit");
  assert.equal(his(`Lives insured\n${O}\n${K}\n${D("500,000")}\nRider for ${O}\n${D("50,000")}`, 500000, D("500,000")), false, "joint life and an own rider");
  assert.equal(his(`${K}\n12 Coral Way\nPolicy schedule\n${D("100,000")}\nOptional\n${O}\n${D("20,000")}`, 100000, D("100,000")), false, "the address above the schedule");
  for (const by of ["Signed: ", "Prepared for ", "Spouse's name: "]) assert.equal(his(`${O}\n${D("20,000")}\n${by}${K}\n${D("100,000")}`, 100000, D("100,000")), false, by);
  assert.equal(his(`Name\tRelation\tPremium\n${O}\tSelf\tS$20.00\nBeneficiary\tShare\tSum\n${K}\tSpouse\tS$50,000`, 50000, `${K}\tSpouse\tS$50,000`), false, "another table");
  assert.equal(his(`Benefit\t${O}\t${K}\nDeath\tS$100,000\tS$50,000\nBenefit\tPlan A\tPlan B\nHospital\tS$200.00\tS$300.00`, 300, "Hospital\tS$200.00\tS$300.00"), false, "a plan table under the people's");
  assert.equal(his(`TAMSIN ORIEL\tSelf\tS$100,000\n${O}\tOption\tS$5,000\n${K}\tSpouse\tS$50,000`, 100000, "TAMSIN ORIEL\tSelf\tS$100,000", [O, "Tamsin Oriel", K]), false, "the family name first");
});
T("W9 another's amount under Dependants, Spouse or a plan row is still theirs", () => {
  assert.equal(printedForAnother(`Name\tRelation\tSum\n${O}\tSelf\tS$100,000\nDependants\n${K}\tSpouse\tS$50,000`, `${K}\tSpouse\tS$50,000`, 50000, O, [O, K]), true);
  assert.equal(printedForAnother(`Main insured: ${O}\nDate of birth: 04/05/1984\nDeath S$100,000\nSpouse: ${K}\nDate of birth: 09/10/1986\nDeath S$50,000`, "Death S$50,000", 50000, O, [O, K]), true);
  assert.equal(printedForAnother(`Benefit\t${O}\t${K}\nPlan\tGold\tSilver\nDeath\tS$100,000\tS$50,000`, "Death\tS$100,000\tS$50,000", 50000, O, [O, K]), true);
});
T("W10 a swapped total and permanent disability sum is still seen", () => assert.equal(printedForAnother(`${O}\nTotal and permanent disability S$100,000\n${K}\nTotal premium S$20.00\nTotal and permanent disability S$50,000`, "Total and permanent disability S$50,000", 50000, O, [O, K]), true));
T("W11 a beneficiary, a signature or a heading for both opens no one's block", () => {
  const d = (n: string, to: string) => `Death benefit: S$${n}, beneficiary ${to}`, to = (n: string, w: string) => `Death S$${n} to ${w}`;
  const own = (page: string, amount: number, evidence: string, who = O) => assert.equal(printedForAnother(page, evidence, amount, who, [O, K]), false, evidence);
  const couple = `Insured person: ${O}\n${d("100,000", K)}\nInsured person: ${K}\n${d("80,000", O)}`;
  own(couple, 100000, d("100,000", K)); own(couple, 80000, d("80,000", O), K);
  own(`${O}\n${to("100,000", K)}\n${K}\n${to("80,000", O)}`, 100000, to("100,000", K));
  for (const heading of ["Both insured persons", `${O} and ${K}`, "Cover for all insured persons"]) own(`${O}\nDeath S$100,000\n${K}\nDeath S$80,000\n${heading}\nDeath S$500,000`, 500000, "Death S$500,000");
  for (const by of ["Signed by", "Witnessed by:", "Verified by", "Loan taken with"]) own(`${O}\nDeath S$100,000\n${by} ${K}\nBenefits from 1 May 2027\nDeath S$250,000`, 250000, "Death S$250,000");
});
T("W13 a second block of the person's own, under a heading in other words, stays theirs", () => {
  const page = `${K}\nDeath S$20,000\n${O}\nDeath S$100,000\n${K} - enhanced option\nDeath S$50,000`;
  assert.equal(printedForAnother(page, "Death S$50,000", 50000, K, [O, K]), false);
  assert.equal(printedForAnother(page, "Death S$100,000", 100000, K, [O, K]), true);
});
T("W12 names over the columns with no first cell", () => {
  const page = `${O}\t${K}\nDeath\tS$100,000\tS$50,000`, row = "Death\tS$100,000\tS$50,000";
  assert.equal(printedForAnother(page, row, 50000, O, [O, K]), true); assert.equal(printedForAnother(page, row, 100000, O, [O, K]), false);
  assert.equal(printedForAnother(page, row, 100000, K, [O, K]), true);
});
T("W7 a long page is read quickly", () => { const at = Date.now(); printedForAnother((BLOCKS + "\n" + " ".repeat(500) + "\n").repeat(300), "Accidental death S$50,000", 50000, O, [O, K]); assert.ok(Date.now() - at < 1500, String(Date.now() - at)); });
console.log(`whose amount: ${failed} failed`);
if (failed) process.exit(1);
