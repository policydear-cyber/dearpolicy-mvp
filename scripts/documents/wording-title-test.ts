/** A wording titled "Policy Provisions" / "保單條款" keeps its kind, and a clause that points to "the Policy Schedule" in
 * its first lines does not make it a schedule (TE2 round 62 #1: a wording was filed as a second policy schedule). */
import assert from "node:assert/strict";
import { plausibleRole, titleRoles } from "@/lib/documents/fact-check";
import { deterministicDocumentRole } from "@/lib/documents/intelligence";
import { verifiedExtraction } from "@/lib/rag/ingest";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

const page = (text: string) => [{ pageNumber: 1, text }];
let n = 0;
const check = (name: string, got: unknown, want: unknown) => { assert.deepEqual(got, want, name); n++; };

const provisions = [
  "Harbourview Life Assurance",
  "Evergreen Shield 長青保障 - Policy Provisions 保單條款",
  "1. The Insured means the person named in the Policy Schedule.",
  "2. The Sum Assured is the amount shown in the Schedule.",
  "3. Premiums are payable as stated in your Policy Schedule.",
  "4. This policy is governed by the laws of Hong Kong.",
].join("\n");
check("provisions title is a wording", [...titleRoles(page(provisions), ["Evergreen Shield"])], ["policy_wording"]);
check("provisions wording kept", plausibleRole("policy_wording", provisions, page(provisions), ["Evergreen Shield"]), "policy_wording");

const chinese = ["Harbourview Life Assurance", "長青保障 保單條款", "1. 受保人指保單附表所列之人士。", "2. The Insured means the person named in the Policy Schedule."].join("\n");
check("Chinese title is a wording", plausibleRole("policy_wording", chinese, page(chinese), []), "policy_wording");

// A clause pointing to the schedule names no kind: a wording with another title is judged as before.
const clauseOnly = ["Harbourview Life Assurance", "Evergreen Shield", "The Insured means the person named in the Policy Schedule."].join("\n");
check("clause pointing to schedule is no title", titleRoles(page(clauseOnly), ["Evergreen Shield"]).has("personal_schedule"), false);

// A real schedule still is one.
const schedule = ["Harbourview Life Assurance", "Evergreen Shield - Policy Schedule", "Policy No. EG-2290417", "Life Insured: Chan Mei Ling", "Date of Birth: 3 May 1983", "Sum Assured: HK$500,000"].join("\n");
check("schedule title", titleRoles(page(schedule), ["Evergreen Shield"]).has("personal_schedule"), true);
check("schedule kept", plausibleRole("personal_schedule", schedule, page(schedule), ["Evergreen Shield"], ["Chan Mei Ling"]), "personal_schedule");
// "Your Policy Schedule" and "This is your Policy Schedule" are titles, not pointers.
check("your policy schedule", titleRoles(page("Your Policy Schedule\nPolicy No. EG-2290417"), []).has("personal_schedule"), true);
// A wording that prints one person's particulars and policy number is not generic wording.
const filledIn = provisions + "\nPolicy No. EG-2290417\nLife Insured: Chan Mei Ling\nDate of Birth: 3 May 1983";
check("particulars refuse reference role", plausibleRole("policy_wording", filledIn, page(filledIn), ["Evergreen Shield"], ["Chan Mei Ling"]), null);

