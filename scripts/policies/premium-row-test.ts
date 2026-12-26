/** The line under each premium (lib/format/premium-source.ts premiumRowDetail) is the same on Home and Payments: where
 * it was read, the insurer, a shared payment, any detail. Never a placeholder such as "Insurer" when none is known.
 * Made-up insurers in several markets; pure.
 *   node --import tsx scripts/policies/premium-row-test.ts */
import assert from "node:assert/strict";
import { premiumRowDetail, premiumSourceCaption, premiumSourceKind } from "@/lib/format/premium-source";
import { allFromMedisave, blockMoney, medisaveLine, oneStyle, personMedisaveLine, recordAmountsShown, upcomingFigure } from "@/lib/format/premium-medisave";
import { readFileSync } from "node:fs";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("a premium read off the policy schedule says so, then its insurer", () =>
  assert.equal(premiumRowDetail({ source: "policy_schedule", insurer: "Selangor Takaful Berhad" }), "From the policy schedule · Selangor Takaful Berhad"));
test("a premium from a receipt or statement is a payment record", () =>
  assert.equal(premiumRowDetail({ source: "payment_record", insurer: "Thames Mutual", shared: true }), "From a payment record · Thames Mutual"));
test("an unknown or unexpected source says the neutral words", () => {
  assert.equal(premiumRowDetail({ source: null, insurer: "Wattle Mutual" }), "From your documents · Wattle Mutual");
  assert.equal(premiumRowDetail({ source: "toString", insurer: null }), "From your documents");
});
test("no insurer known: nothing stands in for it", () =>
  assert.equal(premiumRowDetail({ source: "policy_schedule", insurer: null, detail: "S$120.00 of it from MediSave" }), "From the policy schedule · S$120.00 of it from MediSave"));

