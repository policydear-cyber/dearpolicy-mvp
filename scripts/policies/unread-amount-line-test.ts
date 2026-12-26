/**
 * The Benefits page says an amount "could not be read" only when the passage read for the benefit prints a figure; a
 * passage with no figure at all says the benefit in words, and the page says so. Made-up passages; no database, no
 * network, no model.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

test("a passage with no figure is described in words; one with a figure could not be read; no passage could not be read", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  for (const q of ["The life insured will be covered for death and terminal illness.", "You may choose to either fully or partially cash-in the policy.",
    "Covers death or terminal illness occurring within the first month of the policy."])
    assert.equal(unreadAmountLine(49, q), "The passage on page 49 describes this in words, with no amount in it.", q);
  assert.equal(unreadAmountLine(null, "The life insured will be covered for death."), "The passage on the page describes this in words, with no amount in it.");
  for (const q of ["Example Fund 0.85% p.a.", "Benefit $100,000.00 21 Sep 2020", "covered for 10 early critical illnesses", "", "   ", null, undefined,
    // An amount stated without an ASCII digit (TE pr206).
    "ten thousand dollars", "One hundred percent of the sum assured", "fifty per cent", "twenty-five dollars", "five hundred pounds sterling",
    "S$ five hundred", "SGD five thousand", "RM lima ratus", "£ (amount shown in the schedule)", "一万元", "S$５００",
    "Double the sum assured", "Half of the sum insured", "Twice the daily benefit",
    // A fraction in words, an amount printed elsewhere, or a quote cut at its stored length (Critic R400).
    "a tenth of the benefit", "one twenty-fourth of the benefit", "satu perlima manfaat", "A sum equal to the Sum Assured as shown in the Policy Schedule",
    "The full Sum Insured is payable", "the benefit amount stated in the schedule", "an amount equal to the annual premium",
    "subject to the overall limit",
    // A reason below never hides a printed amount, a cut quote, or a sum that something changes.
    "We will waive premiums and pay S$5,000.", "We pay the Sum Assured less any outstanding loan.",
    "We pay the Sum Insured or the policy value, whichever is higher.", "the policy value of RM10,000", "advance of the death benefit up to S$500,000", "We pay the sum insured. ".repeat(12), "x".repeat(255), "We pay this benefit ".repeat(13)])
    assert.equal(unreadAmountLine(13, q), "The amount on page 13 could not be read.", String(q));
});

test("the Benefits page uses it for every unreadable amount", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /if\(b\.attention==="unreadable"\)return \{text:unreadAmountLine\(b\.sourcePage,b\.quote,b\.benefitName\),established:false\};/);
  assert.doesNotMatch(page, /could not be read\.`/);
});

test("a passage with no fixed amount says why, for any policy: a premium waiver, an advance of the death benefit, the whole sum in words, or the policy's value", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  const why = (q: string) => unreadAmountLine(7, q);
  for (const q of ["We will not charge future premiums due under the basic benefit contract beginning from the date the life insured is diagnosed with total and permanent disability (TPD).",
    "Premiums will be waived from the date of diagnosis."])
    assert.equal(why(q), "The passage on page 7 waives future premiums. This benefit pays no amount itself.", q);
  // English only (DC 4 Nov): a passage that opens in another language is not read: it only says the amount was not read.
  assert.equal(why("Kami akan mengecualikan premium; the waiver of premium applies from the 2nd year."), "The amount on page 7 could not be read.");
  for (const q of ["we will pay the TI benefit as an advancement of the death benefit. However, this will not be more than the TI/Critical Illness (CI) limit.",
    "This benefit is an acceleration of the death benefit and is paid within 30 days."])
    assert.equal(why(q), "The passage on page 7 pays this in advance from the death benefit, so its amount follows the death benefit, within any limit the policy sets.", q);
  for (const q of ["Get one lump sum payment of the coverage amount upon diagnosis of any of the critical illnesses",
    "Get one lump sum payment of the coverage amount upon diagnosis of any of the 10 early critical illnesses covered", "We pay the Sum Assured on the death of the life assured."])
    assert.equal(why(q), "The passage on page 7 pays the whole sum insured, which this document does not print for you. Your amount is on your own policy schedule or certificate.", q);
  for (const q of ["If the Insured is alive on the Maturity Date while your Basic Policy is in force, we will pay the Maturity Benefit being the Policy Value as at the relevant Valuation Day (less applicable fees and charges, if any).",
    "You may choose to either fully or partially withdraw the cash-in value of any accumulated reversionary bonus and cash-in bonus.",
    "If the life insured dies during the policy term, we will pay the higher of following in one lump sum. (a) 105% of (the total premiums paid on the basic plan, less any advance premiums); or (b) 101% of the cash-in value",
    "The Maturity Benefit shall be determined by reference to the Bid Price prevailing as at the Valuation Day immediately following the Maturity Date.",
    "the cash value of the policy", "Nilai tunai: we pay the surrender value of the policy."])
    assert.equal(why(q), "The passage on page 7 works this out from the policy's value or the premiums paid at the time, so the document prints no fixed amount for it.", q);
});

test("a reason is never given when it would mislead: a waiver not of premiums, a printed figure, a denied advance, premiums paid as a condition, a part of the sum (TE pr230)", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  for (const [q, bad] of [
    ["We waive the excess for claims made at a panel hospital.", /waives future premiums/],
    ["The waiting period is waived for accidents and the benefit is payable from day one.", /waives future premiums/],
    ["Waiver of the survival period applies for this condition.", /waives future premiums/],
    ["We waive all future premiums and pay a lump sum of 5,000 SGD on diagnosis.", /waives future premiums/],
    ["Premi dibebaskan dan kami membayar Rp50.000.000 apabila didiagnosis.", /waives future premiums/],
    ["We waive future premiums and pay Rs 5,00,000 on the first claim.", /waives future premiums/],
    ["We waive future premiums and pay CHF 20,000 on diagnosis.", /waives future premiums/],
    ["This benefit is in addition to, and is not an advance of the death benefit.", /in advance from the death benefit/],
    ["An acceleration of the death benefit, up to fifty thousand dollars.", /in advance from the death benefit/],
    ["Accidental death benefit is payable provided all premiums paid are up to date.", /policy's value/],
    ["This claim does not reduce the policy value. We pay the sum assured on accidental death.", /policy's value/],
    ["We pay the sum insured for each child who is injured in the same accident.", /whole sum insured/],
    ["We pay the sum assured in ten yearly instalments.", /whole sum insured/],
    ["We pay the sum assured of the base plan only, if the rider sum is higher.", /whole sum insured/],
  ] as const) assert.doesNotMatch(unreadAmountLine(12, q), bad, q);
});

test("a second payment, an addition or a change next to a reason keeps 'could not be read' (Critic R466)", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  for (const q of [
"We will waive all future premiums and pay the sum insured.",
"On diagnosis we pay the sum insured and waive future premiums.",
"Premiums are waived and we also pay the sum assured in one lump sum.",
"We waive future premiums and refund the premiums paid.",
"An advance of the death benefit is paid, and we also pay the sum insured on diagnosis.",
"An advance of the death benefit, together with a lump sum of the sum insured.",
"We pay the policy value or the sum insured, whichever is higher.",
"We pay the policy value and the sum insured.",
"We pay the higher of the policy value and the sum insured.",
"We return the premiums paid plus the sum insured.",
"We pay the sum insured and the policy value.",
"We pay the sum insured, whichever is higher, or the policy value.",
"We return the premiums paid, together with interest.",
"We return the premiums paid with compound interest.",
"We pay the sum insured, doubled for accidents.",
"We pay the sum insured for each insured child.",
"We pay the sum insured to each beneficiary.",
"We pay the sum insured, reduced by the advance already paid.",
"We pay the sum insured if death happens within 12 months; otherwise we refund the premiums paid.",
"We pay the sum insured, minus the cash value already withdrawn.",
"We pay the coverage amount upon diagnosis, payable over 5 years.",
"Get one lump sum payment of the coverage amount, then the policy ends.",
"We pay the sum insured, but nothing if within the waiting period.",
"We pay the sum insured, decreasing by 10% yearly.",
"We pay the sum insured, decreasing yearly.",
"We pay the sum insured, lowered after age 70.",
"We pay the sum insured, adjusted for inflation.",
"We pay the sum insured, adjusted by any indebtedness.",
"We pay the sum insured less any outstanding premium.",
"We pay the policy value, which is not the sum insured.",
"We pay the policy value, guaranteed at least the premiums paid.",
"We pay the surrender value, plus a bonus.",
"We pay the surrender value, plus a loyalty bonus of a fixed sum.",
"Kami akan mengecualikan premium masa depan dan membayar jumlah diinsuranskan.",
"Kami membayar jumlah diinsuranskan dan premium dibebaskan.",
"The death benefit is not accelerated; we pay the sum insured.",
"This benefit is an advance of the death benefit, increased by 25 per cent.",
"This benefit is an advance of the death benefit, increased by a quarter.",
"This benefit is an advance of the death benefit, together with an extra payment.",
"This benefit is an advance of the death benefit, plus the funeral grant.",
    // Critic R468: another named benefit paid, or an alternative payout after "or".
    "We waive future premiums. CI benefit is paid within 30 days.", "We pay the death benefit in advance, or the TPD Benefit.",
    "We waive future premiums or pay the CI benefit.", "Advance payment of the death benefit, or the ADB Benefit is paid.",
  ]) assert.match(unreadAmountLine(3, q), /could not be read|describes this in words/, q);
});

test("a table line cut off before its maximum keeps its printed share and says the maximum was not captured, in any wording", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  const cut = (share: string) => `Pays ${share}, up to a maximum that was not captured from page 34, so no amount is worked out. The maximum is printed further down page 34.`;
  for (const [q, share, name] of [
    ["(a) Angioplasty and Other Invasive Treatment for : 10% of Prevailing Insured Amount, up to maximum", "10% of Prevailing Insured Amount", "Angioplasty and Other Invasive Treatment for Coronary Artery Disease"],
    ["Keyhole surgery: 20% of the Sum Assured, subject to a maximum of", "20% of the Sum Assured", "Keyhole surgery"],
    ["Minor surgery 15% of the sum insured, limited to", "15% of the sum insured", "Minor surgery"],
    ["Dental 25% of the benefit amount up to a limit of", "25% of the benefit amount", "Dental"],
    ["Carcinoma in situ 12.5 % of Basic Coverage Amount, capped at", "12.5% of Basic Coverage Amount", "Carcinoma in situ"],
    ["Prothèse: 30% of the Insured Sum (maximum", "30% of the Insured Sum", "Prothèse"],
    ["Pays 10% of the Sum Insured, up to maximum", "10% of the Sum Insured", null],
  ] as [string, string, string | null][]) assert.equal(unreadAmountLine(34, q, name), cut(share), q);
  // English only (DC 4 Nov): a share worded in another language keeps no share: the line only says the maximum is further down.
  assert.equal(unreadAmountLine(34, "Rawatan: 10% daripada Jumlah Diinsuranskan, sehingga maksimum", "Rawatan"),
    "The passage on page 34 stops before the maximum it pays up to, so no amount is used for it. The maximum is printed further down page 34.");
  // A condition printed before the share, a share whose name is not given, or a currency named as the base (the figure
  // wrapped onto the next line): no share is said, and the line stays as before (Critic M3, test engineer F1).
  for (const [q, name] of [["After 2 years, 10% of Prevailing Insured Amount, up to maximum", "Angioplasty"], ["If hospitalised overseas, 10% of Sum Insured, up to maximum", "Hospital cash"],
    ["Keyhole surgery: 20% of the Sum Assured, subject to a maximum of", null], ["Angioplasty : 10% of SGD, up to maximum", "Angioplasty"], ["Rawatan: 10% daripada RM, sehingga maksimum", "Rawatan"],
    ["After 2 years:\n10% of Prevailing Insured Amount, up to maximum", "Wrist"]] as const)
    assert.equal(unreadAmountLine(34, q, name), "The passage on page 34 stops before the maximum it pays up to, so no amount is used for it. The maximum is printed further down page 34.", q);
  // No share to keep: a money rate, two percentages (two rows run together), or "of" with no words after it.
  for (const q of ["Daily cash S$100 per day, up to maximum", "Hip 75% / Knee 50%, up to maximum", "Payout: 10% of the, up to maximum", "Up to 10% of, subject to a maximum of"])
    assert.equal(unreadAmountLine(34, q), "The passage on page 34 stops before the maximum it pays up to, so no amount is used for it. The maximum is printed further down page 34.", q);
  for (const q of ["10% of Prevailing Insured Amount, up to maximum of S$25,000", "Pays up to the maximum stated in the schedule.", "Covered up to age 65"])
    assert.doesNotMatch(unreadAmountLine(34, q), /stops before the maximum/, q);
});

test("a waiver never takes another payout as itself, and 'or (b)' lists another payout (Critic R469)", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  for (const q of ["Premium waiver; it is paid as the TPD Benefit.", "We waive future premiums and this benefit is paid within 30 days."])
    assert.doesNotMatch(unreadAmountLine(7, q), /waives future premiums/, q);
  assert.doesNotMatch(unreadAmountLine(7, "We pay the death benefit in advance, or (b) the ADB Benefit."), /in advance from the death benefit/);
});

test("a yearly rate with nothing else is said as a rate, not as an amount that could not be read (live 14 Dec)", async () => {
  const { unreadAmountLine } = await import("@/lib/policies/unread-amount-line");
  for (const [q, r] of [["Escalation benefits 3% per annum", "3%"], ["Escalation benefit: 2.5 % p.a. compounded", "2.5%"], ["Increases by 4% a year", "4%"], ["Bonus 3% yearly", "3%"]])
    assert.equal(unreadAmountLine(14, q), `The passage on page 14 prints this as a yearly rate (${r} a year), not an amount, so no amount is worked out from it.`, q);
  // Any other figure beside the rate (a base, a cap, a term) keeps the old line: the rate alone does not say the whole benefit.
  for (const q of ["S$100 a day, increasing 3% per annum", "3% per annum up to S$50,000", "3% per annum for 5 years", "3% per annum of 10% of the sum insured", "Sum insured increases 3% per annum", "Management fee 1.5% p.a.", "Interest 4% per annum on premiums"])
    assert.equal(unreadAmountLine(14, q), "The amount on page 14 could not be read.", q);
  // TE #779 MED-LOW: an amount written in words or a blank amount beside the rate is still an amount (keeps the old line).
  for (const q of ["One hundred thousand dollars and 3% per annum", "Escalation 3% per annum S$ ____", "Guaranteed cash value 3% per annum", "Surrender value 2% p.a.", "Dividend 3% per annum", "Coupon 4% per annum"])
    assert.equal(unreadAmountLine(14, q), "The amount on page 14 could not be read.", q);
  // A passage cut at the stored limit may have lost its figure, so no rate line.
  const cut = "Escalation benefits 3% per annum " + "applies to this benefit while the policy is in force ".repeat(5);
  assert.ok(cut.trim().length >= 255);
  assert.doesNotMatch(unreadAmountLine(14, cut), /yearly rate/);
});

test("a benefit's own line with one amount is quoted as printed, never called unreadable (TE2 round 157)", async () => {
  const { printedAmountLine: line } = await import("@/lib/policies/unread-amount-line");
  for (const [name, quote, says] of [["Accidental death", "Accidental death: S$100,000", "S$100,000"], ["Fractures", "Fractures: S$4,000", "S$4,000"], ["Surgery", "Surgery: up to S$20,000 each policy year", "up to S$20,000 each policy year"],
    ["Hospital cash", "Hospital cash: S$150 a day, up to 60 days each policy year", "S$150 a day, up to 60 days each policy year"], ["Room and board", "Room and board - up to £500 a day.", "up to £500 a day"],
    ["Accidental death, Farah Osman", "Accidental death, Farah Osman: RM 50,000", "RM 50,000"], ["Accident medical expenses", "Accident medical expenses, each insured person: up to USD 2,000 per accident", "Accident medical expenses, each insured person: up to USD 2,000 per accident"],
    // Fees the policy pays back, named as the benefit itself (TE2 round 176).
    ["Course fees", "Course fees: up to S$20,000", "up to S$20,000"], ["Course fees", "Course fees if you cannot finish the term: up to S$20,000", "Course fees if you cannot finish the term: up to S$20,000"], ["Tuition fees", "Tuition fees: up to S$5,000", "up to S$5,000"], ["Tuition fees", "Tuition fees if a parent dies: up to S$5,000 a year", "Tuition fees if a parent dies: up to S$5,000 a year"],
    ["Surgical fees", "Surgical fees: up to S$15,000 each disability", "up to S$15,000 each disability"], ["Doctor's consultation fees", "Doctor's consultation fees: up to S$50 each visit", "up to S$50 each visit"], ["Ward charges", "Ward charges: up to S$600 a day", "up to S$600 a day"], ["Legal fees", "Legal fees: up to S$5,000", "up to S$5,000"],
    // A label that says more than the benefit's name is quoted with it (Critic on #1463).
    ["Death", "Death of a child: S$5,000", "Death of a child: S$5,000"], ["Accidental death", "Accidental death outside Singapore: S$5,000.", "Accidental death outside Singapore: S$5,000"]])
    assert.equal(line(1, quote, name), `Page 1 prints “${says}”.`);
  // A line that opens with the person it is for is quoted whole (TE2 round 197).
  assert.equal(line(1, "Arlo Renner - hospital and surgical bills: up to S$100,000 a year", "Hospital and surgical bills", ["Arlo Renner", "Mabel Renner"]), "Page 1 prints \u201cArlo Renner - hospital and surgical bills: up to S$100,000 a year\u201d.");
  for (const quote of ["Not Covered - hospital and surgical bills: S$100,000", "Arlo Renner - deductible: S$3,500", "Quotation Only - hospital and surgical bills: S$100,000", "Claims Paid - hospital and surgical bills: S$100,000", "Arlo Renner - hospital and surgical bills, Mabel: S$100,000"]) assert.equal(line(1, quote, "Hospital and surgical bills", ["Arlo Renner", "Mabel Renner"]), null, quote);
  assert.equal(line(null, "Death: S$200,000", "Death"), "The page prints “S$200,000”.");
  // Two amounts of the one benefit are quoted together (TE2 round 183).
  for (const quote of ["Lost bags: up to US$1,500, and US$300 for any one item", "Lost bags: up to S$1,500 (S$300 for each item)", "Travel delay: S$100 for every 6 hours, up to S$1,000", "Broken bones: S$500 to S$5,000, depending on the bone"])
    assert.equal(line(1, quote, quote.split(":")[0]), `Page 1 prints “${quote}”.`);
  for (const [name, quote] of [["Surgery", "Surgery: S$10,000 S$20,000"], ["Surgery", "Surgery: S$10,000 / S$20,000"], ["Surgery", "Surgery: S$10,000 for adults, S$5,000 for children"], ["Surgery", "Surgery: up to S$10,000, you pay the first S$500"], ["Surgery", "Surgery: S$10,000, S$500 excess"], ["Surgery", "Surgery: S$1,000, then S$500, then S$200"], ["Surgery", "Surgery: S$50,000 individual, S$100,000 family"], ["Surgery", "Surgery: S$50,000 each claim, less S$500"], ["Benefits", "Benefits: S$100,000 on death, S$50,000 on TPD"],
    ["Death", "Accidental death: S$100,000"], ["Surgery", "Surgery: Plan A S$20,000, Plan B S$40,000"], ["Death", "Death\tS$200,000"], ["Death", "Death: S$200,000\nTPD: S$100,000"], ["Death", "Death: 200,000"],
    // The label leaves out part of the name, or the line is a cost or cover the person doesn't have (Critic on #1463).
    ["Accidental death, spouse", "Accidental death: S$100,000"], ["Surgery (Plan B)", "Surgery: S$100,000"], ["Surgery", "Surgery deductible: S$500"], ["Surgery", "Surgery excess: S$500"], ["Surgery", "Surgery premium: S$12.50"], ["Policy fee", "Policy fee: S$25"], ["Course fees", "Course fees if you cancel early: S$200 due to us"], ["Course fees", "Course fees you must pay: S$200"], ["Course fees", "Course fees when you enrol: S$200"], ["Course fees", "Course fees if you cancel: S$200"], ["Race fees", "Race fees after you withdraw: S$50 kept by us"], ["Class fees", "Class fees: S$30 per lesson"], ["Card fee", "Card fee: S$20"], ["Administration charges", "Administration charges: S$50"], ["Surgical fees", "Surgical fees: you pay S$500"], ["Treatment charges", "Treatment charges: your share S$200"], ["Hospital charges", "Hospital charges: S$8,200 billed on 04/10/2026"], ["Surgical fees", "Surgical fees: S$500 excess"], ["Surgery", "Surgery fees: S$500"],
    ["Surgery", "Surgery: you pay the first S$500"], ["Death", "Death: annual premium S$120"], ["Dental", "Dental: not covered, optional at S$200 a year"], ["Death", "Death: S$100,000 (lapsed)"], ["Death", "Death: S$100,000 (example only)"], ["Surgery", "Surgery: S$500 co-payment"],
    ["Death", "Death: see the schedule"], ["Death", "Death: 100% of the sum insured"], ["Death", "We pay S$200,000 on death"], ["Death", "Death: S$200,000. From age 70 we pay half."], ["", "Death: S$200,000"], ["Death", ""], ["Death", "Death: S$200,000 TPD: S$100,000"]])
    assert.equal(line(1, quote, name), null, quote);
});

test("the Benefits page quotes that line and does not fold it under benefits with no amount", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /const printed=b\.attention==="unreadable"&&b\.formulaKind==="none"\?printedAmountLine\(b\.sourcePage,b\.quote,b\.benefitName,\[\.\.\.b\.owners,\.\.\.\(b\.documentOwners\?\?\[\]\)\]\):null;\n  if\(printed\)return \{text:printed,established:true\};/);
});
