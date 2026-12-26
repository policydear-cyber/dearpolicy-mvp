/** One person's papers that never say "insured person" or "certificate" keep the kind the reader gave them: a health plan's or
 * member's card, a travel confirmation that lists its travellers, a helper's policy ("Worker: ..."), a UK motor schedule ("Your
 * details: ...") and an app's "Your cover at a glance". Without the kind the household lost that cover. Papers that look alike
 * (a gym's card, a claim or enrolment form, an explanation of benefits, a quote, a handbook's sample card) keep none.
 * Made-up text; pure.
 *   node --import tsx scripts/documents/card-kinds-test.ts */
import assert from "node:assert/strict";
import { factCheckExtraction } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";

type Want = { no?: string; s?: string; e?: string; p?: string[] };
let failed = 0;
const T = (name: string, fn: () => void) => { try { fn(); console.log("PASS " + name); } catch (e) { failed++; console.error("FAIL " + name + ": " + (e instanceof Error ? e.message : e)); } };
const read = (role: string, text: string, w: Want) => factCheckExtraction(PolicyExtractionSchema.parse({
  documentType: null, documentRole: role, documentNotes: [], insurer: "Merlion Reef Insurance", productName: null, productsMentioned: [], policyNumber: w.no ?? null, groupPolicyNumber: null,
  policyType: null, policyholder: null, personalCoverageConfirmed: true, startDate: w.s ?? null, renewalOrExpiryDate: w.e ?? null,
  insuredPeople: (w.p ?? ["Oriel Tamsin"]).map((name) => ({ name, relationshipHint: null, coverages: [] })), referenceCoverages: [],
  premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
}), [{ pageNumber: 1, text }], { roleFromReader: true }).extraction;
const go = (name: string, role: string, text: string, w: Want) => T(name + " keeps its kind", () => {
  const x = read(role, text, w);
  assert.equal(x.documentRole, role);
  assert.deepEqual(x.insuredPeople.map((p) => p.name), w.p ?? ["Oriel Tamsin"]);
  if (w.no) assert.equal(x.policyNumber, w.no);
  if (w.s) assert.equal(x.startDate, w.s);
  if (w.e) assert.equal(x.renewalOrExpiryDate, w.e);
});
const never = (name: string, role: string, text: string) => T(name + " is no one's cover", () => assert.ok(!["certificate", "personal_schedule"].includes(String(read(role, text, {}).documentRole))));
const S = "personal_schedule", C = "certificate", N = "2026-03-01", E = "2027-02-28";
go("member card app",C,"Merlion Reef Health Insurance\nMembership card\nOriel Tamsin\nMembership no. 2201 8890\nPlan Gold 200\nValid from 01 Mar 2026 to 28 Feb 2027\nEmergency hotline +65 6000 0000",{s:N,e:E});
go("ID card US",C,"Merlion Reef Health Plan\nSubscriber: Oriel Tamsin\nMember ID XGH884120\nRxBIN 610014\nCopays: PCP $20 Specialist $40 ER $150\nDeductible $1,500",{});
go("motor cert",C,"CERTIFICATE OF INSURANCE\nMotor Vehicles (Third-Party Risks) Act\nCertificate No: MV-778120\n1. Registration mark: SGX 1234 A\n2. Name of policyholder: Oriel Tamsin\n3. Effective date of commencement of insurance: 1 March 2026\n4. Date of expiry: 28 February 2027",{no:"MV-778120",s:N,e:E});
go("travel confirm",C,"Travel Insurance Confirmation\nThank you for your purchase\nPolicy number TR-99120\nTravellers\n1. Oriel Tamsin (Adult)\n2. Corvin Tamsin (Child)\nTrip: 1 Mar 2026 - 10 Mar 2026\nDestination: Japan",{no:"TR-99120",s:N,e:"2026-03-10",p:["Oriel Tamsin","Corvin Tamsin"]});
go("home schedule",S,"HOME INSURANCE SCHEDULE\nPolicy No. H-441200\nInsured: Oriel Tamsin\nPeriod of Insurance: From 01/03/2026 To 28/02/2027 (both dates inclusive)\nRisk address: 12 Coral Way\nBuilding $300,000\nContents $50,000",{no:"H-441200",s:N,e:E});
go("declarations page",S,"HOMEOWNERS POLICY DECLARATIONS\nPolicy Number: HO 55 12009\nNamed Insured: Oriel Tamsin\nPolicy Period: 03/01/2026 to 02/28/2027 12:01 AM Standard Time\nCoverage A Dwelling $400,000",{no:"HO 55 12009",s:N,e:E});
go("auto dec",S,"AUTO POLICY DECLARATIONS\nPolicy Number A-7781200\nDrivers\nOriel Tamsin\nEffective 03/01/2026 Expires 02/28/2027\n2019 Honda Civic\nBodily injury $100,000/$300,000",{no:"A-7781200",s:N,e:E});
go("life spec page",S,"POLICY SPECIFICATIONS\nInsured: ORIEL TAMSIN\nPolicy Number: 88120041\nFace Amount: $250,000\nPolicy Date: March 1, 2026\nIssue Age: 41\nTerm Period: 20 years",{no:"88120041",s:N});
go("cover summary",S,"Your cover at a glance\nHi Oriel Tamsin\nPolicy: MR-552010\nCover starts 1 March 2026\nCover ends 28 February 2027\nHospital: $500 a day",{no:"MR-552010",s:N,e:E});
go("pet schedule",S,"PET INSURANCE SCHEDULE\nPolicy number: PET-22910\nPolicyholder: Oriel Tamsin\nPet's name: Biscuit\nStart date: 01-03-2026\nEnd date: 28-02-2027\nVet fees $5,000",{no:"PET-22910",s:N,e:E});
go("endorsement","endorsement","ENDORSEMENT NO. 2\nAttaching to and forming part of Policy No. H-441200\nName of Insured: Oriel Tamsin\nEffective date: 1 March 2026\nIt is hereby noted that the sum insured on contents is increased to $80,000",{no:"H-441200",s:N});
go("maid insurance",S,"FOREIGN DOMESTIC WORKER INSURANCE\nSchedule\nPolicy No: FDW-88120\nEmployer: Oriel Tamsin\nWorker: Siti Aminah\nPeriod: 01/03/2026 - 28/02/2028\nMedical expenses S$60,000",{no:"FDW-88120",s:N,e:"2028-02-28",p:["Siti Aminah"]});
go("e-policy",S,"e-Policy Document\nPolicy Ref: EP/2026/00812\nLife Assured Name\tOriel Tamsin\nCommencement Date\t01.03.2026\nMaturity Date\t01.03.2046\nBasic Sum Assured\tS$100,000",{no:"EP/2026/00812",s:N,e:"2046-03-01"});
go("student cert",C,"Student Medical Insurance - Confirmation of Enrolment\nStudent: Oriel Tamsin\nCertificate number: ST-00812\nCoverage period: March 1, 2026 through February 28, 2027",{no:"ST-00812",s:N,e:E});
go("dental plan letter ID",C,"DENTAL PLAN IDENTIFICATION CARD\nEnrollee: Oriel Tamsin\nEnrollee ID: 771200\nGroup: 4410\nPlan type: PPO",{});
go("UK motor",S,"Your Car Insurance Schedule\nPolicy number: UKM/88120\nYour details: Oriel Tamsin, 12 Coral Way\nCover from: 00:01 on 01/03/2026\nCover to: 23:59 on 28/02/2027\nCompulsory excess £250",{no:"UKM/88120",s:N,e:E});
go("2-digit yr",S,"POLICY SCHEDULE\nPolicy No: H-1\nInsured: Oriel Tamsin\nPeriod of insurance: 01/03/26 to 28/02/27\nContents S$50,000",{s:N,e:E});
go("ISO dates",S,"POLICY SCHEDULE\nPolicy No: H-441\nInsured: Oriel Tamsin\nInception 2026-03-01 Expiry 2027-02-28\nContents S$50,000",{no:"H-441",s:N,e:E});
go("name upper reversed",S,"POLICY SCHEDULE\nPolicy No: H-441\nInsured: TAMSIN, ORIEL\nInception 1 Mar 2026 Expiry 28 Feb 2027\nContents S$50,000",{no:"H-441",s:N,e:E});
go("4pm",S,"POLICY SCHEDULE\nPolicy Number\nH-44120\nThe Insured\nOriel Tamsin\nPeriod of Insurance\nFrom: 4.00 pm 1st March 2026\nTo: 4.00 pm 28th February 2027",{no:"H-44120",s:N,e:E});
go("UK home, start and end dates",S,"Home Insurance Schedule\nPolicy number: UKH/88120\nYour details: Oriel Tamsin, 12 Coral Way\nStart date: 1 March 2026\nEnd date: 28 February 2027",{no:"UKH/88120",s:N,e:E});
go("maid policy under the insurer's address",S,"Merlion Reef\n12 Coral Way\nPage 1 of 2\nMaid Insurance Policy\nPolicy No: FDW-88120\nWorker: Oriel Tamsin\nPeriod 1 Mar 2026 to 28 Feb 2028",{no:"FDW-88120"});
go("app summary with a next payment and a condition",S,"Your cover at a glance\nHi Oriel Tamsin\nPolicy: MR-552010\nCover starts 1 March 2026\nCover ends 28 February 2027\nNext payment due 1 April\nWe will not pay if the policy is not in force.",{no:"MR-552010"});
for (const l of ["This card is not valid without photo ID.", "Return the card once your policy is terminated.", "Call us if your card has expired."]) go("medical card that prints: " + l, C, "Larch Reef Health\nMedical card\nOriel Tamsin\nMember ID: 88120\nPanel clinics: any\nCo-payment S$10\n" + l, {});
never("medical card no longer valid", C, "Larch Reef Health\nMedical card\nOriel Tamsin\nMember ID: 88120\nPanel clinics: any\nCo-payment S$10\nThis card is no longer valid.");
go("medical card with panel clinics",C,"Larch Reef Health\nMedical card\nOriel Tamsin\nMember no. LH-20815\nPlan: Silver 100\nPanel clinics: call 6000 0000\nCo-payment S$10",{});
never("gym with a health plan row",C,"FitLab Gym\nMember card\nOriel Tamsin\nMembership no. 2201 8890\nHealth plan: Gold\nValid from 01 Mar 2026 to 28 Feb 2027");
never("pharmacy card with plan offers",C,"Harbour Pharmacy\nRewards member card\nOriel Tamsin\nMember ID: 2201889\nHealth plan offers for members\nValid until 31 Dec 2027");
never("medical card no longer valid",C,"Larch Reef Health\nMedical card\nOriel Tamsin\nMember no. LH-20815\nThis card is no longer valid. Cancelled on 1 May 2026.\nPanel clinics\nCo-payment S$10");
never("ID card, coverage terminated",C,"Merlion Reef Health Plan\nSubscriber: Oriel Tamsin\nMember ID XGH884120\nCoverage terminated 1 May 2026\nCopays: PCP $20\nDeductible $1,500");
never("gym",C,"FitLab Gym\nMembership card\nOriel Tamsin\nMembership no. 2201 8890\nValid from 01 Mar 2026 to 28 Feb 2027");
never("golf",C,"Coral Golf Club\nMember Name: Oriel Tamsin\nMember ID: 220188\nPlan: Gold\nGroup No: 12\nCover charge S$10");
never("hospital appt card",C,"Harbour Hospital\nAppointment card\nOriel Tamsin\nMember No. 2201\nCopay $20 insurance");
never("claim form",C,"Merlion Insurance\nClaim Form\nYour details: Oriel Tamsin\nPolicy number: MR-5520\nCopay\nDeductible");
never("quote",S,"Your quote at a glance\nHi Oriel Tamsin\nQuote ref: Policy no. 5520\nCover starts 1 March 2026\nCover ends 28 February 2027");
never("renewal letter",S,"Dear Oriel Tamsin\nYour policy no. MR-5520 is due.\nCover starts 1 March 2026 and ends 28 February 2027 once you pay");
never("application",C,"Health Plan Enrolment Form\nSubscriber: Oriel Tamsin\nSubscriber ID: 88120\nPPO\nDeductible $500");
never("EOB",C,"Explanation of Benefits\nSubscriber: Oriel Tamsin\nMember ID: 88120\nClaim 5521\nDeductible $500 Copay $20");
never("guide sample",C,"Member Handbook\nYour ID card\nSubscriber: Oriel Tamsin\nMember ID: 88120\nPPO deductible");
never("clinic bill",C,"Harbour Clinic\nTax Invoice\nPatient details\nMember: Oriel Tamsin\nMember ID: 88120\nCopay $20\nPanel clinic insurer");
never("worker injury claim",S,"Work Injury Claim Notification\nWorker: Oriel Tamsin\nPolicy number WI-5520\nEmployer: Reef Pte Ltd\nInsurance period 1 Mar 2026 to 28 Feb 2027");
never("app under review",S,"Your cover at a glance\nHi Oriel Tamsin\nPolicy no. MR-5520\nStatus: Cancelled\nCover starts 1 March 2026\nCover ends 28 February 2027");
never("beneficiary alone",S,"Your cover at a glance\nBeneficiary\nOriel Tamsin\nPolicy no. MR-5520\nCover starts 1 March 2026\nCover ends 28 February 2027");
never("temp card letter",C,"Medical Card Application\nEnrollee: Oriel Tamsin\nEnrollee ID: 88120\nPPO deductible");
for (const label of ["Pol. No. 88120041", "Policy Nbr: 88120041", "Pol No: 88120041", "Cert. No. 88120041"]) go(label, S, `HOME INSURANCE SCHEDULE\n${label}\nInsured: Oriel Tamsin\nPeriod of insurance: 01/03/2026 to 28/02/2027`, { no: "88120041", s: N, e: E });
never("renewal invitation",S,"Car insurance renewal invitation\nOriel Tamsin\nPolicy number: MR-5520\nCover starts 1 March 2026\nCover ends 28 February 2027\nPrice £420");
never("offer",S,"A special offer for you\nOriel Tamsin\nMember no. 552018\nInsurance Cover starts 1 March 2026\nCover ends 28 February 2027");
never("cover not paid for yet",S,"Your cover at a glance\nHi Oriel Tamsin\nPolicy no. MR-5520\nPayment pending. Cover is not active until you pay.\nCover starts 1 March 2026\nCover ends 28 February 2027");
never("page signed by the insurer's staff",S,"Your cover at a glance\nPolicy no. MR-5520\nCover starts 1 March 2026\nCover ends 28 February 2027\nYours sincerely\nOriel Tamsin\nHead of Claims");
never("page issued by a salesperson",S,"Your cover at a glance\nPolicy no. MR-5520\nCover starts 1 March 2026\nCover ends 28 February 2027\nIssued by\nOriel Tamsin\nSales Manager");
never("complaint",S,"We have received your complaint\nYour details: Oriel Tamsin\nPolicy number: MR-5520");
never("address change",S,"Change of address\nYour details: Oriel Tamsin, 12 Coral Way\nPolicy number: MR-5520\nInsurance");
never("car quote",S,"Car insurance\nYour details: Oriel Tamsin\nPolicy number: MR-5520\nThis price is valid for 30 days");
never("payslip",S,"Payslip\nWorker: Oriel Tamsin\nPolicy number WI-5520\nInsurance deduction S$20\n1 Mar 2026 to 31 Mar 2026");
never("work permit",C,"Work Permit\nWorker: Oriel Tamsin\nCertificate no. 55201\nEmployer must buy insurance\n01/03/2026 - 28/02/2028");
never("security bond",S,"Security bond guarantee\nWorker: Oriel Tamsin\nPolicy no. 55201\nInsurance guarantee to the ministry");
never("motor club card",C,"Motor Club\nMembership card\nOriel Tamsin\nMembership no. 22018890\nIncludes breakdown cover");
never("union card",C,"Workers Union\nMembership card\nOriel Tamsin\nMembership no. 22018890\nMembers get insurance discounts");
never("referral",C,"Specialist referral\nEnrollee: Oriel Tamsin\nEnrollee ID: 88120\nPCP Dr Lee\nCopay $20");
never("prior authorisation",C,"Prior authorization request\nEnrollee: Oriel Tamsin\nEnrollee ID: 88120\nIn-network\nPCP Dr Lee");
never("payment summary",C,"Payment summary\nSubscriber: Oriel Tamsin\nMember ID: 88120\nCopay $20 Deductible $500");
never("choice of plans",C,"Choose your health plan\nSubscriber: Oriel Tamsin\nSubscriber ID: 88120\nPPO or HMO\nDeductible $500");
T("a page with thousands of spaces is read quickly", () => { const at = Date.now(); read(C, "Health Plan\nMember ID 88120\n" + " ".repeat(20000) + "cover ".repeat(3000) + "\nCopay PPO", {}); assert.ok(Date.now() - at < 2000, String(Date.now() - at)); });
console.log(`card kinds: ${failed} failed`);
if (failed) process.exit(1);
