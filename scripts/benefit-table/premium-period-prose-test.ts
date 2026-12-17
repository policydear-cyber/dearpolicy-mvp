import { readFileSync } from "node:fs";
/** Live check, 13 Dec 2026: asked what a policy costs a year, the answer's card said the schedule does not say how often
 * the premium is charged, while the model's opening line said "the premium is printed per month, not per year". How often
 * a premium is paid may be said in prose only where a premium row prints it (its label or its frequency); otherwise that
 * clause goes and the rest of the sentence stays. Made-up rows; no model, database or network.
 *   npm run benefit-table:premium-period-prose-test */
import assert from "node:assert/strict";
import { type ChatRow, dropUnprintedPremiumPeriods } from "@/lib/benefit-table/chat";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
const MEMBERS = ["Ann Lim", "Ben Lim", "Tan Wei"];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const premiumRow = (benefit: string) => ({ benefit, premium: true }) as unknown as ChatRow;
const otherRow = (benefit: string) => ({ benefit }) as unknown as ChatRow;
type St = { id: string; kind: string; text: string; fullText?: string; amount?: unknown };
const answer = (bottom: string, statements: St[] = []) => ({ summary: bottom, bottomLine: bottom, statements });
const SAID = "The schedule for Ann does not print a separate death benefit amount; it lists an accident death cover with a sum assured, and the premium is printed per month, not per year.";

