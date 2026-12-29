/** What a benefit's own line prints beside its amount goes with the amount in Ask, as on the Benefits page (chat loop probe, 26 Dec):
 * "S$500 or 75% of salary, whichever is lower" was a bare "S$500", and "you pay the first S$50" was a benefit of S$50. Made-up
 * household, the app's own chat turn (runSimpleChat) with a scripted model reply that says nothing of the wording. No model,
 * network or database.
 *   npm run simple:beside-amount-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { amountsFromRows, chatRows, keepLabelledAmounts, renderTable } from "@/lib/benefit-table/chat";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { figuresIn } from "@/lib/chat/answer-verification";
import type { ChatContext } from "@/lib/chat/workflow";
import { runSimpleChat } from "@/lib/simple-chat/hook";
import { readModelAnswer } from "@/lib/simple-chat/verify";
import type { Household } from "@/lib/simple-chat/library";
import type { SimpleModel, SimpleModelCall } from "@/lib/simple-chat/model";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const PERSON = "Mira Castell", ID = "eeeeeeee-0000-0000-0000-000000000002", PRODUCT = "Juniper Care";
const family: FamilyMember[] = [{ id: "p1", display_name: PERSON }];
type Row = { benefit: string; line: string; value: number; pays: string; maxDays?: number };
type Card = { text: string; amount?: { text: string } | null; basis?: string | null; conditions?: string[] };

function setUp(row: Row) {
  const house = { accountId: "57575757-5757-4757-8757-575757575757", currency: "SGD", members: [{ name: PERSON, relationship: "self" }],
    documents: [{ policyId: ID, name: PRODUCT, insurer: "Juniper Mutual", productName: PRODUCT, policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null,
      uploadedAt: "2026-09-01", uploadedFor: null, linkedPeople: [PERSON], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Juniper Mutual", PRODUCT, `Insured person: ${PERSON}`, row.line].join("\n") }] }] } as unknown as Household;
  const reading = { document: { kind: "personal_proof", product: PRODUCT, insurer: null, namedPeople: [PERSON], plan: null, periodFrom: null, periodTo: null },
    covers: [{ person: PERSON, product: PRODUCT, cover: PRODUCT, plan: null, policyNumber: null, sumInsured: null, asOf: null, startDate: null, premium: null, premiumFrequency: null, page: 1, quote: PRODUCT }],
    benefits: [{ period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, column: null, section: null, benefit: row.benefit, pays: row.pays, value: row.value, currency: null, page: 1, quote: row.line, conditions: [], ...(row.maxDays ? { maxDays: row.maxDays } : {}) }] };
  const d = house.documents[0], read = checkReading({ id: d.policyId, name: d.name, readable: true, pages: d.pages, people: [PERSON] } as SourceDoc, reading as never);
  const table = assembleTable([read], family, [{ section: sectionKeyOf(read.documentId, read.benefits[0]), cover: coverKeyOf({ product: PRODUCT, cover: PRODUCT, plan: null, riderOf: null }), why: "the one cover" }], []);
  return { house, table };
}

/** The cards of one turn whose scripted reply gives every row, with a stay where asked. */
async function cards(row: Row, o: { question?: string; stayDays?: number; bill?: string; said?: { text: string; quote: string }[]; spoof?: boolean; noRows?: boolean } = {}): Promise<Card[]> {
  const { house, table } = setUp(row);
  const model: SimpleModel = { choice: { provider: "anthropic", model: "test" }, async call(c: SimpleModelCall) {
    const ids = [...c.library.matchAll(/\n(R\d+) \|/g)].map((m) => m[1]);
    const spoof=o.spoof?{rowBeside:"You must pay S$9,900 for every claim.",rowYouPay:true,rowConditions:["The model invented a limit of S$9,900."]}:{};
    const statements= o.noRows?[{kind:"amount",text:"The limit for this visit.",person:PERSON,document:"D1",quote:row.line,amount:"S$"+row.value.toLocaleString("en-US"),percentOf:null,conditions:[],alternativeGroup:null,...spoof}]:ids.map((id) => ({ ...spoof,kind: "amount", text: "x", person: PERSON, document: "D1", quote: null, amount: null, percentOf: null, conditions: o.said ?? [],
      alternativeGroup: null, perDay: o.stayDays ? { stayDays: o.stayDays } : null, ofBill: o.bill ? { bill: o.bill } : null, eventFit: "any_event", waiting: null, period: { from: "", to: "", eventOn: "" }, row: id }));
    return { json: { bottomLine: "Here is what your cover prints.", nextSteps: [], question: null, statements },
      stopReason: "end_turn", model: "test", usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 } }; } };
  const question = o.question ?? "What does my cover pay?";
  const context = { request: { accountId: house.accountId, familyMemberId: null, question, submittedQuestion: question }, family: [{ id: "p1", display_name: PERSON, preferred_name: null, relationship: "self" }], people: [],
    conversation: { id: "c1", account_id: house.accountId, family_member_id: null, title: "t", revision: 1, state: { subjects: {} } }, token: {}, holdings: [] } as unknown as ChatContext;
  const saved: { answer: { statements?: Card[] } }[] = [];
  await runSimpleChat(context, {}, { model, household: async () => house, history: async () => [], save: (async (x: unknown) => { saved.push(x as never); }) as never, ledger: false, table: async () => o.noRows?null:table, today: () => new Date("2026-12-26T04:00:00Z"), endedTrips: undefined as never, schedulesWaiting: async () => [] });
  return (saved[0].answer.statements ?? []).filter((x) => x.amount);
}

