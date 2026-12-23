/** A premium printed in a table whose heading alone says "premium" ("Premium table (annual):" then "Basic plan BasicCare:
 * SGD 310") is printed in the document: the fact check keeps it (TE2 #954: the plan's premium was dropped and Premiums left
 * it out with no note). A figure under a waiver, rate or benefit heading, a heading far above, or one separated by a line of
 * words, still is not a premium line. Made-up documents; no database, network or model.
 *   npm run -s documents:premium-heading-test */
import assert from "node:assert/strict";
import { test } from "node:test";
import { factCheckExtraction, underPremiumHeading } from "@/lib/documents/fact-check";
import { PolicyExtractionSchema } from "@/lib/ai/extract-policy";
import { summariseRecords, type PremiumRecordRow } from "@/lib/policies/premium-summary";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

const PERSON = "Grace Lim Hui Min";
const extraction = (amount: number) => PolicyExtractionSchema.parse({
  documentType: "Policy schedule", documentRole: "personal_schedule", documentNotes: [], insurer: "Coral Assurance (fictitious)", productName: "BasicCare", productsMentioned: ["BasicCare"],
  policyNumber: "CRL-99100", groupPolicyNumber: null, policyType: "Health", policyholder: null, personalCoverageConfirmed: true, startDate: null, renewalOrExpiryDate: null,
  insuredPeople: [{ name: PERSON, relationshipHint: "self", coverages: [] }],
  referenceCoverages: [], premium: { amount, currency: "SGD", frequency: "yearly" }, paymentRecords: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [],
});
const kept = (text: string, amount = 310) => factCheckExtraction(extraction(amount), [{ pageNumber: 1, text }]).extraction.premium.amount;
const head = (lines: string[]) => `POLICY SCHEDULE (fictitious)\nLife Assured: ${PERSON}\nPolicy number CRL-99100\n` + lines.join("\n");