test("a period no premium row prints is cut from the opening line; the rest stays", () => {
  const a = answer(SAID);
  const left = dropUnprintedPremiumPeriods(a, [premiumRow("Premium"), otherRow("Sum insured")], []);
  assert.equal(a.bottomLine, "The schedule for Ann does not print a separate death benefit amount; it lists an accident death cover with a sum assured.");
  assert.equal(a.summary, a.bottomLine);
  assert.deepEqual(left, [SAID]);
});
test("a period the premium row prints, by its label or its frequency, stays", () => {
  for (const [row, said] of [["Annual Premium", "The annual premium is shown below."], ["Premium, Monthly", "The premium is paid monthly."],
    ["Instalment Premium, Yearly", "The premium is paid every year."], ["Modal premium, Half-yearly", "The premium is paid half-yearly."],
    ["Contribution, Quarterly", "The contribution is paid quarterly."]]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow(row)], []), [], row);
    assert.equal(a.bottomLine, said, row);
  }
});
test("a period another than the printed one is cut", () => {
  const a = answer("The plan covers Ann for accidental death. The premium is paid yearly.");
  dropUnprintedPremiumPeriods(a, [premiumRow("Premium, Monthly")], []);
  assert.equal(a.bottomLine, "The plan covers Ann for accidental death.");
  const b = answer("The policy costs the amount below a year.");
  dropUnprintedPremiumPeriods(b, [premiumRow("Premium")], [], MEMBERS);
  assert.equal(b.bottomLine, "Here is what your documents say.");
});
test("a sentence that says how often is not known stays", () => {
  for (const said of ["The pages shown do not say how often this premium is charged, so a yearly cost is not stated.", "The premium frequency (monthly or yearly) is not printed.",
    "The schedule does not say whether the premium is paid monthly or yearly."]) {
    const a = answer("Here is the policy.", [{ id: "n", kind: "uncertainty", text: said, fullText: said }]);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
    assert.equal(a.statements[0].text, said);
  }
});
test("a point that only claims a period goes; a card and a point about a benefit's own period stay", () => {
  const claim = "Ann pays this premium every month.";
  const benefit = "The plan pays up to the amount below a year for outpatient care.";
  const a = answer("Here is the policy.", [{ id: "c", kind: "benefit_terms", text: "Premium, paid monthly.", amount: { text: "S$100" } }, { id: "p", kind: "fact", text: claim, fullText: claim },
    { id: "b", kind: "fact", text: benefit, fullText: benefit }, { id: "l", kind: "fact", text: "Premium per month." }]);
  dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], ["Premium per month."]);
  assert.deepEqual(a.statements.map((s) => s.id), ["c", "b", "l"]);
  assert.equal(a.bottomLine, "Here is the policy.");
});
test("with no premium row at all, a stated period is the model's own and goes", () => {
  const a = answer("Ann's plan covers accidental death, and its premium is paid annually.");
  dropUnprintedPremiumPeriods(a, [otherRow("Sum insured")], []);
  assert.equal(a.bottomLine, "Ann's plan covers accidental death.");
});
test("a period far from the premium word, or a renewal named by its period, is not the premium's (Critic #740 a, b)", () => {
  for (const said of ["The hospital benefit pays up to S$5,000 per year for each insured person under this plan and your premium is S$30.", "The hospital benefit pays up to S$5,000 per year and your premium is S$30.", "The annual renewal premium may change.",
    "Premium waiver applies for up to 12 months."]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
    assert.equal(a.bottomLine, said);
  }
});
test("other ways of saying how often are read (Critic #740)", () => {
  for (const said of ["The premium is S$100 each year.", "Premium: S$100 p.a.", "The premium is paid every 12 months.", "The premium is paid weekly.", "The contribution is paid fortnightly.",
    "The premium is paid every month.", "The premium is due every 3 months.", "The cover costs S$100 per year.", "The premium for this cover is paid monthly."]) {
    const a = answer(`Ann is covered. ${said}`);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [said], said);
    assert.equal(a.bottomLine, "Ann is covered.", said);
  }
  const a = answer("The premium is S$100 each year.");
  assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Annual Premium")], []), []);
});
test("review, rise, someone else's contribution, a premium something is in, and no total are not how often it is paid (TE #740)", () => {
  for (const said of ["The premium rates are reviewed annually by the insurer.", "Your premium may increase yearly as you age.", "CPF contributions are made monthly by your employer.", "Employer contributions are paid monthly.",
    "The plan covers one health screening per year, which is included in the premium.", "The pages show a premium but no yearly total.", "The premium may change every year at renewal."]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
    assert.equal(a.bottomLine, said);
  }
  for (const said of ["The premium is S$100/month.", "The premium is S$100 per mth.", "The premium is S$1,200/year.", "The premium is paid monthly and may increase with age later on.", "Your Medisave premium is S$300 per year.", "The premiums go to the insurer monthly.", "The employer premium is paid monthly."]) {
    const a = answer(`Ann is covered. ${said}`);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [said], said);
  }
});
test("a period the premium is paid at is never shielded by a change word, an included-in clause, no total or CPF nearby (TE #744 F1)", () => {
  for (const said of ["The premium is paid monthly, reviewed annually.", "The premium is paid yearly, may increase at renewal.", "The premium is paid annually, revised on renewal.",
    "Premium is paid yearly, with changes at renewal.", "The premium is paid monthly (reviewed yearly).", "Screening is included in the premium, which is paid monthly.",
    "Hospital stays are covered by the premium, which is paid yearly.", "The premium is S$100 monthly, with no yearly total.", "Your premium is paid from your CPF contributions monthly.",
    "The premium changes with age and is paid yearly.", "There is no total premium shown, but it is paid monthly."]) {
    const a = answer(`Ann is covered. ${said}`);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [said], said);
  }
  for (const said of ["The premium goes up yearly.", "The premium may rise yearly.", "The premium is adjusted annually at renewal.",
    "Your benefit has no yearly limit, but it is paid monthly as a cash benefit.", "The premium is S$80, and it is paid out per year as a bonus."]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
  }
});
test("a period stated for the premium is cut across sentences, on an amount, and after a pay verb; a change phrase and a benefit's period stay (TE #744 F1 retest, Critic #744 LOW)", () => {
  for (const said of ["The premium is S$30 per month, reviewed annually.", "The premium is reviewed annually. It is paid monthly.", "The premium is reviewed annually; payments are monthly.",
    "The premium is reviewed annually. Payments are due monthly.", "Premium is S$100, paid in the first week of each month, reviewed annually.", "The premium is S$30. It is paid monthly.",
    "Ann pays a premium of S$30. This is charged monthly.", "Premium: S$30. Payable monthly.", "Her premium is S$30 paid on the first of every month.", "You pay S$30 every month for this plan.",
    "The premium reviewed annually and you pay it yearly."]) {
    const a = answer(said);
    assert.ok(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS).length > 0, said);
  }
  for (const said of ["The premium is S$30. It pays S$500 per month if you cannot work.", "The premium is S$30. The plan pays S$200 per day in hospital.", "The premium is S$30. Claims are paid within a month.",
    "The plan pays out S$500 per month, and your premium is S$30.", "Premium rates are reviewed annually."]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
  }
});
test("the household paying (\"she pays it monthly\", \"you are charged S$30 monthly\", \"Ann pays yearly\") states a period like a premium word; a claim-time share or an insurer paying does not (TE #744 round 3)", () => {
  for (const said of ["Ann's premium is reviewed annually, and she pays it monthly.", "Premium rates rise yearly, so you pay more each month.", "Ann pays yearly and the premium is reviewed annually.",
    "You will pay S$30 each month.", "Ann pays S$100 every year for this policy.", "The premium amount is S$1,200 for the year.", "You are charged S$30 monthly.", "Pay S$30 monthly to keep the cover.",
    "The premium is S$1,200. You pay it yearly.", "The premium is S$30; you pay it monthly.", "The premium is S$30. Payments are due monthly, reviewed annually.", "The premium is S$30. Payments are monthly, reviewed annually.", "You pay S$30. It is paid monthly.",
    "Premium is S$30, paid on the first of each month, reviewed yearly."]) {
    const a = answer(said);
    assert.ok(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS).length > 0, said);
  }
  for (const said of ["You pay a S$500 excess per year.", "Annual deductible: you pay S$3,500 before the plan pays.", "Prudential pays S$500 per month if you cannot work.", "You pay for 20 years.",
    "Premiums are payable for 15 years (limited pay).", "The insurer pays S$1,000 per year.", "The premium is S$30. AIA pays S$500 per month if you cannot work."]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
  }
});
test("a named payer counts only when the household holds that person; roles, charge and billing are paying words (TE #744 round 4, Critic LOW)", () => {
  for (const said of ["Ben will pay S$30 monthly.", "Ann also pays S$30 monthly.", "Ann also will pay it monthly.", "Ben pays this each month.", "The premium is S$50 for the month.",
    "The owner pays S$100 each month.", "The policyholder pays yearly.", "The insured pays monthly.", "We charge S$30 monthly.", "Billing is monthly.", "Tan Wei pays S$30 per month for this policy.",
    "Ben pays on a monthly basis for this cover.", "Mr Tan pays it quarterly.", "The premium is S$30. Ann pays it monthly."]) {
    const a = answer(said);
    assert.ok(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS).length > 0, said);
  }
  for (const said of ["Manulife pays yearly dividends.", "Prudential pays yearly bonuses.", "The premium is S$30. Prudential pays S$500 per month if you cannot work.", "Great Eastern pays S$1,000 per year.",
    "The premium is S$30. Carol pays S$500 per month.", "Ben pays S$50 per visit.", "Ann pays for 10 years only."]) {
    const a = answer(said);
    assert.deepEqual(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], MEMBERS), [], said);
  }
});
test("the chat passes the household's member names, and a member called Will is a payer, not a modal (TE, Critic #744)", () => {
  assert.match(readFileSync("lib/simple-chat/hook.ts", "utf8"), /dropUnprintedPremiumPeriods\(answer, rows!, fromRows\.report\.labels, household\.members\.map\(\(m\) => m\.name\), fromRows\.report\.cards \?\? \{\},\s*Object\.fromEntries\(household\.documents\.map\(\(d\) => \[d\.policyId, d\.insurer \?\? null\]\)\)\)/);
  const a = answer("Will pays S$30 per month for this policy.");
  assert.ok(dropUnprintedPremiumPeriods(a, [premiumRow("Premium")], [], ["Will Ong"]).length > 0);
  const b = answer("Will pays S$30 per month for this policy.");
  assert.deepEqual(dropUnprintedPremiumPeriods(b, [premiumRow("Premium")], [], ["Ann Lim"]), []);
});
test("a period one plan prints is not another plan's: a sentence naming a plan whose rows print no period loses the claim (live 17 Dec, recheck-17dec-1030)", () => {
  const row = (id: string, product: string, benefit: string) => ({ id, benefit, premium: true, product, cover: product }) as unknown as ChatRow;
  const rows = [row("R1", "AIA Pro Lifetime Protector", "Premium, Monthly"), row("R2", "READYBUILDER 10", "Monthly Premium"), row("R3", "PRULink Enhanced Protector (PW9)", "Premium"), row("R4", "PRUFlexiCash", "Premium")];
  const shown = { R1: 1, R2: 1, R3: 1, R4: 1 };
  const said = "Monthly premiums are printed for the AIA plan, READYBUILDER 10, PruLink and PruFlexiCash.";
  const a = answer(said + " Charmaine's figures are below.");
  dropUnprintedPremiumPeriods(a, rows, [], MEMBERS, shown);
  assert.equal(a.bottomLine, "Charmaine's figures are below.");
  // Naming only plans whose rows print the period: kept.
  for (const keep of ["Monthly premiums are printed for the AIA plan and READYBUILDER 10.", "The READYBUILDER 10 premium is paid monthly."]) {
    const b = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(b, rows, [], MEMBERS, shown), [], keep);
  }
  // Naming one unprinted plan alone: cut.
  const c = answer("The PruFlexiCash premium is paid monthly. Here are the figures.");
  dropUnprintedPremiumPeriods(c, rows, [], MEMBERS, shown);
  assert.equal(c.bottomLine, "Here are the figures.");
  // A clause naming no plan keeps the household-wide rule, as before.
  const d = answer("These premiums are paid monthly.");
  assert.deepEqual(dropUnprintedPremiumPeriods(d, rows, [], MEMBERS, shown), []);
  // The name written another way (TE2 #1035): spaced, or the fused word's end.
  for (const said2 of ["The PRU FlexiCash premium is paid monthly.", "The Flexicash premium is paid every month."]) {
    const f = answer(said2 + " Here are the figures.");
    dropUnprintedPremiumPeriods(f, rows, [], MEMBERS, shown);
    assert.equal(f.bottomLine, "Here are the figures.", said2);
  }
  // The plan's own name as the subject of "is paid", with no premium word (TE2 #1035): cut. A payout of the plan, a plan whose
  // row prints the period, and a subject that is not only the plan's name stay.
  for (const said3 of ["PRUFlexiCash is paid monthly.", "PruLink is paid monthly.", "Your PruLink is paid every month.", "Flexicash is paid monthly.", "Ann's PRULink Enhanced Protector is payable monthly.", "Both PruLink and PRUFlexiCash are paid monthly."]) {
    const g = answer(said3 + " Here are the figures.");
    dropUnprintedPremiumPeriods(g, rows, [], MEMBERS, shown);
    assert.equal(g.bottomLine, "Here are the figures.", said3);
  }
  for (const keep of ["READYBUILDER 10 is paid monthly.", "PruFlexiCash's income is paid monthly.", "The PruFlexiCash cash benefit is paid every month.", "A claim under PruLink is paid monthly."]) {
    const h = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(h, rows, [], MEMBERS, shown), [], keep);
  }
  // A plan named only by its insurer (live 17 Dec, recheck-17dec-1035): the insurer stands for each of its shown plans.
  const rowsBy = rows.map((r, i) => ({ ...r, source: { documentId: "d" + i } }) as unknown as ChatRow);
  const insurers = { d0: "AIA Singapore Private Limited", d1: "Manulife (Singapore) Pte. Ltd.", d2: "Prudential Assurance Company Singapore (Pte) Limited", d3: "Prudential Assurance Company Singapore (Pte) Limited" };
  const live = "Monthly premiums are printed for Desmond's critical illness policy and for Charmaine's AIA, Manulife and Prudential policies; the amounts are below.";
  const i1 = answer(live);
  dropUnprintedPremiumPeriods(i1, rowsBy, [], MEMBERS, shown, insurers);
  assert.equal(i1.bottomLine, "The amounts are below.");
  for (const cut of ["The Prudential premiums are paid monthly.", "Ann pays her Prudential plans monthly."]) {
    const i2 = answer(cut + " Here are the figures.");
    dropUnprintedPremiumPeriods(i2, rowsBy, [], MEMBERS, shown, insurers);
    assert.equal(i2.bottomLine, "Here are the figures.", cut);
  }
  // An insurer whose every shown plan prints the period keeps it; company words ("Singapore", "Limited") name no one.
  for (const keep of ["The AIA and Manulife premiums are paid monthly.", "Premiums to insurers in Singapore are paid monthly."]) {
    const i3 = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(i3, rowsBy, [], MEMBERS, shown, insurers), [], keep);
  }
  // A plan written out in full whose name holds its insurer's word answers for itself (TE2 #1039 MED): AIA's other plan prints
  // no period, yet "AIA Pro Lifetime Protector is paid monthly" is that plan's own printed period.
  const twoAia = [...rowsBy, { ...rowsBy[3], id: "R5", product: "AIA Guaranteed Saver Plan", cover: "AIA Guaranteed Saver Plan", source: { documentId: "d4" } } as unknown as ChatRow];
  const ins2 = { ...insurers, d4: "AIA Singapore Private Limited" };
  for (const keep of ["AIA Pro Lifetime Protector is paid monthly.", "The AIA Pro Lifetime Protector premium is monthly."]) {
    const i4 = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(i4, twoAia, [], MEMBERS, { ...shown, R5: 1 }, ins2), [], keep);
  }
  const i5 = answer("The AIA premiums are paid monthly. Here are the figures.");
  dropUnprintedPremiumPeriods(i5, twoAia, [], MEMBERS, { ...shown, R5: 1 }, ins2);
  assert.equal(i5.bottomLine, "Here are the figures.");
  // A brand word two plans share names neither, in either order (TE2 #1039 a), and a period word inside a plan's name is
  // part of the name (b): the plan's own printed period stays.
  const brand = (id: string, product: string, benefit: string) => ({ id, benefit, premium: true, product, cover: product }) as unknown as ChatRow;
  for (const order of [["S1", "S2"], ["S2", "S1"]]) {
    const all = { S1: brand("S1", "Singlife Shield Plan 2", "Premium, Monthly"), S2: brand("S2", "Singlife Flexi Life", "Premium") } as Record<string, ChatRow>;
    for (const keep of ["Singlife Shield Plan 2 is paid monthly.", "Ann pays monthly for Singlife Shield Plan 2."]) {
      const j = answer(keep);
      assert.deepEqual(dropUnprintedPremiumPeriods(j, order.map((k) => all[k]), [], MEMBERS, { S1: 1, S2: 1 }), [], keep + " " + order);
    }
    // The shared word said alone stands for both plans (TE2 #1044), so a period only one prints is cut.
    for (const cut of ["Singlife is paid monthly.", "Your Singlife plans are paid monthly."]) {
      const j4 = answer(cut + " Here are the figures.");
      dropUnprintedPremiumPeriods(j4, order.map((k) => all[k]), [], MEMBERS, { S1: 1, S2: 1 });
      assert.equal(j4.bottomLine, "Here are the figures.", cut + " " + order);
    }
    const j2 = answer("Singlife Flexi Life is paid monthly. Here are the figures.");
    dropUnprintedPremiumPeriods(j2, order.map((k) => all[k]), [], MEMBERS, { S1: 1, S2: 1 });
    assert.equal(j2.bottomLine, "Here are the figures.", String(order));
  }
  const cargo = [brand("C1", "Marine Cargo Annual", "Premium, Monthly")];
  for (const keep of ["Marine Cargo Annual is paid monthly.", "The Marine Cargo Annual premium is monthly."]) {
    const j = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(j, cargo, [], MEMBERS, { C1: 1 }), [], keep);
  }
  // A name whose period word is the plan's own still names that plan (TE2 #1044): a period its row does not print is cut.
  const income = [brand("M1", "Monthly Income Plan", "Premium, Annual"), brand("M2", "Orion Basic", "Premium, Monthly")];
  for (const cut of ["Monthly Income Plan is paid monthly.", "The Monthly Income Plan premium is paid monthly."]) {
    const j5 = answer(cut + " Here are the figures.");
    dropUnprintedPremiumPeriods(j5, income, [], MEMBERS, { M1: 1, M2: 1 });
    assert.equal(j5.bottomLine, "Here are the figures.", cut);
  }
  for (const keep of ["Monthly Income Plan is paid yearly.", "Orion Basic is paid monthly.", "Monthly Income Plan pays a monthly income of S$500."]) {
    const j6 = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(j6, income, [], MEMBERS, { M1: 1, M2: 1 }), [], keep);
  }
  // "is/are <period>" ending the clause, with no "paid" (TE2 #1044); "is monthly income" is a payout and stays.
  for (const order of [["S1", "S2"], ["S2", "S1"]]) {
    const all = { S1: brand("S1", "Singlife Shield Plan 2", "Premium, Monthly"), S2: brand("S2", "Singlife Flexi Life", "Premium") } as Record<string, ChatRow>;
    for (const cut of ["Singlife plans are monthly.", "Singlife Flexi Life is monthly."]) {
      const j7 = answer(cut + " Here are the figures.");
      dropUnprintedPremiumPeriods(j7, order.map((k) => all[k]), [], MEMBERS, { S1: 1, S2: 1 });
      assert.equal(j7.bottomLine, "Here are the figures.", cut + " " + order);
    }
    for (const keep of ["Singlife Shield Plan 2 is monthly.", "Singlife Flexi Life is monthly income for life."]) {
      const j8 = answer(keep);
      assert.deepEqual(dropUnprintedPremiumPeriods(j8, order.map((k) => all[k]), [], MEMBERS, { S1: 1, S2: 1 }), [], keep + " " + order);
    }
  }
  const j3 = answer("The Marine Cargo Annual premium is paid yearly. Here are the figures.");
  dropUnprintedPremiumPeriods(j3, cargo, [], MEMBERS, { C1: 1 });
  assert.equal(j3.bottomLine, "Here are the figures.");
  // Words shared by two plans ("Protector") name neither.
  const e = answer("The Protector premium is paid monthly.");
  assert.deepEqual(dropUnprintedPremiumPeriods(e, rows, [], MEMBERS, shown), []);
});
test("only the premium rows shown as cards say which periods are printed; another policy's \"Monthly Premium\" does not (live check 14 Dec)", () => {
  const ej7 = { ...premiumRow("Premium"), id: "R1" } as ChatRow, other = { ...premiumRow("Monthly Premium"), id: "R2" } as ChatRow;
  const said = "No yearly cost is printed; they show a monthly-style premium figure only.";
  const a = answer(said);
  assert.equal(dropUnprintedPremiumPeriods(a, [ej7, other], [], [], { R1: {} }).length, 1);
  assert.doesNotMatch(a.summary, /monthly/);
  // With the monthly row's card shown, "monthly" is printed and stays.
  const b = answer("The premium is paid monthly.");
  assert.deepEqual(dropUnprintedPremiumPeriods(b, [ej7, other], [], [], { R1: {}, R2: {} }), []);
  // No cards at all: nothing is printed for this answer, so a stated period goes.
  const c = answer("The premium is paid monthly.");
  assert.equal(dropUnprintedPremiumPeriods(c, [ej7, other], [], [], {}).length, 1);
});
test("a plan whose premium row the answer leaves without a card is still named, with no period printed for it (live 17 Dec, recheck-17dec-1044)", () => {
  const row = (id: string, product: string, benefit: string, doc: string) => ({ id, benefit, premium: true, product, cover: product, source: { documentId: doc } }) as unknown as ChatRow;
  const rows = [row("R0", "Singlife Comprehensive Critical Illness II", "Premium, Monthly", "d0"), row("R1", "AIA Pro Lifetime Protector", "Premium, Monthly", "d1"),
    row("R2", "READYBUILDER 10", "PREMIUM, MONTHLY", "d2"), row("R3", "PRULink Enhanced Protector (PW9)", "Premium", "d3"), row("R4", "PRUFlexiCash", "Premium", "d4")];
  const insurers = { d0: "Singapore Life Ltd", d1: "AIA Singapore Private Limited", d2: "Manulife (Singapore) Pte. Ltd.", d3: "Prudential Assurance Company Singapore (Pte) Limited", d4: "Prudential Assurance Company Singapore (Pte) Limited", d5: "Singapore Life Ltd" };
  const shown = { R0: 1, R1: 1, R2: 1 };
  for (const cut of ["Monthly premiums are printed for Desmond's Singlife critical illness plan and for Charmaine's AIA, Manulife and Prudential policies; the amounts are below.",
    "The Prudential premiums are paid monthly. The amounts are below.", "PruLink is paid monthly. The amounts are below.", "The PruFlexiCash premium is paid every month. The amounts are below."]) {
    const a = answer(cut);
    dropUnprintedPremiumPeriods(a, rows, [], MEMBERS, shown, insurers);
    assert.equal(a.bottomLine, "The amounts are below.", cut);
  }
  // Plans whose shown rows print the period keep it; an insurer document with no premium row at all (a group certificate)
  // names no unpriced plan.
  for (const keep of ["Monthly premiums are printed for the AIA plan and READYBUILDER 10.", "The Singlife critical illness premium is paid monthly.", "The AIA and Manulife premiums are paid monthly.", "These premiums are paid monthly."]) {
    const b = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(b, rows, [], MEMBERS, shown, insurers), [], keep);
  }
  // A plan with no card whose own row prints the period keeps it (TE2 #1047 MED).
  const monthlyPru = rows.map((r) => (r.id === "R3" || r.id === "R4" ? ({ ...r, benefit: "Premium, Monthly" } as ChatRow) : r));
  for (const keep of ["Monthly premiums are printed for Desmond's Singlife critical illness plan and for Charmaine's AIA, Manulife and Prudential policies.", "The Prudential premium is paid monthly.", "PruLink is paid monthly."]) {
    const k = answer(keep);
    assert.deepEqual(dropUnprintedPremiumPeriods(k, monthlyPru, [], MEMBERS, shown, insurers), [], keep);
  }
  const y = answer("The Prudential premium is paid yearly. The amounts are below.");
  dropUnprintedPremiumPeriods(y, monthlyPru, [], MEMBERS, { ...shown, R5: 1, Y: 1 }, insurers);
  assert.equal(y.bottomLine, "The amounts are below.");
  // Without a card list every row counts as shown, as before.
  const c = answer("Monthly premiums are printed for the AIA plan and READYBUILDER 10.");
  assert.deepEqual(dropUnprintedPremiumPeriods(c, rows.slice(1, 3), [], MEMBERS, undefined, insurers), []);
});
console.log(`benefit-table premium period prose: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