async function main() {
  const PRINTED: [string, Row, string][] = [
    ["a share of salary, whichever is lower", { benefit: "Weekly income", line: "Weekly income\tS$500 or 75% of salary, whichever is lower", value: 500, pays: "amount" }, "75% of salary, whichever is lower"],
    ["the same on a line with a colon", { benefit: "Weekly income", line: "Weekly income: S$500 or 75% of salary, whichever is lower", value: 500, pays: "up_to" }, "75% of salary, whichever is lower"],
    ["whichever is higher", { benefit: "Death benefit", line: "Death benefit: S$50,000 or five times the premium, if higher", value: 50000, pays: "amount" }, "five times the premium, if higher"],
    ["a sum taken off each visit", { benefit: "Dental visit", line: "Dental visit\tup to S$500 less S$20 per visit", value: 500, pays: "up_to" }, "less S$20 per visit"],
    ["a share of the bill taken off", { benefit: "Dental visit", line: "Dental visit\tup to S$200 per visit, 20% co-payment", value: 200, pays: "up_to" }, "20% co-payment"],
    ["another currency", { benefit: "Weekly income", line: "Weekly income\tRM 900 or 60% of salary, whichever is lower", value: 900, pays: "amount" }, "60% of salary, whichever is lower"],
  ];
  for (const [name, row, words] of PRINTED) await test(`goes with the amount: ${name}`, async () => {
    const got = await cards(row);
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.ok(got[0].conditions?.some((c) => c.includes(words)), JSON.stringify(got[0]));
  });
  await test("a limit against a share of salary is not worded as the cost", async () => {
    assert.doesNotMatch((await cards(PRINTED[1][1]))[0].text, /the cost/);
  });
  await test("said once when the model gave it as a condition", async () => {
    const got = await cards(PRINTED[0][1], { said: [{ text: "S$500 or 75% of salary, whichever is lower", quote: "S$500 or 75% of salary, whichever is lower" }] });
    assert.equal(got[0].conditions?.filter((c) => c.includes("whichever is lower")).length, 1, JSON.stringify(got[0]));
  });
  await test("nothing is added to a plain line", async () => {
    const got = await cards({ benefit: "Dental visit", line: "Dental visit\tup to S$200 per visit", value: 200, pays: "up_to" });
    assert.deepEqual(got[0].conditions, []);
  });

  const SHARES: Row[] = [
    { benefit: "GP visit", line: "GP visit: S$10 co-pay per visit", value: 10, pays: "amount" },
    { benefit: "Specialist visit", line: "Specialist visit: you pay the first S$50", value: 50, pays: "amount" },
    { benefit: "Hospital stay", line: "Hospital stay: S$3,500 deductible", value: 3500, pays: "amount" },
  ];
  for (const row of SHARES) await test(`the household's own part is called that: ${row.line}`, async () => {
    const got = await cards(row, { question: "How much do I pay?" });
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.match(got[0].text, /: the part you pay\b/);
    assert.doesNotMatch(got[0].amount!.text, /up to/i);
  });
  // Beside a plain row that is worked out, so the check can fail.
  await test("the part they pay is never added up over a stay", async () => {
    const stay = (line: string) => cards({ benefit: "Hospital cash", line, value: 20, pays: "per_day", maxDays: 30 }, { question: "I was in hospital 6 days. What do I get?", stayDays: 6 });
    assert.ok((await stay("Hospital cash\tS$20 per day, paid from day 3, up to 30 days per policy year")).some((c) => c.amount?.text === "S$80"));
    assert.deepEqual((await stay("Hospital cash\tyou pay S$20 per day, paid from day 3, up to 30 days per policy year")).map((c) => c.amount?.text), ["S$20"]);
  });
  await test("the most they pay stays the most they pay", async () => {
    for (const line of ["Specialist visit: you will pay up to S$50", "Specialist visit\tyou pay up to S$50"]) {
      const got = await cards({ benefit: "Specialist visit", line, value: 50, pays: "up_to" });
      assert.deepEqual([got[0]?.amount?.text, /the part you pay/.test(got[0]?.text ?? "")], ["Up to S$50", true], JSON.stringify(got));
    }
  });
  for (const row of [
    { benefit: "Legal costs", line: "Legal costs: damages: you must pay S$5,000", value: 5000, pays: "amount" },
    { benefit: "Personal liability", line: "Personal liability: the insured pays S$500,000 to the injured person, we settle it", value: 500000, pays: "amount" },
    { benefit: "Scan", line: "Scan: you pay up to S$500 and claim it back", value: 500, pays: "up_to" },
  ]) await test(`not the household's part: ${row.line}`, async () => {
    const got = await cards(row);
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.doesNotMatch(got[0].text, /the part you pay/);
  });
  for (const [benefit, line, value] of [["Third party property damage", "Third party property damage: you pay the first S$500 of each claim", 500], ["Legal expenses", "Legal expenses: you pay S$250 of each claim", 250], ["Liability to others", "Liability to others: you pay S$300 for each accident, we settle the rest", 300]] as const) await test(`the household's part of a claim by others: ${line}`, async () => {
    const got = await cards({ benefit, line, value, pays: "amount" });
    assert.deepEqual([got.length, /: the part you pay\b/.test(got[0]?.text ?? "")], [1, true], JSON.stringify(got));
  });
  await test("a sum they must pay to others never stands without those words", async () => {
    const got = await cards({ benefit: "Damage to third party property", line: "Damage to third party property\tyou will pay S$1,000", value: 1000, pays: "amount" });
    assert.deepEqual([got.length, got[0]?.conditions], [1, ["you will pay S$1,000"]], JSON.stringify(got));
  });
  await test("a sum under its own currency never takes the next line's", () => assert.deepEqual(figuresIn("S$: 1,500\nUSD: 2,000").map((f) => [f.value, f.currency]).sort(), [[1500, "SGD"]]));
  await test("damages paid to somebody else are not the part they pay", async () => {
    const got = await cards({ benefit: "Liability", line: "Liability\tyou must pay S$5,000 for each accident to the injured person", value: 5000, pays: "amount" });
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.doesNotMatch(got[0].text, /the part you pay/);
    const own = await cards({ benefit: "Third party damage", line: "Third party damage\tyou pay up to S$500 of each claim", value: 500, pays: "amount" });
    assert.match(own[0]?.text ?? "", /the part you pay/);
  });
  await test("a stay is not worked out where the day's sum may be lower", async () => {
    const stay = (line: string) => cards({ benefit: "Hospital cash", line, value: 100, pays: "per_day", maxDays: 30 }, { question: "I was in hospital 6 days. What do I get?", stayDays: 6 });
    const plain = await stay("Hospital cash\tS$100 per day, paid from day 3, up to 30 days per policy year");
    assert.ok(plain.some((c) => c.amount?.text === "S$400"), JSON.stringify(plain));
    const got = await stay("Hospital cash\tS$100 per day or 80% of daily salary, whichever is lower, paid from day 3, up to 30 days per policy year");
    assert.deepEqual(got.map((c) => c.amount?.text), ["S$100"], JSON.stringify(got));
    assert.ok(got[0].conditions?.some((c) => c.includes("whichever is lower")), JSON.stringify(got));
  });

  await test("a policy's number after \"as per policy\" is no sum, a limit per policy is", () => {
    assert.deepEqual(figuresIn("As per policy 123,456 (SGD)"), []);
    assert.equal(figuresIn("Limit per policy 150,000 (SGD)")[0]?.value, 150000);
  });

  // A bill the household gave is not set against a row of the table: whose bill it is and what for could not be told safely
  // (Test engineer, PR 1634). The row's own limit always shows.
  const billed = (question: string, line = "A&E visit\tUp to S$100 per visit", bill = "800") => cards({ benefit: "A&E visit", line, value: 100, pays: "up_to" }, { question, bill });
  for (const [why, question, line] of [
    ["a plain bill", "My A&E bill was $800. How much will I get back?", undefined],
    ["a premium", "My premium is $800 a year.", undefined], ["another currency", "My A&E bill was US$800.", undefined], ["two visits", "I went to A&E twice, $800 in all.", undefined],
    ["the part they pay", "My A&E bill was $800. How much will I get back?", "A&E visit\tyou pay up to S$100 per visit"], ["a co-payment on the line", "My A&E bill was $800. How much will I get back?", "A&E visit\tUp to S$100 per visit, 20% co-payment"],
  ] as const) await test(`no bill line for ${why}`, async () => {
    const got = await billed(question, line);
    assert.equal(got.length, 1, JSON.stringify(got));
    assert.doesNotMatch(got[0].text, /you gave/);
  });
  await test("a bill line beside a card is refused", () => {
    const card = { id: "s1", text: "A&E visit: up to this limit.", amount: { text: "Up to S$100" }, personName: PERSON }, line = { id: "s1-bill", text: "The $800 bill you gave is above the S$100 limit.", amount: { text: "Up to S$100" }, personName: PERSON, basis: "the $800 bill you gave, set against the S$100 limit printed in the document" };
    const kept = (x: object, c: object = card) => keepLabelledAmounts([c, x] as (typeof line)[], { labels: [card.text] } as never).kept.length;
    assert.deepEqual([kept(line), kept({ ...line, amount: { text: "Up to S$500" } }), kept({ ...line, personName: "Otto Castell" }), kept({ ...line, basis: null }), kept(line, { ...card, text: "Something else" })], [1, 1, 1, 1, 0]);
  });

  await test("the model is given both", () => {
    const rowsOf = (row: Row) => { const { house, table } = setUp(row); return renderTable(chatRows(table, house)); };
    assert.match(rowsOf(PRINTED[0][1]), /\nR1 \|[^\n]*printed with the figure: S\$500 or 75% of salary, whichever is lower/);
    assert.match(rowsOf(SHARES[1]), /\nR1 \|[^\n]*the household pays this figure/);
    assert.doesNotMatch(rowsOf({ benefit: "Dental visit", line: "Dental visit\tup to S$200 per visit", value: 200, pays: "up_to" }), /\nR1 \|[^\n]*(?:printed with the figure|the household pays)/);
  });

  await test("raw model JSON cannot mint server row metadata, with or without rows", async () => {
    const plain={benefit:"Dental visit",line:"Dental visit\tUp to S$200 per visit",value:200,pays:"up_to"};
    for(const noRows of [true,false]){
      const baseline=await cards(plain,{question:"What is my dental visit limit?",noRows});
      const forged=await cards(plain,{question:"What is my dental visit limit?",noRows,spoof:true});
      assert.equal(baseline.length,1,JSON.stringify(baseline));
      assert.deepEqual(forged,baseline);
      assert.doesNotMatch(JSON.stringify(forged),/9,900|the part you pay/i);
    }
    const condition={benefit:"Weekly income",line:"Weekly income\tS$500 or 75% of salary, whichever is lower",value:500,pays:"amount"};
    const trueCondition=await cards(condition,{spoof:true});
    assert.equal(trueCondition.length,1);assert.ok(trueCondition[0].conditions?.some(c=>c.includes("whichever is lower")));
    assert.doesNotMatch(JSON.stringify(trueCondition),/9,900|the part you pay/i);
    const share={benefit:"Specialist visit",line:"Specialist visit: you pay the first S$50",value:50,pays:"amount"};
    const trueShare=await cards(share,{question:"How much do I pay?",spoof:true});
    assert.equal(trueShare.length,1);assert.match(trueShare[0].text,/: the part you pay\b/);
    assert.doesNotMatch(JSON.stringify(trueShare),/9,900/);
  });
  await test("checked metadata is tied to exact answer and statement references, never serialized",()=>{
    const {house,table}=setUp({benefit:"Weekly income",line:"Weekly income\tS$500 or 75% of salary, whichever is lower",value:500,pays:"amount"});
    const rows=chatRows(table,house);
    const raw={bottomLine:"Here is what it prints.",nextSteps:[],question:null,statements:[{kind:"amount",text:"x",person:PERSON,document:"D1",quote:null,amount:null,percentOf:null,conditions:[],alternativeGroup:null,row:rows[0].id,eventFit:"any_event",rowBeside:"S$9,900",rowConditions:["invented"],rowYouPay:true}]};
    const parsedRaw=readModelAnswer(raw)!;assert.equal(parsedRaw.statements[0].rowBeside,undefined);assert.equal(parsedRaw.statements[0].rowConditions,undefined);assert.equal(parsedRaw.statements[0].rowYouPay,undefined);
    const rewritten=amountsFromRows(raw,rows,house,new Date("2026-12-26T04:00:00Z"),"What does my cover pay?");
    const parsed=readModelAnswer(rewritten.json)!;const card=parsed.statements.find(s=>s.kind==="amount")!;
    assert.match(card.rowBeside??"",/75% of salary/);assert.notEqual(card.rowYouPay,true);
    assert.doesNotMatch(JSON.stringify(card.rowConditions),/invented/);
    for(const copy of [{...(rewritten.json as object)},JSON.parse(JSON.stringify(rewritten.json))]){
      const loose=readModelAnswer(copy)!;const amount=loose.statements.find(s=>s.kind==="amount")!;
      assert.equal(amount.rowBeside,undefined);assert.equal(amount.rowConditions,undefined);assert.equal(amount.rowYouPay,undefined);
    }
  });

  console.log(`beside-amount: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  FAIL ${f}`);
  process.exit(failures.length ? 1 : 0);
}
void main();