test("a premium under a 'premium' heading is kept", () => {
  assert.equal(kept(head(["Premium table (annual):", "Basic plan BasicCare: SGD 310"])), 310);
  assert.equal(kept(head(["Annual Premiums", "Basic plan BasicCare\tSGD 1,240.00", "Ward Rider\tSGD 310.00"])), 310, "a later row of the same table");
  assert.equal(kept(head(["Monthly premium:", "BasicCare  S$310"])), 310);
});
test("a premium on a line that says premium in Korean, Japanese or Chinese is kept (TE2 on #1173)", () => {
  assert.equal(kept(head(["월 보험료: 52,300원"]), 52300), 52300);
  assert.equal(kept(head(["납입 금액 52,300원"]), 52300), 52300);
  assert.equal(kept(head(["保険料 3,280円"]), 3280), 3280);
  assert.equal(kept(head(["입원 일당 52,300원"]), 52300), null, "a daily hospital benefit is not the premium");
});
test("a premium on a line that says premium in Portuguese, Spanish, French or German is kept (TE2 round 76 #2)", () => {
  assert.equal(kept(head(["Prêmio mensal: R$ 89,50"]), 89.5), 89.5);
  assert.equal(kept(head(["Prémio anual: EUR 412,00"]), 412), 412);
  assert.equal(kept(head(["Mensalidade: R$ 640,00"]), 640), 640);
  assert.equal(kept(head(["Prima mensual: USD 45.00"]), 45), 45);
  assert.equal(kept(head(["Cotisation annuelle : EUR 380,00"]), 380), 380);
  assert.equal(kept(head(["Monatsbeitrag: EUR 52,40"]), 52.4), 52.4);
  assert.equal(kept(head(["Indenização por morte: R$ 89,50"]), 89.5), null, "a death benefit is not the premium");
  assert.equal(kept(head(["Primary care visit: USD 45.00"]), 45), null, "'primary' is not 'prima'");
});
test("benefits and refunds that share a premium word are not premium lines (Critic and TE2 on #1178)", () => {
  for (const line of ["Prima diagnosi di tumore: EUR 50.000,00", "Indennità prima del ricovero: EUR 50.000,00", "Prêmio por sobrevivência: R$ 50.000,00",
    "Leistungsprämie: EUR 50.000,00", "Prämienbefreiung bis EUR 50.000,00", "Prämienrückerstattung: EUR 50.000,00", "Premio por sobrevivencia: R$ 50.000,00", "Eigenbeitrag: EUR 50.000,00", "Beitragsbefreiung bis EUR 50.000,00", "Beitragsrückerstattung: EUR 50.000,00"])
    assert.equal(kept(head([line]), 50000), null, line);
  assert.equal(kept(head(["Premio annuo: EUR 50.000,00"]), 50000), 50000, "Italian premio still is");
  assert.equal(kept(head(["Beitrag monatlich: EUR 50.000,00"]), 50000), 50000, "Beitrag still is");
  assert.equal(kept(head(["Jahresprämie: EUR 50.000,00"]), 50000), 50000, "Jahresprämie still is");
  assert.equal(kept(head(["Prima: USD 50,000.00"]), 50000), 50000, "Spanish 'Prima:' still is");
  assert.equal(kept(head(["Prima total a pagar USD 50,000.00"]), 50000), 50000, "Spanish 'Prima total' still is");
});
test("control: the plain premium line is kept as before", () => {
  assert.equal(kept(head(["Annual premium for the basic plan BasicCare: SGD 310"])), 310);
});
test("anything else still does not count as printing the premium", () => {
  assert.equal(kept(head(["Premium Waiver Benefit:", "Sum assured SGD 310"])), null, "waiver heading");
  assert.equal(kept(head(["Premium rates:", "Age 40: SGD 310"])), null, "a rate table");
  assert.equal(kept(head(["Premium table (annual):", "See the benefits below.", "Room and board: SGD 310"])), null, "a line of words between");
  assert.equal(kept(head(["Premium table (annual):", "Row 1 SGD 100", "Row 2 SGD 200", "Row 3 SGD 250", "Room and board: SGD 310"])), null, "heading more than three lines above");
  assert.equal(kept(head(["Benefits", "Room and board: SGD 310"])), null, "no premium word");
  assert.equal(kept(head(["The premium shown in your renewal notice applies to this plan and to every rider attached to it at renewal", "Room and board: SGD 310"])), null, "a long sentence is not a heading");
});
test("a sum, benefit or cover row under a premium heading is never the premium (Critic #964)", () => {
  assert.equal(underPremiumHeading(["Premium Summary", "Sum Assured SGD 100,000"], 1), false);
  assert.equal(underPremiumHeading(["Your premium:", "Death benefit: SGD 100,000"], 1), false);
  assert.equal(underPremiumHeading(["Premium (SGD)", "Death 100,000", "Critical illness 50,000", "Hospital cash 100"], 3), false);
  assert.equal(underPremiumHeading(["Premium table (annual):", "Basic plan: SGD 310", "Sum insured: SGD 100,000"], 2), false);
  assert.equal(underPremiumHeading(["Premium table (annual):", "Sum insured: SGD 100,000", "Basic plan: SGD 310"], 2), false, "a sum row between");
  assert.equal(underPremiumHeading(["Your premium:", "Basic plan: SGD 310"], 1), false, "a heading with no table or period word");
  assert.equal(underPremiumHeading(["Premium table (annual):", "Basic plan BasicCare: SGD 310"], 1), true);
  assert.equal(kept(head(["Premium table (annual):", "Sum insured: SGD 310"])), null);
  // TE2 #964 mutants: the heading must say premium, and a waiver, rate, benefit or summary heading never counts.
  assert.equal(underPremiumHeading(["Annual limits:", "Plan A: SGD 310"], 1), false, "no premium word");
  assert.equal(underPremiumHeading(["Annual premium waiver:", "Plan A: SGD 310"], 1), false, "waiver heading");
  assert.equal(underPremiumHeading(["Annual premium rates:", "Plan A: SGD 310"], 1), false, "rates heading");
  assert.equal(underPremiumHeading(["Annual premium summary:", "Plan A: SGD 310"], 1), false, "summary heading");
  assert.equal(underPremiumHeading(["Annual premium benefit:", "Plan A: SGD 310"], 1), false, "benefit heading");
  assert.equal(underPremiumHeading(["Annual premium:", "Plan A: SGD 310"], 1), true, "control: the same row under a plain premium heading");
  // Benefit rows a hospital plan prints are never the premium (TE2 #964 LOW).
  for (const row of ["Room and board: SGD 310", "Ward charges SGD 310", "Surgical fees SGD 310", "Outpatient: SGD 310", "Accident medical expenses SGD 310"])
    assert.equal(underPremiumHeading(["Annual premium:", row], 1), false, row);
  // A rider's row is named after its cover: kept, unless it prints a sum, limit or value.
  for (const row of ["Critical Illness Rider: SGD 310", "Ward Rider SGD 310", "Co-pay Rider: SGD 310"]) assert.equal(underPremiumHeading(["Annual premium:", row], 1), true, row);
  assert.equal(underPremiumHeading(["Annual premium:", "Critical Illness Rider sum assured: SGD 50,000"], 1), false);
  for (const row of ["Death Rider benefit: SGD 100,000", "Rider: death benefit SGD 100,000", "Rider: critical illness SGD 100,000", "Critical Illness Rider: hospital SGD 300", "Benefit Rider: SGD 310"])
    assert.equal(underPremiumHeading(["Annual premium:", row], 1), false, row);
});
// TE2 round 96 #2: an annual statement lists each policy's premium under "Premiums paid in 2026:"; the year read as money and
// the heading had no table or period word, so every printed premium was dropped.
test("rows under a heading of premiums paid in a year", () => {
  const rows = ["Premiums paid in 2026:", "CI Protect 65, Ong Jia Hui: S$1,060.80", "HospiCare Plus, Daniel Ong Wei Han: S$412.00"];
  assert.equal(underPremiumHeading(rows, 1), true); assert.equal(underPremiumHeading(rows, 2), true);
  assert.equal(underPremiumHeading(["Premiums paid this year", "PureTerm 30: S$745.20"], 1), true);
  assert.equal(underPremiumHeading(["Premiums paid in 2026:", "Sum assured: S$100,000"], 1), false, "a sum is never a premium");
  assert.equal(underPremiumHeading(["Claims paid in 2026:", "Plan A: S$412.00"], 1), false, "no premium word");
  assert.equal(underPremiumHeading(["Premium refunds paid in 2026:", "Plan A: S$412.00"], 1), false, "a refund heading");
});
test("underPremiumHeading reads only the lines above", () => {
  assert.equal(underPremiumHeading(["Premium table:", "Plan SGD 310"], 1), true);
  assert.equal(underPremiumHeading(["Plan SGD 310", "Premium table:"], 0), false);
  assert.equal(underPremiumHeading(["Premium table:", "", "Plan SGD 310"], 2), false, "a blank line ends the table");
});

