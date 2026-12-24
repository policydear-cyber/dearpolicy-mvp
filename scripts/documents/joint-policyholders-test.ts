/** TE2 rounds 128 #3 and 131 #1: a joint contents policy printing "Policyholder: Marcus Tan Jun Hao and Emily Tan Hui
 * Ling", uploaded for Marcus, was moved to Emily only. The fact check dropped Marcus as "a policyholder named as insured":
 * the second name, after "and", read as unlabelled, so Marcus looked like a payer beside an insured person. A name joined to
 * the first under one label now carries that label, and a policyholder is dropped only beside someone who is not a payer.
 * Made-up text; pure.
 *   node --import tsx scripts/documents/joint-policyholders-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

const person = (name: string, cover = false) => ({ name, relationshipHint: null, coverages: cover ? [{ category: "Home", productName: null, policyNumber: null, amount: 50000, currency: "SGD", sourcePage: 1, evidenceText: "Contents sum insured: S$50,000", notes: null }] : [] });
const reading = (names: [string, boolean][]) => PolicyExtractionSchema.parse({
  documentType: null, documentRole: "personal_schedule", documentNotes: [], insurer: "Harbourline General (fictitious)", productName: "HomeGuard Contents", productsMentioned: [],
  policyNumber: "HG-7712093", groupPolicyNumber: null, policyType: "Home", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: names.map(([n, c]) => person(n, c)), referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const kept = (text: string, names: [string, boolean][]) => factCheckExtraction(reading(names), [{ pageNumber: 1, text }]).extraction.insuredPeople.map((p) => p.name);
const SCHED = (holder: string, extra = "") => `Harbourline General (fictitious)\nPOLICY SCHEDULE\nHomeGuard Contents\nPolicy No: HG-7712093\n${holder}\n${extra}Insured address: 12 Example Road #05-01\nContents sum insured: S$50,000`;
let n = 0;
for (const [holder, a, b] of [
  ["Policyholder: Marcus Tan Jun Hao and Emily Tan Hui Ling", "Marcus Tan Jun Hao", "Emily Tan Hui Ling"],
  ["Policyholders: Ali Rahman & Siti Rahman", "Ali Rahman", "Siti Rahman"],
  ["Policy owner: Wei Ming Lee, Grace Lee Hui Min", "Wei Ming Lee", "Grace Lee Hui Min"],
] as const) {
  assert.deepEqual(kept(SCHED(holder), [[a, true], [b, false]]), [a, b], holder); n++;
  assert.deepEqual(kept(SCHED(holder), [[a, false], [b, true]]), [a, b], holder + " (cover on the second)"); n++;
}
// CONTROLS (round 7 pin): a payer beside a printed insured person is still not insured.
assert.deepEqual(kept("POLICY SCHEDULE\nPolicyholder: Goh Boon Hock\nLife assured: Teo Hui Min Grace\nSum assured: S$200,000", [["Goh Boon Hock", false], ["Teo Hui Min Grace", true]]), ["Teo Hui Min Grace"]); n++;
assert.deepEqual(kept("POLICY SCHEDULE\nPolicyholder: Goh Boon Hock and Teo Hui Min Grace\nLife assured: Tan Wei Jie\nSum assured: S$200,000", [["Goh Boon Hock", false], ["Teo Hui Min Grace", false], ["Tan Wei Jie", true]]), ["Tan Wei Jie"], "joint payers beside an insured child"); n++;
assert.deepEqual(kept("POLICY SCHEDULE\nPolicyholder: Goh Boon Hock\nInsured person: Goh Boon Hock\nSum assured: S$200,000", [["Goh Boon Hock", true]]), ["Goh Boon Hock"], "one person both"); n++;
// TE2 round 145 #2: an amount's label is no insured person. A policyholder-only motor or home schedule keeps its holder,
// whatever currency the sum insured is printed in.
for (const sum of ["Sum insured: RM68,000", "Sum insured: SGD 68,000", "Sum Insured: MYR68,000.00", "Amount insured: USD 50,000", "Total sum insured: S$68,000", "Sum insured - HKD 68,000"])
  { assert.deepEqual(kept(`Motor Policy Schedule\nPolicy Number: MG-MC-77100453\nPolicyholder: Hafiz Ismail\nVehicle: WXX 0000\n${sum}\nCover: comprehensive`, [["Hafiz Ismail", true]]), ["Hafiz Ismail"], sum); n++; }
// ...while a currency-looking word that is a name still counts: "Insured: Ramli Yusof" beside the policyholder.
assert.deepEqual(kept("POLICY SCHEDULE\nPolicyholder: Hafiz Ismail\nInsured: Ramli Yusof\nSum insured: RM68,000", [["Hafiz Ismail", false], ["Ramli Yusof", true]]), ["Ramli Yusof"]); n++;
// A real label printed after another word still names the insured (Critic on PR 1354).
assert.deepEqual(kept("POLICY SCHEDULE\nPolicyholder: Goh Boon Hock\nAgreed value insured: Teo Hui Min Grace\nSum assured: S$200,000", [["Goh Boon Hock", false], ["Teo Hui Min Grace", true]]), ["Teo Hui Min Grace"]); n++;
// Labels as schedules print them, in title or capital case (TE2 on PR 1354): a payer beside them is still no insured.
for (const label of ["Life Assured: Nurul Ain Rosli 19/01/1990", "Insured Person: Nurul Ain Rosli", "INSURED: NURUL AIN ROSLI", "Name of Insured: Mdm Nurul Ain Rosli"])
  { assert.deepEqual(kept(`POLICY SCHEDULE\nPolicyholder: Hafiz Ismail\n${label}\nSum assured: RM120,000`, [["Hafiz Ismail", true], ["Nurul Ain Rosli", true]]), ["Nurul Ain Rosli"], label); n++; }
// ...when the payer alone was read (the reader listed only the payer), the payer still is not kept as insured.
assert.deepEqual(kept("POLICY SCHEDULE\nPolicyholder: Hafiz Ismail\nLife Assured: Nurul Ain Rosli\nSum assured: RM120,000", [["Hafiz Ismail", true]]), []); n++;
// A label pointing back to the holder, a title before the holder's own name, or a yes/no is no one else.
for (const label of ["Life Assured: Same as Policyholder", "Insured: Self", "Insured Person: Yes", "Name of Insured: Mr Hafiz Ismail", "LIFE ASSURED: N/A"])
  { assert.deepEqual(kept(`POLICY SCHEDULE\nPolicyholder: Hafiz Ismail\n${label}\nSum insured: RM68,000`, [["Hafiz Ismail", true]]), ["Hafiz Ismail"], label); n++; }
// Critic on PR 1357: a title-case label naming a thing, a role or a placeholder names no one: the holder keeps the cover.
for (const v of ["Insured: Vehicle", "Insured: Motor Vehicle", "Insured: Property at 12 Example Road", "Insured: Building", "Insured: Home", "Insured: Contents",
  "Insured: HDB Flat", "Insured: Private Car", "Insured: Honda Civic SKB1234X", "Insured: Toyota Vios 1.5", "Insured: Bungalow", "Life Assured: Joint",
  "Insured: Joint Life", "Insured: First Life", "Insured: Second Life", "Insured: Policy Owner", "Insured: Policy Holder", "Insured: The Policyholder",
  "Insured: Not Applicable", "Insured: N.A.", "Insured: Spouse", "Insured: Applicant", "Insured: Primary Applicant", "Insured: Individual", "Insured: Both",
  "Insured: All Members", "Insured: Employee", "Insured: Family", "Insured: Child", "Insured: Main", "Insured: Principal", "Insured: Nominee",
  "Insured: Beneficiary", "Insured: Trustee", "Insured: Himself", "Insured: Herself", "Insured: Myself", "Insured: Me", "Insured: Own",
  "Insured: Individual Life", "Insured: Company Pte Ltd", "Insured: Please see schedule", "Insured: Persons listed below", "Insured: Details",
  "Insured Person: The Proposer", "Insured: All Employees", "Insured: Driver And Passengers", "Insured: Any Authorised Driver", "Insured: Named Drivers", "Insured: The Insured Person",
  "Insured - Singapore residents", "Insured - Plan A", "Insured - Gold Plan", "Premium - Insured - Standard Rate"])
  { assert.deepEqual(kept(`POLICY SCHEDULE\nPolicyholder: Hafiz Ismail\n${v}\nSum insured: RM68,000`, [["Hafiz Ismail", true]]), ["Hafiz Ismail"], v); n++; }
// ...while a real name in any case still is someone else.
for (const v of ["Life Assured: Teo Hui Min Grace", "INSURED PERSON: LIM WEI", "Insured: Mr Teo Hui", "Insured:Teo Hui", "Insured: Mdm Teo"])
  { assert.deepEqual(kept(`POLICY SCHEDULE\nPolicyholder: Hafiz Ismail\n${v}\nSum assured: S$200,000`, [["Hafiz Ismail", true]]), [], v); n++; }
console.log(`joint-policyholders-test: ${n} passed`);
