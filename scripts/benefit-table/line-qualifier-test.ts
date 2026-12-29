/** What a benefit's own line prints beside its amount is shown when the reading left it out ("S$4,000 or 75% of salary,
 * whichever is lower" showed as "S$4,000"). Made-up lines; no model, database or network.
 *   npm run -s benefit-table:line-qualifier-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { rowDetail, shortFigure, splitRowDetail } from "@/lib/benefit-table/headline";
import { lineQualifier, sumQualifier } from "@/lib/benefit-table/line-qualifier";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const beside = (line: string, amount: number, said: string[] = [], next?: string) => lineQualifier(line, line.split(/[:\t]/)[0], amount, said, next);

test("a limit, a condition or a second amount beside the amount is given as printed", () => {
  for (const [line, amount] of [["Monthly benefit: S$4,000 or 75% of salary, whichever is lower", 4000], ["Medical expenses overseas: S$500,000 (S$150,000 if aged 70 or over)", 500000],
    ["Pregnancy complications: S$10,000 per pregnancy, once only", 10000], ["Alternative accommodation: up to S$200 per day for 90 days", 200], ["Scaling: S$80 per visit, 2 visits a year", 80],
    ["Root canal: S$400 after a co-payment of S$50", 400], ["Vet fees: £3,000 a year with 20% co-insurance", 3000], ["Death benefit: US$12,000 less any benefit paid", 12000], ["Hospital cash: S$150 a day from the 4th day", 150],
    ["Baggage: S$3,000, S$500 per item", 3000], ["Medical: S$100,000 in Asia, S$200,000 elsewhere", 100000], ["Baggage: RM 5,000 total, RM 500 per item, RM 1,000 for laptops", 5000], ["Clinic: S$100,000 per year, S$500 for physiotherapy", 100000], ["Medical: S$100,000 (S$5,000 for dental)", 100000], ["Valuables: S$5,000, S$1,000 any one item", 5000], ["Medical: S$500,000, S$150,000 if aged 70 or over", 500000], ["Clinic: S$1,000; S$500 in the first year", 1000], ["Hospital cash: S$9,000; S$150 per day, max 60 days", 9000], ["Overall limit: S$90,000 per policy year; lifetime S$300,000", 90000], ["Outpatient: S$1,000 per year; S$30 per visit", 1000], ["Vet fees: £5,000, excess £100 each claim", 5000], ["Travel delay: S$100 for each full 6 hours, up to S$1,000", 100], ["Baggage: RM 5,000 total, RM 500 per item", 5000], ["Final expenses\tS$300 if your pet is over 1 year old", 300]] as const)
    assert.equal(beside(line, amount), line.split(/[:\t]\s*/).slice(1).join(": "), line);
});
test("a plain amount, its own unit and what the row already says add nothing", () => {
  for (const [line, amount] of [["Renovation: S$80,000", 80000], ["Fillings: S$50 per tooth", 50], ["Annual limit: S$1,500", 1500], ["Room and board: up to S$500 per day", 500], ["Surgery: Up to S$25,000", 25000], ["Maximum benefit: maximum of S$9,000 a year", 9000],
    ["Accidental death after retirement\tS$20,000", 20000], ["Death S$50,000 S$100,000 S$200,000", 100000]] as const) assert.equal(beside(line, amount), null, line);
  assert.equal(beside("Phototherapy: S$100 per day, maximum 10 days", 100, ["maximum 10 days"]), null);
  assert.equal(beside("Trip cancellation: S$10,000 (S$5,000 for pre-existing conditions)", 10000, ["S$5,000 for pre-existing conditions"]), null);
});
test("two people's figures on one line say whose each is", () => {
  for (const [l, n] of [["Trip cancellation\tS$5,000 (adult) / S$2,000 (child)", 2000], ["Trip cancellation\tS$5,000 (adult) / S$2,000 (child)", 5000], ["Trip cancellation: S$5,000 adult / S$2,000 child", 5000], ["Death: S$5,000 self / S$2,500 spouse", 2500], ["Baggage: US$800 per adult and US$300 per child", 300], ["Hospital cash: Employee: S$200 a day; Spouse: S$100 a day", 100]] as const) assert.equal(beside(l, n), l.split(/:\s|\t/).slice(1).join(": "), l);
  for (const l of ["Death: S$5,000 self / S$2,500 self", "Death: S$5,000 (adults) / S$2,000 (adult)", "Death: S$5,000 (children) / S$2,000 (child)", "Death: S$5,000 (adult) / S$5,000 (child)", "Death: Adult S$5,000 Child S$2,000", "Death: S$5,000 (adult) / S$2,000 (child) S$38.00", "Death: S$5,000 (Omar) / S$2,000 (Nora)", "Death: S$5,000 adult / S$2,000 child Plan B"]) assert.equal(beside(l, 5000), null, l);
  assert.equal(beside("Trip cancellation: S$5,000 (adult) / S$2,000 (child)", 5000, ["S$5,000 (adult) / S$2,000 (child)"]), null);
});
test("where a benefit must be used, and what it must come with", () => {
  for (const [l, n] of [["GP visit\tAs charged at panel clinics; S$40 per visit elsewhere", 40], ["Specialist: S$100 per visit with GP referral", 100], ["Specialist: S$100 per visit at panel clinics", 100], ["Physio: S$90 per visit, referral needed", 90], ["Physio: S$90 with pre-approval", 90], ["Physio: S$90 outside Singapore", 90], ["Ward: S$100 a day in a private room", 100]] as const) assert.equal(beside(l, n), l.split(/:\s|\t/)[1], l);
  for (const [l, n] of [["Medical expenses overseas: S$500,000", 500000], ["Death: S$90,000 in Singapore dollars", 90000], ["Physio at panel clinics: S$90", 90], ["Physio: S$90 premium payable with approval", 90], ["Specialist: S$100 Physio with referral", 100]] as const) assert.equal(beside(l, n), null, l);
  assert.equal(beside("Physio: S$90 with GP referral", 90, ["with GP referral"]), null);
});
test("how often, from when, how many, and two kinds of one benefit (wording probe, second round)", () => {
  for (const [l, n] of [["Glasses: S$300 every two years", 300], ["Glasses: S$300 per 24 months", 300], ["Income: S$3,000 a month, deferred 90 days", 3000], ["Income: S$3,000 per month, deferment period: 60 days", 3000], ["Checkup: S$200 per year from year 2", 200], ["Checkup: S$200 from the second policy year", 200], ["Physio: S$80 x 10", 80], ["Physio: S$80 (10 max)", 80], ["Travel delay: S$100 / 6 hrs", 100], ["Rehab: S$5,000 as an inpatient", 5000], ["Rehab: S$5,000 for day surgery", 5000], ["Home nurse: S$90 a day following hospital stay", 90], ["Crowns: S$600 per tooth, one per year", 600],
    ["Death: S$80,000 before age 70, S$40,000 from age 70", 80000], ["Maternity: S$3,000 normal delivery, S$6,000 caesarean", 3000], ["Maternity: Normal delivery S$3,000; Caesarean S$6,000", 6000], ["Surgery: Inpatient S$9,000 / Outpatient S$2,000", 2000]] as const) assert.equal(beside(l, n), l.slice(l.indexOf(": ") + 2), l);
  for (const [l, n] of [["Rental income: S$1,000 a month", 1000], ["Death: S$80,000 before tax S$90.00", 80000], ["Cover from year 2: S$200", 200], ["Death: S$80,000 Hospital cash S$100 following surgery", 80000], ["Physio: S$80 x 10,000", 80]] as const) assert.equal(beside(l, n), null, l);
});
test("an amount not settled, no longer standing, or replaced on its own line (wording probe, third round)", () => {
  for (const l of ["minimum S$100,000", "at least S$100,000", "from S$100,000", "S$100,000 pending underwriting", "S$100,000 (to be confirmed)", "S$100,000 cancelled", "S$100,000 suspended", "S$100,000 till 65", "S$100,000 first death", "S$100,000 by accident", "S$100,000 increasing 5% every year", "was S$100,000, now S$150,000", "S$100,000 increased to S$150,000"]) assert.equal(beside(`Death: ${l}`, 100000), l, l);
  for (const l of ["S$100,000", "S$100,000 to 120", "S$100,000 increased from S$50,000"]) assert.equal(beside(`Death: ${l}`, 100000), null, l);
  assert.equal(beside("Death: was S$50,000, now S$100,000", 100000), null); assert.equal(beside("Death from S$100,000: S$5,000", 5000), null);
});
test("another column's words are another plan's: only the cell that prints the amount is read", () => {
  assert.equal(beside("Dental\tS$500\tS$800 if referred", 500), null);
  assert.equal(beside("Dental\tS$500\tS$800 if referred", 800), "S$800 if referred");
  assert.equal(beside("Dental\tS$500 if referred\tS$500", 500), null, "two plans pay the same: whose words they are can't be told");
});