test("a premium read off a certificate says certificate (TE2 r56 #4)", () => {
  assert.equal(premiumSourceKind({ fromTable: true, source_role: "certificate" }), "certificate");
  assert.equal(premiumSourceKind({ source_role: "certificate" }), "certificate");
  assert.equal(premiumRowDetail({ source: premiumSourceKind({ fromTable: true, source_role: "certificate" }), insurer: "Lindenhof" }), "From the certificate · Lindenhof");
  // A schedule, or a table premium whose document has no role, stays a policy schedule; a receipt stays a payment record.
  assert.equal(premiumSourceKind({ fromTable: true, source_role: "personal_schedule" }), "policy_schedule");
  assert.equal(premiumSourceKind({ fromTable: true, source_role: null }), "policy_schedule");
  assert.equal(premiumSourceKind({ source_role: "premium_receipt", payment_date: "2026-01-02" }), "payment_record");
  assert.equal(premiumSourceCaption(["certificate", "policy_schedule"]), "from your policy schedule and certificate");
  assert.equal(premiumSourceCaption(["certificate", "certificate"]), "from your certificates");
});
test("a premium read off a renewal notice says so, dated or not (TE2 round 82 #4)", () => {
  assert.equal(premiumSourceKind({ source_role: "renewal_statement" }), "renewal_notice");
  assert.equal(premiumSourceKind({ source_role: "renewal_statement", period_start: "2027-01-15" }), "renewal_notice");
  assert.equal(premiumSourceKind({ fromTable: true, source_role: "renewal_statement" }), "renewal_notice");
  assert.equal(premiumRowDetail({ source: "renewal_notice", insurer: "Harbourline" }), "From the renewal notice · Harbourline");
  assert.equal(premiumSourceCaption(["policy_schedule", "renewal_notice"]), "from your policy schedule and renewal notice");
  // An endorsement that adds a premium (a newborn added mid-year) is named as one (TE2 round 86 #5).
  assert.equal(premiumSourceKind({ source_role: "endorsement" }), "endorsement");
  assert.equal(premiumSourceKind({ fromTable: true, source_role: "endorsement" }), "endorsement");
  assert.equal(premiumRowDetail({ source: "endorsement", insurer: "Harbourline" }), "From the endorsement · Harbourline");
  assert.equal(premiumSourceCaption(["policy_schedule", "endorsement"]), "from your policy schedule and endorsement");
  // A receipt and an annual statement with a date stay payment records.
  assert.equal(premiumSourceKind({ source_role: "annual_statement", period_end: "2026-12-31" }), "payment_record");
  assert.equal(premiumSourceKind({ source_role: "annual_statement", payment_date: "2026-11-30" }), "payment_record");
  // An annual statement that prints the premium with no payment date (an investment-linked plan's yearly statement) is
  // named as one, not "From your documents" (TE2 round 146 #5). An undated receipt still has no kind.
  assert.equal(premiumSourceKind({ source_role: "annual_statement" }), "annual_statement");
  assert.equal(premiumSourceKind({ source_role: "annual_statement", payment_date: null, period_start: null, period_end: null }), "annual_statement");
  assert.equal(premiumRowDetail({ source: "annual_statement", insurer: "Plover Life" }), "From the annual statement · Plover Life");
  assert.equal(premiumSourceCaption(["policy_schedule", "annual_statement"]), "from your policy schedule and annual statement");
  assert.equal(premiumSourceCaption(["annual_statement", "annual_statement"]), "from your annual statements");
  assert.equal(premiumSourceKind({ source_role: "premium_receipt" }), null);
  assert.equal(premiumSourceKind({ source_role: "insurer_letter" }), null);
});
test("the part paid from MediSave is said under the row, only when the document's split was read (TE2 round 81 #1)", () => {
  assert.equal(medisaveLine({ medisaveAnnual: 1230, annual: 1646.5, currency: "SGD", currencyStated: true }), "MediSave pays S$1,230.00 of the S$1,646.50 a year.", "beside a cent figure, a whole one over 1,000 shows its cents too");
  assert.equal(medisaveLine({ medisaveAnnual: 1230.5, annual: 1646.5, currency: "SGD", currencyStated: true }), "MediSave pays S$1,230.50 of the S$1,646.50 a year.");
  assert.equal(medisaveLine({ medisaveAnnual: 600, annual: 1104, currency: "SGD", currencyStated: true }), "MediSave pays S$600 of the S$1,104 a year.", "two whole figures in one style (TE2 round 127 #1)");
  assert.equal(medisaveLine({ medisaveAnnual: 600, annual: 900, currency: "SGD", currencyStated: true }), "MediSave pays S$600 of the S$900 a year.");
  assert.equal(medisaveLine({ medisaveAnnual: 600.4, annual: 1104, currency: "SGD", currencyStated: true }), "MediSave pays S$600.40 of the S$1,104.00 a year.", "real cents kept, and the figure beside them shows its cents");
  assert.equal(medisaveLine({ medisaveAnnual: 1850, annual: 1850, currency: "SGD", currencyStated: true }), "All of the S$1,850 a year is paid from MediSave.", "all MediSave (TE2 round 129 #3)");
  assert.equal(medisaveLine({ medisaveAnnual: 612, annual: 612, currency: "SGD", currencyStated: true }), "All of the S$612 a year is paid from MediSave.");
  assert.equal(medisaveLine({ medisaveAnnual: 1850, annual: 1850.5, currency: "SGD", currencyStated: true }), "MediSave pays S$1,850.00 of the S$1,850.50 a year.", "not all of it, one money style");
  assert.equal(medisaveLine({ medisaveAnnual: null, annual: 100, currency: "SGD", currencyStated: true }), null);
  assert.equal(medisaveLine({ medisaveAnnual: 0, annual: 100, currency: "SGD", currencyStated: true }), null);
  // A bare "$" is no currency: no figure is said.
  assert.equal(medisaveLine({ medisaveAnnual: 1230, annual: 1646.5, currency: "SGD", currencyStated: false }), null);
  // Beside the person's total: one total, every split in its currency.
  const shield = { medisaveAnnual: 1230, currency: "SGD", currencyStated: true }, plain = { medisaveAnnual: null, currency: "SGD", currencyStated: true };
  assert.equal(personMedisaveLine({ totals: [{ currency: "SGD" }], medisaveAnnual: 1230, items: [shield, plain] }), "Includes S$1,230 a year paid from MediSave.");
  assert.equal(personMedisaveLine({ totals: [{ currency: "SGD", annual: 1393 }], medisaveAnnual: 600, items: [{ medisaveAnnual: 600, annual: 1104, currency: "SGD", currencyStated: true }] }), "Includes S$600 a year paid from MediSave.", "same style as the row's \"MediSave pays S$600 of the S$1,104\" (TE2 on #1309)");
  assert.equal(personMedisaveLine({ totals: [{ currency: "SGD", annual: 1393 }], medisaveAnnual: 600, items: [{ medisaveAnnual: 600, annual: 1104.5, currency: "SGD", currencyStated: true }] }), "Includes S$600.00 a year paid from MediSave.", "the row keeps cents, so this does too");
  assert.equal(personMedisaveLine({ totals: [{ currency: "SGD" }], medisaveAnnual: null, items: [plain] }), null);
  assert.equal(personMedisaveLine({ totals: [{ currency: "SGD" }, { currency: "USD" }], medisaveAnnual: 1230, items: [shield] }), null, "two totals: never one figure beside both");
  assert.equal(personMedisaveLine({ totals: [{ currency: "USD" }], medisaveAnnual: 1230, items: [shield] }), null, "a split in another currency than the total");
  assert.equal(personMedisaveLine({ totals: [{ currency: "SGD" }], medisaveAnnual: 1230, items: [{ ...shield, currencyStated: false }] }), null);
  // MediSave pays the whole total (TE2 round 108 #3): said so, and the figures are labelled as MediSave's.
  const all = { totals: [{ currency: "SGD", annual: 620 }], medisaveAnnual: 620, complete: true, items: [{ medisaveAnnual: 620, currency: "SGD", currencyStated: true }] };
  assert.equal(personMedisaveLine(all), "All of it is paid from MediSave, so nothing is paid in cash.");
  // A premium still missing (or in no stated currency) may be paid in cash: no cash claim, the old line (Critic #1286).
  assert.equal(personMedisaveLine({ ...all, complete: false }), "Includes S$620 a year paid from MediSave.");
  assert.equal(personMedisaveLine({ ...all, complete: undefined }), "Includes S$620 a year paid from MediSave.");
  assert.equal(allFromMedisave(all), true);
  assert.equal(personMedisaveLine({ ...all, totals: [{ currency: "SGD", annual: 2180 }], medisaveAnnual: 1000 }), "Includes S$1,000 a year paid from MediSave.", "part MediSave: the cash part stays in the total");
  assert.equal(allFromMedisave({ ...all, totals: [{ currency: "SGD", annual: 620.01 }] }), false, "a cent paid in cash is not all MediSave");
  assert.equal(allFromMedisave({ ...all, totals: [{ currency: "SGD", annual: 620 }, { currency: "USD", annual: 100 }] }), false, "two totals: never");
  assert.equal(allFromMedisave({ ...all, totals: [{ currency: "SGD" }] }), false, "no total figure: never");
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.ok(page.includes('{personMedisaveLine(p,money)&&<p data-testid="premium-total-medisave">{personMedisaveLine(p,money)}</p>}'));
  assert.ok(page.includes('const label=allFromMedisave(p)?(p.complete?"Paid from MediSave":"Paid from MediSave so far"):p.complete?"Total":"Total so far";'));
  assert.ok(page.includes('{!once&&!saidAbove&&medisaveLine(item,money)&&<span data-testid="premium-medisave">{medisaveLine(item,money)}</span>}'));
  // When the person's line says MediSave pays all of it, no row says it again (TE2 round 141 #1).
  assert.ok(page.includes('{p.items.map(i=><PremiumRow item={i} saidAbove={allFromMedisave(p)&&p.complete===true} added={p.totals.length>0} money={money} key={i.id}/>)}'));
});
test("the table's premiums carry their document's role", () => {
  const src = readFileSync("lib/policies/premium-summary.ts", "utf8");
  assert.equal(src.match(/fromTable: true, source_role: doc\?\.role \?\? null/g)?.length, 2);
  assert.match(src, /policyNumber: d\.policy_number, role: d\.document_role,/);
});

