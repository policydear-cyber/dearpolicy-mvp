/** TE2 round 128 #2 and round 129 #1: a maternity plan's "Maternity S$10,000" line and a retirement annuity's "Annuity
 * S$500 a month" line were read, confirmed and checked, yet Home showed "No cover card yet": Home built cards only for its
 * fixed list of kinds. A confirmed, checked line of any other kind now gets its own card under the kind it names; an income
 * or pension plan says "On file", as savings plans do. Real GET /api/dashboard on a disposable PostgreSQL, made-up
 * households; no model call, no paid call.
 *   DEARPOLICY_DISPOSABLE_DB=1 DATABASE_URL=postgres://... npm run -s coverage:unlisted-kind-card-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { isPolicyOwnKind, planTileOf, unlistedCoverKinds } from "@/lib/insurance";
import { planNotCover } from "@/lib/coverage/plan-not-cover";
import { planTileNotInForce } from "@/lib/coverage/table-figures";

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function pure() {
  await test("U1 only kinds off Home's list, written in letters, once each; never Other", () => {
    assert.deepEqual(unlistedCoverKinds(["Death", "Maternity", "Annuity", "Maternity ", "Other", "", "123", "Hospitalisation"]), ["Maternity", "Annuity"]);
  });
  await test("U1b (Critic) a premium, waiver, share, fee, exclusion, value, total or generic label is never a kind; real kinds are", () => {
    const refused = ["Premium", "Waiver of Premium", "Premium Waiver", "Premium Payment Term", "Premium Refund", "Return of Premium", "Rider", "Riders", "Rider Benefit",
      "Deductible", "Excess", "Co-payment", "Policy Fee", "No Claim Discount", "Sum Assured", "Cash Value", "Surrender Value", "Bonus", "Total", "Exclusions",
      "Not covered", "Waiting Period", "Benefits", "Benefit", "Cover", "Coverage", "Insurance", "Policy", "Plan", "Claim", "N/A", "Unknown", "Other"];
    for (const k of refused) assert.deepEqual(unlistedCoverKinds([k]), [], k);
    assert.deepEqual(unlistedCoverKinds(["Maternity", "Annuity", "Dental", "Death of Life Insured's Spouse", "Retirement Income"]), ["Maternity", "Annuity", "Dental", "Death of Life Insured's Spouse", "Retirement Income"]);
  });
  await test("U3 a kind is the policy's own when the policy is typed as it, never by a listed kind's or a general word (TE2 round 150 #2)", () => {
    for (const [c, t] of [["Pregnancy Complications", "Maternity"], ["Maternity", "Maternity Insurance"], ["Childbirth", "Pregnancy cover"], ["Dental Surgery", "Dental"], ["Annuity", "Annuity"], ["Dental", "Group Hospital and Dental"]]) assert.equal(isPolicyOwnKind(c, t), true, `${c} / ${t}`);
    for (const [c, t] of [["Overseas Medical", "Travel"], ["Travel Delay", "Travel Insurance"], ["Medical", "Medical Insurance"], ["Hospital Meals", "Hospitalisation"], ["Pregnancy Complications", "Hospitalisation"],
      ["Terminal Illness", "Term Life"], ["Accidental Dental", "Personal Accident"], ["Pregnancy Complications", null], ["Family Benefit", "Family Plan"],
      // The type is free text: a word it shares with a line is no kind of its own (Critic on #1431).
      ["Trip Cancellation", "Single Trip Travel"], ["Purchase Protection", "Travel Protection"], ["Income Protection", "Personal Accident Protection"], ["Vehicle Towing", "Motor Vehicle"],
      ["Surgical Implants", "Hospital & Surgical"], ["Surgical Benefit", "Hospital & Surgical"], ["Multi Claim", "Critical Illness Multi-pay"], ["Life Event Option", "Term Life"],
      ["Family Life Event", "Whole Life"], ["Life Stage Benefit", "Life Insurance"], ["International Evacuation", "International Health"]] as [string, string | null][]) assert.equal(isPolicyOwnKind(c, t), false, `${c} / ${t}`);
  });
  await test("U4 a policy typed as nothing but travel, motor or home cover has that tile (TE2 rounds 163 and 164 #2)", () => {
    for (const [t, tile] of [["Travel", "Travel"], ["Annual Travel Insurance", "Travel"], ["Travel (annual)", null], ["Single Trip Travel", "Travel"], ["Motor", "Motor"], ["Private Motor Car", "Motor"], ["Car insurance", "Motor"], ["Home contents", "Home"], ["Homeowner insurance", "Home"],
      ["Travel and Personal Accident", null], ["Travel agent liability", null], ["Home care", null], ["Home Protection", null], ["Home Protection Plan", null], ["Travel Protection", "Travel"], ["Careshield", null], ["Personal Accident", null], ["Mortgage", null], ["", null], [null, null]] as [string | null, string | null][]) assert.equal(planTileOf(t), tile, String(t));
  });
  await test("U5 a whole policy's tile goes when every table row of its documents is marked not in force (Critic)", () => {
    const row = (documentId: string, notInForce?: string) => ({ source: { documentId }, notInForce });
    assert.equal(planTileNotInForce(["a"], [row("a", "Lapsed"), row("a", "Lapsed"), row("b")]), true);
    assert.equal(planTileNotInForce(["a"], [row("a", "Lapsed"), row("a")]), false);
    assert.equal(planTileNotInForce(["a"], [row("b", "Lapsed")]), false);
  });
  await test("U2 an annuity, pension or retirement income kind is on file, not Covered; maternity is cover", () => {
    for (const k of ["Annuity", "Retirement Income", "Pension", "Maturity"]) assert.equal(planNotCover(k), true, k);
    for (const k of ["Maternity", "Dental", "Death"]) assert.equal(planNotCover(k), false, k);
  });
}

async function db() {
  const url = process.env.DATABASE_URL ?? "";
  if (process.env.DEARPOLICY_DISPOSABLE_DB !== "1" || !/@(localhost|127\.0\.0\.1)[:/]|host=\//.test(url)) {
    console.log("unlisted kind card: database part skipped (set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)"); return;
  }
  const ACCOUNT = randomUUID(), USER = randomUUID();
  Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
  delete process.env.DEARPOLICY_BENEFIT_TABLE;
  for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
  const localFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) throw new Error("no network");
    return localFetch(input, init);
  }) as typeof fetch;
  const { query } = await import("@/lib/db/client");
  const { GET: home } = await import("@/app/api/dashboard/route");
  await query("INSERT INTO accounts(id,name) VALUES($1,'Unlisted kind household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const person = async (name: string, rel: string) => (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const doc = async (product: string, members: string[], category: string, amount: number | null, evidence: string, opts: { role?: string; confirmed?: boolean } = {}) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role)
      VALUES($1,$2,$3,'Harbourline Assurance',$4,$5,$6,'ready','ready','scan_clean',true,$7)`, [id, ACCOUNT, members[0], product, `${product}.pdf`, `test/${id}`, opts.role ?? "personal_schedule"]);
    await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,1,$3)", [ACCOUNT, id, `POLICY SCHEDULE\n${evidence}`]);
    for (const m of members) {
      await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source) VALUES($1,$2,$3,'user_declared')", [id, m, ACCOUNT]);
      await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
        VALUES($1,$2,$3,$4,$5,'SGD',$6,1,$7,$8,$8)`, [ACCOUNT, id, m, category, amount, product, evidence, opts.confirmed ?? true]);
    }
    return id;
  };
  const cards = async (member: string) => {
    const res = await home(new NextRequest(`http://localhost/api/dashboard?poll=1&familyMemberId=${member}`));
    const body = await res.json() as { coverages: { category: string; status: string; jointNote?: string | null }[] }; assert.equal(res.status, 200, JSON.stringify(body));
    return body.coverages;
  };
  try {
    const rachel = await person("Nora Lim", "self");
    await doc("BloomMum Maternity Plan", [rachel], "Maternity", 10000, "Pregnancy complications: up to S$10,000");
    await test("D1 a confirmed maternity line gets a Maternity card, Covered", async () => {
      const c = (await cards(rachel)).find((x) => x.category === "Maternity");
      assert.equal(c?.status, "covered", JSON.stringify(await cards(rachel)));
    });
    const mei = await person("Mei Ling Lee", "spouse");
    await doc("Golden Years Annuity", [mei], "Annuity", 500, "Annuity income: S$500 a month for life from 1 Mar 2030");
    await test("D2 a confirmed annuity line gets an Annuity card", async () => {
      assert.equal((await cards(mei)).find((x) => x.category === "Annuity")?.status, "covered");
    });
    const sam = await person("Sam Teo", "self");
    await doc("Draft Maternity", [sam], "Maternity", 10000, "Maternity benefit S$10,000", { confirmed: false });
    await doc("Unlabelled", [sam], "Other", 1000, "Benefit S$1,000");
    await test("D3 CONTROL: an unconfirmed line and a line with no kind add no card", async () => {
      const list = await cards(sam);
      assert.equal(list.find((x) => x.category === "Maternity"), undefined, JSON.stringify(list));
      assert.equal(list.find((x) => x.category === "Other"), undefined, JSON.stringify(list));
    });
    const ria = await person("Ria Tan", "self");
    const trip = await doc("TripSafe Single", [ria], "Travel", 200000, "Travel cover: trip 1 to 9 Dec 2026");
    await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
      VALUES($1,$2,$3,'Medical',200000,'SGD','TripSafe Single',1,'Overseas medical: S$200,000',true,true),($1,$2,$3,'Terminal Illness',50000,'SGD','TripSafe Single',1,'Terminal illness: S$50,000',true,true)`, [ACCOUNT, trip, ria]);
    await test("D5 CONTROL (TE2): a benefit line of a policy that has a listed tile is part of that tile, never its own card", async () => {
      const list = await cards(ria);
      assert.equal(list.find((x) => x.category === "Travel")?.status, "covered", JSON.stringify(list));
      assert.equal(list.find((x) => x.category === "Medical"), undefined, JSON.stringify(list));
      assert.equal(list.find((x) => x.category === "Terminal Illness"), undefined, JSON.stringify(list));
    });
    const eli = await person("Eli Tan", "self");
    const yearly = await doc("Tern Annual", [eli], "Overseas medical expenses", 500000, "Overseas medical expenses: up to S$500,000 each trip");
    await query("UPDATE policies SET policy_type='Travel' WHERE id=$1", [yearly]);
    const car = await doc("Tern Drive", [eli], "Own damage", null, "Own damage: market value");
    await query("UPDATE policies SET policy_type='Motor' WHERE id=$1", [car]);
    await test("D7 a travel or car policy named only by its benefits is one Travel and one Motor card, no figure (TE2 rounds 163 and 164 #2)", async () => {
      const list = (await cards(eli)) as { category: string; status: string; amount?: number | null; displayAmount?: string | null }[];
      for (const c of ["Travel", "Motor"]) { const card = list.find((x) => x.category === c); assert.equal(card?.status, "covered", JSON.stringify(list)); assert.ok(!card?.amount && !/\d/.test(card?.displayAmount ?? ""), JSON.stringify(card)); }
      for (const c of ["Overseas medical expenses", "Own damage"]) assert.equal(list.find((x) => x.category === c), undefined, JSON.stringify(list));
    });
    await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
      VALUES($1,$2,$3,'Personal Accident',20000,'SGD','Tern Drive',1,'Personal accident, driver: S$20,000',true,true)`, [ACCOUNT, car, eli]);
    await test("D8 accident cover found only on a car policy says so; a plan of its own takes the words away (TE2 round 176 #4)", async () => {
      const pa = async () => (await cards(eli) as { category: string; status: string; partOf?: string[] }[]).find((x) => x.category === "Personal Accident");
      const only = await pa(); assert.equal(only?.status, "covered"); assert.deepEqual(only?.partOf, ["car"]);
      assert.equal((await cards(eli) as { category: string; partOf?: string[] }[]).find((x) => x.category === "Motor")?.partOf, undefined);
      await doc("Tern Accident Plan", [eli], "Personal Accident", 100000, "Personal accident: S$100,000");
      const both = await pa(); assert.equal(both?.status, "covered"); assert.equal(both?.partOf, undefined);
    });
    const sue = await person("Sue Goh", "self");
    const mum = await doc("Mum and Baby", [sue], "Hospital Cash", 100, "Hospital cash: S$100 a day");
    await query("UPDATE policies SET policy_type='Maternity' WHERE id=$1", [mum]);
    await query(`INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
      VALUES($1,$2,$3,'Pregnancy Complications',10000,'SGD','Mum and Baby',1,'Pregnancy complications: S$10,000',true,true),($1,$2,$3,'Dental',500,'SGD','Mum and Baby',1,'Dental: S$500',true,true)`, [ACCOUNT, mum, sue]);
    await test("D6 a maternity plan with a hospital cash tile keeps its pregnancy card; its other benefits stay in the tile (TE2 round 150 #2)", async () => {
      const list = await cards(sue);
      assert.equal(list.find((x) => x.category === "Pregnancy Complications")?.status, "covered", JSON.stringify(list));
      assert.equal(list.find((x) => x.category === "Hospital Cash")?.status, "covered");
      assert.equal(list.find((x) => x.category === "Dental"), undefined, JSON.stringify(list));
    });
    // The same policy read into the benefit table, with the status its schedule prints on the row.
    const { PROMPT_VERSION } = await import("@/lib/benefit-table/service");
    Object.assign(process.env, { DEARPOLICY_BENEFIT_TABLE: "1", DEARPOLICY_ALPHA_ACCOUNTS: ACCOUNT });
    const tabled = async (name: string, statuses: string[]) => {
      const m = await person(name, "self"), lines = ["Overseas medical expenses\tS$500,000", "Baggage loss\tS$3,000"].map((l, i) => `${l}\t${statuses[i]}`);
      const id = await doc(`Tern Annual ${name}`, [m], "Overseas medical expenses", 500000, lines[0]);
      await query("UPDATE policies SET policy_type='Travel' WHERE id=$1", [id]);
      await query("UPDATE policy_pages SET text=$2 WHERE policy_id=$1", [id, ["POLICY SCHEDULE", `Insured person: ${name}`, "Benefit\tSum insured\tStatus", ...lines].join("\n")]);
      const cover = (line: string, sum: number) => ({ person: name, product: `Tern Annual ${name}`, cover: line.split("\t")[0], plan: null, riderOf: null, policyNumber: "TA-1", sumInsured: sum, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: line });
      await query(`INSERT INTO benefit_readings(policy_id,account_id,reading,model,prompt_version,read_at) VALUES($1,$2,$3::jsonb,'test',$4,now())`, [id, ACCOUNT, JSON.stringify({ pages: [], document: {
        document: { kind: "personal_proof", product: `Tern Annual ${name}`, insurer: "Harbourline Assurance", namedPeople: [name], plan: null, periodFrom: null, periodTo: null }, benefits: [], covers: [cover(lines[0], 500000), cover(lines[1], 3000)] } }), PROMPT_VERSION]);
      return cards(m);
    };
    await test("D8 a travel policy whose every row is marked lapsed has no Covered Travel card (Critic)", async () => {
      const list = await tabled("Wes Pike", ["Lapsed", "Lapsed"]);
      assert.notEqual(list.find((x) => x.category === "Travel")?.status, "covered", JSON.stringify(list));
    });
    await test("D9 CONTROL: with one row in force the Travel card stays Covered", async () => {
      const list = await tabled("Ada Holt", ["Lapsed", "In force"]);
      assert.equal(list.find((x) => x.category === "Travel")?.status, "covered", JSON.stringify(list));
    });
    delete process.env.DEARPOLICY_BENEFIT_TABLE; delete process.env.DEARPOLICY_ALPHA_ACCOUNTS;
    await test("D4 CONTROL: Home's listed kinds are unchanged and come first", async () => {
      const list = await cards(rachel);
      assert.equal(list[0].category, "Hospitalisation");
      assert.equal(list.filter((x) => x.category === "Maternity").length, 1);
    });
  } finally {
    for (const t of ["policy_coverages", "policy_members", "policy_pages", "policies", "family_members"]) await query(`DELETE FROM ${t} WHERE account_id=$1`, [ACCOUNT]);
    await query("DELETE FROM household_members WHERE household_id=$1", [ACCOUNT]);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]);
  }
}

async function main() {
  await pure(); await db();
  if (failures.length) { console.error(failures.join("\n")); console.error(`unlisted kind card: ${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`unlisted kind card: ${passed} passed, 0 failed`); process.exit(0);
}
void main();
