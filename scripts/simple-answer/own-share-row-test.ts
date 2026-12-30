/** A deductible, co-payment or excess row says in Ask that it is the household's own money (chat loop probe, 26 Dec: "Deductible:
 * S$3,500" stood beside the benefits like one). Made-up rows of made-up insurers, the server's own label. No model, network or database.
 *   npm run simple:own-share-row-test */
import assert from "node:assert/strict";
import { ownShareIn, ownShareRow, type OwnShareRow } from "@/lib/benefit-table/own-share-row";
import { rowLabel, type ChatRow } from "@/lib/benefit-table/chat";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const row = (benefit: string, excerpt: string, amount: number, o: object = {}) => ({ benefit, figure: { kind: "printed", amount, currency: "SGD", unit: "lump_sum", period: null }, conditions: [], section: null, column: null, qualifier: null,
  cover: "Juniper Hospital Care", product: "Juniper Hospital Care", plan: null, coverKey: "juniper hospital care|juniper hospital care|", source: { documentId: "d", document: "d", page: 1, excerpt }, ...o }) as unknown as OwnShareRow;

const PART: [string, string, number][] = [["Deductible", "Deductible S$3,500 per policy year", 3500], ["Annual deductible", "Annual deductible: S$3,500", 3500], ["Deductible per policy year", "Deductible per policy year S$1,500", 1500], ["Co-payment", "Co-payment\tS$30 per visit", 30],
  ["Copay", "Copay RM20 per visit", 20], ["GP co-payment", "GP co-payment S$10", 10], ["Emergency room copay", "Emergency room copay US$250", 250], ["Inpatient deductible", "Inpatient deductible S$3,500 (ward A)", 3500], ["Policy excess", "Policy excess S$600", 600],
  ["Own damage excess", "Own damage excess S$600 each claim", 600], ["Windscreen excess", "Windscreen excess S$100", 100], ["Deductible", "Deductible S$3,500 S$2,000 S$1,500", 2000], ["Deductible", "S$3,500", 3500]];
for (const [b, line, n] of PART) test(`${line}: the part you pay`, () => assert.equal(ownShareRow(row(b, line, n)), "the part you pay"));
for (const [b, line, n] of [["Out-of-pocket maximum", "Out-of-pocket maximum S$6,000 per year", 6000], ["Co-payment cap", "Co-payment cap S$3,000 per policy year", 3000], ["Co-insurance", "Co-insurance 10%, capped at S$3,000 a year", 3000], ["Co-payment", "Co-payment up to S$30 per visit", 30]] as [string, string, number][])
  test(`${line}: the most you pay`, () => assert.equal(ownShareRow(row(b, line, n)), "the most you pay"));

const NOT: [string, string, number, object?][] = [["Rental vehicle excess", "Rental vehicle excess S$1,000", 1000], ["Excess", "Excess S$500 each claim", 500], ["Deductible waiver", "Deductible waiver S$3,500", 3500], ["Deductible reimbursement", "Deductible reimbursement S$3,500", 3500],
  ["Excess liability", "Excess liability S$1,000,000", 1000000], ["Excess baggage", "Excess baggage S$200", 200], ["Co-payment benefit", "Co-payment benefit S$30", 30], ["Loss of excess", "Loss of excess S$1,000", 1000], ["Hospital limit", "Hospital limit S$3,000", 3000],
  ["Deductible", "Deductible S$3,500 is waived at panel hospitals", 3500], ["Deductible", "Deductible We pay S$3,500", 3500], ["Deductible", "Deductible Covered up to S$3,500", 3500], ["Deductible", "Deductible S$3,500 refunded after 3 claim-free years", 3500],
  ["Deductible", "Deductible S$3,500", 3500, { cover: "Juniper Deductible Waiver Rider" }], ["Deductible", "Deductible S$3,500", 3500, { section: "What the rider pays" }], ["Own damage excess", "Own damage excess S$1,000", 1000, { section: "Car rental" }], ["Co-payment", "Co-payment S$500", 500, { product: "Gap Cover Plus" }],
  ["Deductible", "Deductible S$3,500", 3500, { coverKey: "a|b||c" }], ["Deductible", "Deductible S$3,500", 3500, { besideAmount: "refunded if you use a panel ward" }], ["Deductible", "Deductible S$3,500", 3500, { conditions: ["The insurer pays this at panel hospitals"] }],
  ["Deductible", "Deductible S$3,500", 3500, { figure: { kind: "none", why: "x" } }], ["Co-payment", "Co-payment S$30 per day", 30, { figure: { kind: "printed", amount: 30, currency: "SGD", unit: "per_day", period: null } }]];
for (const [b, line, n, o] of NOT) test(`${line} ${JSON.stringify(o ?? {})}: left as it is`, () => assert.equal(ownShareRow(row(b, line, n, o)), null));

