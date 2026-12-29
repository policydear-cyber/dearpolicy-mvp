/** Benefits page: a policy document with cover on file that gives no benefit row is named under "Not listed here", so a
 * whole policy is never left out of the page silently (live 23 Dec: a Prudential plan's medical, crisis and TPD covers
 * were on Coverage, Home and chat but missing from Benefits). Runs the real Benefits route on a throwaway in-memory
 * Postgres (PGlite) with the schema files applied, and made-up documents; no model, no network.
 *   npm run -s benefits:not-listed-route-test */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { NextRequest } from "next/server";
import { pool } from "@/lib/db/client";
import { setTelemetryAdapter } from "@/lib/telemetry";
import { NoopTelemetryAdapter } from "@/lib/telemetry/adapters";

const MIGRATIONS = [
  "sql/schema.sql", "sql/benefit-catalog.sql", "sql/cover-conditions.sql", "sql/coverage-ledger.sql", "sql/model-usage.sql",
  "sql/chat-upgrade.sql", "sql/claim-composition.sql", "sql/claim-evidence.sql", "sql/critical-illness.sql", "sql/disability.sql",
  "sql/model-provenance.sql", "sql/rate-limit.sql", "sql/background-jobs.sql", "sql/lifecycle.sql", "sql/claim-reviewers.sql",
  "sql/processing-failure-diagnostics.sql", "sql/storage-purge.sql", "sql/household-rls.sql", "sql/infrastructure-rls.sql",
  "sql/policy-member-exclusions.sql", "sql/detected-name-dismissals.sql",
];

const ACCOUNT = randomUUID(), USER = randomUUID();
Object.assign(process.env, { DEV_AUTH_ENABLED: "1", DEV_ACCOUNT_ID: USER });
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC_KEY|OPENAI_KEY/i.test(k)) delete process.env[k];
let outbound = 0; const localFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(u)) { outbound++; throw new Error("no network"); }
  return localFetch(input, init);
}) as typeof fetch;

