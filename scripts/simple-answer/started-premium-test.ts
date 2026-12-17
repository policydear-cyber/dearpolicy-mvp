/** A renewal premium that has already started is what the household pays now: the chat's premium card shows it, from the
 * renewal notice's own page, as the Payments page counts it (TE2 17 Dec, pr1024-simple.md Q4: the card showed the
 * schedule's £30 monthly while a renewal notice printed "New premium from 1 October 2026: £32.00 monthly (before:
 * £30.00)" and Payments counted £32). Made-up household, the app's own chat turn (runSimpleChat) with a scripted model
 * reply, and a stand-in for the Payments count. No model, network or database.
 * Controls: Payments counting the schedule's own premium, a renewal that starts after today, another policy number, a
 * receipt counted instead, and a later premium no page prints (no figure then, never the older one).
 *   npm run simple:started-premium-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assembleTable, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { chatRows } from "@/lib/benefit-table/chat";
import type { Household } from "@/lib/simple-chat/library";
import { runSimpleChat } from "@/lib/simple-chat/hook";
import { NOT_STARTED, addNextPremiumRows, rowsWithLaterPaper, useStartedPremium } from "@/lib/simple-chat/current-premium";
import { yearlyPremiumStatements } from "@/lib/simple-chat/premium-total";
import type { SimpleModel, SimpleModelCall } from "@/lib/simple-chat/model";
import type { ChatContext } from "@/lib/chat/workflow";
import type { CountedPremiums } from "@/lib/policies/counted-premiums";
import type { PremiumItem } from "@/lib/policies/premium-summary";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const PERSON = "Wei Tan";
const SCHED = "dddddddd-0000-0000-0000-000000000001", RENEW = "dddddddd-0000-0000-0000-000000000002";
const family: FamilyMember[] = [{ id: "p1", display_name: PERSON }];
const SCHEDULE = `TERM ASSURANCE POLICY SCHEDULE\nExample Assurance plc\nPolicy number: TA-90017\nLife Assured: ${PERSON}\nPolicy start date: 01/10/2024\nDeath benefit: £250,000\nMonthly premium: £30.00`;
const RENEWAL = (start: string) => `TERM ASSURANCE RENEWAL NOTICE\nExample Assurance plc\nPolicy number: TA-90017\nLife Assured: ${PERSON}\nPremium review effective ${start}.\nNew premium from ${start}: £32.00 monthly (before: £30.00).`;
const doc = (policyId: string, name: string, role: string, number: string, effective: string, text: string) => ({ policyId, name, insurer: "Example Assurance plc", productName: "Example Term Assurance",
  policyNumber: number, documentType: null, documentRole: role, effectiveDate: effective, expiryDate: null, uploadedAt: "2026-09-01", uploadedFor: null, linkedPeople: [PERSON], supersededAt: null,
  processingStatus: "ready", pages: [{ page: 1, text }] });
const house = (o: { renewalStart?: string; renewalNumber?: string; renewalText?: string } = {}): Household => {
  const start = o.renewalStart ?? "2026-10-01";
  const printed = new Date(start + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return { accountId: "55555555-5555-5555-5555-555555555555", members: [{ name: PERSON, relationship: "self" }],
    documents: [doc(SCHED, "Term Assurance Schedule", "personal_schedule", "TA-90017", "2024-10-01", SCHEDULE),
      doc(RENEW, "Term Assurance Renewal Notice", "renewal_statement", o.renewalNumber ?? "TA-90017", start, o.renewalText ?? RENEWAL(printed))] } as Household;
};
const src = (d: Household["documents"][number]): SourceDoc => ({ id: d.policyId, name: d.name, readable: true, pages: d.pages, people: [PERSON] } as SourceDoc);
const reading = { document: { kind: "personal_proof", product: "Example Term Assurance", insurer: null, namedPeople: [PERSON], plan: null, periodFrom: null, periodTo: null },
  covers: [{ person: PERSON, product: "Example Term Assurance", cover: "Example Term Assurance", plan: null, policyNumber: "TA-90017", sumInsured: 250000, asOf: null, startDate: "01/10/2024",
    premium: 30, premiumFrequency: "Monthly", page: 1, quote: "Death benefit: £250,000" }], benefits: [] };
const tableOf = (h: Household) => assembleTable([checkReading(src(h.documents[0]), reading as never) as never], family, [], []);
const TODAY = "2026-12-17";

const item = (o: Partial<PremiumItem>): PremiumItem => ({ id: "r1", policy_id: RENEW, family_member_id: "p1", insurer: "Example Assurance plc", product_name: "Example Term Assurance", policy_number: "TA-90017",
  frequency: "Monthly", payment_date: null, period_start: "2026-10-01", period_end: null, created_at: "", notes: null, source_role: "renewal_statement", amount: 32, currency: "GBP", currencyStated: true,
  shared: false, cash: null, medisave: null, total: 32, annual: 384, monthly: 32, cashAnnual: null, medisaveAnnual: null, oneOff: false, shortPeriod: false, ...o } as PremiumItem);
const counted = (items: PremiumItem[]): CountedPremiums => ({ monthly: null, annual: null, currency: "GBP", totals: [], items: items as never, oneOff: [], cashAnnual: null, medisaveAnnual: null,
  missing: [], countedElsewhere: [], complete: true, note: null, uploadCanHelp: false });

/** One chat turn whose model gives the premium row's amount; returns the cards and whether Payments' count was read. */
async function turn(h: Household, items: PremiumItem[], o: { upcoming?: PremiumItem[]; pick?: RegExp; question?: string } = {}) {
  const table = tableOf(h);
  let asked = 0, sentTable = "";
  const model: SimpleModel = { choice: { provider: "anthropic", model: "test" }, async call(c: SimpleModelCall) {
    sentTable = c.library;
    const row = (o.pick ?? /\n(R\d+) \|[^\n]*\| [^|\n]*premium[^|\n]*\|/i).exec(c.library)?.[1] ?? "R0";
    return { json: { bottomLine: "Here is the premium.", nextSteps: [], question: null, statements: [{ kind: "amount", text: "x", person: PERSON, document: null, quote: null,
      amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null, eventFit: "no_event", waiting: null, period: { from: "", to: "", eventOn: "" }, row }] },
    stopReason: "end_turn", model: "test", usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 } }; } };
  const context = { request: { accountId: h.accountId, familyMemberId: null, question: o.question ?? "What does Wei pay each month for his term plan?", submittedQuestion: o.question ?? "What does Wei pay each month for his term plan?" },
    family: [{ id: "p1", display_name: PERSON, preferred_name: null, relationship: "self" }], people: [],
    conversation: { id: "c1", account_id: h.accountId, family_member_id: null, title: "t", revision: 1, state: { subjects: {} } }, token: {}, holdings: [] } as unknown as ChatContext;
  const saved: { answer: { statements?: { amount: { text: string } | null; text: string; source?: { policyName: string; page: number | null } | null }[] } }[] = [];
  await runSimpleChat(context, {}, { model, household: async () => h, history: async () => [], save: (async (x: unknown) => { saved.push(x as never); }) as never, ledger: false,
    table: async () => table, today: () => new Date(TODAY + "T04:00:00Z"), countedPremiums: (async () => { asked++; return { ...counted(items), ...(o.upcoming ? { upcoming: o.upcoming } : {}) }; }) as never });
  const cards = (saved[0].answer.statements ?? []).filter((s) => s.amount);
  return { cards: cards.map((s) => ({ amount: s.amount!.text, doc: s.source?.policyName ?? null, page: s.source?.page ?? null, text: s.text })), asked, sentTable };
}

