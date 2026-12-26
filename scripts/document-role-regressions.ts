/**
 * What kind of paper an upload is, decided by plain code from what it prints (lib/documents/intelligence.ts,
 * lib/documents/messy.ts, lib/ai/extract-policy.ts). Four layouts a real household library stored with the wrong
 * role, rebuilt here with invented names and numbers:
 *
 *   1 a group certificate's Part 2 "Highlights of Cover" on its own (the scheme's generic terms) was stored as a
 *     personal certificate;
 *   2 a cover letter sent with the policy ("Your policy is now ready", policy schedule on page 3) was stored as an
 *     insurer letter, so the schedule's cover and its insured person were dropped;
 *   3 a personal "travel insurance summary" (policy number, policyholder, dates) was stored as generic policy wording,
 *     so nobody was read as insured and no dates were kept;
 *   4 a document titled "Policy wording" that describes endorsements was stored as an endorsement.
 *
 * Each case has a negative control that must keep its old role. Pure: no database, no model.
 */
import assert from "node:assert/strict";
import type { PdfPage } from "@/lib/documents/pdf";

let cases = 0;
const failed: string[] = [];
async function t(name: string, fn: () => unknown | Promise<unknown>) {
  try { await fn(); cases++; console.log("  ok  " + name); }
  catch (error) { failed.push(name); console.error("  FAIL " + name + ": " + (error instanceof Error ? error.message.split("\n")[0] : String(error))); }
}

