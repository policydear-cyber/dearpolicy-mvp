/** Synthetic-only review. node --import tsx --test scripts/reading-quality/daily-learning-test.ts */
import assert from "node:assert/strict";
import { test,after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { buildDailyTasks,closedSingaporeDays,dueSingaporeDays,guidedDecision,immediateSafetyTask,summarizeGuidedQuality,taskVisibility,DAILY_RULES,type Aggregate } from "./review-core/daily-learning";
import { rebuildDailyLearning,clearDailyLearningEvidence,collectDailyCounts,readDailyLearningQueue,withDailyLearningTransaction,type DailyDb,type DailyPool } from "./review-core/daily-learning-store";

after(()=>{
  const strict=(globalThis as {__dailyFixtureAssertNoSocketRefusals?:()=>void}).__dailyFixtureAssertNoSocketRefusals;
  try{assert.deepEqual((globalThis as {__refusedRequests?:unknown[]}).__refusedRequests,[]);}
  finally{assert.equal(typeof strict,"function","strict no-socket preload required");strict!();}
});
test("SGT close and 10-minute due-window, no partial current day",()=>{
  assert.equal(closedSingaporeDays(new Date("2027-01-02T16:00:00Z"))[0],"2027-01-02");
  assert.equal(dueSingaporeDays(new Date("2027-01-02T16:09:59Z"))[0],"2027-01-01");
  assert.deepEqual(dueSingaporeDays(new Date("2027-01-02T16:10:00Z")),["2027-01-02","2027-01-01","2026-12-31"]);
});

test("fixed code ranked household frequency, sparse suppression, stable task identity and no raw projection",()=>{
  const data:Aggregate[]=[
    {key:"answer.amount_removed",source:"input_events",households:3,times:8,denominator:12},
    {key:"reading.benefit_currency",source:"latest_document_snapshot",households:4,times:5,denominator:8},
    {key:"guided_lookup.guided.conflict",source:"input_events",households:3,times:9,denominator:12},
    {key:"document.upload.failed",source:"input_events",households:2,times:50,denominator:60},
    {key:"reading.password",source:"latest_document_snapshot",households:5,times:10,denominator:12},
    {key:"guided_lookup.guided.unknown",source:"input_events",households:5,times:10,denominator:15},
    {key:"private arbitrary sentinel",source:"input_events",households:5,times:10,denominator:15},
    {key:"correction.cover.saved",source:"input_events",households:3,times:2,denominator:7},
    {key:"reading.read_in_part",source:"input_events",households:9,times:9,denominator:9},
  ];
  const rows=[{...data[0],privateText:"raw sentinel"},...data.slice(1)];
  const p=buildDailyTasks("2027-01-02",rows);
  assert.deepEqual(p.selected.map(t=>t.key),["reading.benefit_currency","guided_lookup.guided.conflict","answer.amount_removed"]);
  assert.equal(p.eligible.length,3); assert.equal(JSON.stringify(p).includes("sentinel"),false);
  assert.equal(p.selected[0].taskKey,"2027-01-02:reading.benefit_currency");
  assert.equal(buildDailyTasks("2027-01-02",rows,[],0).selected.length,0);
  assert.equal(buildDailyTasks("2027-01-02",rows,["reading.benefit_currency"]).selected.length,2);
  assert.equal(buildDailyTasks("2027-01-02",[...rows,rows[0]]).eligible.some(t=>t.key===data[0].key),false);
});

test("verified safety signal is immediate, ordinary held lookup is not P0 or missing evidence",()=>{
  assert.equal(immediateSafetyTask("cross_household_access")?.severity,"P0");
  assert.equal(immediateSafetyTask("citation_held"),null);
  assert.equal(guidedDecision({message:"raw sentinel"}),null);
  const g=summarizeGuidedQuality(["answered","unknown","conflict","citation_held","failed","scope_refused","cancelled"]);
  assert.deepEqual([g.observed,g.completed,g.eligible,g.neutral,g.answerYield,g.failed],[7,4,5,2,.25,1]);
  assert.equal(summarizeGuidedQuality([]).answerYield,null);
});

test("verified unsafe advice is immediate; sparse found hidden and recurrence requires explicit reviewer",()=>{
  assert.equal(immediateSafetyTask("unsafe_advice_released")?.severity,"P0");
  assert.equal(immediateSafetyTask("unknown ad hoc text"),null);
  const days=["2027-01-02","2027-01-01","2026-12-31"];
  assert.equal(taskVisibility("found",null,null,days),"hidden");
  assert.equal(taskVisibility("found","2026-12-30",null,days),"hidden");
  assert.equal(taskVisibility("fixing",null,null,days),"retained_without_evidence");
  assert.equal(taskVisibility("settled","2027-01-02","2027-01-01",days),"recurrence_review");
  assert.equal(taskVisibility("live","2027-01-01","2027-01-01",days),"tracked");
  assert.equal(taskVisibility("found","2027-01-02",null,days),"current");
});

test("strict disposable SQL, before-DDL default grants, global catch-up cap, rollback, erasure and bounded evidence",async()=>{
  // Fresh in-process PGlite, no R6 catch-and-continue migrations, data or network. Synthetic minimal source schemas only.
  const db=new PGlite(); await db.waitReady;
  let inUse=false, injectFailure=false;
  const pool:DailyPool={connect:async()=>{
    assert.equal(inUse,false,"one checked-out test connection");inUse=true;
    return {query:async<T>(q:string,values:unknown[]=[])=>{
      if(injectFailure&&q.startsWith("INSERT INTO daily_learning_tasks"))throw Error("synthetic transaction failure");
      return {rows:(await db.query<T>(q,values)).rows};
    },release:()=>{inUse=false}};
  }};
  const id=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
  try{
    await db.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
      GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO anon,authenticated,service_role;
      CREATE TABLE accounts(id uuid PRIMARY KEY,lifecycle_state text NOT NULL DEFAULT 'active');
      CREATE TABLE policies(id uuid PRIMARY KEY,account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,lifecycle_state text NOT NULL DEFAULT 'active',superseded_at timestamptz);
      CREATE TABLE input_outcomes(account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,input text NOT NULL,place text NOT NULL,outcome text NOT NULL,problems text[] NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL);
      CREATE TABLE reading_report_cards(account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,policy_id uuid PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,problems text[] NOT NULL DEFAULT '{}',read_at timestamptz NOT NULL);`);
    const now=new Date("2027-01-02T16:10:00Z");
    const noAccess:DailyPool={connect:async()=>{throw Error("disabled must not connect")}};
    assert.deepEqual(await rebuildDailyLearning(noAccess,false,now),{status:"disabled"});
    assert.deepEqual(await rebuildDailyLearning(pool,true,now),{status:"unavailable"});
    const ddl=await readFile("scripts/fixtures/daily-learning-review.sql","utf8");
    await db.exec(ddl); await db.exec(ddl);
    // Fixed allowlist exactly equals code map; both DDL CHECK lists have the same keys.
    const matches=[...ddl.matchAll(/CHECK \(problem_key IN \(([^)]+)\)\)/g)];
    assert.equal(matches.length,2);
    for(const m of matches)assert.deepEqual([...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1]).sort(),Object.keys(DAILY_RULES).sort());
    await assert.rejects(db.exec("INSERT INTO daily_learning_tasks(problem_key,created_day,allocated_day,area,severity) VALUES('raw sentinel','2027-01-02','2027-01-02','QA','P1')"));
    await assert.rejects(db.exec("INSERT INTO daily_learning_observations(review_day,problem_key,source,households,times,denominator,evidence_version) VALUES('2027-01-02','reading.read_in_part','input_events',3,3,3,'daily-v1')"));
    const ids=[id(901),id(902),id(903),id(904)];
    for(const a of ids) await db.query("INSERT INTO accounts(id) VALUES($1)",[a]);
    const add=async(a:string,input:string,place:string,outcome:string,at:string,problem:string[]=[])=>
      db.query("INSERT INTO input_outcomes(account_id,input,place,outcome,created_at,problems) VALUES($1,$2,$3,$4,$5::timestamptz,$6::text[])",[a,input,place,outcome,at,problem]);
    const within="2027-01-02T15:59:59Z",prior="2027-01-01T15:59:59Z",nextDay="2027-01-02T16:00:00Z";
    for(const a of ids.slice(0,3)){
      await add(a,"question","ask","answered",within,["amount_removed","amount_removed"]);
      await add(a,"document","upload","failed",within);
      await add(a,"detail","family","failed",prior);
      await add(a,"correction","cover","saved",prior);
      await add(a,"question","bad place","answered",within,["amount_removed"]); // malformed denominator row excluded
      await add(a,"question","ask","invalid outcome",within,["raw sentinel"]); // excluded
    }
    for(let n=0;n<5;n++)for(const a of ids.slice(0,2))await add(a,"claim_paper","evidence","failed",within);
    await add(ids[3],"question","ask","answered",nextDay,["amount_removed"]);
    await add(ids[0],"question","ask","cancelled",within);
    const day="2027-01-02";
    const grouped=await withDailyLearningTransaction(pool,lock=>collectDailyCounts(lock,day));
    const answer=grouped.find(r=>r.key==="answer.amount_removed");
    assert.deepEqual([answer?.households,answer?.times,answer?.denominator],[3,3,3]);
    assert.equal(grouped.some(r=>r.key==="claim_paper.evidence.failed"),false);
    // Proof of actual privileged service connection, not browser role.
    await db.exec("SET ROLE service_role");
    const first=await rebuildDailyLearning(pool,true,now);assert.equal(first.status,"built");if(first.status==="built")assert.equal(first.created,3);
    await db.query("UPDATE daily_learning_tasks SET state='fixing' WHERE problem_key='answer.amount_removed'");
    const repeat=await rebuildDailyLearning(pool,true,now);assert.equal(repeat.status,"built");if(repeat.status==="built")assert.equal(repeat.created,0);
    assert.equal((await db.query("SELECT 1 FROM daily_learning_tasks")).rows.length,3,"global allocation cap across older days and retry");
    await add(ids[3],"question","ask","answered",within,["amount_removed"]);
    await rebuildDailyLearning(pool,true,now);
    assert.equal((await db.query<{households:number}>("SELECT households FROM daily_learning_observations WHERE review_day=$1::date AND problem_key='answer.amount_removed'",[day])).rows[0].households,4);
    await db.exec("RESET ROLE");
    // All operations blocked for browser-like roles; grants existed before fixture DDL.
    for(const role of ["anon","authenticated"]){
      await db.exec("SET ROLE "+role);
      for(const query of ["SELECT * FROM daily_learning_tasks","INSERT INTO daily_learning_tasks(problem_key,created_day,allocated_day,area,severity) VALUES('document.upload.failed','2027-01-02','2027-01-02','Engineering','P1')","UPDATE daily_learning_tasks SET state='settled'","DELETE FROM daily_learning_tasks","SELECT * FROM daily_learning_observations","INSERT INTO daily_learning_observations(review_day,problem_key,source,households,times,denominator,evidence_version) VALUES('2027-01-02','document.upload.failed','input_events',3,3,3,'daily-v1')","UPDATE daily_learning_observations SET households=3","DELETE FROM daily_learning_observations"]){
        await assert.rejects(db.exec(query),/permission denied|row-level security/i);
      }
      await db.exec("RESET ROLE");
    }
    await withDailyLearningTransaction(pool,async lock=>{
      await lock.db.query("DELETE FROM accounts WHERE id=ANY($1::uuid[])",[[ids[1],ids[2]]]);
      await clearDailyLearningEvidence(lock);
    });
    assert.equal((await db.query("SELECT 1 FROM daily_learning_observations")).rows.length,0);
    const afterErase=await readDailyLearningQueue(pool,true,now);
    assert.equal(afterErase.status,"ready"); if(afterErase.status==="ready")assert.deepEqual(afterErase.tasks.map(t=>[t.key,t.visibility,t.evidence]),[["answer.amount_removed","retained_without_evidence",null]]);
    await rebuildDailyLearning(pool,true,now);
    assert.equal((await db.query("SELECT 1 FROM daily_learning_observations WHERE review_day=$1::date",[day])).rows.length,0);
    // Separate next-day allocation with rollback after evidence write, retry must be atomic.
    await db.query("INSERT INTO accounts(id) VALUES($1),($2)",[ids[1],ids[2]]);
    for(const a of ids.slice(0,3))await add(a,"claim_paper","evidence","refused",nextDay);
    const tomorrow=new Date("2027-01-03T16:10:00Z");
    injectFailure=true;
    try {await assert.rejects(rebuildDailyLearning(pool,true,tomorrow),/synthetic transaction failure/);}
    finally {injectFailure=false;}
    assert.equal((await db.query("SELECT 1 FROM daily_learning_observations WHERE review_day='2027-01-03'")).rows.length,0);
    const recovered=await rebuildDailyLearning(pool,true,tomorrow);
    assert.equal(recovered.status,"built");if(recovered.status==="built")assert.ok(recovered.created>=1);
    assert.equal((await db.query("SELECT 1 FROM daily_learning_tasks WHERE problem_key='claim_paper.evidence.refused'")).rows.length,1);
  }finally{await db.close();}
});