test("another person's, benefit's or plan's figure on the line is never shown under this one", () => {
  for (const [line, amount] of [["Death: Nora Aziz S$500,000, Omar Aziz S$300,000", 500000], ["Death: S$100,000. Critical illness S$50,000 after 90 days.", 100000], ["Death: S$100,000 Annual premium S$900 if paid yearly", 100000],
    ["Death: Adult S$500,000 Child S$250,000", 500000], ["Death: Plan A S$500,000; Plan B S$1,000,000", 500000], ["Dental: S$500 S$800 (max 2 visits a year)", 500], ["Dental: S$500 (Plan B: S$800)", 500], ["Death: S$100,000 (previously S$80,000)", 100000], ["Death: S$500,000; S$300,000 for Omar", 500000], ["Death: S$500,000, S$300,000 omar aziz", 500000], ["Death: S$500,000; S$300,000 total permanent disability", 500000], ["Death: S$500,000, S$300,000 life cover", 500000],
    ...["on Omar's life", "on the life of Omar", "on death of spouse", "in respect of Omar", "(Omar)", ", Omar Aziz", "in Plan B", "on critical illness", "a year for Omar", "per person (Omar)", ""].flatMap((w) => [[`Death: S$500,000; S$300,000 ${w}`, 500000], [`Death: S$500,000, S$300,000 ${w}`, 500000]] as const),
    ["Death: S$100,000 Critical illness after 90 days", 100000], ["Death: S$100,000 - Critical illness after 90 days", 100000], ["Death: S$100,000 / Accident only if at work", 100000], ["Death: S$200,000 until age 65 S$1,234.00", 200000], ["Death: S$100,000. See section 4 if you need help", 100000]] as const) assert.equal(beside(line, amount), null, line);
  assert.equal(beside("Dental: S$500 (panel), S$300 (non-panel)", 500), "S$500 (panel), S$300 (non-panel)");
  assert.equal(beside("Hospital cash: S$500 per day. Not payable for maternity", 500), "S$500 per day. Not payable for maternity");
});
test("a line that wraps is given whole or not at all", () => {
  const cut = "Monthly benefit: S$4,000 or 75% of salary,";
  assert.equal(beside(cut, 4000, [], "whichever is lower"), "S$4,000 or 75% of salary, whichever is lower");
  assert.equal(beside(cut, 4000), null); assert.equal(beside(cut, 4000, [], "Death benefit: S$50,000"), null); assert.equal(beside(cut, 4000, [], "whichever is"), null);
  assert.equal(beside("Trip delay: S$100 (max", 100, [], "S$1,000)"), null);
  assert.equal(beside("Root canal: S$400 after 6 months", 400, [], "if referred by your dentist"), "S$400 after 6 months if referred by your dentist");
  assert.equal(beside("Root canal: S$400 after 6 months", 400, [], "Crowns: S$300"), "S$400 after 6 months");
});
test("a limit is already said only as whole words", () => {
  assert.equal(beside("Clinic: S$500 a year, 5% co-insurance", 500, ["25% co-insurance applies"]), "S$500 a year, 5% co-insurance");
  assert.equal(beside("Clinic: S$500, 2 visits a year", 500, ["12 visits a year for acupuncture"]), "S$500, 2 visits a year");
  assert.equal(beside("Clinic: S$500 a year, 5% co-insurance", 500, ["5% co-insurance."]), null);
});
test("the next cell of a row is another plan's answer, never this amount's condition", () => {
  for (const l of ["Dental\tS$500\tNot covered", "Dental\tS$500\tUp to 10 visits", "Dental\tS$500\t20%", "Dental: S$500 Not covered", "Dental: S$500 - Not applicable", "Dental: S$500 per visit Not covered", "Dental: S$500 per person Critical illness after 90 days"]) assert.equal(beside(l, 500), null, l);
  assert.equal(lineQualifier("Physio\tAs charged\tNot covered", "Physio", "as_charged", []), null);
  assert.equal(lineQualifier("Physio: As charged Not covered", "Physio", "as_charged", []), null);
  assert.equal(beside("Dental: S$500, not covered until 1 Jan 2027", 500), "S$500, not covered until 1 Jan 2027");
  assert.equal(beside("Dental: S$500 after 6 months", 500, [], "crowns not covered"), "S$500 after 6 months");
});
test("how often, while and at what cost are limits too", () => {
  for (const [l, n] of [["Scaling: S$120, twice a year", 120], ["Dentures: S$900 every 3 years", 900], ["Wages: S$30 a day while in hospital", 30], ["Building: S$400,000 at replacement cost", 400000]] as const) assert.equal(beside(l, n), l.split(": ")[1], l);
});
test("As charged and a share of the bill keep their words too", () => {
  assert.equal(lineQualifier("Room and board: As charged, up to 120 days", "Room and board", "as_charged", []), "As charged, up to 120 days");
  assert.equal(lineQualifier("Room and board: As charged", "Room and board", "as_charged", []), null);
  assert.equal(lineQualifier("Medicine: 80% of the bill, up to S$500 a year", "Medicine", { percent: 80 }, []), "80% of the bill, up to S$500 a year");
  assert.equal(lineQualifier("Medicine: 80% of the bill, S$500 a year", "Medicine", { percent: 80 }, []), "80% of the bill, S$500 a year");
  assert.equal(lineQualifier("Surgery: 90% of the bill", "Surgery", { percent: 90 }, []), null);
  assert.equal(lineQualifier("Surgery: Adult 90% Child 50%", "Surgery", { percent: 90 }, []), null);
});
test("a cover's own sum: words that carry on from it, never the next column, and not twice", () => {
  const source = (excerpt: string) => ({ documentId: "d", page: 1, excerpt });
  const sum = (excerpt: string, sumInsured: number, rows: string[] = []) => sumQualifier({ sumInsured, cover: "Death", source: source(excerpt) }, rows.map((x) => ({ source: source(x) })));
  const line = "Death benefit: S$200,000 (S$100,000 in the first year)";
  assert.equal(sum(line, 200000), "S$200,000 (S$100,000 in the first year)"); assert.equal(sum(line, 200000, [line]), null);
  for (const l of ["Death Benefit S$200,000 Age 65 S$1,234.00", "Death Benefit S$200,000 until age 65 S$1,234.00", "Death benefit: S$200,000", "Death benefit: S$200,000 from 1 January 2026 to 31 December 2050"]) assert.equal(sum(l, 200000), null, l);
});

