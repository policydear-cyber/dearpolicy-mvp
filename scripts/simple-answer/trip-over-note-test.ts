/** An amount from the cover of a trip that is over says when the trip ended (live check, 26 Dec): "I was in hospital for 5
 * days" showed a travel policy's S$100 a day and never said its trip ended on 4 October. Made-up household, the app's own chat
 * turn (runSimpleChat) with a scripted model reply, Home's own rule for trips that are over (endedTrips). No model, network
 * or database.
 *   npm run simple:trip-over-note-test */
import assert from "node:assert/strict";
import { assembleTable, coverKeyOf, sectionKeyOf, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { endedTrips, type Paper } from "@/lib/coverage/trip-ended";
import type { Household } from "@/lib/simple-chat/library";
import { runSimpleChat } from "@/lib/simple-chat/hook";
import { amountCards, nameShortStays, noteQuotedTripsOver, noteTripsOver, oneTripOnly, quotedCards, type TripCard } from "@/lib/simple-chat/trip-over-note";
import { noteComingSchedules, type Waiting } from "@/lib/simple-chat/coming-schedule-note";
import type { SimpleModel, SimpleModelCall } from "@/lib/simple-chat/model";
import type { ChatContext } from "@/lib/chat/workflow";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const PERSON = "Mira Castell", TRIP = "eeeeeeee-0000-0000-0000-000000000001", HOSPITAL = "eeeeeeee-0000-0000-0000-000000000002";
const family: FamilyMember[] = [{ id: "p1", display_name: PERSON }];
const doc = (policyId: string, product: string, lines: string[]) => ({ policyId, name: product, insurer: "Juniper Mutual", productName: product, policyNumber: null, documentType: null, documentRole: "personal_schedule", effectiveDate: null, expiryDate: null,
  uploadedAt: "2026-09-01", uploadedFor: null, linkedPeople: [PERSON], supersededAt: null, processingStatus: "ready", pages: [{ page: 1, text: ["Juniper Mutual", product, `Insured person: ${PERSON}`, ...lines].join("\n") }] });
const house = { accountId: "57575757-5757-4757-8757-575757575757", currency: "SGD", members: [{ name: PERSON, relationship: "self" }],
  documents: [doc(TRIP, "Juniper Single Trip", ["Travel cash per day: S$100"]), doc(HOSPITAL, "Juniper Hospital Care", ["Hospital cash per day: S$80"])] } as unknown as Household;
const reading = (product: string, benefit: string, amount: number, quote: string) => ({ document: { kind: "personal_proof", product, insurer: null, namedPeople: [PERSON], plan: null, periodFrom: null, periodTo: null },
  covers: [{ person: PERSON, product, cover: product, plan: null, policyNumber: null, sumInsured: null, asOf: null, startDate: null, premium: null, premiumFrequency: null, page: 1, quote: product }],
  benefits: [{ period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, column: null, section: null, benefit, pays: "per_day", value: amount, page: 1, quote, conditions: [] }] });
const src = (d: Household["documents"][number]): SourceDoc => ({ id: d.policyId, name: d.name, readable: true, pages: d.pages, people: [PERSON] } as SourceDoc);
const read = [checkReading(src(house.documents[0]), reading("Juniper Single Trip", "Travel cash per day", 100, "Travel cash per day: S$100") as never), checkReading(src(house.documents[1]), reading("Juniper Hospital Care", "Hospital cash per day", 80, "Hospital cash per day: S$80") as never)];
const table = assembleTable(read, family, read.map((r) => ({ section: sectionKeyOf(r.documentId, r.benefits[0]), cover: coverKeyOf({ product: r.product!, cover: r.product!, plan: null, riderOf: null }), why: "the one cover" })), []);

const paper = (id: string, type: string, product: string): Paper => ({ id, policy_type: type, product_name: product, policy_number: null, document_role: "personal_schedule", insurer: "Juniper Mutual", effective_date: null, renewal_or_expiry_date: null });
const dated = (o: object) => ({ state: "renewal_due", documentIds: [TRIP], endsOn: "2026-10-04", endsText: "4 Oct 2026", daysLeft: -83, shortTerm: true, severalPolicies: false, nextTerm: null, maturesOnEnd: false, personEnd: false, ...o });
const over = (o: object = {}, product = "Juniper Single Trip") => endedTrips([dated(o)] as never, [paper(TRIP, "Travel", product), paper(HOSPITAL, "Health", "Juniper Hospital Care")]);

async function turn(ended: (() => Promise<ReadonlyMap<string, { text: string; day: string }>>) | undefined, schedulesWaiting: () => Promise<Waiting[]> = async () => [], o: { now?: string; house?: Household; people?: string[]; words?: boolean; table?: typeof table } = {}): Promise<{ id: string; text: string; amount?: { text: string } | null }[]> {
  const model: SimpleModel = { choice: { provider: "anthropic", model: "test" }, async call(c: SimpleModelCall) {
    const ids = [...c.library.matchAll(/\n(R\d+) \|[^\n]*per day/gi)].map((m) => m[1]);
    return { json: { bottomLine: "Here is what each cover pays for a hospital stay.", nextSteps: [], question: null, statements: o.words ? [["Your travel plan has travel cash.", 1, "Juniper Single Trip"], ["Your hospital plan has hospital cash.", 2, "Juniper Hospital Care"]].map(([text, n, quote]) => ({ kind: "fact", text, person: PERSON, document: `D${n}`, quote, amount: null, percentOf: null, conditions: [], alternativeGroup: null, perDay: null, ofBill: null })) : ids.map((row) => ({ kind: "amount", text: "x", person: PERSON, document: null, quote: null, amount: null, percentOf: null, conditions: [],
      alternativeGroup: null, perDay: null, ofBill: null, eventFit: "no_event", waiting: null, period: { from: "", to: "", eventOn: "" }, row })) }, stopReason: "end_turn", model: "test", usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 } }; } };
  const question = "What do my covers pay for a day in hospital?";
  const context = { request: { accountId: house.accountId, familyMemberId: null, question, submittedQuestion: question }, family: (o.people ?? [PERSON]).map((n) => ({ id: n === PERSON ? "p1" : "p2", display_name: n, preferred_name: null, relationship: n === PERSON ? "self" : "spouse" })), people: [],
    conversation: { id: "c1", account_id: house.accountId, family_member_id: null, title: "t", revision: 1, state: { subjects: {} } }, token: {}, holdings: [] } as unknown as ChatContext;
  const saved: { answer: { statements?: never[] } }[] = [];
  await runSimpleChat(context, {}, { model, household: async () => o.house ?? house, history: async () => [], save: (async (x: unknown) => { saved.push(x as never); }) as never, ledger: false, table: async () => o.table ?? table, today: () => new Date(o.now ?? "2026-12-26T04:00:00Z"), endedTrips: ended as never, schedulesWaiting });
  return saved[0].answer.statements ?? [];
}
const NOTE = "was for a trip that ended 4 Oct 2026. Its amounts here are only for that trip.";