async function main() {
  const intelligence = await import("@/lib/documents/intelligence");
  const { deterministicDocumentRole, sanitizePolicyExtraction } = intelligence;
  const { correspondenceRole, schedulePage } = await import("@/lib/documents/messy");
  const { detectHighConfidenceReferenceRole, buildCodeOnlyExtraction, compactSample, READING_SAMPLE } = await import("@/lib/ai/extract-policy");
  const doc = (...texts: string[]): PdfPage[] => texts.map((text, i) => ({ pageNumber: i + 1, text } as PdfPage));

  // 1. Part 2 of a group certificate on its own
  const partTwo = doc(
    "POLICY OWNERS' PROTECTION SCHEME\nThese policies are protected under the Policy Owners' Protection Scheme.\nHARBOUR UNIONS GROUP INSURANCE SCHEME (GROUP POLICY NO. G123400)\nCERTIFICATE OF INSURANCE PART 2: HIGHLIGHTS OF COVER\nFor the purpose of Part 2 of this Certificate of Insurance, \"you\" means the Insured Person.",
    "4) Full Disclosure\nAll material facts up to the Effective Date of cover must be disclosed.\n5) Premium Rates\nPremium rates are specified in the relevant Policy.",
    "Group Personal Accident\nSimple Fracture\t25% of Sum Insured, up to S$5,000",
  );
  await t("1: Part 2 Highlights of Cover on its own is a benefits guide, not a certificate", () => {
    assert.equal(deterministicDocumentRole(partTwo, null), "benefit_guide");
    assert.equal(deterministicDocumentRole(partTwo, "certificate"), "benefit_guide", "a model saying certificate does not make generic terms personal");
    assert.equal(detectHighConfidenceReferenceRole(partTwo), "benefit_guide");
  });
  await t("1: Part 2 read as a certificate by the model confirms nobody's cover", () => {
    const raw = { ...buildCodeOnlyExtraction(partTwo), documentRole: "certificate" as const, personalCoverageConfirmed: true };
    const kept = sanitizePolicyExtraction(raw, partTwo);
    assert.equal(kept.documentRole, "benefit_guide");
    assert.equal(kept.personalCoverageConfirmed, false);
  });
  await t("1 control: a certificate with Part 1 particulars and Part 2 highlights stays a certificate", () => {
    const combined = doc(
      "CERTIFICATE OF GROUP INSURANCE\nHARBOUR UNIONS GROUP INSURANCE SCHEME (GROUP POLICY NO. G123400)\nProduct, Policy Number, Particulars of Insured Person(s) and Sum Assured\tEffective Date\nGROUP TERM LIFE (POLICY NO. 1234567)\nLim Wei Jie\tS$500,000\tAs of 01/02/2023",
      "CERTIFICATE OF INSURANCE PART 2: HIGHLIGHTS OF COVER\nGroup Term Life benefits.",
    );
    assert.equal(deterministicDocumentRole(combined, null), "certificate");
    assert.equal(detectHighConfidenceReferenceRole(combined), null);
  });

  await t("1 control (R51-2): a certificate printing Part 1 as Life Assured / Sum Assured / Effective Date stays a certificate", () => {
    const lifeAssured = doc(
      "CERTIFICATE OF INSURANCE\nLife Assured: Lim Wei Jie\nSum Assured S$500,000\nEffective Date 01/02/2023",
      "CERTIFICATE OF INSURANCE PART 2: HIGHLIGHTS OF COVER\nGroup Term Life benefits.",
    );
    assert.equal(deterministicDocumentRole(lifeAssured, null), "certificate");
    const nameLine = doc(
      "CERTIFICATE OF INSURANCE\nGROUP PERSONAL ACCIDENT\nLim Wei Jie\tS$600,000\tAs of 06/10/2022",
      "CERTIFICATE OF INSURANCE PART 2: HIGHLIGHTS OF COVER\nGroup Personal Accident benefits.",
    );
    assert.equal(deterministicDocumentRole(nameLine, null), "certificate");
  });

  await t("1/3 control (R53-1): definitions are not names", () => {
    const definitions = doc(
      "CERTIFICATE OF INSURANCE PART 2: HIGHLIGHTS OF COVER\nInsured Person: any member of the Scheme\nLife Assured: the person named in Part 1",
      "Plan A Sum Insured: S$100,000\nPlan B Sum Insured: S$50,000",
    );
    assert.equal(deterministicDocumentRole(definitions, null), "benefit_guide");
    const master = doc("Harbour Group Insurance Summary\nMaster Policy No. G123400\nInsured Person: any eligible employee of the company");
    assert.notEqual(deterministicDocumentRole(master, null), "personal_schedule");
    const definedHolder = doc("Your travel insurance summary\nPolicy number : TRV2026-00012345\nPolicyholder: means the person who bought this policy");
    assert.notEqual(deterministicDocumentRole(definedHolder, null), "personal_schedule");
  });

  // 2. A cover letter sent with the policy
  const letter = "Mr Lim Wei Jie\tCustomer Service\nBlk 1 Example Road\tHotline: (65) 6000 0000\n1 March 2026\nDear Mr Lim\nYour Example Critical Illness Policy is now ready\nHere's your policy document for your safekeeping.";
  const signOff = "Thank you for choosing Example Life.\nYours sincerely\nA Person\nHead of Operations";
  const schedule = "Example Life Ltd\nPolicy Schedule\nDetails of Policy\nPolicy Number\t: 77001234\tPolicy Issue Date\t: 01/03/2026\nPlan\t: Example Critical Illness\nAssured\t: Lim Wei Jie\nLife Assured\t: Lim Wei Jie\nSum Assured\t: 200,000.00";
  const welcomePack = doc(letter, signOff, schedule, "GENERAL PROVISIONS\n1. DEFINITIONS");
  await t("2: a letter enclosing its policy schedule is the policy, not correspondence", () => {
    assert.equal(correspondenceRole(welcomePack), null);
    assert.equal(deterministicDocumentRole(welcomePack, null), "personal_schedule");
    assert.equal(detectHighConfidenceReferenceRole(welcomePack), null, "goes to the personal reading, which names the insured");
  });
  await t("2: the enclosed schedule's insured person and cover survive sanitising", () => {
    const raw = { ...buildCodeOnlyExtraction(welcomePack), documentRole: "insurer_letter" as const, personalCoverageConfirmed: true,
      insuredPeople: [{ name: "Lim Wei Jie", relationshipHint: null, coverages: [{ category: "Critical Illness", productName: "Example Critical Illness", policyNumber: "77001234", amount: 200000, currency: "SGD", notes: null, sourcePage: 3, evidenceText: "Sum Assured\t: 200,000.00", evidenceVerified: false }] }] };
    const kept = sanitizePolicyExtraction(raw, welcomePack);
    assert.equal(kept.documentRole, "personal_schedule");
    assert.equal(kept.insuredPeople.length, 1);
    assert.equal(kept.insuredPeople[0].coverages.length, 1);
  });
  await t("2 control: a letter that only mentions the policy schedule is still a letter", () => {
    const plain = doc(letter.replace("Here's your policy document for your safekeeping.", "Your policy terms are changing from 1 April 2027."), signOff, "Questions and answers\nWhat changes?\nThe Policy Schedule you hold stays the same.");
    assert.equal(correspondenceRole(plain), "insurer_letter");
    const quoting = doc(letter, signOff + "\nPlease refer to the Policy Schedule we sent last year.");
    assert.equal(correspondenceRole(quoting), "insurer_letter", "a title deep inside a page is not an enclosed document");
  });

  // 3. A personal travel insurance summary
  const summary = doc("Your travel insurance summary\nPlease call +65-6000-0000 for Overseas Emergency Assistance.\nPolicy number\t: TRV2026-00012345\nAbout this policy\nPlan name\t: Business\tCoverage start date : 01/09/2026\nCoverage end date : 06/09/2026\nAbout you (As the policyholder)\nYour name\t: Lim Wei Jie\nWho is insured under this policy\nLim Wei Jie\nPlease refer to the policy wording for the specific terms, conditions and exclusions of this policy.");
  await t("3: a travel insurance summary naming its policyholder is a personal schedule", () => {
    assert.equal(deterministicDocumentRole(summary, null), "personal_schedule");
    assert.equal(deterministicDocumentRole(summary, "policy_wording"), "personal_schedule");
    assert.equal(detectHighConfidenceReferenceRole(summary), null, "not short-circuited as generic wording");
  });
  // 3b. A quote-and-summary form naming its traveller by "Family Name / Given Name" and printing its own terms and
  // conditions (a real household's travel cover filed as policy wording, so Home showed no travel cover; invented here).
  const formSummary = doc(
    "Policy No.: 70012345\nDate of Creation: 08/08/2026\nQUOTE AND SUMMARY OF COVER\nTravel Insurance Premium is:\nSGD 52.10\nYour Agent's Details\nAgent Name:\tDIRECT (GEN-INS)\nCompany Name:\tDIRECT (GEN-INS)\nAbout You\nFamily Name:\tRivera\tGiven Name:\tAna Maria\nDate of Birth:\t03-Mar-1990\nSummary of Cover\nPlan Type:\t\tTravel Basic\nTrip Type:\t\tSingle Trip\nCover start date:\t\t11-Jan-2027\nCover end date:\t\t21-Jan-2027",
    "Declaration\nYou agree to the terms and conditions.\nTerms and Conditions\nGeneral\n1. The Policy is underwritten by Example Insurance Ltd.",
  );
  await t("3b: a quote and summary of cover naming its traveller by family and given name is a personal schedule", () => {
    assert.equal(detectHighConfidenceReferenceRole(formSummary), null, "not short-circuited as generic wording");
    assert.equal(deterministicDocumentRole(formSummary, null), "personal_schedule");
    assert.equal(deterministicDocumentRole(formSummary, "policy_wording"), "personal_schedule");
  });
  await t("3b control: the same form with blank name fields, or only an agent's and company's name, stays reference", () => {
    const blank = doc(formSummary[0].text.replace("Family Name:\tRivera\tGiven Name:\tAna Maria", "Family Name:\nGiven Name:"), formSummary[1].text);
    assert.equal(detectHighConfidenceReferenceRole(blank), "policy_wording");
    assert.notEqual(deterministicDocumentRole(blank, null), "personal_schedule");
    const agentOnly = doc(formSummary[0].text.replace("Family Name:\tRivera\tGiven Name:\tAna Maria\n", ""), formSummary[1].text);
    assert.equal(detectHighConfidenceReferenceRole(agentOnly), "policy_wording");
    const groupNumber = doc(formSummary[0].text.replace("Policy No.: 70012345", "Group Policy No.: G700123"), formSummary[1].text);
    assert.equal(detectHighConfidenceReferenceRole(groupNumber), "policy_wording", "a group scheme's number is not the person's own policy");
  });
  await t("3b control (Critic #561): a blank form whose name fields run into the next label, and a specimen, are not personal", () => {
    const { personalDocumentTitle } = intelligence;
    assert.equal(personalDocumentTitle("Travel insurance summary\nPolicy Number: 2024-00012345\nFamily Name: Given Name:\nNRIC:"), null);
    assert.equal(personalDocumentTitle("Policy summary\nPolicy No: TR12345678\nSurname:\tFirst name:\nDate of birth:"), null);
    assert.equal(personalDocumentTitle("Summary of cover\nPolicy No: TR12345678\nSurname: Date of Birth:"), null);
    assert.equal(personalDocumentTitle("SPECIMEN\nTravel insurance summary\nPolicy Number: 12345678\nFull Name: Tan Ah Kow"), null);
    assert.equal(personalDocumentTitle("Travel insurance summary\nPolicy Number: 12345678\nFull name: means the name in your passport"), null);
    // Still personal: a filled form with family and given name on one line, or a whole name.
    assert.equal(personalDocumentTitle("Summary of cover\nPolicy No.: 70012345\nSurname:\tTan\tFirst name:\tWei Jie"), "personal_schedule");
    assert.equal(personalDocumentTitle("Summary of cover\nPolicy No.: 70012345\nFull name:\tTan Wei Jie"), "personal_schedule");
    assert.equal(personalDocumentTitle("Summary of cover\nPolicy No.: 70012345\nTraveller's name: Ana Rivera"), "personal_schedule");
  });
  await t("3b control (TE #561): a lone given name, names split over lines, instructions, stand-ins and blank fields are not personal", () => {
    const { personalDocumentTitle } = intelligence;
    const head = "Summary of cover\nPolicy No.: 70012345\n";
    // A given name alone may be another household member's (TE: "Mei Ling" uploaded to Arun's profile).
    assert.equal(personalDocumentTitle(head + "Given Name:\tMei Ling"), null);
    // Family and given name on separate lines: the person check needs the name on one line, so it stays as before.
    assert.equal(personalDocumentTitle(head + "Family Name: Tan\nGiven Name: Wei Jie"), null);
    for (const blank of ["Family Name:\tPlan Type:\tTravel Basic", "Full name:\tTrip Type:\tSingle Trip", "Full name:\tCover start date:\t11-Jan-2027", "Full name: Agent Name: Lim Ah Beng", "Surname:\tCountry of residence:\tSingapore\tGiven Name:\tWei Jie"])
      assert.equal(personalDocumentTitle(head + blank), null, blank);
    for (const words of ["Surname: please write as in passport\tGiven name: please write as in passport", "Full name: must match your passport", "Full name: please print in block letters", "Full name: John Doe", "Full name: Jane Doe", "Full name: Sample Name", "Surname:\tDoe\tGiven name:\tJohn (sample)"])
      assert.equal(personalDocumentTitle(head + words), null, words);
    for (const words of ["Full name: Insured Person", "Full name: Not applicable", "Full name: Example Traveller"])
      assert.equal(personalDocumentTitle(head + words), null, words);
    assert.equal(personalDocumentTitle(head + "Full Name (as in passport):\tRaj Kumar s/o Muthu"), "personal_schedule", "a note on the label, s/o in the name");
    // The schedule labels that counted before #561 still count.
    assert.equal(personalDocumentTitle(head + "Policyholder: Lim Wei Jie"), "personal_schedule");
  });
  await t("3b: the traveller's cover is verified when the form prints family and given name on one line (TE #561)", async () => {
    const { verifyExtractionEvidence } = await import("@/lib/rag/ingest");
    const page = (name: string) => [{ pageNumber: 1, text: "Policy No.: 70012345\nAbout You\n" + name + "\nSummary of Cover\nMedical expenses overseas\tSGD 150,000" }];
    const extraction = (who: string) => ({ insuredPeople: [{ name: who, relationshipHint: null, coverages: [{ category: "Travel", productName: "Travel Basic", policyNumber: "70012345", amount: 150000, currency: "SGD", notes: null, sourcePage: 1, evidenceText: "Medical expenses overseas SGD 150,000", evidenceVerified: false }] }] }) as never;
    const ok = (text: string, who: string) => (verifyExtractionEvidence(extraction(who), page(text)) as { insuredPeople: { coverages: { evidenceVerified: boolean }[] }[] }).insuredPeople[0].coverages[0].evidenceVerified;
    assert.equal(ok("Family Name:\tRivera\tGiven Name:\tAna Maria", "Ana Maria Rivera"), true);
    assert.equal(ok("Full name: Ana Maria Rivera", "Ana Maria Rivera"), true, "unchanged: the whole name");
    assert.equal(ok("Family Name: Rivera\nGiven Name: Ana Maria", "Ana Maria Rivera"), false, "a name split over two lines is not proof");
    assert.equal(ok("Family Name:\tRivera\tGiven Name:\tAna", "Ana Maria Rivera"), false, "every part of the name must be printed");
    // Words gathered from other fields or other people never make a name (TE #561 V3, V4, V4b).
    assert.equal(ok("Family Name: Tan    Given Name: Mei Ling    Emergency contact: Wei", "Wei Tan"), false);
    assert.equal(ok("Full name: Mei Ling Tan    Full name: Wei Lim", "Wei Tan"), false);
    assert.equal(ok("Insured persons: Mei Ling Tan, Wei Lim", "Wei Tan"), false);
    assert.equal(ok("Family Name: Tan    Given Name: Mei Ling    Emergency contact: Wei", "Mei Ling Tan"), true, "the form's own name still verifies");
    // A shorter name the household keeps is part of the one name the form prints: the same person, as on main (Critic #561).
    assert.equal(ok("Full name:\tWei Tan Ah Kow", "Wei Tan Ah Kow"), true);
    // A part of a longer printed name verifies no figure: "Wei Tan" in "Tan Wei Ling" may be someone else (TE #561 W1, W1b,
    // L4). A short form gets no figure here, as on main.
    assert.equal(ok("Family Name:\tTan\tGiven Name:\tWei Ling", "Wei Tan"), false);
    assert.equal(ok("Insured person: Tan Wei Ling", "Wei Tan"), false);
    assert.equal(ok("Policyholder: Tan Wei Ling", "Wei Tan"), false);
    assert.equal(ok("Family Name:\tLim\tGiven Name:\tWei Jie, Daniel", "Daniel Lim"), false);
    assert.equal(ok("Family Name:\tLim\tGiven Name:\tWei Jie, Daniel", "Lim Wei Jie Daniel"), true);
    const { personPrinted } = await import("@/lib/documents/fact-check");
    assert.equal(personPrinted("Family Name: Tan    Given Name: Mei Ling    Emergency contact: Wei", "Wei Tan"), false, "TE #561 V3: words from two fields");
    assert.equal(personPrinted("Full name: Mei Ling Tan    Full name: Wei Lim", "Wei Tan"), false, "TE #561 V4: words from two people");
    assert.equal(personPrinted("Family Name: Tan    Given Name: Mei Ling", "Mei Ling Tan"), true);
    // Short forms of the printed name stay printed, as on main (Critic #561 HIGH-1).
    assert.equal(personPrinted("Name of Insured: Jessica Tan Mei Ling\tNRIC: S1234567A", "Jessica Tan"), true);
    assert.equal(personPrinted("Family Name: Lim\tGiven Name: Wei Jie, Daniel", "Daniel Lim"), true);
    assert.equal(personPrinted("Full name: Ahmad bin Ismail", "Ahmad Ismail"), true);
    assert.equal(personPrinted("Policyholder: Daniel Lim\nFamily Name: Lim\tGiven Name: Wei Jie, Daniel", "Daniel Lim"), true);
    assert.equal(personPrinted("Full name: Tan Ah Kow\nLife Assured: Tan Ah Kow", "Tan Ah Kow"), true);
    assert.equal(personPrinted("Full name: Mei Ling Tan\tLife Assured: Lim Daniel", "Daniel Lim"), true, "another role field on a form line (Critic #561 LOW)");
    assert.equal(personPrinted("Insured: Lim Wei Jie  Sum assured 100,000", "Lim Wei Jie"), true, "a page with no form name field reads as before");
    assert.equal(personPrinted("Lim, Wei Jie   Plan A", "Wei Jie Lim"), true, "a line with no form name field reads as before");
  });
  await t("3 control: a generic summary with no printed policy number stays reference", () => {
    const generic = doc("Travel insurance summary of benefits\nThe policyholder is the person named in the schedule. Policy number means the number on your schedule.\nTerms and conditions apply. Please read the policy wording.");
    assert.notEqual(deterministicDocumentRole(generic, null), "personal_schedule");
    assert.equal(detectHighConfidenceReferenceRole(generic), "policy_wording");
  });
  await t("3 control (R51-1): a group scheme summary with a group policy number and no named person is not personal", () => {
    const group = doc("Harbour Group Insurance Summary\nGroup Policy No. G123400\nThe Sum Insured is shown in your certificate.\nThe insured person means a member of the scheme.");
    assert.notEqual(deterministicDocumentRole(group, null), "personal_schedule");
    const noName = doc("Your travel insurance summary\nPolicy number : TRV2026-00012345\nPolicyholder:\nSum insured as stated.");
    assert.notEqual(deterministicDocumentRole(noName, null), "personal_schedule", "a policy number without a named person is not enough");
  });

  // 4. A policy wording that describes endorsements
  const wording = doc("Celebrate living\nExample Travel insurance\nPolicy wording\nThis is your contract for your insurance policy.", "Quick reference\nOptional covers\t22", "Insured person means the person named in the summary.\nAny endorsement we issue forms part of this policy.");
  await t("4: a document titled Policy wording stays wording though it mentions endorsements", () => {
    assert.equal(deterministicDocumentRole(wording, null), "policy_wording");
    assert.equal(deterministicDocumentRole(wording, "endorsement"), "policy_wording");
  });
  await t("4 control: an endorsement is still an endorsement", () => {
    const endorsement = doc("ENDORSEMENT NO. 2\nPolicy number: 77001234\nLife assured: Lim Wei Jie\nWith effect from 1 May 2026 the sum assured is S$250,000.");
    assert.equal(deterministicDocumentRole(endorsement, null), "endorsement");
    const late = doc("Example Life Ltd\nNotice to policyholder\nPolicy number: 77001234\nLife assured: Lim Wei Jie\nThis endorsement changes your effective date.");
    assert.equal(deterministicDocumentRole(late, null), "endorsement", "an endorsement not titled as wording keeps the old rule");
  });

  await t("TE-EXTRA controls: a group scheme summary naming its company policyholder; an endorsement citing the policy wording", () => {
    const group = doc("Harbour Unions group insurance summary\nGroup Policy No. G1234567\nPolicyholder : Harbour Unions Council\nPlease refer to the policy wording for the terms.");
    assert.notEqual(deterministicDocumentRole(group, null), "personal_schedule", "a group policy number is not a personal policy number");
  });
  await t("TE-EXTRA control 2: an endorsement citing the policy wording", () => {
    const endorsement = doc("Example Life Ltd\nNotice to policyholder\nPolicy number: 77001234\nLife assured: Lim Wei Jie\nThis endorsement changes your effective date.\nAll other terms of the policy wording stay the same.");
    assert.equal(deterministicDocumentRole(endorsement, null), "endorsement", "the words policy wording deep in an endorsement do not make it the wording");
  });

  // 5. A policy pack: a cover page, a welcome letter, the "SCHEDULE PAGE", then the contract and its endorsement clauses
  const packCover = "Example Life\n\nYour Policy\nInside";
  const packLetter = "Example Life (Singapore) Pte. Ltd.\n8 Example Street\n1 MAR 2026\nFor enquiries, please contact our\nTAN MEI LING\tClient Services Officers\nBLK 1 EXAMPLE ROAD\tTel: 6000 0000\nDear Ms Tan\nWelcome to Example Life. Enclosed is your policy contract.\nYours sincerely\nA Person";
  const packSchedule = "Page 1 of 2\nSCHEDULE PAGE\n70012345\nPOLICY NUMBER\nOWNER\tTAN MEI LING\nLIFE INSURED\tTAN MEI LING\nPOLICY START DATE\t1 MAR 2026\nPLAN NAME\tEXAMPLE BUILDER 10\nSUM INSURED\t$50,000\nPREMIUM\t$400.00 MONTHLY";
  const packValues = "Page 2 of 2\n70012345\nPOLICY NUMBER\nTABLE OF GUARANTEED CASH VALUE\nEND OF POLICY YEAR\tGUARANTEED CASH VALUE\n1\t0";
  const packWording = (n: number) => "Example Life (Singapore) Pte Ltd\nExampleBuilder\nGeneral conditions " + n + "\nThis policy is a contract between you and us. The life insured and the premium are shown in the schedule page.\nEndorsement\nAny endorsement we issue forms part of this policy. Sum insured means the amount in the schedule page.";
  const pack = doc(packCover, packLetter, packSchedule, packValues, ...Array.from({ length: 54 }, (_, i) => packWording(i + 1)));
  await t("5: a policy pack holding its SCHEDULE PAGE is the policy, not an endorsement or a letter", () => {
    assert.equal(schedulePage(pack), 3);
    assert.equal(correspondenceRole(pack), null, "the letter encloses the schedule page");
    assert.equal(deterministicDocumentRole(pack, null), "personal_schedule");
    assert.equal(deterministicDocumentRole(pack, "endorsement"), "personal_schedule", "the model's endorsement does not stand");
    assert.equal(deterministicDocumentRole(pack, "insurer_letter"), "personal_schedule");
    const unsigned = doc(packCover, packLetter.replace(/\nYours sincerely\nA Person$/, ""), packSchedule, packValues, ...Array.from({ length: 54 }, (_, i) => packWording(i + 1)));
    assert.equal(deterministicDocumentRole(unsigned, "endorsement"), "personal_schedule", "without a sign-off the endorsement clauses decided it before");
  });
  await t("5: the reading is shown the schedule page of a long pack, not only the letter and the wording", () => {
    const sample = compactSample(pack, READING_SAMPLE.maxChars, READING_SAMPLE.perPageChars);
    assert.match(sample, /--- PAGE 3 ---\nPage 1 of 2\nSCHEDULE PAGE/);
  });
  await t("5 controls: wording that cites the schedule page, a specimen, a group schedule and a plain letter keep their roles", () => {
    const wordingOnly = doc("Example Life\nPolicy wording\nThis is your contract.", ...Array.from({ length: 6 }, (_, i) => packWording(i + 1)));
    assert.equal(schedulePage(wordingOnly), null);
    assert.equal(deterministicDocumentRole(wordingOnly, null), "policy_wording");
    const specimen = doc("Example Life\nProduct guide", "SCHEDULE PAGE\nPOLICY NUMBER\t[policy number]\nLIFE INSURED\t[name of the life insured]\nSUM INSURED\t[amount]");
    assert.equal(schedulePage(specimen), null, "a specimen names nobody");
    const definition = doc("SCHEDULE PAGE\nPolicy number means the number shown on this page.\nLife insured means the person named here.");
    assert.equal(schedulePage(definition), null, "a definition is not a name");
    const group = doc("Example Union Group Insurance\nSCHEDULE PAGE\nGroup policy no. G120034\nPolicyholder\tExample Union");
    assert.equal(schedulePage(group), null, "a group policy number is not the policy's own number");
    const deep = doc("Example Life\nNotice to policyholder\nPolicy number: 77001234\nLife assured: Lim Wei Jie\nYour schedule page shows the new premium.\nSCHEDULE PAGE\nThis endorsement changes your effective date.");
    assert.equal(schedulePage(deep), null, "a title deep inside a page is not the page's own title");
    assert.equal(deterministicDocumentRole(deep, null), "endorsement");
    assert.equal(correspondenceRole(doc(letter, signOff)), "insurer_letter", "a letter with nothing enclosed is still a letter");
  });

  // 6. What is not a schedule page, though it carries a schedule title (TE #160 F1-F3): only a person's name in a cell
  // that starts with a person label counts, the policy's own number, and no group, specimen or sample page.
  await t("6: wordings, summaries, nameless, specimen and group schedules are not a policy's own schedule", () => {
    const notSchedules: [string, PdfPage[]][] = [
      ["travel wording, Schedule of Benefits", doc("Example Travel Insurance\nPolicy wording", "SCHEDULE OF BENEFITS\nInsured person who is hospitalised overseas\tS$200 per day\nPlease quote your policy number on every claim.")],
      ["Sum Assured payable", doc("Example Life\nPolicy wording", "SCHEDULE PAGE\nSum Assured payable on death of the life assured\nSum Assured Amount\tS$100,000\nQuote the policy number 70012345.")],
      ["Plan holder and spouse", doc("Product Summary", "SCHEDULE PAGE\nPolicy number: 70012345\nInsured: Plan holder and spouse")],
      ["Refer to page 2", doc("SCHEDULE PAGE\nPOLICY NUMBER\t70011111\nLIFE INSURED: Refer to page 2")],
      ["To Be Advised", doc("SCHEDULE PAGE\nPOLICY NUMBER\t70011112\nINSURED: To Be Advised")],
      ["specimen", doc("SPECIMEN\nSCHEDULE PAGE\nPOLICY NUMBER\t70000000\nLIFE INSURED\tJohn Sample")],
      ["group number with a word between", doc("SCHEDULE PAGE\nGroup Insurance Policy Number: G120034\nPolicyholder: Lim Wei Jie")],
      ["company policyholder", doc("SCHEDULE PAGE\nPolicy number: 70012345\nPolicyholder: Example Union Pte Ltd")],
      ["person label mid-sentence", doc("SCHEDULE PAGE\nPolicy No. must be quoted: 70012345.\nThe Insured Person Whose Claim Is Approved")],
      ["no number", doc("SCHEDULE PAGE\nPOLICY NUMBER\nLIFE INSURED\tTAN MEI LING")],
      // Critic R289 H1
      ["header row", doc("SCHEDULE PAGE\nPolicy No.: as shown in your certificate\nInsured Person  Plan A  Plan B")],
      ["specimen placeholders", doc("Schedule Page\nPolicy Number  XXXXXXXX\nLife Assured  Date of Birth  Gender")],
      ["blank form", doc("SCHEDULE PAGE\nPolicy number:\nPolicy owner  Signature  Date")],
      ["number to be issued", doc("SCHEDULE PAGE\nPolicy number to be issued\nInsured person aged 1 to 65")],
      ["illustration", doc("SCHEDULE PAGE\nThis is an illustration.\nPolicy number: 70012345\nLife insured: Tan Mei Ling")],
      // TE #160 round 2: each refusal on its own, so only that refusal can stop it
      ["specimen with a real-looking name", doc("SPECIMEN\nSCHEDULE PAGE\nPOLICY NUMBER: 70012345\nLIFE INSURED\tTAN AH KOW")],
      ["number with no digit", doc("SCHEDULE PAGE\nPolicy number: PENDING\nLife insured: Ng Hui Min")],
      ["one-word value", doc("SCHEDULE PAGE\nPolicy number: 70012345\nInsured: Beneficiary")],
      ["Schedule of Benefits is not a schedule title", doc("SCHEDULE OF BENEFITS\nPolicy No. 1234567 must be quoted on claims\nInsured Person\tWard Class A\nRoom and board\tS$300 per day")],
      ["Schedule of Benefits with a number and a name", doc("SCHEDULE OF BENEFITS\nPolicy No.: 70012345\nLife insured: Tan Mei Ling\nRoom and board\tS$300 per day")],
      ["illustrative", doc("SCHEDULE PAGE\nFor illustrative purposes only\nPolicy number: 70012345\nLife Insured  John Doe")],
      ["quotation", doc("POLICY SCHEDULE\nQuotation\nPolicy No.: 70012345\nLife Assured: Tan Mei Ling")],
      ["Main Life / Not Applicable", doc("SCHEDULE PAGE\nPolicy number: 70012345\nLife Assured  Main Life\nSecond Life Assured  Not Applicable")],
      ["title below the fourth line", doc("Example Life\n8 Example Street\nwww.example.com\nClause 12\nSCHEDULE PAGE\nPolicy No.: 70012345\nLife insured: Tan Mei Ling")],
    ];
    for (const [name, pages] of notSchedules) {
      assert.equal(schedulePage(pages), null, name);
      assert.notEqual(deterministicDocumentRole(pages, null), "personal_schedule", name);
    }
    const plainLetter = doc("Example Life\n8 Example Street\n3 APR 2026\nDear Mr Lee\nYour revised schedule page will be sent separately.\nPolicy number: 70012345\nYours sincerely\nClient Services");
    assert.equal(correspondenceRole(plainLetter), "insurer_letter", "a letter that mentions its schedule page is still a letter");
  });
  await t("6: an endorsement that reissues the schedule page stays an endorsement (Critic R289 M1)", () => {
    const reissued = doc(packLetter, "SCHEDULE PAGE\nPOLICY NUMBER\t70012345\nLIFE INSURED\tTAN MEI LING\nEndorsement No. 3 effective 1 May 2026", packWording(1));
    assert.equal(schedulePage(reissued), null);
    assert.notEqual(deterministicDocumentRole(reissued, "endorsement"), "personal_schedule");
    const opens = doc("ENDORSEMENT NO. 3\nThis endorsement forms part of policy 70012345.", "SCHEDULE PAGE\nPOLICY NUMBER\t70012345\nLIFE INSURED\tTAN MEI LING");
    assert.equal(schedulePage(opens), null, "an endorsement that opens with its marker");
    // TE G1: a pack with an exclusion endorsement attached after its schedule page is still the policy.
    const attached = doc(packLetter, "SCHEDULE PAGE\nPOLICY NUMBER\t70012345\nLIFE INSURED\tTAN MEI LING", packWording(1), "ENDORSEMENT NO. 1\nThis endorsement forms part of policy 70012345. We will not pay for any claim arising from scuba diving.");
    assert.equal(schedulePage(attached), 2);
    assert.equal(deterministicDocumentRole(attached, "endorsement"), "personal_schedule");
  });
  await t("6: names as households print them, in any market", () => {
    for (const [name, line] of [["MY", "Life Assured: Siti Aminah binti Ahmad"], ["IN", "LIFE INSURED\tKUMAR A/L RAJAN"], ["NL", "Policyholder: Jan van Dijk"], ["SG", "Assured\t: Tan Wei Jie, Daniel\tIdentity No."], ["UK", "Policy Owner  Mr James Whitfield"]]) {
      assert.equal(schedulePage(doc("POLICY SCHEDULE\nPolicy No.: HB-2026-55120\n" + line)), 1, name);
    }
  });
  await t("6: the schedule page is in the reading's sample even when every wording page outscores it on words", () => {
    const rich = (n: number) => "Example Life\nClause " + n + "\nThe life insured, sum insured and premium (S$) are shown in the schedule page. Any endorsement forms part of this policy. Policy number means the number on the schedule page.";
    const p = doc("Example Life\nYour Policy", packLetter, "SCHEDULE PAGE\nPOLICY NUMBER\t70098765\nOWNER\tLIM WEI JIE\nLIFE INSURED\tLIM WEI JIE", ...Array.from({ length: 54 }, (_, i) => rich(i + 1)));
    assert.match(compactSample(p, READING_SAMPLE.maxChars, READING_SAMPLE.perPageChars), /--- PAGE 3 ---\nSCHEDULE PAGE/);
  });

  if (failed.length) { console.error(`document role regressions FAILED: ${failed.length} of ${cases + failed.length}`); process.exit(1); }
  console.log(`document role regressions passed: ${cases} cases`);
}

main().catch((error) => { console.error(error); process.exit(1); });