// A personal page that points to the provisions is no wording: it keeps its kind, cover and premium (TE2 on PR 1107).
const dataPage = ["Harbourview Life Assurance", "Policy Data Page", "This Policy Data Page forms part of the Policy Provisions.", "Life Insured: CHAN Mei Ling", "Policy No. EG-2290417", "Sum Assured: HK$1,500,000"].join("\n");
check("data page title is no wording", titleRoles(page(dataPage), []).has("policy_wording"), false);
check("data page keeps its role", plausibleRole("personal_schedule", dataPage, page(dataPage), [], ["Chan Mei Ling"]), "personal_schedule");
const dataPageZh = ["Harbourview Life Assurance", "保單資料頁 Policy Data Page", "請連同保單條款一併閱讀 Read with the policy provisions", "Life Insured: CHAN Mei Ling", "Policy No. EG-2290417", "Sum Assured: HK$1,500,000"].join("\n");
check("Chinese data page title is no wording", titleRoles(page(dataPageZh), []).has("policy_wording"), false);
check("Chinese data page keeps its role", plausibleRole("personal_schedule", dataPageZh, page(dataPageZh), [], ["Chan Mei Ling"]), "personal_schedule");
// A schedule "subject to" the provisions names no wording; "Welcome to your Policy Schedule" is still a schedule (Critic on PR 1107).
check("subject to provisions", [...titleRoles(page("Policy Schedule\nSubject to the Policy Provisions\nInsured: Mei Tan"), [])], ["personal_schedule"]);
check("welcome to your schedule", titleRoles(page("Welcome to your Policy Schedule\nPolicy No. EG-2290417"), []).has("personal_schedule"), true);
// The pointer sentence wrapped across lines by the layout (Critic on PR 1107).
check("wrapped pointer", titleRoles(page("Policy Data Page\nThis page forms part of your\nPolicy Provisions\nIssued by Harbourview Life"), []).has("policy_wording"), false);
check("wrapped pointer 2", titleRoles(page("Policy Data Page\nThis Policy Data Page forms part of the\nPolicy Provisions\nand should be read with your certificate"), []).has("policy_wording"), false);
check("title after a heading still counts", titleRoles(page("Harbourview Life Assurance\nPolicy Provisions"), []).has("policy_wording"), true);
// The stored role: the document-kind rules run before the reader check, so the wording must stay one there too (TE2 on PR 1107).
const read = (role: string, text: string, insured: string[] = []) => verifiedExtraction(PolicyExtractionSchema.parse({
  documentType: "Policy document", documentRole: role, documentNotes: [], insurer: "Harbourview Life Assurance", productName: "Evergreen Shield", productsMentioned: ["Evergreen Shield"],
  policyNumber: null, groupPolicyNumber: null, policyType: "Life", policyholder: null, personalCoverageConfirmed: false, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: insured.map((name) => ({ name, relationshipHint: "self", coverages: [] })), referenceCoverages: [], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [],
  keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
}), page(text), { allPages: page(text) }).documentRole;
const fullWording = provisions + "\n5. The premium is payable on the due date shown in the Policy Schedule.\n6. The policy number is printed on the Policy Schedule.";
check("kind rules: provisions wording", deterministicDocumentRole(page(fullWording), "policy_wording"), "policy_wording");
check("stored: provisions wording", read("policy_wording", fullWording), "policy_wording");
const wordingEn = ["Harbourview Life Assurance", "Evergreen Shield", "Policy Wording", "1. The Insured means the person named in the Policy Schedule.", "2. The premium and sum insured are shown in your Policy Schedule."].join("\n");
check("stored: titled wording with pointers", read("policy_wording", wordingEn), "policy_wording");
// A schedule, and a data page that points to the provisions, keep their kind at every step.
check("stored: schedule", read("personal_schedule", schedule, ["Chan Mei Ling"]), "personal_schedule");
check("kind rules: data page", deterministicDocumentRole(page(dataPage), "personal_schedule"), "personal_schedule");
// "Terms and conditions apply" under a schedule title is no wording title.
const tcApply = ["Harbourview Life Assurance", "Evergreen Shield", "Terms and conditions apply", "Policy Schedule", "Policy No. EG-2290417", "Life Insured: Chan Mei Ling"].join("\n");
check("kind rules: T&C apply", deterministicDocumentRole(page(tcApply), "personal_schedule"), "personal_schedule");
// A policy page headed "Policy Provisions" that fills in its own number, life insured, sum and premium is that policy's
// (Critic on PR 1107): the kind rules leave it to the reader, as before.
const filledProvisions = ["Acme Whole Life", "Policy Provisions", "Policy Number: W123456", "Life Insured: Jo Tan", "Sum Assured: S$100,000", "Premium: S$1,200 yearly", "Policy Owner: Jo Tan"].join("\n");
check("kind rules: filled-in provisions page", deterministicDocumentRole(page(filledProvisions), "personal_schedule"), "personal_schedule");
check("kind rules: filled-in provisions page, no model role", deterministicDocumentRole(page(filledProvisions), null), null);
// The same fields without a colon: label and value spaced, an OCR'd table's pipes or tabs, or Chinese labels (Critic).
for (const [label, lines] of [
  ["spaced", ["Policy Provisions", "Policy No W123456", "Insured Jo Tan", "Sum Assured S$100,000"]],
  ["pipe table", ["Policy Provisions", "Policy No. | W123456", "Life Assured | Jo Tan", "Basic Sum Assured | SGD 100,000"]],
  ["tab table", ["Policy Provisions", "Policy Number\tW123456", "Life Assured\tJO TAN", "Sum Assured\tSGD 100,000"]],
  ["Chinese labels", ["保單條款", "保單編號: 12345678", "受保人: 陳大文", "保額: HK$100,000"]],
] as const) check(`kind rules: filled-in provisions page, ${label}`, deterministicDocumentRole(page(lines.join("\n")), "personal_schedule"), "personal_schedule");
// A wording that only defines those fields stays a wording.
const definesFields = ["Policy Provisions", "Policy Number means the number shown in the Policy Schedule.", "Insured Person means the person named in the Policy Schedule.", "Insured: the person named in the schedule", "Sum Assured means the amount shown in the Policy Schedule."].join("\n");
check("kind rules: a wording that defines the fields", deterministicDocumentRole(page(definesFields), "personal_schedule"), "policy_wording");
const definesNumbered = ["Policy Provisions", "Policy No. 3 of these provisions applies.", "Insured Person Means The Person Named", "Premium means the amount shown."].join("\n");
check("kind rules: a wording clause numbered like a field", deterministicDocumentRole(page(definesNumbered), "personal_schedule"), "policy_wording");
// A wording's contents page or definitions table is not a filled-in page (Test engineer): the heading still settles it.
const contents = ["Policy Provisions", "Contents", "Policy number 3", "Premium 5", "Sum Assured 7"].join("\n");
check("kind rules: a wording's contents page", deterministicDocumentRole(page(contents), null), "policy_wording");
const definitionsTable = ["Policy Provisions", "Policy Number | 2.1 the number shown in the Policy Schedule", "Life Assured | 2.2 The Person Named", "Premium | 2.4 the amount shown in the Policy Schedule"].join("\n");
check("kind rules: a wording's definitions table", deterministicDocumentRole(page(definitionsTable), null), "policy_wording");
console.log(`wording title: ${n} passed`);