async function main() {
  setTelemetryAdapter(new NoopTelemetryAdapter());
  const db = new PGlite({ extensions: { vector, pgcrypto } });
  await db.waitReady;
  await db.exec(`
    CREATE ROLE anon NOLOGIN NOINHERIT; CREATE ROLE authenticated NOLOGIN NOINHERIT; CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;`);
  for (const file of MIGRATIONS) await db.exec(await readFile(path.resolve(file), "utf8"));
  let lock = Promise.resolve();
  let beforeTerminal:(()=>Promise<void>)|null=null,witnessReads=0;
  const run = async (text: string, params: unknown[] = []) => {
    const prev = lock; let release!: () => void; lock = new Promise<void>((r) => { release = r; }); await prev;
    try {
      // Existing disposable DB adapter only: commit the mutation before the
      // real route’s second witness, no product test hook or mock response.
      if(beforeTerminal&&text.includes("AS schedule_scope_witness")&&++witnessReads===2){const mutate=beforeTerminal;beforeTerminal=null;await mutate();}
      if (!params.length) { const res = await db.exec(text); const last = res[res.length - 1]; return { rows: last?.rows ?? [], rowCount: (last as { affectedRows?: number })?.affectedRows ?? last?.rows?.length ?? 0 }; }
      const r = await db.query(text, params); return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    } finally { release(); }
  };
  pool.query = ((text: string, params: unknown[] = []) => run(text, params)) as typeof pool.query;
  pool.connect = (async () => ({ query: (text: string, params: unknown[] = []) => run(text, params), release: () => undefined })) as unknown as typeof pool.connect;
  const { query } = await import("@/lib/db/client");
  const { ensureConditionSchema } = await import("@/lib/policies/condition-catalog");
  const { ensureBenefitSchema } = await import("@/lib/policies/benefit-catalog");
  const { GET } = await import("@/app/api/benefits/route");
  let passed = 0; const failures: string[] = [];
  const test = async (name: string, fn: () => Promise<void>) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };
  await ensureConditionSchema(); await ensureBenefitSchema();
  await query("INSERT INTO accounts(id,name) VALUES($1,'Not listed test household')", [ACCOUNT]);
  await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')", [ACCOUNT, USER]);
  const P: Record<string, string> = {};
  for (const [name, rel] of [["Lena Okafor", "self"], ["Tomas Berg", "spouse"]])
    P[name] = (await query<{ id: string }>("INSERT INTO family_members(account_id,display_name,relationship) VALUES($1,$2,$3) RETURNING id", [ACCOUNT, name, rel])).rows[0].id;
  const doc = async (product: string | null, role: string, person: string, number: string | null) => {
    const id = randomUUID();
    await query(`INSERT INTO policies(id,account_id,family_member_id,product_name,original_filename,storage_key,processing_status,processing_stage,quarantine_status,personal_coverage_confirmed,document_role,insurer,policy_number,extracted_json,document_authority,benefits_indexed_at)
      VALUES($1,$2,$3,$4,$5,$6,'ready','ready','scan_clean',true,$7,'Example Mutual',$8,'{}'::jsonb,90,now())`,
      [id, ACCOUNT, P[person], product, `${id}.pdf`, `test/${id}`, role, number]);
    await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'ai_name_match',0.95) ON CONFLICT DO NOTHING", [id, P[person], ACCOUNT]);
    return id;
  };
  const cover = (policy: string, person: string, category: string, product: string, confirmed = true) => query(
    `INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,confirmed,evidence_verified)
     VALUES($1,$2,$3,$4,NULL,'SGD',$5,1,$5,$6,true)`, [ACCOUNT, policy, P[person], category, product, confirmed]);
  const benefit = (policy: string, product: string) => query(
    `INSERT INTO policy_benefits(account_id,policy_id,product_name,benefit_name,traits,formula_kind,formula_value,currency,source_page,quote,conditions,requirements,needs_review)
     VALUES($1,$2,$3,'Hospital cash','{}'::text[],'daily',100,'SGD',2,'Hospital cash S$100 a day, up to 30 days.','[]'::jsonb,'[]'::jsonb,false)`, [ACCOUNT, policy, product]);
  try {
    const listed = await doc("Harbour Health Plan", "personal_schedule", "Lena Okafor", "HH-200300");
    await cover(listed, "Lena Okafor", "Hospitalisation", "Harbour Health Plan"); await benefit(listed, "Harbour Health Plan");
    const sameContract = await doc("Harbour Health Plan", "certificate", "Lena Okafor", "hh 200300");
    await cover(sameContract, "Lena Okafor", "Hospitalisation", "Harbour Health Plan");
    const unlisted = await doc("Lighthouse Protector Plus", "personal_schedule", "Tomas Berg", "LP-778899");
    await cover(unlisted, "Tomas Berg", "Critical Illness", "Crisis Cover");
    const receipt = await doc("Lighthouse Protector Plus", "premium_receipt", "Tomas Berg", "RC-445566");
    await cover(receipt, "Tomas Berg", "Death", "Lighthouse Protector Plus");
    // One unlisted contract on two documents (a certificate and a schedule): named once (TE2 LOW).
    const pairCert = await doc("Kestrel Accident Plan", "certificate", "Tomas Berg", "KA-909090");
    await cover(pairCert, "Tomas Berg", "Personal Accident", "Kestrel Accident Plan");
    const pairSched = await doc("Kestrel Accident Plan", "personal_schedule", "Tomas Berg", "ka 909090");
    await cover(pairSched, "Tomas Berg", "Personal Accident", "Kestrel Accident Plan");
    // A document not read for this page yet is in the "still being read" box, never named here (TE2 LOW).
    const unread = await doc("Osprey Health", "personal_schedule", "Tomas Berg", "OH-121212");
    await cover(unread, "Tomas Berg", "Hospitalisation", "Osprey Health");
    await query("UPDATE policies SET benefits_indexed_at=NULL WHERE id=$1", [unread]);
    const unconfirmed = await doc("Seabird Term", "personal_schedule", "Tomas Berg", "ST-112233");
    await cover(unconfirmed, "Tomas Berg", "Death", "Seabird Term", false);
    type Body = { benefits: { policyId: string }[]; notListed?: { id: string; name: string }[] };
    const get = async (who?: string) => { const r = await GET(new NextRequest(`http://localhost/api/benefits${who ? `?familyMemberId=${P[who]}` : ""}`)); assert.equal(r.status, 200); return (await r.json()) as Body; };
    const all = await get(), lena = await get("Lena Okafor"), tomas = await get("Tomas Berg");
    await test("L1 a policy with cover on file and no benefit row is named, so it is not left out silently", async () => {
      assert.deepEqual(all.notListed?.map((d) => [d.id, d.name]), [[unlisted, "Lighthouse Protector Plus"], [pairCert, "Kestrel Accident Plan"]]);
    });
    await test("L2 another document of a listed contract (same number, spacing aside) is not named: its benefits are listed", async () => {
      assert.ok(all.benefits.some((b) => b.policyId === listed));
      assert.ok(!all.notListed?.some((d) => d.id === sameContract));
    });
    await test("L3 a receipt and a cover that is not confirmed never name a document", async () => {
      assert.ok(!all.notListed?.some((d) => d.id === receipt || d.id === unconfirmed));
    });
    await test("L4 a person's view names only that person's documents", async () => {
      assert.deepEqual(lena.notListed ?? [], []);
      assert.deepEqual(tomas.notListed?.map((d) => d.id), [unlisted, pairCert]);
    });
    await test("L5 a removed document is not named", async () => {
      await query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=ANY($1::uuid[])", [[unlisted, pairCert, pairSched]]);
      assert.deepEqual((await get()).notListed ?? [], []);
    });
    await test("L6 exact old affirmative source offsets separate equal neighbors from clipped operands",async()=>{
      const {benefitsDisplayHoldScoped}=await import("@/lib/policies/benefit-display-hold");
      const {arithmeticAmountNeedsHold}=await import("@/lib/chat/policy-answer");
      const held="Loss of speech\t10–25% of S$5,000",neighbor="Fracture of arm\tS$5,000",quote="S$5,000";
      const check=(page:string,label:string,raw:string,start:number|null,end:number|null,verified:boolean,expected:"held"|"legacy")=>{
        const row={name:label,quote:raw,kind:"fixed",value:5000,currency:"SGD",basisInferred:false,rowKind:"benefit",tier:null,reviewed:false,conditions:[],offsetDays:null,maximumDays:null};
        const source={text:page,start,end,passageVerified:verified};
        const risk=arithmeticAmountNeedsHold(page,raw,raw,row.value,row.currency,verified?start:null,verified?end:null,label);
        assert.equal(benefitsDisplayHoldScoped(row,source,risk).status,expected,label);
      };
      for(const [page,flat] of [[held+"\n"+neighbor,false],[neighbor+"\n"+held,false],[held.replace("\t"," ")+" "+neighbor.replace("\t"," "),true],[neighbor.replace("\t"," ")+" "+held.replace("\t"," "),true]] as const){
        for(const [label,line,expected] of [["Fracture of arm",neighbor,"legacy"],["Loss of speech",held,"held"]] as const){
          const at=page.indexOf(flat?line.replace("\t"," "):line)+line.indexOf(quote);
          check(page,label,quote,at,at+quote.length,true,expected);
          check(page,label,quote,at,at+quote.length,false,"held");
        }
      }
      const duplicate=neighbor+"\n"+held+"\n"+held;
      const last=duplicate.lastIndexOf(quote),first=duplicate.indexOf(quote);
      check(duplicate,"Loss of speech",quote,last,last+quote.length,true,"held");
      check(duplicate,"Fracture of wrist",quote,first,first+quote.length,true,"held");
      check(duplicate,"Fracture of arm",neighbor,0,neighbor.length,true,"legacy");
      check(duplicate,"Fracture of arm",quote,null,null,true,"held");
    });
    await test("L7 stale ordinary wording cannot erase a separate current same-page fact or rule",async()=>{
      const cash="Ambulance benefit S$642 per admission.",rule="Reimbursement follows the panel tariff applicable on the treatment date.",stale="Old transport S$9,173 by helicopter.";
      const policy=await doc("Pine Cash","personal_schedule","Lena Okafor","PINE-642");
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,8,$3)",[ACCOUNT,policy,[cash,rule].join("\n")]);
      await query(`INSERT INTO policy_benefits(account_id,policy_id,product_name,benefit_name,formula_kind,formula_value,currency,source_page,quote,needs_review)
        VALUES($1,$2,'Pine Cash','Ambulance benefit','fixed',642,'SGD',8,$3,false),
              ($1,$2,'Pine Cash','Panel visits','none',NULL,NULL,8,$4,false),
              ($1,$2,'Pine Cash','Old transport','fixed',9173,'SGD',8,$5,false)`,[ACCOUNT,policy,cash,rule,stale]);
      const oldId=(await query<{id:string}>("SELECT id FROM policy_benefits WHERE account_id=$1 AND policy_id=$2 AND benefit_name=$3",[ACCOUNT,policy,"Old transport"])).rows[0].id;
      try{
        const response=await GET(new NextRequest("http://localhost/api/benefits?familyMemberId="+P["Lena Okafor"]));
        assert.equal(response.status,200);const body=await response.json();
        const own=body.benefits.filter((r:{policyId:string})=>r.policyId===policy);
        const good=own.filter((r:{benefitName:string})=>r.benefitName==="Ambulance benefit");assert.equal(good.length,1);
        assert.deepEqual([good[0].owners,good[0].sourcePage,good[0].quote,good[0].formulaValue,good[0].currency],[["Lena Okafor"],8,cash,642,"SGD"]);
        assert.match(good[0].pays,/\b642\b/);
        const panel=own.filter((r:{quote:string})=>r.quote===rule);assert.equal(panel.length,1);
        assert.equal(panel[0].formulaValue,null);assert.deepEqual(panel[0].owners,["Lena Okafor"]);assert.equal(panel[0].sourcePage,8);
        assert(!panel[0].tableFigure&&!panel[0].planFigure&&!panel[0].wholeSum?.length);
        assert(!(panel[0].calculatedAgainst??[]).some((c:{amount:unknown})=>c.amount!=null));
        const oldRows=own.filter((r:{id:string})=>r.id===oldId);assert.equal(oldRows.length,1);
        for(const row of oldRows){
          assert.equal(row.attention,"typed_hold");assert.equal(row.sourcePage,null);
          assert(!row.quote&&row.formulaValue==null&&!row.tableFigure&&!row.planFigure&&!row.wholeSum?.length);
          assert(!(row.calculatedAgainst??[]).some((c:{amount:unknown})=>c.amount!=null));
          assert.doesNotMatch(row.pays,/[$%]|\d{3}|not covered|clearer copy|override/i);
        }
        assert.doesNotMatch(JSON.stringify(body),/(?<![\da-f-])9,?173(?![\da-f-])|helicopter/i);
        // The same committed machine row is stale when its known page
        // disappears or becomes empty. Neither state can expose old money.
        const request=()=>GET(new NextRequest("http://localhost/api/benefits?familyMemberId="+P["Lena Okafor"]));
        const absent=async()=>{
          const result=await request();assert.equal(result.status,200);const payload=await result.json();
          const rows=payload.benefits.filter((r:{policyId:string;id:string})=>r.policyId===policy&&r.id===good[0].id);
          assert.equal(rows.length,1);assert.equal(rows[0].attention,"typed_hold");assert.equal(rows[0].formulaValue,null);assert.equal(rows[0].sourcePage,null);assert(!rows[0].quote);
          assert(!rows[0].planFigure&&!rows[0].tableFigure&&!rows[0].wholeSum?.length&&!rows[0].calculatedAgainst?.length);
          assert.doesNotMatch(JSON.stringify(payload),/Ambulance benefit S\$642 per admission|(?<![\da-f-])642(?![\da-f-])/i);
        };
        const restored=async()=>{
          const result=await request();assert.equal(result.status,200);const payload=await result.json();
          const row=payload.benefits.find((r:{policyId:string;benefitName:string})=>r.policyId===policy&&r.benefitName==="Ambulance benefit");
          assert.deepEqual([row.formulaValue,row.currency,row.sourcePage,row.quote],[642,"SGD",8,cash]);
          assert(payload.benefits.some((r:{policyId:string;quote:string})=>r.policyId===policy&&r.quote===rule));
        };
        await query("DELETE FROM policy_pages WHERE account_id=$1 AND policy_id=$2 AND page_number=8",[ACCOUNT,policy]);
        await absent();
        await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,8,$3)",[ACCOUNT,policy,[cash,rule].join("\n")]);
        await restored();
        await query("UPDATE policy_pages SET text='  ' WHERE account_id=$1 AND policy_id=$2 AND page_number=8",[ACCOUNT,policy]);
        await absent();
        await query("UPDATE policy_pages SET text=$3 WHERE account_id=$1 AND policy_id=$2 AND page_number=8",[ACCOUNT,policy,[cash,rule].join("\n")]);
        await restored();
        const other=await GET(new NextRequest("http://localhost/api/benefits?familyMemberId="+P["Tomas Berg"]));
        assert.equal(other.status,200);assert(!JSON.stringify(await other.json()).includes(policy));
      }finally{await query("DELETE FROM policy_benefits WHERE account_id=$1 AND policy_id=$2",[ACCOUNT,policy]);await query("DELETE FROM policy_pages WHERE account_id=$1 AND policy_id=$2",[ACCOUNT,policy]);await query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE account_id=$1 AND id=$2",[ACCOUNT,policy]);}
    });
    await test("L8 condition-only/not-listed source uses the final real current witness in guided and unavailable modes",async()=>{
      const policy=await doc("Current condition-only schedule","personal_schedule","Tomas Berg","SCOPE-ONLY-123");
      await cover(policy,"Tomas Berg","Critical Illness","Current condition-only schedule");
      const quote="A waiting period of 90 days applies.",originalHash="a".repeat(64);
      await query("UPDATE policies SET file_hash=$2 WHERE id=$1 AND account_id=$3",[policy,originalHash,ACCOUNT]);
      await query("INSERT INTO policy_pages(account_id,policy_id,page_number,text) VALUES($1,$2,2,$3)",[ACCOUNT,policy,quote]);
      const condition=(await query<{id:string}>("INSERT INTO policy_cover_conditions(account_id,policy_id,product_name,condition_kind,days,source_page,quote) VALUES($1,$2,'Current condition-only schedule','waiting_period',90,2,$3) RETURNING id",[ACCOUNT,policy,quote])).rows[0].id;
      const request=()=>GET(new NextRequest("http://localhost/api/benefits?familyMemberId="+P["Tomas Berg"]));
      const baseline=async()=>{const r=await request();assert.equal(r.status,200);assert.match(r.headers.get("cache-control")??"",/no-store/i);const body=await r.json();
        assert.deepEqual(body.benefits,[]);assert.ok(body.conditions.some((c:{id:string})=>c.id===condition));assert.ok(body.notListed.some((d:{id:string})=>d.id===policy));};
      const race=async(mutate:()=>Promise<void>,restore:()=>Promise<void>)=>{
        witnessReads=0;beforeTerminal=mutate;
        try{const response=await request();assert.equal(witnessReads,2,"both actual schedule witness reads");assert.equal(beforeTerminal,null,"committed mutation happened");
          assert.equal(response.status,409);assert.match(response.headers.get("cache-control")??"",/no-store/i);assert.deepEqual(await response.json(),{error:"The benefit schedule changed. Open it again."});}
        finally{beforeTerminal=null;await restore();}
        await baseline();
      };
      const oldMode=process.env.DEARPOLICY_BETA_GUIDED_FACTS;
      try{
        for(const mode of ["1","unavailable-invalid"]){
          process.env.DEARPOLICY_BETA_GUIDED_FACTS=mode;await baseline();
          await race(async()=>{await db.query("UPDATE policy_cover_conditions SET days=91 WHERE account_id=$1 AND id=$2",[ACCOUNT,condition]);},async()=>{await query("UPDATE policy_cover_conditions SET days=90 WHERE account_id=$1 AND id=$2",[ACCOUNT,condition]);});
          await race(async()=>{await db.query("UPDATE policy_pages SET text='Changed current source' WHERE account_id=$1 AND policy_id=$2 AND page_number=2",[ACCOUNT,policy]);},async()=>{await query("UPDATE policy_pages SET text=$3 WHERE account_id=$1 AND policy_id=$2 AND page_number=2",[ACCOUNT,policy,quote]);});
          await race(async()=>{await db.query("UPDATE policies SET file_hash=$2 WHERE id=$1 AND account_id=$3",[policy,"b".repeat(64),ACCOUNT]);},async()=>{await query("UPDATE policies SET file_hash=$2 WHERE id=$1 AND account_id=$3",[policy,originalHash,ACCOUNT]);});
          await race(async()=>{await db.query("UPDATE policies SET lifecycle_state='soft_deleted' WHERE id=$1 AND account_id=$2",[policy,ACCOUNT]);},async()=>{await query("UPDATE policies SET lifecycle_state='active' WHERE id=$1 AND account_id=$2",[policy,ACCOUNT]);});
          await race(async()=>{await db.query("UPDATE family_members SET lifecycle_state='soft_deleted' WHERE id=$1 AND account_id=$2",[P["Tomas Berg"],ACCOUNT]);},async()=>{await query("UPDATE family_members SET lifecycle_state='active' WHERE id=$1 AND account_id=$2",[P["Tomas Berg"],ACCOUNT]);});
          await race(async()=>{await db.query("DELETE FROM policy_members WHERE account_id=$1 AND policy_id=$2 AND family_member_id=$3",[ACCOUNT,policy,P["Tomas Berg"]]);},async()=>{await query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'ai_name_match',0.95)",[policy,P["Tomas Berg"],ACCOUNT]);});
          await race(async()=>{await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2",[ACCOUNT,USER]);},async()=>{await query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')",[ACCOUNT,USER]);});
        }
      }finally{if(oldMode===undefined)delete process.env.DEARPOLICY_BETA_GUIDED_FACTS;else process.env.DEARPOLICY_BETA_GUIDED_FACTS=oldMode;}
    });
  } finally {
    for (const t of ["policy_benefits", "policy_coverages", "policy_members", "policies", "family_members", "household_members"])
      await query(`DELETE FROM ${t} WHERE ${t === "household_members" ? "household_id" : "account_id"}=$1`, [ACCOUNT]).catch(() => undefined);
    await query("DELETE FROM accounts WHERE id=$1", [ACCOUNT]).catch(() => undefined);
  }
  await test("N no request left this machine", async () => assert.equal(outbound, 0));
  const { namesInWords, notListedDocuments } = await import("@/lib/policies/benefits-not-listed");
  await test("W names in words", async () => {
    assert.equal(namesInWords(["A"]), "A"); assert.equal(namesInWords(["A", "B"]), "A and B"); assert.equal(namesInWords(["A", "B", "C"]), "A, B and C");
    assert.deepEqual(notListedDocuments([{ id: "x", name: "X", policyNumber: "12" }, { id: "y", name: "X", policyNumber: "1 2" }], []).length, 2, "short numbers never join");
  });
  if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`benefits not listed route: ${passed} passed, 0 failed`); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