test("a row's month and year figures share one money style (TE2 round 132 #3)", () => {
  const f = oneStyle([250, 3000], "SGD");
  assert.equal(`${f(250)}/mo · ${f(3000)} / year`, "S$250/mo · S$3,000 / year");
  const g = oneStyle([75.83, 910], "SGD");
  assert.equal(g(75.83), "S$75.83", "a real cent amount is kept");
  assert.equal(g(910), "S$910.00", "and the other figure keeps its cents beside it");
  const k = oneStyle([120.83, 1450], "SGD");
  assert.equal(`${k(120.83)} · ${k(1450)}`, "S$120.83 · S$1,450.00", "a whole figure over 1,000 beside a cent figure shows .00 (TE2 on #1321)");
  const u = oneStyle([75.83, 910], null);
  assert.equal(`${u(75.83)} | ${u(910)}`.replace(/ \(.*?\)/g, ""), "75.83 | 910.00", "no stated currency: same rule");
  const w = oneStyle([1000, 12000], "KRW");
  assert.equal(`${w(1000)} | ${w(12000)}`, "₩1,000 | ₩12,000", "a currency with no minor unit is never given cents");
  const h = oneStyle([910, 10920], "SGD");
  assert.equal(`${h(910)} · ${h(10920)}`, "S$910 · S$10,920");
  const page = readFileSync("app/records/page.tsx", "utf8");
  // The style is now the person's whole block's (TE2 round 149 #2): every row, total and MediSave line uses one formatter.
  assert.match(page, /const rowMoney=\(i:CountedPremium,money:BlockMoney\)=>money\(i\.currencyStated===false\?null:i\.currency\);/);
  assert.match(page, /rowMoney\(item,money\)\(item\.monthly\)/);
  assert.match(page, /rowMoney\(item,money\)\(item\.total\)/);
  assert.match(page, /rowMoney\(item,money\)\(item\.annual\)/);
  assert.match(page, /rowMoney\(item,money\)\(item\.amount\)/);
  assert.match(page, /\{money\(t\.currency\)\(t\.monthly\)\}/);
  assert.match(page, /\{money\(t\.currency\)\(t\.annual\)\}/);
  assert.match(page, /const money=blockMoney\(p\);/);
  assert.doesNotMatch(page, /oneStyle\(/, "no figure on Premiums styled apart from its block");
  assert.doesNotMatch(page, /premiumMoney\(item,item\.(monthly|annual)\)/, "no row figure formatted on its own");
});

test("one person's block writes money one way (TE2 round 149 #2)", () => {
  // A S$62 monthly premium beside a S$1,480 yearly one (S$123.33 a month, S$900 of it from MediSave).
  const care = { monthly: 62, total: 62, annual: 744, currency: "SGD" };
  const hospital = { monthly: 123.33, total: 1480, annual: 1480, medisaveAnnual: 900, currency: "SGD" };
  const p = { totals: [{ currency: "SGD", monthly: 185.33, annual: 2224 }], medisaveAnnual: 900, items: [care, hospital], oneOff: [] };
  const money = blockMoney(p), sgd = money("SGD");
  assert.equal(`${sgd(62)}/mo · ${sgd(744)} / year`, "S$62.00/mo · S$744.00 / year");
  assert.equal(`${sgd(123.33)}/mo · ${sgd(1480)} / year`, "S$123.33/mo · S$1,480.00 / year");
  assert.equal(`${sgd(185.33)} | ${sgd(2224)}`, "S$185.33 | S$2,224.00");
  assert.equal(medisaveLine(hospital, money), "MediSave pays S$900.00 of the S$1,480.00 a year.");
  assert.equal(personMedisaveLine({ ...p, complete: true }, money), "Includes S$900.00 a year paid from MediSave.");
  // Without the block the two lines keep their own style, as before.
  assert.equal(medisaveLine(hospital), "MediSave pays S$900 of the S$1,480 a year.");
  // Every figure whole: nothing gains ".00".
  const whole = blockMoney({ totals: [{ currency: "SGD", monthly: 250, annual: 3000 }], items: [{ monthly: 250, total: 250, annual: 3000, currency: "SGD" }] });
  assert.equal(`${whole("SGD")(250)} · ${whole("SGD")(3000)}`, "S$250 · S$3,000");
  // A premium paid each quarter shows its quarter's figure, not the monthly one: a monthly figure with cents that is never
  // shown does not give the block cents.
  const quarterly = blockMoney({ totals: [], items: [{ monthly: 83.33, total: 250, annual: 1000, currency: "SGD" }] });
  assert.equal(`${quarterly("SGD")(250)} · ${quarterly("SGD")(1000)}`, "S$250 · S$1,000");
  // Another currency, and a premium in no stated currency, keep their own style.
  const mixed = blockMoney({ totals: [{ currency: "SGD", monthly: 75.83, annual: 910 }, { currency: "USD", monthly: 100, annual: 1200 }],
    items: [{ monthly: 75.83, total: 910, annual: 910, currency: "SGD" }, { monthly: 100, total: 100, annual: 1200, currency: "USD" }, { monthly: 40, total: 40, annual: 480, currency: "SGD", currencyStated: false }],
    oneOff: [{ amount: 58, currency: "SGD" }] });
  assert.equal(mixed("SGD")(910), "S$910.00");
  assert.equal(mixed("SGD")(58), "S$58.00", "a one-off premium in the block's currency shares its style");
  assert.equal(mixed("USD")(1200), "US$1,200");
  assert.equal(mixed(null)(480).replace(/ \(.*?\)/g, ""), "480");
  // A currency with no minor unit is never given cents.
  // The figures the note prints share the block's style (TE2 round 152 #2).
  const next = { amount: 905, medisave: null, total: 905, currency: "SGD", currencyStated: true };
  const p152 = { totals: [{ currency: "SGD", monthly: 193, annual: 2316 }], items: [{ monthly: 65, total: 780, annual: 780, currency: "SGD" }, { monthly: 128, total: 128, annual: 1536, currency: "SGD" }] };
  assert.deepEqual(upcomingFigure(next, blockMoney({ ...p152, upcoming: [next] })), { figure: "S$905", split: "" });
  const cents = { ...next, amount: 905.5, total: 905.5 };
  assert.equal(blockMoney({ ...p152, upcoming: [cents] })("SGD")(780), "S$780.00", "a noted figure with cents: the whole block shows cents");
  assert.equal(upcomingFigure(cents, blockMoney({ ...p152, upcoming: [cents] })).figure, "S$905.50");
  assert.equal(blockMoney({ ...p152, shortPeriod: [cents] })("SGD")(780), "S$780.00");
  assert.equal(upcomingFigure(next).figure, "S$905.00", "on its own: formatMoney's style, as before");
  const won = blockMoney({ totals: [{ currency: "KRW", monthly: 1000.5, annual: 12006 }], items: [] });
  assert.equal(won("KRW")(12006), "₩12,006");
});

test("Payment records amounts in one currency share one money style; another currency keeps its own (Critic on #1321)", () => {
  const shown = recordAmountsShown([
    { id: "a", amount: "1450", currency: "SGD" }, { id: "b", amount: "120.83", currency: "SGD" },
    { id: "c", amount: "2000", currency: "USD" }, { id: "d", amount: "600", currency: "USD" },
  ]);
  assert.equal(shown.get("a"), "S$1,450.00"); assert.equal(shown.get("b"), "S$120.83");
  assert.equal(shown.get("c"), "US$2,000"); assert.equal(shown.get("d"), "US$600");
  // A block above that shows cents gives the records cents too, in that currency alone (TE2 round 168 #5).
  const block = (monthly: number, annual: number, currency = "SGD") => ({ totals: [], items: [{ monthly, annual, currency }] });
  const two = [{ id: "a", amount: 41, currency: "SGD" }, { id: "b", amount: 1410, currency: "SGD" }, { id: "c", amount: 2000, currency: "USD" }];
  assert.deepEqual([...recordAmountsShown(two, [block(41, 492), block(117.5, 1410)]).values()], ["S$41.00", "S$1,410.00", "US$2,000"]);
  assert.deepEqual([...recordAmountsShown(two, [block(41, 492), block(10.5, 126, "USD")]).values()], ["S$41", "S$1,410", "US$2,000.00"]);
  assert.deepEqual([...recordAmountsShown(two).values()], ["S$41", "S$1,410", "US$2,000"]);
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.match(page, /recordAmountsShown\(\(records \?\? \[\]\)\.map\(\(r\) => \(\{ id: r\.id, amount: r\.amount, currency: shownCurrency\.get\(r\.id\) \?\? r\.currency \}\)\), \(people \?\? \[\]\)\.map\(\(person\) => person\.premiums\)\)/);
  assert.match(page, /<div className="payment-amount"><strong>\{recordAmounts\.get\(r\.id\)\}<\/strong>/);
});

if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`premium row: ${passed} passed`);
