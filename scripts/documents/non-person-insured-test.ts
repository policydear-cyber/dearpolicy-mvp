// An insured that is a pet is never one of a document's insured people, so its cover never becomes a family member's own
// (TE2 round 136 #1: a dog's vet cover showed on Home as its owner's "Outpatient: Covered").
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nonPersonInsured } from "@/lib/documents/non-person-insured";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { premiumBasisFor } from "@/lib/rag/ingest";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const page = [
  "PawsSecure Dog Plan — Policy Schedule",
  "Policy No: PS-2026-88412",
  "Policyholder: Sofia Fernandez        Pet name: Mochi",
  "Insured pet: Mochi (dog)",
  "Breed: Shiba Inu   Microchip No: 900118000123456",
  "Vet fees: up to S$5,000 per year",
].join("\n");
ok(nonPersonInsured("Mochi (dog)", page), "species in the name");
ok(nonPersonInsured("Mochi", page), "an animal-only label straight before the name");
ok(!nonPersonInsured("Sofia Fernandez", page), "a person on the same line as a pet label stays a person");
ok(nonPersonInsured("Biscuit", "Insured pet\nBiscuit\nSpecies: Cat"), "label alone on the line above");
ok(nonPersonInsured("Biscuit", "Insured: Biscuit the cat."), "species right after the name");
ok(nonPersonInsured("Max", "Insured: Max - Dog\nPlan: PetCare"), "species tag after a dash");
ok(nonPersonInsured("Rex", "Name of pet: Rex"), "name of pet");
// Controls: people, including on health and motor papers that print words close to these.
ok(!nonPersonInsured("Tan Mei Ling", "Insured person: Tan Mei Ling\nPlan: Shield Plus"), "a person");
ok(!nonPersonInsured("Ali Bin Ahmad", "Insured: Ali Bin Ahmad\nVehicle: SBA1234X"), "motor insured stays a person");
ok(!nonPersonInsured("Kitty Lim", "Life assured: Kitty Lim"), "a person's name that holds no species word");
ok(!nonPersonInsured("Daniel Fox", "Insured: Daniel Fox\nPet cover add-on: not taken"), "a pet word elsewhere on the page");
ok(!nonPersonInsured("Sofia Fernandez", "Insured: Sofia Fernandez, owner of the pet"), "a person described with a pet word after a comma, no label before her");

// Critic on #1331: species words in a person's name or role.
for (const [name, text] of [["Jane Bird", "Insured: Jane Bird"], ["Peter Horse", "Insured: Peter Horse"], ["Cat Tran", "Insured: Cat Tran"], ["Wei Ming Dog", "Insured: Wei Ming Dog"],
  ["Ng Pet Kee", "Insured: Ng Pet Kee"], ["Rabbit Lim", "Insured: Rabbit Lim"], ["Sarah Tan", "Insured: Sarah Tan, Cat owner"], ["Sarah Tan", "Insured: Sarah Tan - Dog walker, premium 120"],
  ["Tan Ah Kow", "Insured: Tan Ah Kow, Horse trainer cover"], ["Jane Bird", page.replace("Mochi (dog)", "Mochi (dog)\nPolicyholder: Jane Bird")], ["Cat Tran", "Insured: Cat Tran\nPet cover add-on: Breed not covered"],
  ["Sarah Tan", "Pet owner: Sarah Tan"], ["Ahmad bin Ismail", "Insured: Ahmad bin Ismail (cat. B employee)"], ["Jane Bird", "Life Assured: Jane Bird"],
  ["Pet Lim", "Insured: Pet Lim"], ["Lucas Fernandez", "Insured: Lucas Fernandez - Pony Club member"], ["Ahmad bin Ismail (cat. B employee)", "Insured: Ahmad bin Ismail (cat. B employee)"], ["Sarah Tan", "Name of pet owner: Sarah Tan"]] as const) ok(!nonPersonInsured(name, text), `${name} stays a person: ${text}`);

// Through the fact check: the pet leaves insuredPeople, the person stays.
const raw = {
  insurer: "Peak Assurance", productName: "PawsSecure Dog Plan", policyholder: "Sofia Fernandez", productsMentioned: [], referenceCoverages: [],
  policyNumber: "PS-2026-88412", groupPolicyNumber: null, startDate: null, renewalOrExpiryDate: null, documentRole: "personal_schedule",
  personalCoverageConfirmed: true, insuredPeople: [{ name: "Mochi", relationshipHint: null, coverages: [] }], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [],
  documentNotes: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
} as unknown as Parameters<typeof factCheckExtraction>[0];
const out = factCheckExtraction(raw, [{ pageNumber: 1, text: page }]);
ok(out.extraction.insuredPeople.length === 0, "the pet is not an insured person");
ok(out.extraction.personalCoverageConfirmed === false, "no person's cover is confirmed by a pet's schedule");
// Ingest keeps a pet policy with its upload profile and, from the household's own schedule only, its premium (TE2 on #1331:
// the S$396 premium was lost; Critic on #1331: a pet plan's brochure or quote never sets one).
{
  const src = readFileSync("lib/rag/ingest.ts", "utf8");
  ok(/termsNamingNobody \|\| petOnly \|\|/.test(src), "a pet policy is kept with the profile it was uploaded for");
  ok(/premiumBasisFor\(extraction, printedText, matchedIds, petOnly\)/.test(src) && /petOnly && args\.linkUploadMember \? args\.familyMemberId/.test(src), "ingest reads its premium for that person");
  const ex = (documentRole: string | null, policyNumber: string | null = "PS-2026-88412") => ({ documentRole, policyNumber, personalCoverageConfirmed: false,
    premium: { amount: 396, currency: "SGD", frequency: "yearly" }, paymentRecords: [] }) as unknown as Parameters<typeof premiumBasisFor>[0];
  const text = page + "\nAnnual premium: S$396.00";
  ok(premiumBasisFor(ex("personal_schedule"), text, [], true) === "personal", "the pet's own schedule: its premium");
  ok(premiumBasisFor(ex("certificate"), text, [], true) === "personal", "the pet's own certificate: its premium");
  for (const role of ["brochure", "policy_illustration", "policy_wording", "product_summary", "claim_form", null]) ok(premiumBasisFor(ex(role), text, [], true) === null, `a pet ${role} sets no premium`);
  ok(premiumBasisFor(ex("personal_schedule", null), text, [], true) === null, "no policy number printed: no premium");
  ok(premiumBasisFor(ex("personal_schedule"), text, [], false) === null, "not a pet policy: the gate as before");
}
console.log(`non-person-insured-test: ${n} passed`);
