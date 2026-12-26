/** A premium answer to "how much a year / in total" gets each person's yearly total as the Payments page counts it, from
 * the same computation, never added by the model (live 15 Dec: eleven premium cards and "not added into a yearly total"
 * while Payments showed a yearly figure per person). Pure: the Payments count is a stand-in; no model, network or database.
 *   npm run simple:premium-total-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AnswerStatement } from "@/components/answer-cards";
import type { CountedPremiums } from "@/lib/policies/counted-premiums";
import type { ClaimPerson } from "@/lib/claims/person";
import { ASKS_YEARLY, YEARLY_TOTAL_ID, namesOneProduct, totalsFirst, withoutAddUpStep, withoutNotAdded, yearlyPremiumStatements } from "@/lib/simple-chat/premium-total";
import { premiumAboutOnePlan } from "@/lib/chat/premium-answer";

let passed = 0;
const failed: string[] = [];
async function check(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log("ok - " + name); }
  catch (e) { failed.push(name); console.log("not ok - " + name + "\n  " + (e instanceof Error ? e.message.split("\n")[0] : String(e))); }
}

const ANN: ClaimPerson = { id: "m1", display_name: "Ann Lee", preferred_name: null, relationship: "self" };
const BEN: ClaimPerson = { id: "m2", display_name: "Ben Lee", preferred_name: null, relationship: "spouse" };
const card = (person: string | null, amount: string, charged = true, doc = `Doc ${amount}`): AnswerStatement => ({ id: `c-${person}-${amount}`, kind: "benefit_terms", text: "Premium (Plan).", fullText: "Premium (Plan).",
  personName: person, amount: { text: amount, currencyResolved: true, illustration: false }, conditions: [], ...(charged ? { charged: true } : {}),
  source: { policyName: doc, page: 1, citationIds: [] } });
const items = (n: number) => Array.from({ length: n }, (_, i) => ({ policy_id: `p${i}` })) as never;
const counted = (annual: number | null, currency: string | null = "SGD", extra: Partial<CountedPremiums> = {}): CountedPremiums => ({ monthly: annual == null ? null : annual / 12, annual, currency,
  totals: [], items: [], oneOff: [], cashAnnual: null, medisaveAnnual: null, missing: [], countedElsewhere: [], complete: true, note: null, uploadCanHelp: false, ...extra });
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const run = (statements: AnswerStatement[], message: string, by: Record<string, CountedPremiums | null | Error>) => yearlyPremiumStatements(statements, message, [ANN, BEN], same,
  async (m) => { const v = by[m.id]; if (v instanceof Error) throw v; return v ?? null; });

async function main() {
  await check("each person with premium cards gets their yearly total, in the order the cards come, as Payments counts it", async () => {
    const out = await run([card("Ben Lee", "S$376.68"), card("Ann Lee", "S$200"), card("Ben Lee", "S$73.17")], "How much do we pay in premiums each year?", { m1: counted(7190.88), m2: counted(4520.16) });
    assert.deepEqual(out.map((s) => [s.personName, s.amount?.text, s.kind, s.id]), [["Ben Lee", "S$4,520.16", "calculation", `${YEARLY_TOTAL_ID}-1`], ["Ann Lee", "S$7,190.88", "calculation", `${YEARLY_TOTAL_ID}-2`]]);
    assert.ok(out.every((s) => (s as { charged?: true }).charged), "a premium, never 'depends on your case'");
    assert.equal(out[0].text, "Total premiums a year, as counted on the Premiums page.");
    assert.doesNotMatch(out[0].text, /\d/, "the figure is on the card, not in the words");
  });
  await check("what the total leaves out is said under it, in Payments' own words; one-off premiums are named as left out", async () => {
    const note = "The total leaves out Kestrel Life: its record does not say which currency the premium is in.";
    const [s] = await run([card("Ann Lee", "S$200")], "What are our annual premiums?", { m1: counted(2400, "SGD", { note, complete: false, oneOff: [{ product_name: "Business Single Trip" } as never] }) });
    assert.equal(s.basis, `${note} One-off premiums (Business Single Trip) are not in it.`);
  });
  await check("no total: not a yearly question, no premium card, no person, no Payments figure, two currencies, nothing counted, or the count fails", async () => {
    const cards = [card("Ann Lee", "S$200")];
    assert.deepEqual(await run(cards, "Which premiums are monthly?", { m1: counted(2400) }), [], "not asked");
    assert.deepEqual(await run([card("Ann Lee", "S$200", false)], "What do we pay each year?", { m1: counted(2400) }), [], "a benefit card");
    assert.deepEqual(await run([card(null, "S$200")], "What do we pay each year?", { m1: counted(2400) }), [], "no person");
    assert.deepEqual(await run([card("Cy Lee", "S$200")], "What do we pay each year?", { m1: counted(2400) }), [], "not in the family");
    for (const v of [counted(null, null), counted(2400, null), counted(0), null, new Error("db down")])
      assert.deepEqual(await run(cards, "What do we pay each year?", { m1: v }), [], String(v && (v as CountedPremiums).annual));
  });
  await check("a question about one plan, or cards from fewer policies than Payments counts, gets no total (TE #865 D1)", async () => {
    const one = [card("Ann Lee", "S$40", true, "Shield")];
    assert.deepEqual(await yearlyPremiumStatements(one, "How much is my Shield premium per year?", [ANN], same, async () => counted(7190.88), true), [], "one plan named");
    assert.deepEqual(await run(one, "What do I pay a year?", { m1: counted(7190.88, "SGD", { items: items(3) }) }), [], "1 policy shown, 3 counted");
    assert.equal((await run([card("Ann Lee", "S$40", true, "A"), card("Ann Lee", "S$9", true, "B"), card("Ann Lee", "S$5", true, "C")], "What do I pay a year?", { m1: counted(648, "SGD", { items: items(3) }) })).length, 1, "all 3 shown");
    assert.equal((await run(one, "What do I pay a year?", { m1: counted(480, "SGD", { items: items(1) }) })).length, 1, "the only policy");
    // The gates as wired: plan words, and a household product named.
    for (const q of ["How much is my Shield premium per year?", "annual premium for my travel policy", "What is the rider in total?"]) assert.ok(premiumAboutOnePlan(q), q);
    const house = { documents: [{ productName: "PruLink Enhanced Protector (PW9)" }, { productName: "AIA PRO LIFETIME PROTECTOR - MAX" }] };
    assert.ok(namesOneProduct("What is the PruLink Enhanced Protector premium a year?", house));
    assert.ok(!namesOneProduct("How much do we pay in premiums each year?", house));
    assert.ok(!namesOneProduct("What do we pay a year?", { documents: [{ productName: "PruLink Enhanced Protector", supersededAt: "2026-01-01" }] }));
    assert.equal(premiumAboutOnePlan("How much do we pay in premiums each year, and for which policies?"), false);
  });
  await check("the model's 'not added into a total' goes once the total is shown, and nothing else (TE #865 G1)", () => {
    assert.equal(withoutNotAdded("The documents print premiums for several policies, mostly monthly rather than yearly, so the figures below are as printed; they are not added into a yearly total."),
      "The documents print premiums for several policies, mostly monthly rather than yearly, so the figures below are as printed.");
    assert.equal(withoutNotAdded("Here are your premiums. They are not added up. Ask about any one."), "Here are your premiums. Ask about any one.");
    assert.equal(withoutNotAdded("There is no yearly total here."), "");
    // Said right above two yearly totals (live 26 Dec).
    assert.equal(withoutNotAdded("Here are the premiums each of you pays, shown as each document prints them and not as one yearly total."), "Here are the premiums each of you pays.");
    assert.equal(withoutNotAdded("Your documents print these premiums, not as a single yearly total, and two don't say how often they are paid."), "Your documents print these premiums, and two don't say how often they are paid.");
    for (const kept of ["The plan pays as one lump sum, not as a yearly amount.", "Premiums are paid monthly rather than yearly.", "It is paid monthly instead of as a yearly total of S$600."]) assert.equal(withoutNotAdded(kept), kept);
    assert.equal(withoutNotAdded("Here are your premiums, paid monthly."), "Here are your premiums, paid monthly.");
    // Live 16 Dec (PR 965 recheck): the opening said there was no yearly total above the yearly-total cards.
    assert.equal(withoutNotAdded("The documents print premiums for Desmond's critical illness plan and trip, and for Charmaine's four plans, but not a yearly total. Most are monthly, so a yearly figure would have to be worked out from them. Charmaine's Prudential PruLink premium has no frequency printed."),
      "The documents print premiums for Desmond's critical illness plan and trip, and for Charmaine's four plans. Most are monthly. Charmaine's Prudential PruLink premium has no frequency printed.");
    assert.equal(withoutNotAdded("A yearly figure needs to be calculated from them."), "");
    assert.equal(withoutNotAdded("This isn't a yearly total."), "");
    // Live 16 Dec (PR 972 recheck): another phrasing, with a joined clause after it that must stay.
    assert.equal(withoutNotAdded("The documents print premiums for each policy, but they don't give a yearly total, and two Prudential premiums don't say how often they are paid."),
      "The documents print premiums for each policy, and two Prudential premiums don't say how often they are paid.");
    assert.equal(withoutNotAdded("Your documents do not print a yearly figure."), "");
    assert.equal(withoutNotAdded("Here are the premiums, without a yearly total."), "Here are the premiums.");
    // Critic #976: a joined clause after a negated clause that starts the sentence is kept as the sentence.
    assert.equal(withoutNotAdded("The documents don't give a yearly total, but two premiums don't say how often they are paid."), "Two premiums don't say how often they are paid.");
    assert.equal(withoutNotAdded("The annual premium total would have to be worked out from them."), "");
    // Controls: other words about totals or working out stay.
    // Critic #972: other totals, sums and calculations, and anything carrying an amount or a condition, stay as written.
    for (const keep of ["This is not a total loss cover; it pays S$10,000 if you are admitted.", "There is no total cap on claims, but a S$50,000 limit per condition applies.",
      "The deductible would have to be calculated by the insurer, so the claim may be less.", "Each premium has to be added up to your account at renewal.",
      "Not a sum you can rely on; the insurer decides.", "The sum insured is S$100,000, not a sum that covers cancer.",
      "They are not added up, except the rider premium of S$10.08.", "There is no yearly total, but only if both are paid monthly.", "The yearly figure would have to be worked out, and the waiting period is 30 days.",
      // TE2 #972: each guard on its own, with no number or other condition word to save the sentence.
      "There is no total cap on claims.", "This is no total loss cover.", "The premium is not added to your account.", "The rider premium is not added to the policy.", "There is no yearly total if both are paid monthly.",
      "The overall cost would have to be worked out once the insurer confirms the rider.", "The overall premium figure would have to be worked out once the rider starts.", "The annual amount would have to be calculated by the insurer from your hospital bills.", "The annual amount would have to be calculated from your hospital bills.",
      "The Shield premium is not added, as it is paid from MediSave.", "The group premium is not added, as it is paid by the employer.", "One premium is not added because its currency is not printed.",
      "This is not the annual amount paid for hospital stays.", "There is no annual limit on claims.", "The premium is not due yet, and the yearly total is shown below.",
      "The plan does not pay a yearly figure for hospital bills, but covers the ward charges.", "It does not cover a yearly total of more than the plan limit.", "The policy never pays the annual figure in one lump."])
      assert.equal(withoutNotAdded(keep), keep, keep);
    for (const keep of ["Your claim would have to be submitted within 30 days.", "The total permanent disability premium is S$20 a month.", "The payout is worked out from the sum insured.", "Not a single premium is missing."])
      assert.equal(withoutNotAdded(keep), keep, keep);
  });
  await check("the yearly wording: 'each year', 'per year', 'a year', 'annual', 'yearly', 'p.a.', 'in total', 'altogether', 'add them up'; not 'this year' or 'monthly'", () => {
    for (const q of ["each year", "per year", "a year", "every year", "annual premium", "annually", "yearly", "S$ p.a.", "in total", "the total", "altogether", "in all", "add them up", "added up"])
      assert.ok(ASKS_YEARLY.test(`How much do we pay ${q}?`), q);
    for (const q of ["Which premiums are monthly?", "When is the premium due this year?", "Is the premium paid in advance?", "Is it paid within a year?", "the total and permanent disability premium", "total permanent disability"]) assert.equal(ASKS_YEARLY.test(q), false, q);
    // "Total" in a benefit's name matches the words, but such an answer has no premium card, so no total (above).
  });
  await check("live 17 Dec (PR 995 recheck): 'a yearly total is not shown' and 'add them up yourselves' go once the totals are shown", () => {
    assert.equal(withoutNotAdded("Your documents print each policy's premium, but a single yearly total for the household is not shown."), "Your documents print each policy's premium.");
    assert.equal(withoutNotAdded("An overall premium total is not given in your documents."), "");
    assert.equal(withoutNotAdded("The yearly total is shown below."), "The yearly total is shown below.");
    assert.equal(withoutNotAdded("A yearly total is not shown because one premium's currency is not printed."), "A yearly total is not shown because one premium's currency is not printed.");
    assert.equal(withoutNotAdded("The annual amount is not stated for this benefit."), "The annual amount is not stated for this benefit.");
    assert.equal(withoutAddUpStep("Check how often the two Prudential premiums are charged, then add up each policy's yearly cost yourselves."), "Check how often the two Prudential premiums are charged.");
    assert.equal(withoutAddUpStep("Add up each premium yourselves."), "");
    for (const keep of ["Keep your bills and add them up for the claim.", "Call Prudential to confirm how often the premium is charged.", "Add the rider when you renew.", "Add your spouse to the household.", "Add up the hospital receipts before you claim."])
      assert.equal(withoutAddUpStep(keep), keep, keep);
    // Critic #1002: no premium word, a purpose, a condition or anything after the adding up: the step stays whole.
    for (const keep of ["Check each policy's sum insured, then add them up to see your total cover.", "Look at the benefit amounts and add them up for the hospital stay.",
      "Read each schedule, then add them up, but leave out the rider that lapsed.", "Add up each policy's yearly cost yourselves, excluding the one you cancelled.",
      "Add up the figures on the schedule to see your deductible.", "Confirm with your insurer, and add them up once they reply.", "Read each schedule, then add them up."])
      assert.equal(withoutAddUpStep(keep), keep, keep);
    assert.equal(withoutAddUpStep("Note each premium's frequency, then add them up."), "Note each premium's frequency.");
    // Critic LOW: a real reason (a lapse) keeps the sentence.
    assert.equal(withoutNotAdded("A single yearly total for the household is not shown, because one policy lapsed."), "A single yearly total for the household is not shown, because one policy lapsed.");
    const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
    assert.match(hook, /answer\.nextSteps\?\.length && totals\.length >= chargedPeople\.size/);
    assert.match(hook, /const steps = answer\.nextSteps\.map\(\(t\) => withoutAddUpStep\(t\)\);/);
  });
  await check("wired in the chat turn after the answer's checks, with the household's own Payments count", () => {
    const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
    assert.match(hook, /yearlyPremiumStatements\(answer\.statements, message, context\.family, samePerson,\s*\(m\) => countedPremiums\(request\.accountId,/);
    assert.match(hook, /premiumAboutOnePlan\(message\) \|\| namesOneProduct\(message, household\)\);/);
    assert.match(hook, /const kept = withoutNotAdded\(bottom\);/);
    // A bottom line that only said "not added" is replaced, never kept beside the total (TE #865 L4).
    assert.match(hook, /const line = kept \|\| TOTAL_SHOWN_LINE;/);
    assert.match(hook, /if \(kept !== bottom\.trim\(\) && bottom\.trim\(\)\) \{[^}]*answer\.bottomLine = line;/);
    assert.equal(withoutNotAdded("They are not added into a yearly total."), "");
    // Live 15 Dec (recheck-15dec-865): the whole bottom line was this sentence; it empties, so the hook puts TOTAL_SHOWN_LINE.
    assert.equal(withoutNotAdded("I have not added anything into a yearly total, because the premiums are charged at different frequencies and some pages do not say how often."), "");
  });

  await check("the totals stand before the first premium, after anything that is no premium (live 26 Dec: they came after eleven cards)", async () => {
    const total = { ...card("Ann Lee", "S$2,400"), id: "t" }, benefit = { ...card("Ann Lee", "S$5,000", false), text: "Hospital cash limit" }, note = { ...card("Ann Lee", ""), id: "n", amount: undefined } as unknown as AnswerStatement;
    assert.deepEqual(totalsFirst([note, benefit, card("Ann Lee", "S$200"), card("Ann Lee", "S$73")], [total]).map((s) => s.id), ["n", benefit.id, "t", "c-Ann Lee-S$200", "c-Ann Lee-S$73"]);
    // Two premiums no row was tied to stood above the totals (live 26 Dec); a benefit about premiums stays where it is.
    const loose = { ...card("Ann Lee", "S$269.05"), id: "loose", text: "Monthly premium", charged: undefined }, waiver = { ...loose, id: "waiver", text: "Waiver of premium benefit" };
    assert.deepEqual(totalsFirst([waiver, loose, card("Ann Lee", "S$73")] as never, [total]).map((s) => (s as { id: string }).id), ["waiver", "t", "loose", "c-Ann Lee-S$73"]);
    assert.deepEqual(totalsFirst([note], [total]).map((s) => s.id), ["n", "t"]);
    assert.match(readFileSync("lib/simple-chat/hook.ts", "utf8"), /answer\.statements = totalsFirst\(answer\.statements, totals\);/);
  });

  console.log(`\n${passed} passed, ${failed.length} failed`);
  if (failed.length) process.exit(1);
}
main();
