/** A policy that prints its term in words ("Cover: whole life") instead of an end date is said as printed on Home and on Life
 * stages, never "End date not printed … a schedule or renewal notice that prints the date would show it here" (TE2 round 74
 * #3). Invented household and insurer. Pure; no database, no network.
 *   npm run -s policies:lifetime-term-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { forSchoolYear, printedLifetimeTerm, printedYearlyRenewal } from "@/lib/policies/lifetime-term";
import { lifeStages } from "@/lib/policies/life-stages";
import type { PolicyDate } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const day = (iso: string) => Date.parse(iso + "T00:00:00Z") / 86_400_000;
const date = (key: string, name: string, extra: Partial<PolicyDate> = {}): PolicyDate => ({ key, name, insurer: "Harbourline Assurance", state: "no_date", documentIds: [key],
  endsOn: null, endsText: null, source: null, daysLeft: null, startedOn: null, sooner: [], renewal: null, ...extra });

test("LT1 a labelled whole-life or lifetime term on its own line is read", () => {
  for (const t of ["Cover: whole life", "Policy term: Whole of life", "Coverage period - lifetime", "Term: Whole Life.", "Insurance period: lifetime", "Coverage duration: for life", "Schedule\nCover: whole life\nSum assured: ¥5,000,000"])
    assert.equal(printedLifetimeTerm([t]), "Whole life", t);
});
test("LT2 never a product name, prose, a mixed line or the premium term", () => {
  for (const t of ["Product: Whole Life Plus", "This whole life plan pays on death", "Cover: whole life and critical illness", "Premium term: whole life", "Premium payment term: to age 65", "Cover: to age 99", "Benefit period: Lifetime", "Benefit Period - Lifetime", "Benefit duration: for life", "Period: lifetime", "Duration: for life"])
    assert.equal(printedLifetimeTerm([t]), null, t);
});
test("LT2b the policy's own type line, or whole life with its premium payable for life and a benefit on death (TE2 round 163 #4)", () => {
  const old = "Wren Whole Life With Profits\nSum assured: $50,000 with profits\nPayable on death\nYearly premium: $1,042.00 payable for life";
  for (const t of ["Policy type: Whole Life", "Plan type: Whole of life insurance", "Type of policy: whole life", old, "Wren Whole Life Plan\nDeath benefit: S$20,000\nPremiums are payable for life."]) assert.equal(printedLifetimeTerm([t]), "Whole life", t);
  for (const t of ["Policy type: Whole life and critical illness", "Rider type: Whole life", old.replace(" payable for life", ""), old.replace("Payable on death\n", ""), old.replace("Whole Life", "Family Life"), old.replace("Wren Whole Life With Profits", "Wren Hospital Income\nYou may convert to a whole life plan"),
    old.replace("payable for life", "payable for life insurance"), old.replace("Yearly premium", "Rider premium"), "Wren Whole Life Plan\nDeath benefit: S$20,000\nPremiums are payable for life or until age 65."]) assert.equal(printedLifetimeTerm([t]), null, t);
  // A guide to several plans, a term plan's own schedule, or a cover that prints an end is never whole life.
  const forLife = "\nDeath benefit: S$20,000\nPremiums are payable for life.";
  for (const t of ["Plan guide\nTerm assurance\nPremiums payable for 20 years\nWhole life assurance" + forLife, "Your policy booklet\nWhole Life\nEndowment" + forLife, "Wren Whole Life Assurance Ltd\nWren Term 65" + forLife,
    "Wren Whole Life Critical Care\nCover ends at age 85" + forLife, "Wren Whole Life\nExpiry date: see endorsement" + forLife, "Wren Whole Life\nNo death benefit is payable.\nPremiums are payable for life.", "Plan type: Term\nPlan type: Whole life"]) assert.equal(printedLifetimeTerm([t]), null, t);
  assert.equal(printedLifetimeTerm(["Policy type: Term", "Our whole life plan" + forLife]), null, "its own schedule says term; the booklet's page is about another plan");
  // The loader fetches a page for its type line alone, or "Policy type: Term" on a page with no whole life words is never seen.
  assert.ok(readFileSync("lib/policies/policy-dates-load.ts", "utf8").includes("|(policy|plan|product|insurance|cover)[[:space:]]+type|type[[:space:]]+of[[:space:]]+(policy|plan|insurance|cover)|expir|period[[:space:]]+of|(term|endowment)[[:space:]]+(life|insurance|assurance|policy|plan)|(cover|coverage|policy|plan|insurance)[^\\n]{0,30}[[:space:]](end|ends|to|until|till|ceases?|stops?|term|period|terminates?))'"));
  assert.equal(printedLifetimeTerm(["Wren Whole Life\nPremium payment term: for life" + forLife, "Rider type: Term"]), "Whole life", "a premium term or a rider's type is no other plan");
  assert.equal(printedLifetimeTerm(["Wren Whole Life Plan\nPayable on death", "Premiums are payable for life."]), null, "on two pages, two papers' words are never joined");
});
test("LT2c a whole sentence that says the cover is for life (TE2 round 165 #4)", () => {
  for (const t of ["Cover is for life", "Wren Lifelong Care\nYour cover is for life.\nS$600 a month", "This policy covers you for life.", "The plan covers the life assured for the whole of life.", "Your policy cover lasts for your lifetime.".replace("for your", "for the rest of your").replace("lifetime", "life")]) assert.equal(printedLifetimeTerm([t]), "Whole life", t);
  for (const t of ["Cover is for life or until age 85.", "Your cover is for life insurance only.", "Rider cover is for life.", "Cover is not for life.", "If you pay every premium, your cover is for life.", "Cover is renewable for life.", "Cover is for life.\nCover ends at age 85.",
    "Policy type: Term\nCover is for life.", "Premium cover is for life."]) assert.equal(printedLifetimeTerm([t]), null, t);
});
test("LT2d never for life beside an end, a yearly period, another plan or a rider's heading, on any page (Critic)", () => {
  for (const t of ["Expiry: 01/05/2045", "Cover end: 1 May 2045", "Coverage until age 85", "Death cover to age 99", "This policy is renewable each year.", "Period of insurance: 01/01/2026 to 31/12/2026", "Plan B\nCover to 65"]) {
    assert.equal(printedLifetimeTerm(["Cover is for life.\n" + t]), null, t); assert.equal(printedLifetimeTerm(["Cover is for life.", t]), null, `${t} on another page`);
  }
  assert.equal(printedLifetimeTerm(["Critical Illness Rider\nCover is for life."]), null);
  for (const t of ["Premiums are payable until age 65.", "Premiums end on 1 May 2030.", "S$600 a month"]) assert.equal(printedLifetimeTerm(["Your cover is for life.\n" + t]), "Whole life", t);
});
test("LT2e the plan's own name in place of 'this policy', though it is renewed each year (TE2 round 191 #4)", () => {
  const notice = "Harbour Life Notice\nHarbour Life\nYour Harbour Life cover is renewed from 1 December 2026.\nPremium for the year: S$1,020.00\n";
  assert.equal(printedLifetimeTerm([notice + "Harbour Life covers you for life."], "Harbour Life"), "Whole life");
  assert.equal(printedLifetimeTerm([notice + "Harbour Life covers you for life."]), null);
  // A benefit's own heading is no name of the policy.
  assert.equal(printedLifetimeTerm(["Harbour Family Plan\nCritical Care\nCritical Care covers you for life.\nDeath benefit for 20 years"], "Harbour Family Plan"), null);
  for (const t of [notice + "Harbour Life covers you for life.\nCover ends on 30 November 2027.", notice + "Harbour Plus covers you for life.", notice + "Rider:\nHarbour Life covers you for life.", "Tern Term Plan\nTern Term Plan covers you for life.",
    notice.replace("from 1 December 2026", "for the period to 30 November 2027") + "Harbour Life covers you for life.", notice + "Harbour Life covers you for life insurance claims."]) assert.equal(printedLifetimeTerm([t], t.startsWith("Tern") ? "Tern Term Plan" : "Harbour Life"), null, t);
});
test("LT7 cover for one school year, as a whole sentence (TE2 round 191 #5)", () => {
  for (const t of ["Cover is for the school year.", "Policy no. 1\nYour cover is for the 2026 school year only.", "This plan lasts for one academic year"]) assert.equal(forSchoolYear(t), true, t);
  for (const t of ["Cover is for the school year or until age 18.", "Fees are for the school year.", "Cover is for life.", "Cover for school years 1 to 6"]) assert.equal(forSchoolYear(t), false, t);
});
test("LT6 a benefit printed as paid for life is said as printed, never as a date (TE2 rounds 90 #3 and 95)", () => {
  for (const t of ["Benefit payable for life while the disability lasts.", "LifeIncome Plus pays you a guaranteed monthly income for life.", "Monthly Annuity Payout: S$720, payable for life from 1 May 2024",
    "Monthly income payable for life from May 1, 2024.", "Lifetime income of S$800 a month",
    "Payments continue for as long as the annuitant lives.", "The monthly benefit is paid for the rest of your life."])
    assert.equal(printedLifetimeTerm([t]), "Pays for life", t);
  for (const t of ["Premiums are payable for life.", "Premium Term: payable until age 67", "This benefit is paid for life insurance claims only.", "You may choose to receive the payout for life.",
    "Death benefit payable on the death of the life assured.", "The benefit is not payable for life.", "Benefit duration: for life", "Benefit period: Lifetime limit applies",
    // Critic and TE2 on PR 1236: a conditional, limited or other-policy mention, "life-threatening", and "for life of the
    // policy" are no benefit paid for life.
    "Total Permanent Disability: a monthly benefit is payable for life once TPD is admitted.", "The monthly benefit is payable for life or until age 65, whichever is earlier.",
    "Payable for life or 5 years, whichever is shorter.", "Income benefit is payable for 5 years, or for life if the policy is surrendered.",
    "Claims paid for life of this policy while in force", "Room and board paid for life of the plan up to 100 days", "Benefit: Income for life of the insured to age 65 only.",
    "Term cover ends at age 65. The beneficiary can apply for the proceeds to be paid as income for life.",
    "Lifetime income is available at retirement under a separate annuity product.", "Lump sum paid for life-threatening illnesses",
    "Pays 100% of the sum assured for life-threatening conditions", "Benefits are payable for life of the policy (term of 20 years)",
    "Hospital cash benefit payable for lifetime of this policy only"])
    assert.equal(printedLifetimeTerm([t]), null, t);
  assert.equal(printedLifetimeTerm(["Cover: whole life", "Benefit payable for life."]), "Whole life", "a printed whole-life term comes first");
  // Critic on PR 1236: only a whole-life term is cover running on at every later stage; a benefit paid for life is said as
  // printed, and its cover is not counted as in place.
  const life = readFileSync("lib/policies/life-stages.ts", "utf8"), page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.ok(life.includes('(e == null && p.lifeTerm === "Whole life"); }).map((p) => p.name);'));
  assert.ok(page.includes('cover: policies.some((p) => p.endsOn != null || p.lifeTerm === "Whole life"),') && page.includes('end == null && p.lifeTerm !== "Whole life" ? " open" : ""'));
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(home, /\{p\.lifeTerm\}, as printed/);
});
test("LT3 Life stages says it as printed, keeps it in place in every stage, and never as 'end not printed'", () => {
  const r = lifeStages({ dates: [date("wl", "Sakura Whole Life", { lifeTerm: "Whole life" }), date("ci", "Crisis Cover")], covers: [], values: [], dateOfBirth: "1980-01-01", today: day("2026-12-22") });
  assert.deepEqual(r.policies.map((p) => p.name), ["Sakura Whole Life"]);
  assert.deepEqual(r.noDates, ["Crisis Cover"], "a policy with nothing printed is still named once");
  assert.equal(r.policies[0].lifeTerm, "Whole life");
  assert.deepEqual(r.stages[0].endNotPrinted, []);
  assert.deepEqual(r.stages[0].inPlace, ["Sakura Whole Life"]);
});
test("LT5 a yearly renewal day with no year is said as printed (TE2 round 84 #2)", () => {
  for (const t of ["This policy renews yearly on 1 August. The rider renews yearly on 1 March.", "This policy renews yearly on 1 August.", "Your cover renews each year on 1 August.", "Renews yearly on 1 August", "Renewal date: 1 August each year", "Renewable annually on the 1st of August", "The policy renews on 1 August every year", "Policy Date: 1 August 2021\nThis plan renews yearly on 1 Aug."])
    assert.equal(printedYearlyRenewal([t]), "Renews each year on 1 Aug", t);
  // Never a dated renewal (read as a date elsewhere), a premium due day, a policy date, or two different days.
  for (const t of ["Your annual limit renews each year on 1 January", "Annual deductible renews each year on 1 January", "The no claim discount renews annually on 1 August",
    "Wallet balance renews every year on 1 Jan", "Dependants' cover renews yearly on 1 August", "Policy anniversary: 1 August each year", "The rider renews yearly on 1 August", "Renews yearly on 31 Feb",
    "Renewal date: 1 August 2027", "Renews yearly on 1 August 2027", "Policy Date: 1 August 2021", "Premium due yearly on 1 August", "This policy renews yearly on 1 August. This plan renews yearly on 1 March.", "Renews on 1 August"])
    assert.equal(printedYearlyRenewal([t]), null, t);
  const r = lifeStages({ dates: [date("ci", "Koh CI Cover", { renewsYearly: "Renews each year on 1 Aug" }), date("x", "Crisis Cover")], covers: [], values: [], dateOfBirth: "1980-01-01", today: day("2026-12-22") });
  assert.deepEqual(r.policies.map((p) => p.name), ["Koh CI Cover"], "shown, never hidden as printing nothing");
  assert.equal(r.policies[0].renewsYearly, "Renews each year on 1 Aug");
  assert.deepEqual(r.stages[0].endNotPrinted, []);
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(home, /const noDate = \(p: PolicyDate\) => p\.state === "no_date" && !p\.lifeTerm && !p\.renewsYearly && !p\.lapsed && !p\.pagesOnFile && !p\.endsWithJob && !p\.renewalPayBy;/);
  assert.match(home, /\{p\.renewsYearly\}, as printed/);
  assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /if \(!p\.endsOn && p\.renewsYearly\) return `\$\{p\.renewsYearly\}, as printed`;/);
  assert.match(readFileSync("lib/policies/policy-dates-load.ts", "utf8"), /printedYearlyRenewal\(pages\.filter/);
});
test("LT4 Home gives it its own row and chip; the page reads the term only for policies with no date", () => {
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(home, /const noDate = \(p: PolicyDate\) => p\.state === "no_date" && !p\.lifeTerm && !p\.renewsYearly && !p\.lapsed && !p\.pagesOnFile && !p\.endsWithJob && !p\.renewalPayBy;/);
  assert.match(home, /\{p\.lifeTerm\}, as printed/);
  assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /if \(!p\.endsOn && p\.lifeTerm\) return `\$\{p\.lifeTerm\}, as printed`;/);
  assert.match(readFileSync("lib/policies/policy-dates-load.ts", "utf8"), /policies\.filter\(\(p\) => p\.state === "no_date"\)\.flatMap/);
});

for (const f of failures) console.error("FAIL", f);
console.log(`lifetime term: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