async function main() {
  await test("the fixture: the schedule's premium row, with its number and start", () => {
    const h = house(), rows = chatRows(tableOf(h), h);
    const premium = rows.filter((r) => r.premium);
    assert.equal(premium.length, 1, rows.map((r) => r.benefit).join(" / "));
    assert.equal(rowsWithLaterPaper(rows, tableOf(h), h, TODAY).length, 1);
  });
  await test("a renewal premium that started on 1 October 2026 is the card's: £32.00 from the renewal notice's page, never the schedule's £30.00", async () => {
    const t = await turn(house(), [item({})]);
    assert.equal(t.asked, 1, "Payments' count read once");
    assert.equal(t.cards.length, 1, JSON.stringify(t.cards));
    assert.match(t.cards[0].amount, /^£32(?:\.00)?$/);
    assert.doesNotMatch(JSON.stringify(t.cards), /£30\b/);
    assert.equal(t.cards[0].page, 1);
    assert.match(t.cards[0].doc ?? "", /renewal/i, JSON.stringify(t.cards));
    assert.match(t.sentTable, /Premium, monthly \(from 1 October 2026\) \| [^\n]*32/, "the model's table row is the current premium");
    assert.match(t.sentTable, /New premium from 1 October 2026: £32\.00 monthly/, "the renewal notice's page is sent with it");
  });
  await test("control: Payments counts the schedule's own premium: the card stays £30.00 from the schedule", async () => {
    const t = await turn(house(), [item({ policy_id: SCHED, amount: 30, period_start: null, source_role: "personal_schedule", fromTable: true })]);
    assert.equal(t.cards.length, 1); assert.match(t.cards[0].amount, /^£30(?:\.00)?$/); assert.match(t.cards[0].doc ?? "", /schedule/i);
  });
  await test("control: a renewal that starts after today is not read as today's premium", async () => {
    const t = await turn(house({ renewalStart: "2027-01-01" }), [item({ period_start: "2027-01-01" })]);
    assert.doesNotMatch(t.sentTable, /\(from 1 January 2027\)/);
    assert.equal(t.cards.length, 1); assert.match(t.cards[0].amount, /^£30(?:\.00)?$/);
  });
  await test("control: a later document of another policy number changes nothing, and Payments' count is not read", async () => {
    const t = await turn(house({ renewalNumber: "TA-55555" }), [item({ policy_number: "TA-55555" })]);
    assert.equal(t.asked, 0);
    assert.match(t.cards[0].amount, /^£30(?:\.00)?$/);
  });
  await test("a later premium Payments counts that can't be shown (a receipt, a bare $, an unclear frequency, no product named): no figure, never the older £30 (TE2 #1030 MED)", async () => {
    for (const o of [{ source_role: "premium_receipt", amount: 384, frequency: "Annual" }, { currencyStated: false }, { unclearFrequency: true }, { product_name: null }] as Partial<PremiumItem>[]) {
      const t = await turn(house(), [item(o)]);
      assert.doesNotMatch(JSON.stringify(t.cards), /£30\b|£32\b|£384/, JSON.stringify(o) + JSON.stringify(t.cards));
      assert.match(t.sentTable, /replaced by a later premium for this policy/, JSON.stringify(o));
    }
  });
  await test("a plan and its rider on one number, the renewal printing only the plan's premium: the plan's row gets it, a rider row is never given it (Critic and TE2 #1030)", () => {
    const h = house(), table = tableOf(h);
    // The rider's own row: same number and document, its own product.
    const rows = chatRows(table, h), found = rowsWithLaterPaper(rows, table, h, TODAY);
    const rider = { ...found[0], row: { ...found[0].row, cover: "Example Waiver Rider", product: "Example Waiver Rider", figure: { kind: "printed" as const, amount: 4, currency: "GBP", unit: "lump_sum" as const } } };
    useStartedPremium([rider], new Map([["p1", [item({})]]]), h, TODAY);
    assert.deepEqual(rider.row.figure, { kind: "printed", amount: 4, currency: "GBP", unit: "lump_sum" }, "the rider keeps its own printed premium");
    // The reverse: Payments counts only the rider's later premium; the plan's row is not given it.
    const rows2 = chatRows(table, h), found2 = rowsWithLaterPaper(rows2, table, h, TODAY);
    useStartedPremium(found2, new Map([["p1", [item({ product_name: "Example Waiver Rider", amount: 4 })]]]), h, TODAY);
    assert.equal((found2[0].row.figure as { amount?: number }).amount, 30);
  });
  await test("control: the same premium again (renewal at £30.00) changes nothing", async () => {
    const t = await turn(house(), [item({ amount: 30 })]);
    assert.match(t.cards[0].amount, /^£30(?:\.00)?$/); assert.match(t.cards[0].doc ?? "", /schedule/i);
  });
  await test("a later premium no page of its document prints: no figure, never the schedule's £30.00 as today's", async () => {
    const t = await turn(house({ renewalText: "TERM ASSURANCE RENEWAL NOTICE\nPolicy number: TA-90017\nYour premium changes from 1 October 2026." }), [item({})]);
    assert.doesNotMatch(JSON.stringify(t.cards), /£30\b|£32\b/, JSON.stringify(t.cards));
    assert.match(t.sentTable, /replaced by a later premium for this policy/);
  });
  await test("a plan and its rider share the number: the plan's own later premium, by product name; two of the plan's give no figure", () => {
    const h = house(), table = tableOf(h);
    const rows = chatRows(table, h), found = rowsWithLaterPaper(rows, table, h, TODAY);
    useStartedPremium(found, new Map([["p1", [item({ product_name: "Example Waiver Rider", amount: 4 }), item({ id: "r2" })]]]), h, TODAY);
    assert.equal((found[0].row.figure as { amount?: number }).amount, 32);
    const rows2 = chatRows(table, h), found2 = rowsWithLaterPaper(rows2, table, h, TODAY);
    useStartedPremium(found2, new Map([["p1", [item({ amount: 31 }), item({ id: "r2", amount: 32 })]]]), h, TODAY);
    assert.equal(found2[0].row.figure.kind, "none");
  });
  await test("Payments' count unreadable: the row stays as it is", () => {
    const h = house(), table = tableOf(h), rows = chatRows(table, h), found = rowsWithLaterPaper(rows, table, h, TODAY);
    assert.deepEqual(useStartedPremium(found, new Map([["p1", null]]), h, TODAY), []);
    assert.equal((found[0].row.figure as { amount?: number }).amount, 30);
  });
  await test("next year's premium (renewal notice from 1 January 2027) gets a row of its own: £32 from its page, named as not started; today's £30 stays", async () => {
    const h = house({ renewalStart: "2027-01-01" });
    const NEXT = /\n(R\d+) \|[^\n]*\| Premium, monthly from 1 January 2027 \(next premium, not started yet\) \|/;
    const t = await turn(h, [item({ policy_id: SCHED, amount: 30, period_start: null, source_role: "personal_schedule", fromTable: true })],
      { upcoming: [item({ period_start: "2027-01-01" })], pick: NEXT, question: "What will Wei's term plan cost next year?" });
    assert.equal(t.asked, 1);
    assert.match(t.sentTable, NEXT, "the next premium's row is in the model's table");
    assert.match(t.sentTable, /\| Monthly premium[^\n]*30/i, "today's premium row is unchanged");
    assert.equal(t.cards.length, 1, JSON.stringify(t.cards));
    assert.match(t.cards[0].amount, /^£32(?:\.00)?$/); assert.match(t.cards[0].doc ?? "", /renewal/i); assert.match(t.cards[0].text, /not started yet/);
    // The row is added after every other row: the rows before it keep their ids.
    const ids = [...t.sentTable.matchAll(/\n(R\d+) \|/g)].map((m) => m[1]);
    assert.equal(NEXT.exec(t.sentTable)![1], ids[ids.length - 1]);
  });
  await test("control: no next premium is added from a receipt, an unprinted figure, another number, or a premium Payments does not name", () => {
    const h = house({ renewalStart: "2027-01-01" }), table = tableOf(h);
    for (const up of [[item({ period_start: "2027-01-01", source_role: "premium_receipt" })], [item({ period_start: "2027-01-01", product_name: "Example Waiver Rider" })], [item({ period_start: "2027-01-01", product_name: null })], [item({ period_start: "2027-01-01", amount: 99 })], [item({ period_start: "2027-01-01", policy_number: "TA-55555" })], [], null]) {
      const rows = chatRows(table, h), n = rows.length;
      addNextPremiumRows(rows, rowsWithLaterPaper(rows, table, h, TODAY, "next"), new Map([["p1", up]]), h, TODAY);
      assert.equal(rows.length, n, JSON.stringify(up));
    }
    // The rider's own row is never given the plan's next premium (Critic #1031).
    const rows = chatRows(table, h), found = rowsWithLaterPaper(rows, table, h, TODAY, "next"), n = rows.length;
    const rider = [{ ...found[0], row: { ...found[0].row, cover: "Example Waiver Rider", product: "Example Waiver Rider" } }];
    addNextPremiumRows(rows, rider, new Map([["p1", [item({ period_start: "2027-01-01" })]]]), h, TODAY);
    assert.equal(rows.length, n, "rider row: nothing added");
    // A renewal that has started is not a next premium.
    const started = house(), t2 = tableOf(started);
    assert.equal(rowsWithLaterPaper(chatRows(t2, started), t2, started, TODAY, "next").length, 0);
  });
  await test("a next premium's card is never a policy the yearly total counts as shown", async () => {
    const card = (text: string, doc: string) => ({ id: text, kind: "benefit_terms", text, fullText: text, personName: PERSON, amount: { text: "£30", currencyResolved: true, illustration: false }, conditions: [], charged: true,
      source: { policyName: doc, page: 1, citationIds: [] } }) as never;
    const out = await yearlyPremiumStatements([card("Monthly premium (Term).", "Schedule"), card(`Premium, monthly from 1 January 2027 (${NOT_STARTED}) (Term).`, "Renewal")], "What do we pay a year?",
      [{ id: "p1", display_name: PERSON, preferred_name: null, relationship: "self" }], (a, b) => a === b, async () => ({ ...counted([item({}), item({ id: "x", policy_id: "other" })]), annual: 720 }));
    assert.deepEqual(out, [], "2 policies counted, 1 shown: no total");
  });
  await test("wired before the model is asked, so the model's table is the current premium", () => {
    const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
    assert.ok(hook.indexOf("useStartedPremium(found, counted, household, todayIso)") < hook.indexOf("reply = await model.call(asking())"));
  });
  console.log(`started premium: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  if (failures.length) process.exit(1);
}
void main();
