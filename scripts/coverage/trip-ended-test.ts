/** A trip that is over (live check, 22 to 26 Dec: Home's Travel card said "Covered" for a trip that ended on 4 October). The
 * dates are the ones Policy dates shows; nothing is ended that may have been renewed. The rules first, then Home itself on
 * local PostgreSQL; no model call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run coverage:trip-ended-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import type { TableModel } from "@/lib/benefit-table/model";
import { coverSummary } from "@/lib/coverage/cover-summary";
import { homeCardSource } from "@/lib/coverage/home-card";
import { noteTileDocument, tileDocuments } from "@/lib/coverage/not-started";
import { endedCategories, endedTrips, travelPaper } from "@/lib/coverage/trip-ended";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

type Paper = Parameters<typeof endedTrips>[1][number]; type Dated = Parameters<typeof endedTrips>[0][number];
const paper = (id: string, over: Partial<Paper> = {}): Paper => ({ id, policy_type: "Travel", product_name: "Kestrel Single Trip", policy_number: "KT-10022", document_role: "personal_schedule", insurer: "Kestrel Insurance", effective_date: "2026-09-29", renewal_or_expiry_date: "2026-10-04", ...over });
const trip = (over: Partial<Dated> = {}): Dated => ({ state: "renewal_due", documentIds: ["s"], endsOn: "2026-10-04", endsText: "4 Oct 2026", daysLeft: -83, shortTerm: true, ...over });

async function rules() {
  await test("a trip past its last printed day has ended", () => {
    assert.equal(endedTrips([trip()], [paper("s")]).get("s")?.text, "4 Oct 2026");
    // Known as travel by its name alone.
    assert.equal(endedTrips([trip()], [paper("s", { policy_type: null })]).size, 1);
  });
  await test("anything that may still run stays as it is", () => {
    for (const [why, over] of Object.entries({ "still running": { state: "ends_soon", daysLeft: 3 }, "its last day, elsewhere": { daysLeft: -1 }, "a yearly plan": { shortTerm: undefined }, "a payment after it": { state: "renewed" },
      "a renewal on file": { nextTerm: { from: "2026-10-05", fromText: "5 Oct 2026", until: "2027-10-04", untilText: "4 Oct 2027", documentId: "r" } }, "a paper of several policies": { severalPolicies: true }, "no printed end": { state: "no_date", endsOn: null, endsText: null, daysLeft: null } } as Record<string, Partial<Dated>>))
      assert.equal(endedTrips([trip(over)], [paper("s")]).size, 0, why);
  });
  await test("a short plan that is no trip may be renewed", () => {
    for (const [policy_type, product_name] of [["Motor", "Kestrel Car Cover"], ["Hospitalisation", "Visitor Medical"], ["Travel", "Staff Travel Scheme"], [null, null]] as [string | null, string | null][]) {
      assert.equal(travelPaper({ policy_type, product_name }), false, `${policy_type} ${product_name}`);
      assert.equal(endedTrips([trip()], [paper("s", { policy_type, product_name })]).size, 0, `${policy_type} ${product_name}`);
    }
  });
  await test("travel cover that may be renewed, or was before, is asked about, not ended (Critic)", () => {
    for (const product_name of ["Kestrel Multi-Trip Travel", "Travel Care Annual", "Kestrel Travel, monthly plan", "Student Travel Abroad", "Travel Half-Yearly"]) assert.equal(endedTrips([trip()], [paper("s", { product_name })]).size, 0, product_name);
    assert.equal(endedTrips([trip({ startedOn: "2026-04-01", startedText: "29 Sep 2026" })], [paper("s")]).size, 0, "an earlier term on file");
    assert.equal(endedTrips([trip({ startedOn: "2026-08-20", startedText: "29 Sep 2026" })], [paper("s")]).size, 1, "its receipt from the month before");
    assert.equal(endedTrips([trip({ openEnded: true })], [paper("s")]).size, 0, "a cover with no end");
  });
  await test("a wording filed as a policy of its own, with no date, goes with its trip; a dated one, another insurer's or a schedule does not", () => {
    const own = trip({ state: "no_date", documentIds: ["w"], endsOn: undefined, endsText: undefined, startedOn: undefined, startedText: undefined, shortTerm: undefined, daysLeft: undefined });
    const wording = (o: Partial<Paper> = {}) => endedTrips([trip(), own], [paper("s", { insurer: "Kestrel Insurance Pte Ltd" }), paper("w", { document_role: "policy_wording", policy_number: null, insurer: "Kestrel Insurance", effective_date: null, renewal_or_expiry_date: null, ...o })]).has("w");
    assert.equal(wording(), true); assert.equal(wording({ insurer: "Kestrel" }), true, "its short name");
    assert.equal(wording({ insurer: "Kestrel Life" }), false, "a sister company");
    assert.equal(wording({ insurer: "Heron Mutual" }), false); assert.equal(wording({ document_role: "personal_schedule" }), false); assert.equal(wording({ renewal_or_expiry_date: "2099-01-01" }), false); assert.equal(wording({ policy_number: "ZZ-99999" }), false);
    assert.equal(wording({ product_name: "Kestrel Travel Annual Multi-Trip" }), false, "an annual plan's wording (Critic)");
    assert.equal(wording({ document_role: "premium_receipt" }), false, "a receipt on its own may be the next trip's (Critic)");
  });
  await test("a trip extended on a paper of its own is not over at its first date (Critic)", () => {
    const more = trip({ insurer: "Kestrel Insurance", state: "ends_soon", documentIds: ["x"], startedOn: "2026-10-05", startedText: "5 Oct 2026", endsOn: "2027-01-05", endsText: "5 Jan 2027", daysLeft: 10 }), first = trip({ insurer: "Kestrel Insurance", startedOn: "2026-09-29", startedText: "29 Sep 2026" });
    assert.equal(endedTrips([first, more], [paper("s")]).size, 0);
    assert.equal(endedTrips([first, { ...more, startedOn: "2026-12-20" }], [paper("s")]).size, 1, "a later trip");
    assert.equal(endedTrips([first, { ...more, insurer: "Heron Mutual" }], [paper("s")]).size, 1, "another insurer");
    assert.equal(endedTrips([first, more], [paper("s"), paper("x", { policy_number: "KT-30418" })]).size, 1, "another policy's number");
  });
  await test("its receipt and wording go with it; another trip's never do", () => {
    const has = (p: Paper, others: Dated[] = []) => endedTrips([trip(), ...others], [paper("s"), p]).has(p.id);
    assert.equal(has(paper("r", { document_role: "premium_receipt", effective_date: null, renewal_or_expiry_date: null })), true, "same number");
    assert.equal(has(paper("w", { document_role: "policy_wording", policy_number: null, effective_date: null, renewal_or_expiry_date: null })), true, "its insurer's travel wording");
    assert.equal(has(paper("r", { document_role: "premium_receipt", policy_number: "KT-20099" })), false, "another number");
    assert.equal(has(paper("w", { document_role: "policy_wording", policy_number: null, insurer: "Heron Mutual" })), false, "another insurer");
    assert.equal(has(paper("r", { document_role: "premium_receipt", policy_number: null, effective_date: "2026-12-20", renewal_or_expiry_date: null })), false, "a later day");
    assert.equal(has(paper("c", { policy_number: null, effective_date: null, renewal_or_expiry_date: null })), false, "a schedule of its own");
    assert.equal(has(paper("w", { document_role: "policy_wording", policy_number: null }), [trip({ state: "until", daysLeft: 200, documentIds: ["w"] })]), false, "a policy still running");
  });
  await test("a card ends only when every paper behind it has", () => {
    const t = tileDocuments(); noteTileDocument(t, "Travel", "s"); noteTileDocument(t, "Accident", "s"); noteTileDocument(t, "Accident", "life"); noteTileDocument(t, "Medical", "s"); noteTileDocument(t, "Medical", null);
    assert.deepEqual([...endedCategories(t, endedTrips([trip()], [paper("s")]))], [["Travel", "4 Oct 2026"]]);
  });
  await test("the cover's page says it ended, and its amounts stay", () => {
    const s = coverSummary({ status: "covered", endedText: "4 Oct 2026", amount: 50000, displayAmount: null, currency: "SGD", count: 1, policyNames: ["Kestrel Single Trip"] })!;
    assert.equal(s.ended, "4 Oct 2026"); assert.match(s.total ?? "", /50,000/); assert.deepEqual(s.lines[0].notes, ["ended 4 Oct 2026"]);
    const two = coverSummary({ status: "covered", amount: null, displayAmount: null, currency: null, count: 2, parts: [{ name: "Heron Accident", amount: 600000, currency: "SGD" }, { name: "Kestrel Single Trip", amount: 50000, currency: "SGD", endedText: "4 Oct 2026" }] })!;
    assert.equal(two.ended, undefined); assert.deepEqual(two.lines[1].notes, ["ended 4 Oct 2026"]); assert.deepEqual(two.lines[0].notes, []);
    assert.equal(homeCardSource({ sources: ["Heron Accident"], count: 2, parts: [{ name: "Heron Accident" }, { name: "Kestrel Single Trip", endedText: "4 Oct 2026" }] }), "Heron Accident");
    assert.match(readFileSync("app/page.tsx", "utf8"), /c\.endedText\?<strong className="coverage-status" data-testid="home-cover-ended"><Icon name="clock"\/>Ended \{c\.endedText\}/);
    assert.match(readFileSync("app/coverage/page.tsx", "utf8"), /covered&&summary\?\.ended\?`Ended \$\{summary\.ended\}`:covered&&dates==="waiting"\?"Checking its dates…":covered&&dates==="failed"\?"On file":covered\?"Covered"/);
  });
}

type Plan = { product: string; type: string; number: string | null; role?: string; from: number | null; to: number | null; lines?: [category: string, benefit: string, amount: number][]; pages?: string };
async function home() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) { console.log("trip ended, Home: skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return; }
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI/i.test(k)) delete process.env[k];
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const read = Array.from({ length: 7 }, () => randomUUID() as string);
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: read.join(",") });
  const { query } = await import("@/lib/db/client");
  const { GET: dashboard } = await import("@/app/api/dashboard/route");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const { PROMPT_VERSION, relink } = await import("@/lib/benefit-table/service");
  const { appDb } = await import("@/lib/benefit-table/app");
  const { coverKeyOf, sectionKeyOf } = await import("@/lib/benefit-table/assemble");
  // With `id`, each plan's benefit reading is on file too: its rows sit under a cover the paper calls `cover`.
  async function household(plans: (Plan & { cover?: string; /** A wording: its benefits belong to this product's cover. */ of?: string })[], id = randomUUID() as string) {
    const user = randomUUID();
    await query("INSERT INTO accounts(id,name) VALUES($1,'Test household trip ended')", [id]);
    await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [id, user]);
    const member = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Noor Aziz','self') RETURNING id", [id])).rows[0].id;
    for (const p of plans) {
      const pid = randomUUID();
      await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,insurer,policy_number,policy_type,original_filename,storage_key,processing_status,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date)
        VALUES($1,$2,$3,$4,'Kestrel Insurance',$5,$6,$7,$7,'ready','scan_clean',true,$8,95,$9,$10)`, [pid, id, member, p.product, p.number, p.type, `${pid}.pdf`, p.role ?? "personal_schedule", p.from == null ? null : iso(p.from), p.to == null ? null : iso(p.to)]);
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [pid, member, id]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [id, pid, p.pages ?? `${p.product}\nInsured: Noor Aziz\n${(p.lines ?? []).map(([, b, a]) => `${b}: S$${a.toLocaleString("en-US")}`).join("\n")}`]);
      for (const [category, benefit, amount] of p.lines ?? [])
        await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,authority,confirmed,evidence_text,evidence_verified) VALUES($1,$2,$3,$4,$5,'SGD',$6,1,'personal_document',true,$7,true)`,
          [id, pid, member, category, amount, benefit, `${benefit}: S$${amount.toLocaleString("en-US")}`]);
    }
    if (read.includes(id)) {
      const links: { section: string; cover: string; why: string }[] = [];
      for (const { id: pid, product_name, policy_number } of (await query<{ id: string; product_name: string; policy_number: string | null }>("SELECT id::text,product_name,policy_number FROM policies WHERE account_id=$1", [id])).rows) {
        const p = plans.find((x) => x.number === policy_number && x.product === product_name)!; if (!p.cover) continue;
        const quote = (l: [string, string, number]) => `${l[1]}: S$${l[2].toLocaleString("en-US")}`, from = p.from == null ? null : iso(p.from), to = p.to == null ? null : iso(p.to);
        links.push({ section: sectionKeyOf(pid, { section: null, column: null }), cover: coverKeyOf({ product: p.of ?? p.product, cover: p.cover, plan: null }), why: "its own cover" });
        const document = { document: { kind: p.of ? "reference" : "personal_proof", product: p.product, insurer: "Kestrel Insurance", namedPeople: p.of ? [] : ["Noor Aziz"], plan: null, periodFrom: from, periodTo: to },
          covers: p.of ? [] : [{ person: "Noor Aziz", product: p.product, cover: p.cover, plan: null, riderOf: null, policyNumber: p.number, sumInsured: null, asOf: null, premium: null, premiumFrequency: null, startDate: from, endDate: to, page: 1, quote: quote(p.lines![0]) }],
          benefits: p.lines!.map((l) => ({ section: null, column: null, benefit: l[1], pays: "amount", value: l[2], period: null, basis: null, percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: quote(l), _link: p.of ? null : 0 })) };
        await query("INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())", [pid, id, JSON.stringify({ document, pages: [] }), PROMPT_VERSION]);
      }
      const standIn: TableModel = { choice: { provider: "anthropic", model: "test-model" }, async call() { return { json: { links }, stopReason: "end_turn", model: "test-model", input: 1, output: 1, ms: 1 }; } };
      await relink(appDb, standIn, id);
    }
    process.env.DEV_ACCOUNT_ID = user;
    const got = await (await dashboard(new NextRequest(`http://localhost/api/dashboard?familyMemberId=${member}`))).json() as { coverages: Tile[] };
    return Object.assign((category: string) => got.coverages.find((c) => c.category === category)!, { member });
  }
  type Tile = { category: string; status: string; endedText?: string; startsText?: string; amount: number | null; sources?: string[]; count?: number; parts?: { name: string; amount: number | null; endedText?: string }[] | null };
  const single: Plan = { product: "Kestrel Single Trip", type: "Travel", number: "KT-10022", from: -88, to: -83, lines: [["Travel", "Trip cancellation", 5000], ["Personal Accident", "Accidental injury", 50000]] };
  const accident: Plan = { product: "Heron Accident Care", type: "Personal Accident", number: "HA-77310", from: -200, to: 165, lines: [["Personal Accident", "Personal accident cover", 600000]] };
  const words = (days: number) => { const d = new Date(Date.now() + days * 86_400_000); return `${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  await test("Home: the ended trip's card says when it ended; cover that goes on stays covered, without the trip", async () => {
    const tile = await household([single, accident]);
    if (process.env.SHOW) console.log(JSON.stringify([tile("Travel"), tile("Personal Accident")], null, 1));
    assert.equal(tile("Travel").endedText, words(-83)); assert.equal(tile("Travel").status, "covered");
    const pa = tile("Personal Accident");
    assert.equal(pa.endedText, undefined); assert.equal(pa.status, "covered"); assert.deepEqual(pa.sources, ["Heron Accident Care"]);
    assert.notEqual(pa.amount, 650000); assert.equal(homeCardSource(pa), "Heron Accident Care");
  });
  await test("Home, with the benefit reading on file: the same, whatever the paper calls its cover", async () => {
    const read1 = await household([{ ...single, cover: "Travel insurance" }, { ...accident, cover: "Accident cover" }], read[0]);
    assert.equal(read1("Travel").endedText, words(-83), JSON.stringify(read1("Travel")));
    assert.equal(read1("Personal Accident").endedText, undefined); assert.deepEqual(read1("Personal Accident").sources, ["Heron Accident Care"]);
    const running = await household([{ ...single, cover: "Travel insurance", from: -2, to: 3 }], read[1]);
    assert.equal(running("Travel").status, "covered"); assert.equal(running("Travel").endedText, undefined);
  });
  await test("Home: a half-yearly plan past its date and a trip extended without a number are not called ended (Critic)", async () => {
    assert.equal((await household([{ ...single, product: "Kestrel Travel", from: -370, to: -190 }, { ...single, product: "Kestrel Travel", from: -189, to: -7 }]))("Travel").endedText, undefined);
    assert.equal((await household([{ ...single, product: "Kestrel Multi-Trip", from: -189, to: -7 }]))("Travel").endedText, undefined);
    assert.equal((await household([single, { ...single, number: null, role: "endorsement", from: -83, to: 10, lines: [] }]))("Travel").endedText, undefined);
  });
  await test("the cover's own page: each figure of the trip that is over says so, and no other (live check, 26 Dec)", async () => {
    const { GET: cover } = await import("@/app/api/coverage/route");
    type Shown = { verdict: string; confirmed: { coverage_product_name: string | null; endedText?: string; policy_id: string }[]; table: { product: string; endedText?: string; documentId?: string }[] };
    const page = async (member: string, category: string) => await (await cover(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=${encodeURIComponent(category)}`))).json() as Shown;
    const { member } = await household([single, accident]), pa = await page(member, "Personal Accident");
    assert.equal(pa.verdict, "covered"); assert.equal(pa.confirmed.length, 2);
    assert.deepEqual(pa.confirmed.map((x) => x.endedText ?? null).sort(), [words(-83), null].sort());
    const now = await page((await household([{ ...single, from: -2, to: 3 }])).member, "Travel");
    assert.ok(now.confirmed.length); assert.ok(now.confirmed.every((x) => !x.endedText));
    const read3 = (await household([{ ...single, cover: "Travel insurance" }, { ...accident, cover: "Accident cover" }], read[2])).member, travel = await page(read3, "Travel"), own = await page(read3, "Personal Accident");
    assert.ok(travel.table.length && own.table.length);
    for (const x of travel.table) { assert.equal(x.endedText, words(-83)); assert.equal(x.documentId, undefined); }
    for (const x of own.table) assert.equal(x.endedText, /Single Trip/.test(x.product) ? words(-83) : undefined, x.product);
  });
  await test("the cover's own page: a figure read from the trip's wording is the trip's too (live check of 1572)", async () => {
    const { GET: cover } = await import("@/app/api/coverage/route");
    // The wording's own name says annual trips too, so on its own it is held to no trip; its benefits are the certificate's.
    const wording = { product: "Kestrel Travel, single and annual trips", type: "Travel", number: null, role: "policy_wording", from: null, to: null, cover: "Travel insurance", of: single.product, lines: [["Travel", "Baggage delay", 700], ["Personal Accident", "Accidental injury on a trip", 40000]] as Plan["lines"], pages: "Kestrel Travel\nBaggage delay: S$700\nAccidental injury on a trip: S$40,000" };
    const { member } = await household([{ ...single, cover: "Travel insurance" }, wording, { ...accident, cover: "Accident cover" }], read[3]);
    const rows = async (category: string) => (await (await cover(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=${encodeURIComponent(category)}`))).json() as { table: { benefit: string; endedText?: string; coverDocumentIds?: string[] }[] }).table;
    const travel = await rows("Travel"), pa = await rows("Personal Accident");
    if (process.env.SHOW) console.log(JSON.stringify([travel, pa], null, 1));
    assert.equal(travel.find((x) => x.benefit === "Baggage delay")?.endedText, words(-83), JSON.stringify(travel));
    assert.ok(pa.some((x) => /Personal accident cover/.test(x.benefit)));
    for (const x of pa) assert.equal(x.endedText, /Personal accident cover/.test(x.benefit) ? undefined : words(-83), x.benefit);
    assert.ok([...travel, ...pa].every((x) => x.coverDocumentIds === undefined));
  });
  await test("two trips under one plan's name: the one still to come never says it ended", async () => {
    const { GET: cover } = await import("@/app/api/coverage/route");
    const next = { ...single, number: "KT-30555", from: 20, to: 30, cover: "Travel insurance", lines: [["Travel", "Trip cancellation", 9000]] as Plan["lines"], pages: single.pages?.replace(single.number!, "KT-30555") };
    for (const [i, plans] of [[{ ...single, cover: "Travel insurance" }, next], [next, { ...single, cover: "Travel insurance" }]].entries()) {
      const { member } = await household(plans, read[4 + i]);
      const table = (await (await cover(new NextRequest(`http://localhost/api/coverage?familyMemberId=${member}&category=Travel`))).json() as { table: { benefit: string; figure: string; endedText?: string }[] }).table;
      if (process.env.SHOW) console.log(JSON.stringify(table.map((x) => [x.benefit, x.figure, x.endedText])));
      const live = table.filter((x) => /9,000/.test(x.figure)); assert.ok(live.length, JSON.stringify(table));
      for (const x of live) assert.equal(x.endedText, undefined, `order ${i}`);
    }
  });
  await test("Coverage: the ended trip's card gives its last day, and no other card does (live check, 26 Dec)", async () => {
    const { GET: table } = await import("@/app/api/benefit-table/route");
    const covers = async (plans: (Plan & { cover?: string })[]) => { await household(plans, read[6]); const j = await (await table(new NextRequest("http://localhost/api/benefit-table"))).json() as { people: { covers: { product: string; tripEnded?: string }[] }[] }; return j.people.flatMap((p) => p.covers); };
    const list = await covers([{ ...single, cover: "Travel insurance" }, { ...accident, cover: "Accident cover" }, { ...single, cover: "Travel insurance", product: "Kestrel Winter Trip", number: "KT-30418", from: 20, to: 30 }]);
    assert.equal(list.length, 3);
    for (const c of list) assert.equal(c.tripEnded, /Single Trip/.test(c.product) ? iso(-83) : undefined, c.product);
    assert.match(readFileSync("components/benefit-table-coverage.tsx", "utf8"), /This trip ended on \{day\(cover\.tripEnded\)\}\./);
  });
  await test("Policy dates and Life stages say of a trip what its card says: nothing is asked once it is over", async () => {
    const { GET: dates } = await import("@/app/api/policies/dates/route");
    const { GET: stages } = await import("@/app/api/policies/life-stages/route");
    type Row = { name: string; state: string; shortTerm?: true; startedText?: string; lifeTerm?: string; tripOver?: true };
    type Stages = { renewalDue: string[]; oneOff: string[]; tripsOver?: { name: string; endsText: string }[] };
    const listed = async (plans: Plan[]) => {
      const { member } = await household(plans);
      return { rows: ((await (await dates(new NextRequest(`http://localhost/api/policies/dates?member=${member}`))).json()) as { policies: Row[] }).policies,
        life: await (await stages(new NextRequest(`http://localhost/api/policies/life-stages?member=${member}`))).json() as Stages };
    };
    const over = await listed([single, accident]);
    assert.equal(over.rows.find((r) => r.name.includes("Single Trip"))!.tripOver, true);
    assert.equal(over.rows.find((r) => r.name.includes("Accident"))!.tripOver, undefined);
    assert.deepEqual(over.life.renewalDue, []); assert.deepEqual(over.life.oneOff, []);
    assert.equal(over.life.tripsOver!.length, 1); assert.equal(over.life.tripsOver![0].endsText, words(-83));
    // A half-yearly plan for many trips is asked "Renewed?", never "Ended?".
    const multi = await listed([{ ...single, product: "Kestrel Multi-Trip", from: -189, to: -7 }]);
    assert.equal(multi.rows[0].state, "renewal_due"); assert.equal(multi.rows[0].tripOver, undefined); assert.equal(multi.rows[0].shortTerm, undefined);
    assert.equal(multi.life.renewalDue.length, 1); assert.deepEqual(multi.life.oneOff, []); assert.equal(multi.life.tripsOver, undefined);
    // A short cover that is no trip is asked about as before.
    const motor = await listed([{ ...accident, product: "Heron Event Accident", from: -20, to: -10 }]);
    assert.equal(motor.rows[0].shortTerm, true); assert.equal(motor.rows[0].tripOver, undefined); assert.deepEqual(motor.life.oneOff, motor.life.renewalDue);
    // A school's certificate for the school year is asked "Ended?", never for proof that the family renewed it (TE2 round 191).
    const school = { ...accident, product: "Finch Student Accident", from: -340, to: -18, pages: "Finch Student Accident\nInsured student: Noor Aziz\nPersonal accident cover: S$600,000\nCover is for the school year.\nPremium: paid by the school" };
    const year = await listed([school]);
    assert.equal(year.rows[0].state, "renewal_due"); assert.equal(year.rows[0].shortTerm, true); assert.equal(year.rows[0].startedText, words(-340)); assert.equal(year.rows[0].tripOver, undefined);
    assert.equal((await listed([{ ...school, pages: school.pages.replace("Cover is for the school year.", "Cover is renewed each year.") }])).rows[0].shortTerm, undefined);
    // A scheme that prints "covers you for life" has no end date to look for.
    const life = await listed([{ product: "Harbour Life", type: "Health Insurance", number: "MS-77120", role: "renewal_statement", from: null, to: null, pages: "Harbour Life\nYour Harbour Life cover is renewed from 1 December 2026.\nHarbour Life covers you for life." }]);
    assert.equal(life.rows[0].state, "no_date"); assert.equal(life.rows[0].lifeTerm, "Whole life");
    const list = readFileSync("components/home-policy-dates.tsx", "utf8");
    assert.match(list, /p\.state === "renewal_due" && !p\.tripOver && \(canUpload/); assert.match(list, /if \(p\.tripOver\) return <span className="home-date-chip info" data-testid="home-date-trip-over">Ended<\/span>;/);
    assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /Not shown: \{t\.name\}, which ended on \{t\.endsText\}\./);
  });
  await test("Home: a trip still running, a yearly plan past its date and a new trip are not called ended", async () => {
    assert.equal((await household([{ ...single, from: -2, to: 3 }]))("Travel").endedText, undefined);
    assert.equal((await household([{ ...single, from: -400, to: -36 }]))("Travel").endedText, undefined);
    const next = (await household([single, { ...single, product: "Kestrel Winter Trip", number: "KT-30418", from: 20, to: 30 }]))("Travel");
    assert.equal(next.endedText, undefined); assert.equal(next.startsText, words(20)); assert.deepEqual(next.sources, ["Kestrel Winter Trip"]);
    const now = (await household([single, { ...single, product: "Kestrel Annual Travel", number: "KT-50771", from: -30, to: 334 }]))("Travel");
    assert.equal(now.endedText, undefined); assert.equal(now.startsText, undefined); assert.deepEqual(now.sources, ["Kestrel Annual Travel"]);
  });
}

async function main() {
  await rules(); await home();
  console.log(`trip ended: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.error(" - " + f);
  process.exit(failures.length ? 1 : 0);
}
void main();