// TE2 PR 1245: once the statement's rows are kept, the same plan arrives twice, from the statement (no number, yearly) and
// from a receipt (numbered, monthly). It is one premium; two numbered plans, or two different costs, stay two.
test("a statement's unnumbered premium and a receipt's numbered one for the same plan are counted once", () => {
  const rec = (id: string, policy: string, extra: Partial<PremiumRecordRow>): PremiumRecordRow => ({ id, policy_id: policy, family_member_id: "jiahui", insurer: "Harbourline Life", product_name: "CI Protect 65",
    policy_number: null, amount: "1060.80", currency: "SGD", frequency: "yearly", payment_date: null, period_start: null, created_at: "2026-12-16", notes: null, ...extra }) as PremiumRecordRow;
  const statement = rec("s", "doc-statement", {}), receipt = rec("r", "doc-receipt", { policy_number: "HL-CP-5507218", amount: "88.40", frequency: "monthly" });
  const once = summariseRecords([receipt, statement]);
  assert.deepEqual(once.map((i) => [i.policy_number, i.annual]), [["HL-CP-5507218", 88.4 * 12]]);
  assert.equal(summariseRecords([statement, receipt]).length, 1, "either order");
  // Controls: a different yearly cost, another person, another insurer, another plan name, or two numbered rows stay two.
  assert.equal(summariseRecords([receipt, rec("s", "doc-statement", { amount: "1200.00" })]).length, 2, "different cost");
  assert.equal(summariseRecords([receipt, rec("s", "doc-statement", { family_member_id: "daniel" })]).length, 2, "another person");
  assert.equal(summariseRecords([receipt, rec("s", "doc-statement", { insurer: "Coral Assurance" })]).length, 2, "another insurer");
  assert.equal(summariseRecords([receipt, rec("s", "doc-statement", { product_name: "CI Protect 75" })]).length, 2, "another plan");
  assert.equal(summariseRecords([receipt, rec("s", "doc-statement", { policy_number: "HL-CP-5507999" })]).length, 2, "two numbers");
  // Two unnumbered rows of the plan on the statement (a plan and its rider under one name): nothing is folded.
  assert.equal(summariseRecords([receipt, statement, rec("s2", "doc-statement2", {})]).length, 3, "not certain which");
});

