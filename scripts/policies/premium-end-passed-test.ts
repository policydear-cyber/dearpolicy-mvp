/** Premiums says when a counted policy's printed end has passed (TE2 round 151 #2): last year's car policy stayed in the total
 * with no word beside it while Home asked "Renewed?". The figures never change. The last part runs the real route against a
 * disposable PostgreSQL, under a new household each run.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s policies:premium-end-passed-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { endPassedFor, startsLaterFor } from "@/lib/policies/premium-end-passed";
import { endPassedLine, startsLaterLine } from "@/lib/policies/premium-end-words";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}
type P = Parameters<typeof endPassedFor>[1][number];
const due = (over: Partial<P> = {}): P => ({ state: "renewal_due", documentIds: ["car"], endsText: "19 Nov 2026", ...over });

async function pure() {
  await test("P1 the premium of a policy Home asks \"Renewed?\" about carries its printed end; another policy's does not", () => {
    const out = endPassedFor([{ id: "a", record_doc_id: "car" }, { id: "b", policy_id: "car" }, { id: "c", record_doc_id: "home" }], [due()]);
    assert.deepEqual([...out], [["a", "19 Nov 2026"], ["b", "19 Nov 2026"]]);
  });
  await test("P2 a policy in force, not dated, answered or ended says nothing", () => {
    for (const state of ["in_force", "no_date", "not_renewed", "ended"]) assert.equal(endPassedFor([{ id: "a", record_doc_id: "car" }], [due({ state: state as P["state"] })]).size, 0, state);
  });
  await test("P3 a trip (\"Ended?\"), a matured plan (\"Matured?\") and a document printing several policies say nothing", () => {
    for (const over of [{ shortTerm: true }, { maturesOnEnd: true }, { severalPolicies: true }] as Partial<P>[]) assert.equal(endPassedFor([{ id: "a", record_doc_id: "car" }], [due(over)]).size, 0, JSON.stringify(over));
    assert.equal(endPassedFor([{ id: "a", record_doc_id: "car" }], [due({ shortTerm: true, schoolYear: true })]).size, 1, "a school year's cover keeps its note");
  });
  await test("P4 the document the premium was read from decides, not the policy it is filed under", () => {
    assert.equal(endPassedFor([{ id: "a", record_doc_id: "renewal", policy_id: "car" }], [due()]).size, 0);
  });
  await test("P5 two different printed ends for one document: nothing is said", () => {
    assert.equal(endPassedFor([{ id: "a", record_doc_id: "car" }], [due(), due({ endsText: "1 Dec 2026" })]).size, 0);
  });
  await test("P6 the line names the date and says the premium is counted, never that the policy has ended", () => {
    const line = endPassedLine("19 Nov 2026");
    assert.match(line, /19 Nov 2026/); assert.match(line, /Still counted/); assert.doesNotMatch(line, /policy (?:has )?ended|not covered/i);
  });
  await test("a premium whose cover has not started", () => {
    const p = (o: object) => ({ documentIds: ["acc"], startsText: "1 Feb 2027", noneStarted: true, ...o }) as Parameters<typeof startsLaterFor>[1][number], items = [{ id: "a", record_doc_id: "acc" }];
    assert.equal(startsLaterFor(items, [p({})]).get("a"), "1 Feb 2027");
    for (const o of [{ noneStarted: undefined }, { startsText: undefined }, { severalPolicies: true }, { documentIds: ["other"] }]) assert.equal(startsLaterFor(items, [p(o)]).size, 0, JSON.stringify(o));
    assert.equal(startsLaterFor(items, [p({}), p({ startsText: "1 Mar 2027" })]).size, 0, "two starts");
    assert.equal(startsLaterFor(items, [p({}), p({ startsText: undefined, noneStarted: undefined })]).size, 0, "part of it runs already");
    assert.equal(startsLaterLine("1 Feb 2027", true), "Cover starts on 1 Feb 2027. Already counted in the total.");
    assert.equal(startsLaterLine("1 Feb 2027", false), "Cover starts on 1 Feb 2027.", "no total is shown");
  });
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("premium end passed: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return;
  }
  const ACCOUNT = randomUUID(), USER = randomUUID();
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER, DEARPOLICY_BENEFIT_TABLE: "" });
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) process.env[k] = "";
  globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { GET } = await import("@/app/api/premiums/summary/route");
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const printed = (d: string) => { const [y, m, day] = d.split("-").map(Number); return `${day} ${MONTHS[m - 1]} ${y}`; };
  await query("INSERT INTO accounts(id,name) VALUES($1,'Ended premium household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const ria = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,'Ria Tan','self') RETURNING id", [ACCOUNT])).rows[0].id;
  const policy = async (product: string, number: string, amount: number, start: string, end: string) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,document_authority,effective_date,renewal_or_expiry_date)
      VALUES($1,$2,$3,'Harbourline Assurance',$4,$5,$6,$6,'ready','ready','scan_clean',true,'personal_schedule',95,$7,$8)`, [id, ACCOUNT, ria, product, number, `${id}.pdf`, start, end]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'upload')", [id, ria, ACCOUNT]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id,
      `POLICY SCHEDULE\nPolicy no. ${number}\nInsured: Ria Tan\nPeriod of insurance: ${printed(start)} to ${printed(end)}\nAnnual premium: S$${amount.toFixed(2)}`]);
    await query("INSERT INTO premium_records(account_id,policy_id,family_member_id,amount,currency,frequency,source_document_id,source_page,policy_number,product_name) VALUES($1,$2,$3,$4,'SGD','annual',$2,1,$5,$6)", [ACCOUNT, id, ria, amount, number, product]);
  };
  const old = iso(-36), next = iso(300);
  await policy("Harbour Car", "MC-44120", 1340, iso(-400), old);
  await policy("Harbour Home Contents", "HC-90211", 260, iso(-100), iso(264));
  type Item = { product_name: string; endPassed?: string; startsLater?: string };
  const read = async () => (await (await GET(new NextRequest("http://localhost/api/premiums/summary"))).json() as { people: { premiums: { annual: number; items: Item[] } }[] }).people[0].premiums;
  await test("D1 the car's row carries its printed end, the running policy's does not, and the total still counts both", async () => {
    const p = await read();
    assert.equal(p.items.find((i) => i.product_name === "Harbour Car")?.endPassed, printed(old), JSON.stringify(p.items));
    assert.equal(p.items.find((i) => i.product_name === "Harbour Home Contents")?.endPassed, undefined);
    assert.equal(p.annual, 1600);
  });
  await test("D2 CONTROL: a policy whose printed end is still to come says nothing", async () => {
    await query("UPDATE policies SET renewal_or_expiry_date=$2 WHERE account_id=$1 AND policy_number='MC-44120'", [ACCOUNT, next]);
    await query("UPDATE policy_pages SET text=replace(text,$2,$3) WHERE account_id=$1", [ACCOUNT, printed(old), printed(next)]);
    const p = await read();
    assert.equal(p.items.some((i) => i.endPassed), false, JSON.stringify(p.items)); assert.equal(p.annual, 1600);
    assert.equal(p.items.some((i) => i.startsLater), false);
  });
  await test("D3 a plan whose cover starts later says so on its row, and only there; it stays counted", async () => {
    await policy("Harbour Accident", "PA-31877", 240, iso(37), iso(401));
    const p = await read();
    assert.equal(p.items.find((i) => i.product_name === "Harbour Accident")?.startsLater, printed(iso(37)), JSON.stringify(p.items));
    assert.equal(p.items.filter((i) => i.startsLater).length, 1); assert.equal(p.annual, 1840);
  });
}

void (async () => {
  await pure(); await db();
  console.log(`premium end passed: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  ✗ " + f);
  process.exit(failures.length ? 1 : 0);
})();