// Among its person's rows and on its page.
const LIMIT = row("Annual limit", "Annual limit S$100,000", 100000), DED = (o: object = {}) => row("Deductible", "Deductible S$3,500", 3500, o);
const inPage = (lines: string[], r = DED(), rows: OwnShareRow[] = [LIMIT]) => ownShareIn(r as never, [r, ...rows] as never, ["Juniper Care", ...lines].join("\n"));
const TABLE = ["Schedule of benefits", "Annual limit\tS$100,000", "Deductible\tS$3,500"];
test("beside a benefit of its cover", () => assert.equal(inPage([...TABLE, "Cancer cover\tS$5,000"]), "the part you pay"));
test("another plan's own deductible takes nothing over", () => assert.equal(inPage(TABLE, DED(), [LIMIT, row("Co-insurance rate", "Co-insurance rate 10%", 10), row("Deductible", "Deductible S$1,000", 1000, { cover: "Other Plan", coverKey: "other plan|x|" })]), "the part you pay"));
for (const [why, lines, r, rows] of [
  ["a cover that prints shares alone may pay them", TABLE, undefined, [row("Co-payment cap", "Co-payment cap S$3,000", 3000)]], ["the only other row is a premium", TABLE, undefined, [row("Annual premium", "Annual premium S$900", 900)]],
  ["the benefit is another cover's", TABLE, undefined, [row("Annual limit", "Annual limit S$100,000", 100000, { coverKey: "other|other|" })]], ["the benefit is in another document", TABLE, undefined, [row("Annual limit", "Annual limit S$100,000", 100000, { source: { documentId: "e", document: "e", page: 1, excerpt: "x" } })]],
  ["What we pay", ["What we pay", ...TABLE.slice(1)]], ["Benefits payable", ["Benefits payable", ...TABLE.slice(1)]], ["a gap plan", TABLE, DED({ product: "Harbour MediGap" })], ["a rental car's heading", ["Section 5 Rental car", ...TABLE.slice(1)]], ["Items covered", ["Items covered", ...TABLE.slice(1)]], ["the section says the plan pays", TABLE, DED({ section: "What this plan pays" })],
  ["paid below", [...TABLE, "We pay this for you"]], ["waived below", [...TABLE, "Waived at panel hospitals"]], ["repaid below", [...TABLE, "Reimbursed in full"]], ["waived elsewhere on the page", [...TABLE, "Hospital cash\tS$100", "The deductible is waived for accidents."]], ["waived by its sum", [...TABLE, "The deductible of S$3,500 is waived for accidents."]],
  ["not on its page", ["Annual limit\tS$100,000"]],
  ["nil at some hospitals", [...TABLE, "Hospital cash\tS$100", "The deductible is nil at panel hospitals."]], ["does not apply", [...TABLE, "Hospital cash\tS$100", "The deductible does not apply to day surgery."]], ["none for accidents", [...TABLE, "Hospital cash\tS$100", "There is no deductible for accidents."]],
  ["not theirs to pay", [...TABLE, "Hospital cash\tS$100", "You do not need to pay the deductible at panel hospitals."]], ["the employer's", [...TABLE, "Hospital cash\tS$100", "Your employer pays the deductible."]], ["Benefits you receive", ["Benefits you receive", ...TABLE.slice(1)]], ["Paid by the insurer", ["Paid by insurer", ...TABLE.slice(1)]],
  ["a rider pays it", TABLE, undefined, [LIMIT, row("Deductible and co-insurance", "Deductible and co-insurance As charged", 0, { cover: "Care Plus", coverKey: "care plus|care plus|", source: { documentId: "e", document: "e", page: 1, excerpt: "x" } })]],
  ["a rider named for it", TABLE, undefined, [LIMIT, row("Hospital cash", "Hospital cash S$100", 100, { cover: "Deductible Cover Rider", coverKey: "deductible cover rider|x|" })]],
] as [string, string[], OwnShareRow?, OwnShareRow[]?][]) test(`left as it is: ${why}`, () => assert.equal(inPage(lines, r ?? DED(), rows ?? [LIMIT]), null));

test("the card says so", () => {
  const label = (b: string, line: string, n: number, o: object = {}) => rowLabel(row(b, line, n, { youPay: true, ownShare: /maximum/.test(b) ? "the most you pay" : "the part you pay", ...o }) as unknown as ChatRow);
  assert.equal(label("Deductible", "Deductible S$3,500 per policy year", 3500), "Deductible (Juniper Hospital Care): the part you pay, per policy year.");
  assert.equal(label("Out-of-pocket maximum", "Out-of-pocket maximum S$6,000", 6000), "Out-of-pocket maximum (Juniper Hospital Care): the most you pay.");
});
console.log(`own-share-row: ${passed} passed, ${failures.length} failed`); for (const f of failures) console.log("  FAIL " + f);
process.exit(failures.length ? 1 : 0);