// Critic on #1245: what the policy pays out (a bonus, dividend, interest, rebate, coupon, maturity amount) is never a premium
// row under a premium heading; the plan's own premium row still is.
test("a bonus, dividend or interest row under a premium heading is no premium", () => {
  for (const row of ["Reversionary bonus: S$1,240.00", "Cash dividend SGD 320", "Interest credited: S$45.10", "Premium rebate S$50.00", "Annual coupon S$600", "Maturity amount: S$20,000"])
    for (const head of ["Premium table (annual):", "Premiums paid in 2026:"]) assert.equal(underPremiumHeading([head, row], 1), false, `${head} / ${row}`);
  assert.equal(underPremiumHeading(["Premiums paid in 2026:", "Basic plan EduSaver: S$1,200.00"], 1), true);
  // The same words inside a plan's or rider's name are its name (Critic on #1248).
  for (const row of ["Bonus plan premium S$745.20", "Maturity Plan: S$745.20", "Dividend Saver Plan S$745.20", "Coupon Saver Plan S$745.20", "Interest-free plan premium S$300", "Interest Rider S$50", "Rebate rider S$50"])
    assert.equal(underPremiumHeading(["Premium table (annual):", row], 1), true, row);
  // Only a plan word straight after it makes it a name: "Bonus paid on policy anniversary" is still a bonus.
  for (const row of ["Bonus paid on policy anniversary S$300", "Interest on premiums S$30", "Bonus on plan S$300"])
    assert.equal(underPremiumHeading(["Premium table (annual):", row], 1), false, row);
  // TE2 on #1248: a plan named with such a word is a plan, and a payout row does not end the table for the rows after it.
  for (const row of ["Maturity Plus Saver: S$1,200.00", "Bonus Builder 10: S$900.00", "Dividend Life S$640.00", "Heron Endowment 20 (after loyalty rebate): S$1,960.00"])
    assert.equal(underPremiumHeading(["Premiums paid in 2026:", row], 1), true, row);
  assert.equal(underPremiumHeading(["Premiums paid in 2026:", "Reversionary bonus: S$1,180.00", "Heron Saver 15, Ong Jia Hui: S$1,960.00"], 2), true, "the row after a bonus row");
  assert.equal(underPremiumHeading(["Premiums paid in 2026:", "Reversionary bonus: S$1,180.00", "Heron Saver 15, Ong Jia Hui: S$1,960.00"], 1), false, "the bonus row itself");
});
