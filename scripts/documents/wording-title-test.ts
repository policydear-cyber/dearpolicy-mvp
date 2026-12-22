/** A wording titled "Policy Provisions" / "保單條款" keeps its kind, and a clause that points to "the Policy Schedule" in
 * its first lines does not make it a schedule (TE2 round 62 #1: a wording was filed as a second policy schedule). */
import assert from "node:assert/strict";
import { plausibleRole, titleRoles } from "@/lib/documents/fact-check";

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
console.log(`wording title: ${n} passed`);
