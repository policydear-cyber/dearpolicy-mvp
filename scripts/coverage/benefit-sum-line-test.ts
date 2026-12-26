/**
 * A schedule line's amount is a benefit's sum only when its own printed label says so. A premium, a waiver of premium, a
 * fund, surrender or cash value, a policy loan, a fee or tax charged on the policy, or the person's own share of a bill
 * is never a cover's sum: no Home tile, no total, no claim amount (TE P1: "Life Cover Premium A$1,200" and "Life Insurance
 * Fund Value RM45,000" gave a death amount; "TPD Premium Waiver S$3,000" is stored under Total Permanent Disability).
 * Made-up schedules in S$, A$, RM, Rp, £, €, HK$ and ₹, in English, Malay, Indonesian, French, German and Chinese; each
 * kind has a control that stays a sum. Pure: no database, no model, no network.
 *   npm run coverage:benefit-sum-line-test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
let fetches = 0;
globalThis.fetch = (() => { fetches++; throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failed: string[] = [];
const t = (name: string, fn: () => void) => { try { fn(); passed++; console.log("  ok  " + name); } catch (e) { failed.push(name); console.error("  FAIL " + name + ": " + (e instanceof Error ? e.message.split("\n")[0] : String(e))); } };

async function main() {
  const { notABenefitSum, lineLabel, benefitSumKind, asBenefitLine, asBenefitLines, perUnitLimitLine, paysNothing } = await import("@/lib/coverage/benefit-sum-line");
  const { categoryOfRow, categoryRows } = await import("@/lib/coverage/table-figures");
  const row = (excerpt: string, amount = 0) => ({ benefit: excerpt.split(/[:\t]| - /)[0], section: null, column: null as string | null, pays: "amount" as const, figure: { kind: "printed" as const, amount, currency: "SGD" }, qualifier: null, fromDay: null, maxDays: null, conditions: [], source: { excerpt } }) as never as Parameters<typeof categoryRows>[1][number] & { column: string | null };
  const { coverageForBenefit } = await import("@/lib/policies/benefit-catalog");
  const kind = (evidenceText: string, amount: number) => benefitSumKind({ evidenceText, amount });
  const held = (evidenceText: string, amount: number) => assert.equal(kind(evidenceText, amount), "withhold", `«${evidenceText}» ${amount}: the cover stays, its figure is withheld`);
  const whole = (evidenceText: string, amount: number) => assert.equal(kind(evidenceText, amount), "sum", `«${evidenceText}» ${amount} is the cover's sum`);
  const not = (evidenceText: string, amount: number) => assert.equal(notABenefitSum({ evidenceText, amount }), true, `«${evidenceText}» ${amount} is no benefit sum`);
  const sum = (evidenceText: string, amount: number) => assert.equal(notABenefitSum({ evidenceText, amount }), false, `«${evidenceText}» ${amount} is a benefit sum`);

  t("premiums and contributions are never a sum (A$, S$, RM, Rp, £, €, Chinese)", () => {
    not("Life Cover Premium\tA$1,200", 1200); not("Term Life Premium S$1,204.50 yearly", 1204.5); not("Annual premium: RM2,400", 2400);
    not("Premi tahunan Rp4.800.000", 4800000); not("Monthly premium £18.40", 18.4); not("Prime annuelle 1 250,00 €", 1250);
    not("Jahresprämie €980", 980); not("年度保费 HK$12,000", 12000); not("Takaful contribution RM1,800 a year", 1800); not("Caruman bulanan RM150", 150);
  });
  t("a waiver of premium is never the cover it waives for", () => {
    not("TPD Premium Waiver\tS$3,000", 3000); not("Waiver of Premium (Critical Illness) S$2,400", 2400);
    not("Premium Waiver (TPD) RM1,200", 1200); not("Beitragsbefreiung €600", 600);
  });
  t("a value the policy holds is never a sum it pays on a claim", () => {
    not("Life Insurance Fund Value\tRM45,000", 45000); not("Guaranteed Cash Value at year 10: S$12,340", 12340); not("Surrender value £8,200", 8200);
    not("Nilai tunai Rp25.000.000", 25000000); not("Valeur de rachat 15 000 €", 15000); not("Rückkaufswert €7.500", 7500); not("现金价值 HK$30,000", 30000);
    not("Account value as at 31 Dec: S$56,789.10", 56789.1);
  });
  t("a loan, a fee or a tax on the policy, and the person's own share of a bill, are never a sum", () => {
    not("Policy loan outstanding S$4,000", 4000); not("Policy fee S$50", 50); not("Stamp duty RM10", 10); not("GST S$72", 72);
    not("Deductible S$3,500 per policy year", 3500); not("Excess £250 each claim", 250); not("Co-insurance cap S$3,000", 3000); not("Selbstbehalt €150", 150);
  });
  t("controls: the cover's own sums stay sums, also when a product's name says Premium or Premier", () => {
    sum("Death\tS$500,000", 500000); sum("Total Permanent Disability A$500,000", 500000); sum("Sum assured RM200,000", 200000);
    sum("Premium Plan sum assured S$100,000", 100000); sum("Premier ward: Room and board S$1,200 a day", 1200); sum("Premium Shield annual limit S$1,500,000", 1500000);
    sum("Surgeon's fee up to S$2,000", 2000); sum("Hospital charges as charged, up to RM150,000", 150000); sum("Uang pertanggungan Rp500.000.000", 500000000);
    sum("Capital décès 250 000 €", 250000); sum("身故保额 HK$1,000,000", 1000000); sum("Accidental death ₹5,00,000", 500000); sum("Home Loan Protection: death S$300,000", 300000); sum("Mortgage loan cover RM400,000", 400000);
  });
  t("the label is the line's own: a premium printed on the next row does not touch the sum above it, and the other way round", () => {
    const page = "Death benefit S$500,000\nAnnual premium S$1,204.50";
    sum(page, 500000); not(page, 1204.5);
    assert.equal(lineLabel(page, 1204.5), "Annual premium S$");
    sum("Sum insured S$250,000; Premium S$300", 250000); not("Sum insured S$250,000; Premium S$300", 300);
  });
  t("only the words right before the figure decide: brackets, qualifiers, dates and an earlier clause never do (Critic H1, TE F1)", () => {
    sum("Overseas Medical Expenses (Excess: S$100) S$500,000", 500000); sum("Overseas medical expenses (no excess applies) S$250,000", 250000);
    sum("Deductible S$3,500, Annual Limit S$1,000,000", 1000000); not("Deductible S$3,500, Annual Limit S$1,000,000", 3500);
    sum("Annual limit after deductible S$1,500,000", 1500000); sum("Pays medical expenses in excess of S$500 up to S$10,000", 10000);
    sum("Hospitalisation (co-insurance 10% applies) S$1,000,000", 1000000); sum("Daily room & board (inclusive of GST) S$500", 500);
    sum("Room & board including service charges: S$800 per day", 800); sum("Funeral expenses including undertaker fees S$5,000", 5000);
    sum("Accidental Death (premiums waived on claim) RM100,000", 100000); sum("Accidental death — in addition to the cash value, S$50,000", 50000);
    sum("Krankheitskosten ohne Selbstbeteiligung 100.000 €", 100000); sum("Medical Expenses Franchise €75  Plafond €150 000", 150000);
    not("Medical Expenses Franchise €75  Plafond €150 000", 75);
    sum("Life Cover S$500,000 Premium S$1,200", 500000); not("Life Cover S$500,000 Premium S$1,200", 1200);
    not("Fund value as at 30 Sep 2026: A$45,210.33", 45210.33); not("Guaranteed cash value at age 65: S$80,000", 80000); not("Total premium (incl. GST) S$1,080", 1080);
    not("Cotisation annuelle 1 200 €", 1200); not("Nilai Serahan / Surrender value\tRM45,000", 45000); not("Premium payable S$1,000", 1000);
  });
  t("a cover word after the term, or a sum named as the other choice, keeps the line", () => {
    sum("Rental Vehicle Excess S$1,000", 1000); sum("Car Rental Excess Cover £2,000", 2000); sum("Excess Waiver Benefit A$5,000", 5000);
    sum("Return of Premium Benefit S$12,000", 12000); sum("Return of Premium S$20,000", 20000); sum("Pengembalian premi Rp20.000.000", 20000000);
    sum("Death Benefit: 101% of premiums paid or Sum Assured of S$200,000, whichever is higher", 200000);
    sum("Death benefit: higher of sum assured or fund value S$150,000", 150000);
    sum("Mortgage loan protection — outstanding loan balance covered up to S$300,000", 300000); sum("Loan Protection Death Benefit S$300,000", 300000);
    sum("Basic Contribution Takaful Plan — Sum Covered RM200,000", 200000); sum("Sum Covered (per contribution schedule) RM100,000", 100000);
  });
  t("sentence forms in other languages stay sums (Malay, Indonesian, Chinese, French, German, English)", () => {
    sum("Manfaat kematian dibayar sebanyak RM250,000", 250000); sum("Jika Peserta meninggal dunia, santunan sebesar Rp500.000.000 dibayarkan", 500000000);
    sum("被保险人身故，本公司按基本保额 HK$1,000,000 给付", 1000000); sum("En cas de décès, nous versons un capital de 150 000 €", 150000);
    sum("Im Todesfall zahlen wir eine Leistung von 200.000 €", 200000); sum("The policy pays a death benefit of A$850,000 to your estate", 850000);
    sum("Waiting period 30 days; Critical illness S$200,000", 200000); sum("Premium ward hospital cash S$300/day", 300);
  });
  t("a cover whose figure may be a waived premium, a value or a share keeps its line and shows no figure (TE F2)", () => {
    held("Waiver of premium benefit S$3,000", 3000); held("Premium waiver cover S$3,000", 3000); held("Fund value benefit S$45,000", 45000);
    held("Payor Waiver Benefit RM1,200", 1200); held("Excess Waiver Benefit A$5,000", 5000); held("Co-insurance 10%, capped at S$3,000", 3000);
    held("Death benefit: higher of sum assured or fund value S$150,000", 150000); not("Manfaat pengecualian caruman RM2,400", 2400);
    not("Surrender value of the policy (guaranteed) S$12,000", 12000);
    // Controls: a plan tier, a mortgage cover's loan balance and a sum named after a premium alternative are whole sums.
    whole("Premium Plan Death Benefit S$500,000", 500000); whole("Contribution Takaful Plan Death Benefit RM200,000", 200000);
    whole("Mortgage loan protection — outstanding loan balance covered up to S$300,000", 300000); whole("Hospital & Surgical, 10% co-insurance, up to S$1,000,000 per year", 1000000);
    whole("Death Benefit: 101% of premiums paid or Sum Assured of S$200,000, whichever is higher", 200000); whole("Return of Premium Benefit S$12,000", 12000);
    // Strict: any not-a-sum term inside a bracket withholds, with no exemption for negations or the note's own figure.
    held("身故保险金（保费豁免除外） HK$500,000", 500000); held("Death benefit (excluding premium waiver) S$500,000", 500000);
    held("身故保险金（保费豁免）HK$3,000", 3000); held("Death Benefit (Premium Waiver) S$3,000", 3000); held("Manfaat Kematian [Pengecualian Premium] RM3,000", 3000);
    held("Accidental Death (premiums waived on claim) RM100,000", 100000);
    held("Overseas Medical Expenses (Excess: S$100) S$500,000", 500000); held("Hospitalisation (co-insurance 10% applies) S$1,000,000", 1000000);
    held("Overseas medical expenses (no excess applies) S$250,000", 250000); held("Daily room & board (inclusive of GST) S$500", 500);
    held("Critical Illness (Premium Plan) S$200,000", 200000); held("Hospital cash (fund value not affected) RM300", 300); held("Garantie décès (hors cotisations) 150 000 €", 150000);
    whole("Accidental Death (worldwide, 24 hours) S$600,000", 600000); whole("Death Benefit (Plan B) RM300,000", 300000); whole("身故保险金（基本保额） HK$1,000,000", 1000000); held("死亡保険金【保険料払込免除特約付】 ¥10,000,000", 10000000); held("死亡保険金（払込免除特約）¥3,000,000", 3000000); held("死亡保険金 払込免除特約 ¥3,000,000", 3000000);
    whole("Car Rental Excess Cover £2,000", 2000); whole("Premium ward hospital cash S$300/day", 300); whole("Death\tS$500,000", 500000);
  });
  t("a reader leaves a non-sum line out, withholds a doubtful figure, and passes a sum through unchanged", () => {
    assert.equal(asBenefitLine({ amount: "1200.00" }, "Term Life Premium S$1,200"), null);
    assert.deepEqual(asBenefitLine({ id: "a", amount: "3000" }, "Waiver of premium benefit S$3,000"), { id: "a", amount: null });
    assert.deepEqual(asBenefitLine({ id: "b", amount: 500000 }, "Death benefit S$500,000"), { id: "b", amount: 500000 });
    assert.deepEqual(asBenefitLine({ id: "c", amount: null }, "Premium S$100"), { id: "c", amount: null }, "a line with no amount has no figure to judge");
  });
  t("anything doubtful is never dropped: a figure on its own after a comma, a figure not printed, no label (nothing is removed on a guess)", () => {
    sum("Hospital & Surgical, 10% co-insurance, up to S$1,000,000 per year", 1000000);
    sum("Annual premium S$1,200", 999); assert.equal(lineLabel("Annual premium S$1,200", 999), "", "a stored figure the line does not print gives no label");
    sum("", 1000); sum("S$1,000", 1000);
  });
  t("a line stored with no figure is judged by its first cell: a waiver or premium line is no cover; any other stays", () => {
    // A schedule prints a rider's waiver with a dash for its sum ("WAIVER OF PREMIUM ON TPD BENEFIT  -"), and intake files it
    // under the cover its words name (TPD). It pays nothing out, so it is no TPD cover (re-read 1 Nov: a TPD tile lost its
    // known total to such a line).
    for (const e of ["WAIVER OF PREMIUM ON TPD BENEFIT\t-", "Premium Waiver -", "Waiver of Premium Rider (Critical Illness)\t-", "Payor Benefit\t-",
      "Pengecualian Caruman atas Hilang Upaya\t-", "Pembebasan Premium (Penyakit Kritikal)\t—", "保费豁免\t-", "豁免保費附加保障\t-", "Exonération des primes en cas d'invalidité\t-",
      "Contribution waiver on disability\t-", "Annual Premium\t-"])
      assert.equal(asBenefitLine({ amount: null }, e), null, e);
    for (const e of ["TERMINAL ILLNESS\t-", "Total and Permanent Disability\t-", "Payout Benefit\t-", "Hospital Cash Benefit - Premium Plan\t-", "Return of Premium Benefit\t-",
      "Contribution Takaful Plan\t-", "Lim Ah Kow\tS$600,000", "Premium S$100", "Premium Waiver S$3,000", "Kematian dan Hilang Upaya\t-", "身故保险金\t-", ""])
      assert.deepEqual(asBenefitLine({ amount: null }, e), { amount: null }, e);
    // A waiver joined to a real cover names that cover too, so the line stays (Critic H1, TE V1 on #292): dropping it would let
    // a tile show a known total as complete while a real cover with an unknown sum is left out.
    for (const e of ["Premium Waiver and Critical Illness Benefit\t-", "Waiver of Premium plus Accidental Death\t-", "Payor Benefit with TPD cover\t-",
      "Premium waiver; Death benefit\t-", "Contribution exemption & Takaful TPD\t-", "Premium Waiver / Early CI Payout\t-",
      "Waiver of premium (CI) – lump sum CI benefit included\t-", "Payor's Rider TPD and Death\t-", "保费豁免及重大疾病保险金\t-",
      "WAIVER OF PREMIUM AND TPD BENEFIT\t-", "Premium Waiver with Accelerated TPD Benefit\t-", "Waiver of premium & Total Permanent Disability\t-",
      "Pengecualian Caruman dan Hilang Upaya Kekal\t-", "保费豁免及全残保险金\t-", "Exonération des primes et capital invalidité\t-",
      "Beitragsbefreiung und Berufsunfähigkeitsrente\t-", "Payor Benefit plus TPD cover\t-", "Total Permanent Disability (with waiver of premium)\t-"])
      assert.notEqual(benefitSumKind({ evidenceText: e, amount: null }), "not_a_sum", e);
    // With a figure, the rules for a figure decide, as before ("Payor Benefit S$5,000" keeps its line, figure withheld).
    assert.deepEqual(asBenefitLine({ amount: 5000 }, "Payor Benefit\tS$5,000"), { amount: null });
    assert.deepEqual(asBenefitLine({ amount: 3000 }, "Death Benefit (Premium Waiver) S$3,000"), { amount: null });
  });
  // Fresh review round 2 (12 Dec): a critical illness schedule's "25% of the sum assured" was shown against its special
  // conditions line, "S$20,000 per condition, up to 5 claims", the only critical illness line stored with a figure.
  t("a figure limited per unit or by a number of claims is one benefit's limit, never the base of a share of the sum insured", () => {
    for (const [e, a] of [["Special conditions (diabetic complications)\tS$20,000 per condition, up to 5 claims", 20000], ["Hospital cash RM 200 a day", 200], ["Outpatient HK$500 per visit", 500],
      ["Fracture benefit £1,000 for each fracture", 1000], ["Juvenile illness US$5,000, up to 3 claims", 5000], ["Daily cash S$150 per hospital day", 150], ["Dental €400 per tooth", 400]] as [string, number][])
      assert.equal(perUnitLimitLine(e, a), true, e);
    // A sum per life, person, policy year or insured event may be the sum; a limit on another cell or line is not this figure's.
    for (const [e, a] of [["Sum assured: S$200,000", 200000], ["Death\tS$10,000", 10000], ["Accidental death S$100,000 per life", 100000], ["Critical illness RM 150,000 per insured person", 150000],
      ["Personal accident S$100,000 per accident", 100000], ["Sum insured S$100,000 per trip", 100000], ["Medical expenses overseas RM 300,000 for each trip", 300000], ["Life cover S$500,000\tPremium S$1,200 per month", 500000], ["Death benefit S$50,000\nHospital cash S$100 per day", 50000],
      ["Sum insured S$100,000 per policy year", 100000], ["Death S$10,000", 99], ["", 5], [null, 5]] as [string | null, number][])
      assert.equal(perUnitLimitLine(e, a), false, String(e));
  });
  t("coverageForBenefit gives no base for a share when the only matching line is such a limit, and keeps a real sum", () => {
    const cover = (id: string, category: string, amount: number, evidenceText: string) => ({ id, policyId: "p", familyMemberId: "m", category, amount, currency: "SGD", productName: "CritiCare Multi", sourcePage: 1,
      evidenceText, insurer: null, policyName: "CritiCare Multi", policyNumber: null, groupPolicyNumber: null, documentRole: null, effectiveDate: null, renewalOrExpiryDate: null });
    const contract = (coverages: ReturnType<typeof cover>[]) => ({ ownerId: "m", ownerName: "Ann Lee", name: "CritiCare Multi", insurer: null, documents: [{ id: "p" }], references: [], coverages }) as never;
    const row = (formulaKind: "sum_insured" | "fixed") => ({ id: "b", policyId: "p", productName: "CritiCare Multi", benefitName: "Early stage critical illness", traits: [], requires: [], formulaKind, formulaValue: 0.25,
      currency: "SGD", factKey: null, offsetDays: null, maximumDays: null, sourcePage: 1, quote: "Early stage critical illness\t25% of the sum assured", conditions: [], requirements: [], needsReview: false }) as never;
    const limit = cover("limit", "Critical Illness", 20000, "Special conditions (diabetic complications)\tS$20,000 per condition, up to 5 claims"), death = cover("death", "Death", 10000, "Death\tS$10,000");
    assert.equal(coverageForBenefit(contract([limit, death]), row("sum_insured")), null, "no base, and not the death line instead");
    assert.equal(coverageForBenefit(contract([limit]), row("sum_insured")), null);
    assert.equal(coverageForBenefit(contract([limit]), row("fixed"))?.id, "limit", "only a share's base is withheld");
    const sum = cover("sum", "Critical Illness", 200000, "Sum assured: S$200,000");
    assert.equal(coverageForBenefit(contract([sum]), row("sum_insured"))?.id, "sum");
  });
  t("every reader of stored schedule lines leaves such a line out", () => {
    for (const f of ["lib/coverage/facts.ts", "app/api/dashboard/route.ts", "app/api/coverage/route.ts", "lib/rag/chat.ts"])
      assert.match(readFileSync(f, "utf8"), /asBenefitLines?\(/, f + " applies the rule");
  });
  t("a figure someone in the household pays as their share is never the cover's sum (TE2 on PR 1089, 1092)", () => {
    for (const [e, a] of [["Deductible waived for children; adults pay $1,000.", 1000], ["Adults pay $1,000 excess", 1000], ["Hospital: you pay A$250 co-payment per admission", 250],
      ["Spouses of employees pay S$500 deductible", 500], ["Members pay a $500 excess per hospital admission", 500], ["Excess: adults $750, children nil", 750], ["Insured pays S$300 excess; we pay", 300], ["Adults must pay $200 excess", 200]] as [string, number][]) {
      assert.equal(benefitSumKind({ evidenceText: e, amount: a }), "withhold", e);
      assert.equal(asBenefitLine({ amount: a }, e)?.amount, null, e);
    }
    // The insurer paying is the benefit, wherever an excess is mentioned (Critic and TE2 on PR 1092).
    for (const [e, a] of [["Accidental death S$100,000 Excess S$100", 100000], ["Life cover S$100,000 no deductible", 100000], ["Hospital cash: you pay nothing, we pay S$100 per day", 100], ["Death benefit: S$200,000; adults pay no excess", 200000],
      ["We pay S$100,000 on death. Excess does not apply.", 100000], ["Hospital: we pay $500 per day; excess $100 per admission", 500], ["The insurer pays $10,000 for surgery; excess $250", 10000],
      ["Death benefit paid $250,000. No excess applies.", 250000], ["Insurer pays A$2,000 per year for extras; a $50 excess applies", 2000], ["We pay $1,000 per claim after the deductible", 1000],
      ["If you are admitted we pay $250 per day, excess $100", 250], ["For you the plan pays $300 per day; excess $100", 300], ["For members the insurer pays $2,000 per year after the excess", 2000],
      ["Your children are covered and Harbour Life pays $400 per day; excess $100", 400]] as [string, number][])
      assert.equal(benefitSumKind({ evidenceText: e, amount: a }), "sum", e);
  });
  t("a line saying no excess is charged is about the cover, not the person's share (TE2 round 59 #1)", () => {
    for (const e of ["Mia Nguyen: Gold hospital cover. No excess for dependants.", "Dependants pay no excess.", "Gold hospital cover, nil excess", "Hospital cover without excess", "Extras cover, zero co-payment"]) {
      assert.notEqual(benefitSumKind({ evidenceText: e, amount: null }), "not_a_sum", e);
      assert.notEqual(asBenefitLine({ amount: null }, e), null, e);
    }
    assert.equal(benefitSumKind({ evidenceText: "Gold hospital cover, no excess A$500", amount: 500 }), "withhold", "a figure beside it is never shown as the sum");
    for (const e of ["Hospital excess A$500", "Excess A$500", "Deductible S$3,500"]) assert.equal(benefitSumKind({ evidenceText: e, amount: Number(e.replace(/\D/g, "")) }), "not_a_sum", e);
  });
  t("no request left this machine", () => assert.equal(fetches, 0));

  t("an out-of-pocket maximum or stop-loss is what the household pays, never a sum (TE2 round 63)", () => {
    not("Out-of-pocket maximum US$6,000", 6000); not("Family medical: deductible US$1,500; OOP US$6,000", 6000); not("OOP max $6,000", 6000);
    not("Out of pocket limit: US$3,000 per person", 3000); not("Stop-loss US$4,000", 4000);
    whole("Out-of-network hospital benefit US$250,000", 250000); whole("Lifetime maximum benefit US$2,000,000", 2000000);
  });
  t("a figure printed twice is read at both places: a plan name's number never makes a deductible a sum (TE2 round 63)", () => {
    not("Choice PPO 1500 per person: deductible US$1,500; OOP US$6,000", 1500);
    whole("Gold 500 Plan: hospital benefit US$500 per day", 500);
    // Only the same row: another row printing the same figure never decides (Critic and TE2 on PR 1115).
    for (const third of ["Waiver of Premium S$100,000", "Annual Premium S$100,000", "Co-payment S$100,000"])
      whole(`Death Benefit S$100,000\nTotal Permanent Disability S$100,000\n${third}`, 100000);
    whole("Room & board: up to S$500 a day; co-payment 10% capped at S$500 per admission", 500);
  });
  t("a plan whose only line for a cover is its deductible or cap keeps that cover, with no figure (TE2 round 63)", () => {
    const ev = "Choice PPO 1500 per person: deductible US$1,500; OOP US$6,000";
    const only = [{ policy_id: "ppo", category: "Hospitalisation", amount: "1500", evidence_text: ev }, { policy_id: "ppo", category: "Hospitalisation", amount: "6000", evidence_text: ev }];
    assert.deepEqual(asBenefitLines(only, (r) => r.evidence_text).map((r) => [r.category, r.amount]), [["Hospitalisation", null]], "one cover, no figure");
    // Beside a real sum of the same document and cover, the share line goes as before.
    const withSum = [{ policy_id: "ppo", category: "Hospitalisation", amount: "1000000", evidence_text: "Annual limit US$1,000,000" }, ...only];
    assert.deepEqual(asBenefitLines(withSum, (r) => r.evidence_text).map((r) => r.amount), ["1000000"]);
    // Another document's sum does not stand for this one; this one keeps its own cover with no figure.
    const otherDoc = [{ policy_id: "hmo", category: "Hospitalisation", amount: "50000", evidence_text: "Hospital benefit US$50,000" }, ...only];
    assert.deepEqual(asBenefitLines(otherDoc, (r) => r.evidence_text).map((r) => [r.policy_id, r.amount]), [["hmo", "50000"], ["ppo", null]]);
    // A premium, waiver or value line still names no cover.
    for (const evidence_text of ["Term Life Premium S$1,204.50 yearly", "TPD Premium Waiver S$3,000", "Fund Value RM45,000"])
      assert.deepEqual(asBenefitLines([{ policy_id: "x", category: "Death", amount: String(Number(evidence_text.replace(/[^\d.]/g, "").replace(/^\./, ""))), evidence_text }], (r) => r.evidence_text), [], evidence_text);
  });
  t("a line that prints zero as what it pays is no cover held; a zero the person pays keeps the cover (TE2 round 186)", () => {
    for (const line of ["Outpatient GP visits limit: S$0", "Maternity sum insured\tS$0.00", "Outpatient kidney dialysis: up to SGD 0 per policy year", "Maternity limit - RM0"]) {
      assert.equal(paysNothing(line, 0), true, line);
      assert.deepEqual(asBenefitLines([{ policy_id: "x", category: "Outpatient", amount: "0", evidence_text: line }], (r) => r.evidence_text), [], line);
      assert.deepEqual(categoryRows(categoryOfRow({ benefit: line.split(/[:\t]| - /)[0] })!, [row(line)]), [], "table: " + line);
    }
    for (const line of ["Outpatient GP visits: you pay S$0", "Outpatient GP visits: S$0 co-payment", "GP visits, your share: S$0", "Hospitalisation: S$0 deductible, limit S$50,000", "Maternity: S$0 in the first year", "Outpatient: 0", "Specialist visit\t$0", "Preventive care: $0 per visit", "Outpatient GP visits: S$0", "Generic drugs: US$0 per prescription", "Optional personal accident cover: S$0.00", "Personal accident add-on limit: S$0.00", "Member responsibility for hospital stay: US$0", "Hospital gap: A$0", "Outpatient limit utilised: S$0", "Accumulated outpatient claims: S$0", "GP visits at panel clinics (cashless): S$0"]) assert.equal(paysNothing(line, 0), false, line);
    assert.equal(paysNothing("Outpatient GP visits: S$50", 50), false); assert.equal(paysNothing("Outpatient GP visits: S$0", null), false);
    assert.equal(paysNothing("Outpatient GP visits: S$0", 0, "Benefit limit"), true, "its column says it is the limit"); assert.equal(paysNothing("Outpatient GP visits: up to S$0", 0, "You pay"), false, "its column says it is the person's share");
    assert.equal(categoryRows("Outpatient", [{ ...row("Outpatient GP visits: up to S$0"), column: "You pay" }]).length, 1);
    for (const column of ["Out-of-pocket maximum", "Maximum you pay", "Your maximum cost", "In-network limits and copays", "Benefits and limits"]) assert.equal(categoryRows("Outpatient", [{ ...row("Outpatient specialist visit: S$0"), column }]).length, 1, column);
    assert.equal(categoryRows("Outpatient", [{ ...row("Outpatient specialist visit: S$0"), column: "Benefit limit (S$)" }]).length, 0);
    assert.equal(categoryRows("Outpatient", [row("Outpatient GP visits: S$50", 50)]).length, 1);
  });
  console.log(`\nbenefit sum line: ${passed} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