function row(line: string, benefit: string, value: number, more: Record<string, unknown> = {}) {
  const id = "dddddddd-0000-4000-8000-000000000071", product = "Merlin Care", person = "Nora Aziz";
  const doc: SourceDoc = { id, name: "c.pdf", readable: true, pages: [{ page: 1, text: `${product}\nPolicy Schedule\nPolicy number: AB-99107\nInsured: ${person}\n${line}` }] };
  const reading = checkReading(doc, { document: { kind: "personal_proof", product, insurer: null, namedPeople: [person], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person, product, cover: "Health", plan: null, riderOf: null, policyNumber: "AB-99107", premium: null, premiumFrequency: null, asOf: null, startDate: null, endDate: null, page: 1, sumInsured: null, quote: `Insured: ${person}` }],
    benefits: [{ section: null, column: null, benefit, pays: "amount", value, period: null, basis: null, asOf: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, fromDay: null, maxDays: null, conditions: [], page: 1, quote: line, ...more }] } as never);
  const t = assembleTable([reading], [{ id: "p1", display_name: person }], [{ section: sectionKeyOf(id, { section: null, column: null }), cover: coverKeyOf({ product, cover: "Health", plan: null, riderOf: null }), why: "its own" }]);
  assert.equal(t.people[0].rows.length, 1, `${line}: ${JSON.stringify(reading.dropped)}`); return t.people[0].rows[0];
}
test("through the table: the words are under the amount, once, and the amount and conditions stay as read", () => {
  const r = row("Monthly benefit: S$4,000 or 75% of salary, whichever is lower", "Monthly benefit", 4000);
  assert.match(shortFigure(r).text, /^S\$4,000/); assert.deepEqual(r.conditions, []);
  assert.equal(rowDetail(r), "S$4,000 or 75% of salary, whichever is lower"); assert.equal(splitRowDetail(r).line, rowDetail(r));
  const days = row("Hospital cash: S$150 a day, up to 30 days", "Hospital cash", 150, { period: "day", maxDays: 30 });
  assert.equal(rowDetail(days), "up to 30 days");
  const said = row("Vet fees: S$3,000 a year with 20% co-insurance", "Vet fees", 3000, { conditions: ["with 20% co-insurance"] });
  assert.equal(rowDetail(said), "with 20% co-insurance");
  // A monthly or weekly amount keeps its words too (TE2 round 206), and its own unit adds none.
  for (const [own, period] of [["S$3,500 a month after 90 days off work", "month"], ["S$3,500 per month until age 65", "month"], ["S$3,500 a week, up to 52 weeks", "week"]]) { const v = row(`Disability income: ${own}`, "Disability income", 3500, { pays: "per_period", period }); assert.match(shortFigure(v).text, /^S\$3,500/); assert.equal(rowDetail(v), own); }
  for (const own of ["S$3,500 a month", "S$3,500 monthly", "S$3,500 per month"]) assert.equal(rowDetail(row(`Disability income: ${own}`, "Disability income", 3500, { pays: "per_period", period: "month" })), "", own);
  assert.equal(rowDetail(row("Renovation: S$80,000", "Renovation", 80000)), "");
  // A limit for any one item is no second plan's figure: the row was dropped whole (TE2 round 194).
  for (const own of ["S$5,000, S$1,000 any one item", "S$5,000, S$1,000 for any single article"]) { const v = row(`Valuables: ${own}`, "Valuables", 5000); assert.equal(shortFigure(v).text, "S$5,000"); assert.equal(rowDetail(v), own); }
});
test("how an amount is paid, falls, repeats or is shared shows beside it (wording probe, 26 Dec)", () => {
  for (const [name, value, own] of [["Critical illness", 100000, "S$100,000 (accelerated)"], ["Critical illness", 100000, "S$100,000, shared with death benefit"], ["Critical illness", 100000, "S$100,000 included in the death benefit"], ["Mortgage cover", 300000, "S$300,000 decreasing yearly"], ["Mortgage cover", 300000, "S$300,000 reducing each year"],
    ["Family income", 250000, "S$250,000 payable in 10 yearly instalments"], ["Family income", 250000, "S$250,000 paid over 5 years"], ["Spectacles", 300, "S$300 every other year"], ["Dental", 1200, "S$1,200 (biennial)"], ["Physiotherapy", 60, "S$60 x 10 sessions"], ["Physiotherapy", 60, "S$60 per session, 10 sessions"], ["Ambulance", 150, "S$150 per trip, 2 trips"],
    ["Rental income", 1000, "S$1,000 a month (3 months)"], ["Bonus", 1000, "S$1,000 not guaranteed"], ["Accident benefit", 250000, "S$250,000 (public transport: double)"], ["Home contents", 50000, "S$50,000 on a first loss basis"], ["Pet surgery", 4000, "S$4,000 lifetime limit"], ["Liability", 500000, "S$500,000 per occurrence and in the aggregate"], ["Travel delay", 100, "S$100 per 6 hours"]] as const) {
    assert.equal(rowDetail(row(`${name}: ${own}`, name, value)), own);
  }
  // A sentence that leads into a list it doesn't show is not shown cut (live check, 26 Dec).
  for (const own of ["S$5,000, up to 50% of the cost, as follows:", "S$5,000, up to 50% of the cost, as follows"]) assert.equal(rowDetail(row(`Trip cancelled: ${own}`, "Trip cancelled", 5000)), "", own);
  // Said already, or no limit: nothing is added.
  assert.equal(rowDetail(row("Rental income: S$1,000 a month, 3 months", "Rental income", 1000, { conditions: ["3 months"] })), "3 months");
  for (const own of ["S$5,000", "S$5,000 payable to your estate", "S$5,000 new for old", "S$5,000 for you and your spouse"]) assert.equal(rowDetail(row(`Funeral: ${own}`, "Funeral", 5000)), "", own);
  const sum = (excerpt: string, sumInsured: number) => sumQualifier({ sumInsured, cover: "Death", source: { documentId: "d", page: 1, excerpt } }, []);
  // A table's next cell, a policy term and another benefit are not this amount's.
  for (const l of ["Death benefit\tS$200,000\t20 years", "Death benefit S$200,000 20 years S$1,234.00", "Death benefit S$200,000 Critical illness, 30 days"]) assert.equal(sum(l, 200000), null, l);
  // The next benefit's row in small letters, another benefit on the line, a premium's or bonus's words (Critic on #1596).
  for (const next of ["accelerated critical illness 50,000", "plus critical illness cover", "double cover for accidents", "decreasing term rider", "included in the premium"]) assert.equal(lineQualifier("Death: S$100,000", "Death", 100000, [], next), null, next);
  for (const next of ["loss of deposits", "theft 50%"]) for (const end of ["as follows:", "except:"]) assert.equal(lineQualifier(`Trip cancelled: S$5,000, up to 50% of the cost, ${end}`, "Trip cancelled", 5000, [], next), null, end);
  for (const own of ["S$100,000 critical illness accelerated", "S$100,000, critical illness accelerated", "S$100,000 and critical illness, 30 days", "S$100,000, premium payable in 12 monthly instalments", "S$100,000 (premium not guaranteed)", "S$100,000 bonus not guaranteed", "S$100,000 for Tern Plus", "S$100,000 included in the premium"]) assert.equal(lineQualifier(`Death: ${own}`, "Death", 100000, []), null, own);
  for (const own of ["S$200,000 reduces to S$100,000 at age 70", "S$200,000 shared by the family", "S$200,000 combined limit"]) assert.equal(lineQualifier(`Outpatient: ${own}`, "Outpatient", 200000, []), own);
  assert.equal(sum("Critical illness: S$100,000 accelerated from the death benefit", 100000), "S$100,000 accelerated from the death benefit");
  assert.equal(sum("Death benefit: S$250,000 payable in 10 yearly instalments", 250000), "S$250,000 payable in 10 yearly instalments");
});
test("daily and up-to amounts keep their words too, and a range, a start day, a choice and a count of visits are said (wording probe, 26 Dec)", () => {
  const NEXT = new Date().getFullYear() + 2;
  for (const [name, value, own, more] of [["Hospital cash", 200, "S$200 per day, double in ICU", { pays: "per_day" }], ["Hospital cash", 100, "S$100 per day (S$200 per day in ICU)", { pays: "per_day" }], ["Specialist", 150, "up to S$150 per visit, 10 visits a year", { pays: "up_to" }],
    ["Baggage", 5000, "up to S$5,000, S$500 any one item", { pays: "up_to" }], ["Hospital", 100000, "up to S$100,000 after a S$3,500 deductible", { pays: "up_to" }], ["Dental", 500, "up to S$500 per person per year", { pays: "up_to" }], ["Surgery", 8000, "S$1,000 to S$8,000 depending on the operation", { pays: "up_to" }],
    ["Fractures", 5000, "S$500 to S$5,000", {}], ["Fractures", 3000, "from S$200 to S$3,000", {}], ["Dental", 500, "Optional - S$500", {}], ["Dental", 500, "S$500 (optional)", {}], ["Medical", 20000, `S$20,000 from 1 January ${NEXT}`, {}], ["Medical", 20000, `S$20,000 with effect from 01/01/${NEXT}`, {}],
    ["Accident", 2000, "S$2,000 within 90 days of the accident", {}], ["Death", 50000, "S$50,000 in the first year", {}], ["Dental", 80, "2 visits x S$80", {}], ["Dental", 80, "up to 2 visits at S$80 each", {}], ["Shield", 3000, "S$3,000 x MediShield Life limit", {}]] as const)
    assert.equal(rowDetail(row(`${name}: ${own}`, name, value, more)), own);
  assert.equal(rowDetail(row("Death: S$100,000 at age 70\tNote:", "Death", 100000)), "S$100,000 at age 70");
  // What the row says already is not said twice.
  assert.equal(rowDetail(row("Room and board: S$350 per day (max 120 days)", "Room and board", 350, { pays: "per_day", maxDays: 120 })), "up to 120 days");
  assert.equal(rowDetail(row("Hospital cash: S$200 per day from the 3rd day", "Hospital cash", 200, { pays: "per_day", fromDay: 3 })), "from day 3");
  // The period of cover, another benefit on the line, a premium's term, a plain amount.
  for (const [own, more] of [["S$20,000 from 01/01/2026 to 31/12/2026", {}], ["S$20,000 from 1 June 2021", {}], ["S$20,000 premium payable for life", {}], ["S$20,000 Optional benefits below", {}], ["S$20,000 per day optional maternity rider", { pays: "per_day" }], ["S$20,000, optional dental", {}], ["S$20,000 (optional maternity cover available)", {}], ["S$20,000 (claim within 30 days)", {}], ["S$20,000 (pay within 30 days)", {}], ["S$20,000 per day optional rider S$20", { pays: "per_day" }], ["up to S$20,000", { pays: "up_to" }], ["S$20,000 to your estate", {}]] as const)
    assert.equal(rowDetail(row(`Medical: ${own}`, "Medical", 20000, more)), "", own);
});
test("an amount paid in place of another benefit, out of it or on top of it says so (TE2 round 205)", () => {
  for (const own of ["S$400,000, paid instead of the death benefit", "S$400,000 (instead of the death benefit)", "S$400,000 paid in advance of the death benefit", "S$400,000, part of the critical illness benefit", "S$400,000 paid out of the death benefit", "S$400,000 in addition to the death benefit", "S$400,000 on top of the death benefit", "S$400,000, taken from the major stage amount", "S$400,000 as an advance of the death benefit", "S$400,000 not in addition to the death benefit", "S$400,000 Paid instead of the death benefit", "S$400,000. Paid instead of the death benefit."]) {
    assert.equal(beside(`Terminal illness: ${own}`, 400000), own); assert.equal(beside(`Terminal illness\t${own}`, 400000), own);
  }
  for (const own of ["S$400,000", "S$400,000 critical illness paid instead of it", "S$400,000, premium paid out of your salary amount", "S$400,000 out of your own pocket"]) assert.equal(beside(`Terminal illness: ${own}`, 400000), null, own);
});
test("a share or a printed most, whichever is lesser, keeps the condition its sentence opens with (Critic on #1604)", () => {
  const pays = "we pay 15% of the Sum Insured or S$50,000, whichever is lesser.";
  for (const lead of ["If you die within 90 days of a storm,", "If you die in a storm,", "For the first 90 days,", "Within 12 months of the start of cover,", "After 30 days in hospital,"]) for (const cap of [{ cap: 50000, capQuote: "S$50,000, whichever is lesser" }, {}]) {
    const r = row(`${lead} ${pays}`, "Storm benefit", 15, { pays: "percent", percentOf: "sum_insured", ...cap });
    assert.equal(rowDetail(r), `${lead} ${pays}`, lead);
  }
});
test("what the household pays of an amount, and an amount that is halved, stand beside it (Ask thread and Critic 2, 26 Dec)", () => {
  for (const [line, amount] of [["Outpatient: S$1,000 a year, you pay S$50 each claim", 1000], ["Outpatient: up to S$200 per visit, you pay the first S$10", 200], ["Hospital cash: S$1,000 per child or 50% of the hospital bill, whichever is lower", 1000], ["Hospital cash: S$100 per day, half in a day ward", 100],
    ["Dental: S$500, you pay 10%", 500], ["Dental: S$5,000, you must pay the first S$100 of each claim", 5000], ["Death: S$5,000 (half for children)", 5000], ["Death: S$5,000; children half", 5000]] as const) assert.equal(beside(line, amount), line.split(": ").slice(1).join(": "), line);
  for (const [line, amount] of [["Dental: S$500 a half-year", 500], ["Leave cash: S$50 per half day", 50], ["Death: S$100,000. Premium you pay: S$38.00 a month", 100000], ["Dental: S$500 Child S$250", 500], ["Death: Omar Aziz S$500,000, you S$300,000", 500000]] as const) assert.equal(beside(line, amount), null, line);
  const r = row("Outpatient: S$1,000 a year, you pay S$50 each claim", "Outpatient", 1000, { pays: "per_period", period: "year" });
  assert.equal(shortFigure(r).text, "S$1,000 a year"); assert.equal(rowDetail(r), "S$1,000 a year, you pay S$50 each claim");
});
test("an amount in millions keeps its condition, however the million is written (Critic on #1635)", () => {
  for (const sum of ["S$1.5 mil", "S$1.5 million", "RM 1.5 mil", "S$1.5m", "S$1,500,000"]) for (const more of [", until age 65", " or 3 times salary, whichever is lower", " if death is by accident"]) {
    const r = row(`Death: ${sum}${more}`, "Death", 1500000); assert.equal(rowDetail(r), `${sum}${more}`, sum + more);
  }
  for (const sum of ["S$1.5 mil", "S$1.5 million"]) { assert.equal(beside(`Death: ${sum}`, 1500000), null, sum); assert.equal(beside(`Death: ${sum} until age 65`, 1.5), null, "never the bare 1.5"); assert.equal(beside(`Death: ${sum}, S$500,000 if aged 70 or over`, 1500000), `${sum}, S$500,000 if aged 70 or over`); }
  // Two plans' sums on one line, read with no plan column: "S$1.5 million S$2 million" gave the first as this person's, where "S$1,500,000 S$2,000,000" gives none.
  for (const l of ["Death\tS$1.5 million\tS$2 million", "Death S$1.5 mil S$2 mil", "Death S$1m S$2m", "Death\tS$1,500,000\tS$2,000,000", "Death: S$500k | S$1 million"]) assert.throws(() => row(l, "Death", l.includes("1m") ? 1000000 : l.includes("500k") ? 500000 : 1500000), /several plans/, l);
  for (const l of ["Death: S$100,000, you pay S$38.00 a month", "Death: S$100,000; you pay S$38 for this rider"]) assert.equal(beside(l, 100000), null, l);
});
console.log(`line qualifier: ${passed} passed, ${failures.length} failed`);
for (const f of failures) console.error(" - " + f);
process.exit(failures.length ? 1 : 0);