async function main() {
  await test("the trip's amount is followed by its end, the hospital plan's is not", async () => {
    const st = await turn(async () => over()), notes = st.filter((s) => s.text.includes(NOTE));
    assert.deepEqual(st.filter((s) => s.amount).map((s) => s.amount!.text).sort(), ["S$100", "S$80"], JSON.stringify(st));
    assert.equal(notes.length, 1);
    assert.match(notes[0].text, /Juniper Single Trip/);
    assert.equal(st[st.indexOf(notes[0]) - 1].amount?.text, "S$100");
  });
  for (const [name, map] of [["a trip still to end", over({ state: "in_force", daysLeft: 9 })], ["a yearly travel plan", over({}, "Juniper Annual Multi-Trip")], ["an open end date", over({ openEnded: true })]] as const)
    await test(`${name} gets no note`, async () => { const st = await turn(async () => map); assert.equal(st.filter((s) => s.amount).length, 2); assert.ok(!st.some((s) => /trip that ended/.test(s.text))); });
  await test("dates that can't be read never fail the answer", async () => { const st = await turn(async () => { throw new Error("down"); }); assert.equal(st.filter((s) => s.amount).length, 2); assert.ok(!st.some((s) => /trip that ended/.test(s.text))); });

  const card = (statementId: string, documentId: string): TripCard => ({ statementId, personId: "p1", documentId });
  const say = (cards: TripCard[], ids = ["a", "b", "c"]) => noteTripsOver(ids.map((id) => ({ id, kind: "fact", text: id, amount: {} })), cards, new Map([["p1", over()]]), () => "Trip plan", (id, text) => ({ id, kind: "uncertainty", text, amount: {} })).map((s) => s.id);
  await test("one note for a trip's several amounts, after the last", () => assert.deepEqual(say([card("a", TRIP), card("b", TRIP), card("c", HOSPITAL)]), ["a", "b", "trip-over-1", "c"]));
  await test("a label shared with a cover in force gets no note", () => assert.deepEqual(say([card("a", TRIP), card("a", HOSPITAL)]), ["a", "b", "c"]));

  // The same plan bought for two trips with the same amounts is one row, read from both schedules.
  const st = [{ id: "a", kind: "fact", text: "a", amount: {} }], cardsOf = { R1: { text: "a", person: PERSON } }, row = (o: object = {}) => ({ id: "R1", personId: "p1", source: { documentId: TRIP }, ...o });
  await test("a row that is also another trip's gets no note", () => { const c = amountCards(st, cardsOf, [row({ alsoPrintedIn: [{ documentId: HOSPITAL }] })]); assert.deepEqual(c.map((x) => x.documentId), [TRIP, HOSPITAL]); assert.deepEqual(say(c, ["a"]), ["a"]); });
  // Live check of PR 1591: the amounts were read from the plan's wording, which prints no trip.
  const WORDING = "eeeeeeee-0000-0000-0000-000000000003", cover = (documentId: string, o: object = {}) => ({ personId: "p1", coverKey: "trip", source: { documentId }, ...o }), fromWording = row({ coverKey: "trip", source: { documentId: WORDING } });
  const docsOf = (r: object, covers: object[]) => amountCards(st, cardsOf, [r as never], covers as never).map((x) => x.documentId);
  await test("an amount read from the wording is the trip's own schedule's", () => {
    assert.deepEqual(docsOf(fromWording, [cover(TRIP)]), [TRIP]); assert.deepEqual(say(amountCards(st, cardsOf, [fromWording], [cover(TRIP)]), ["a"]), ["a", "trip-over-1"]);
    assert.deepEqual(docsOf(fromWording, [cover(TRIP, { copyDocuments: [{ documentId: TRIP }, { documentId: HOSPITAL }] })]), [TRIP, HOSPITAL], "two trips of one plan: both count");
    assert.deepEqual(docsOf(row({ coverKey: "trip" }), [cover(TRIP), cover(HOSPITAL)]), [TRIP], "read from one trip's schedule: that trip's own");
    assert.deepEqual(docsOf(row({ coverKey: "trip", alsoPrintedIn: [{ documentId: WORDING }] }), [cover(TRIP)]), [TRIP], "the wording printing it too changes nothing");
    assert.deepEqual(docsOf(fromWording, [cover(TRIP, { personId: "p2" }), cover(HOSPITAL, { coverKey: "x" })]), [WORDING], "another person's or another cover's is not it"); });
  await test("a whole turn: the wording's amount under the trip's cover says the trip ended", async () => {
    const wording = { ...doc(WORDING, "Juniper Travel Wording", ["Hospital cash abroad per day: S$200"]), documentRole: "policy_wording", linkedPeople: [] } as unknown as Household["documents"][number];
    wording.pages[0].text = wording.pages[0].text.replace(/Insured person.*\n/, "");
    const r = reading("Juniper Single Trip", "Hospital cash abroad per day", 200, "Hospital cash abroad per day: S$200"), of = checkReading({ ...src(wording), people: [] } as SourceDoc, { ...r, document: { ...r.document, kind: "wording", namedPeople: [] }, covers: [] } as never);
    const both = [read[0], of], tied = assembleTable(both, family, both.map((x) => ({ section: sectionKeyOf(x.documentId, x.benefits[0]), cover: coverKeyOf({ product: "Juniper Single Trip", cover: "Juniper Single Trip", plan: null, riderOf: null }), why: "the one cover" })), []);
    const st = await turn(async () => over(), undefined, { table: tied, house: { ...house, documents: [house.documents[0], wording] } as Household }), at = st.findIndex((x) => x.amount?.text === "S$200");
    assert.ok(at >= 0, JSON.stringify(st.map((x) => x.text))); assert.equal(st.filter((x) => x.text === `Juniper Single Trip ${NOTE}`).length, 1); assert.ok(st.findIndex((x) => x.text.includes(NOTE)) > at); });
  await test("a point that quotes the wording is the trip's too", () => {
    const point = [{ id: "a", kind: "fact", text: "x", personName: PERSON, source: { citationIds: ["c1"] } }], cites = [{ chunkId: "c1", policyId: WORDING }];
    assert.deepEqual(quotedCards(point, cites, family, [fromWording], [cover(TRIP)]).map((c) => c.documentId), [TRIP]); assert.deepEqual(quotedCards(point, cites, family).map((c) => c.documentId), [WORDING]); });
  await test("rows of another person say nothing of whose papers a quote is", () => {
    const point = [{ id: "a", kind: "fact", text: "x", personName: PERSON, source: { citationIds: ["c1"] } }], theirs = row({ personId: "p2", coverKey: "trip", source: { documentId: WORDING } });
    assert.deepEqual(quotedCards(point, [{ chunkId: "c1", policyId: WORDING }], family, [theirs], [cover(TRIP, { personId: "p2" })]).map((c) => c.documentId), [WORDING]); });
  await test("a quote is one ended trip's only when no other travel cover of theirs is on", () => {
    const p = (policyId: string, productName: string, o: object = {}) => ({ policyId, productName, documentType: "Travel", documentRole: "personal_schedule", linkedPeople: [PERSON], ...o }), c = { statementId: "a", personId: "p1", documentId: TRIP }, own = p(TRIP, "Juniper Travel Easy"), ended = over();
    const only = (...more: ReturnType<typeof p>[]) => oneTripOnly(c, [own, ...more], PERSON, ended);
    assert.ok(only()); assert.ok(only(p("h", "Harbour Care", { documentType: "Health" }))); assert.ok(only(p("t2", "Juniper Travel Easy", { linkedPeople: ["Otto Castell"] }))); assert.ok(only(p("w", "Juniper Travel Wording", { documentRole: "policy_wording" })));
    assert.ok(!only(p("t2", "Juniper Travel Easy"))); assert.ok(!only(p("t2", "Kestrel Globe", {}))); assert.ok(!only(p("t2", "Juniper Travel Easy", { linkedPeople: [], documentType: null }))); assert.ok(!oneTripOnly(c, [p(TRIP, "Juniper Travel", { documentRole: "policy_wording" })], PERSON, ended)); assert.ok(!oneTripOnly(c, [], PERSON, ended)); });
  await test("a whole turn: the same plan on again keeps the quoted one quiet", async () => {
    const again = { ...doc(WORDING, "Juniper Single Trip", ["Travel cash per day: S$150"]) } as unknown as Household["documents"][number], st = (h: Household) => turn(async () => over(), undefined, { words: true, house: h });
    assert.equal((await st(house)).filter((x) => /trip that ended/.test(x.text)).length, 1); assert.equal((await st({ ...house, documents: [...house.documents, again] } as Household)).filter((x) => /trip that ended/.test(x.text)).length, 0); });
  await test("a stay too short for a daily benefit is said once, with whose it is", () => {
    const text = "Hospital cash: paid per day, from day 11. A 5-day stay ends before this daily benefit starts, so it pays nothing for that stay.", s = (id: string, personName: string | null, o: object = {}) => ({ id, kind: "fact", text, fullText: text, personName, ...o });
    const run = (list: object[], several = true) => nameShortStays(list as { id: string; kind: string; text: string }[], several).map((x) => x.text);
    assert.deepEqual(run([s("a", PERSON), s("b", "Otto Castell")]), [`For ${PERSON} and Otto Castell: ${text}`]); assert.deepEqual(run([s("a", PERSON)]), [`For ${PERSON}: ${text}`]);
    assert.deepEqual(run([s("a", PERSON)], false), [text]); assert.deepEqual(run([s("a", null), s("b", PERSON, { text: "Hospital cash." })]), [text, "Hospital cash."]);
    assert.deepEqual(run([s("a", PERSON, { conditions: ["Ward B1"] }), s("b", "Otto Castell")]), [`For ${PERSON}: ${text}`, `For Otto Castell: ${text}`], "own conditions keep them apart");
    assert.deepEqual(run([s("a", PERSON), s("b", "Otto Castell", { text: text.replace("day 11", "day 8") })]).length, 2); });
  await test("a row printed twice for the trip that is over keeps its note", () => assert.deepEqual(say(amountCards(st, cardsOf, [row({ alsoPrintedIn: [{ documentId: TRIP }] })]), ["a"]), ["a", "trip-over-1"]));
  await test("two trips over on different days get no note, on the same day one", () => {
    const both = (day: string) => new Map([["p1", new Map([[TRIP, { text: "4 Oct 2026", day: "2026-10-04" }], [HOSPITAL, { text: day, day }]])]]);
    const run = (day: string) => noteTripsOver(st, [card("a", TRIP), card("a", HOSPITAL)], both(day) as never, () => "Trip plan", (id, text) => ({ id, kind: "uncertainty", text, amount: {} })).length;
    assert.equal(run("20 Dec 2026"), 1); assert.equal(run("4 Oct 2026"), 2); });
  await test("another person's row of the same label is not this amount's", () => {
    const two = { R1: { text: "a", person: PERSON }, R2: { text: "a", person: "Otto Castell" } }, rows = [row(), { id: "R2", personId: "p2", source: { documentId: HOSPITAL } }];
    assert.deepEqual(amountCards([{ ...st[0], personName: PERSON }] as never, two, rows).map((x) => x.personId), ["p1"]); });
  await test("a note the answer already has is not said twice", () => {
    const text = `Trip plan ${NOTE}`, had = [{ id: "a", kind: "fact", text: "a", amount: {} }, { id: "n", kind: "uncertainty", text }];
    assert.deepEqual(noteTripsOver(had, [card("a", TRIP)], new Map([["p1", over()]]), () => "Trip plan", (id, t) => ({ id, kind: "uncertainty", text: t })).map((s) => s.id), ["a", "n"]); });

  // The trip's cover is named and none of its amounts is given (live check of PR 1578).
  await test("a trip's cover named with no amount says the trip ended, after that point", async () => {
    const st = await turn(async () => over(), undefined, { words: true }), at = st.findIndex((s) => s.text === "Juniper Single Trip was for a trip that ended 4 Oct 2026.");
    assert.ok(at > 0, JSON.stringify(st.map((s) => s.text))); assert.match(st[at - 1].text, /travel cash/); assert.equal(st.filter((s) => /trip that ended/.test(s.text)).length, 1); });
  await test("a trip still to end, named with no amount, says nothing", async () => { const st = await turn(async () => over({ state: "in_force", daysLeft: 9 }), undefined, { words: true }); assert.ok(st.length >= 2); assert.ok(!st.some((s) => /trip that ended/.test(s.text))); });
  const fact = (id: string, text: string, cite: string[], personName: string | null = PERSON) => ({ id, kind: "fact", text, personName, source: { citationIds: cite } });
  const cites = [{ chunkId: "c1", policyId: TRIP }, { chunkId: "c2", policyId: HOSPITAL }], two = [...family, { id: "p2", display_name: "Otto Castell" }];
  const quoted = (st: ReturnType<typeof fact>[], people = two, said = "") => noteQuotedTripsOver(st as never[], quotedCards(st, cites, people), new Map([["p1", over()]]), said, () => "Trip plan", (id, text) => ({ id, kind: "uncertainty", text }) as never).map((s: { id: string }) => s.id);
  await test("two trips that ended on the same day each get their note", () => {
    const both = new Map([["p1", new Map([[TRIP, over().get(TRIP)!], [HOSPITAL, over().get(TRIP)!]])]]), st = [{ id: "a", kind: "fact", text: "One trip.", personName: PERSON }, { id: "b", kind: "fact", text: "Another trip.", personName: PERSON }];
    const cards = [{ statementId: "a", personId: "p1", documentId: TRIP }, { statementId: "b", personId: "p1", documentId: HOSPITAL }], label = (c: TripCard) => (c.documentId === TRIP ? "Trip plan" : "Other plan"), make = (id: string, text: string) => ({ id, kind: "uncertainty", text, personName: PERSON });
    assert.deepEqual(noteQuotedTripsOver(st, cards, both, "", label, make).map((s) => s.id), ["a", "trip-over-quoted-1", "b", "trip-over-quoted-2"]);
    const amount = make("trip-over-1", `Trip plan ${NOTE}`);
    assert.deepEqual(noteQuotedTripsOver([st[0], amount, st[1]], cards, both, "", label, make).map((s) => s.id), ["a", "trip-over-1", "b", "trip-over-quoted-1"], "an amount's note speaks for its own trip only");
  });
  await test("a point that also quotes a cover in force, another person's, or nobody's says nothing", () => {
    assert.deepEqual(quoted([fact("a", "x", ["c1", "c2"])]), ["a"]); assert.deepEqual(quoted([fact("a", "x", ["c1"], "Otto Castell")]), ["a"]); assert.deepEqual(quoted([fact("a", "x", ["c1"], null)]), ["a"]);
    assert.deepEqual(quoted([fact("a", "x", ["c1"], null)], family), ["a", "trip-over-quoted-1"]); });
  await test("an answer that already gives the day is left alone", () => { assert.deepEqual(quoted([fact("a", "Its trip ended 4 Oct 2026.", ["c1"])]), ["a"]); assert.deepEqual(quoted([fact("a", "x", ["c1"])], two, "The trip ended 4 Oct 2026."), ["a"]); });

  // A renewal uploaded before it starts waits on file: the amounts are the schedule in force's, and the answer says so.
  const NEXT = "The next schedule for Juniper Hospital Care starts on 1 February 2027. Its amounts here are from the schedule before that one.";
  await test("the hospital plan's next schedule is named after its amount", async () => {
    const st = await turn(async () => new Map(), async () => [{ current: HOSPITAL, from: "2027-02-01", people: ["p1"] }]), at = st.findIndex((s) => s.text === NEXT);
    assert.equal(st.filter((s) => /next schedule/.test(s.text)).length, 1, JSON.stringify(st.map((s) => s.text))); assert.equal(st[at - 1].amount?.text, "S$80"); });
  for (const [name, w] of [["a start that has come", [{ current: HOSPITAL, from: "2026-12-26", people: ["p1"] }]], ["a start that can't be read", [{ current: HOSPITAL, from: "soon", people: ["p1"] }]], ["a day that does not exist", [{ current: HOSPITAL, from: "2027-02-30", people: ["p1"] }]], ["another document's", [{ current: "x", from: "2027-02-01", people: ["p1"] }]]] as const)
    await test(`${name} says nothing`, async () => { const st = await turn(async () => new Map(), async () => [...w]); assert.equal(st.filter((s) => s.amount).length, 2); assert.ok(!st.some((s) => /next schedule/.test(s.text))); });
  // The day is Singapore's: 00:30 there on 1 February is still 31 January in UTC.
  for (const [now, n] of [["2027-01-31T15:30:00Z", 1], ["2027-01-31T16:30:00Z", 0]] as const) await test(`at ${now} the schedule of 1 February is ${n ? "to come" : "in force"}`, async () => {
    const st = await turn(async () => new Map(), async () => [{ current: HOSPITAL, from: "2027-02-01", people: ["p1"] }], { now }); assert.equal(st.filter((s) => /next schedule/.test(s.text)).length, n); });
  await test("in a household of two both notes say whose plan it is", async () => {
    const st = await turn(async () => over(), async () => [{ current: HOSPITAL, from: "2027-02-01", people: ["p1"] }], { house: { ...house, members: [...house.members, { name: "Otto Castell", relationship: "spouse" }] } as Household, people: ["Otto Castell", PERSON] });
    assert.ok(st.some((s) => s.text === `${PERSON}\u2019s Juniper Single Trip ${NOTE}`), JSON.stringify(st.map((s) => s.text)));
    assert.ok(st.some((s) => s.text.startsWith(`The next schedule for ${PERSON}\u2019s Juniper Hospital Care starts on 1 February 2027.`))); });
  await test("schedules that can't be read never fail the answer", async () => { const st = await turn(async () => over(), async () => { throw new Error("down"); }); assert.equal(st.filter((s) => s.amount).length, 2); assert.ok(st.some((s) => s.text.includes(NOTE))); });
  await test("next year's schedule names only the people it covers, each from their own", () => {
    const of = (statementId: string, personId: string): TripCard => ({ statementId, personId, documentId: HOSPITAL }), cards = [of("a", "p1"), of("b", "p2")], st = ["a", "b"].map((id) => ({ id, text: id }));
    const said = (waiting: Waiting[]) => noteComingSchedules(st, cards, waiting, "2026-12-26", (c) => c.personId, (id, text) => ({ id, text })).filter((s) => /next schedule/.test(s.text)).map((s) => s.text.replace(/\. Its.*/, ""));
    const w = (from: string, ...people: string[]): Waiting => ({ current: HOSPITAL, from, people });
    assert.deepEqual(said([w("2027-02-01", "p1")]), ["The next schedule for p1 starts on 1 February 2027"]); assert.deepEqual(said([w("2027-02-01", "p2")]), ["The next schedule for p2 starts on 1 February 2027"]);
    assert.deepEqual(said([w("2027-02-01")]), []); assert.deepEqual(said([w("2027-02-01", "p1"), w("2027-06-01", "p2")]), ["The next schedule for p1 starts on 1 February 2027", "The next schedule for p2 starts on 1 June 2027"]); });
  await test("two that wait: the earliest start, once, after the last amount", () => {
    const out = noteComingSchedules(["a", "b", "c"].map((id) => ({ id, text: id })), [card("a", HOSPITAL), card("b", HOSPITAL), card("c", TRIP)], [{ current: HOSPITAL, from: "2028-02-01", people: ["p1"] }, { current: HOSPITAL, from: "2027-02-01", people: ["p1"] }], "2026-12-26", () => "Juniper Hospital Care", (id, text) => ({ id, text }));
    assert.deepEqual(out.map((s) => s.text), ["a", "b", NEXT, "c"]); });

  for (const f of failures) console.error("FAIL " + f);
  console.log(`trip over note: ${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}
void main();
