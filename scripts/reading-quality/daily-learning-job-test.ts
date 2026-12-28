/** Disposable due-check -> synthetic queue -> internal task proof. No deployed job registration. */
import assert from "node:assert/strict";
import { test,after } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { syntheticDueCheck,runSyntheticReview,syntheticMaintenanceCatchup,syntheticIncident,type SyntheticJob } from "./daily-learning-job-review";
import { readDailyLearningQueue,withDailyLearningTransaction,clearDailyLearningEvidence,type DailyPool } from "./review-core/daily-learning-store";

after(()=>{
  const strict=(globalThis as {__dailyFixtureAssertNoSocketRefusals?:()=>void}).__dailyFixtureAssertNoSocketRefusals;
  try{assert.deepEqual((globalThis as {__refusedRequests?:unknown[]}).__refusedRequests,[]);}
  finally{assert.equal(typeof strict,"function","strict no-socket preload required");strict!();}
});
test("inert synthetic due-job: day close, replay, late catch-up, source erasure with stale cache, incident receipt",async()=>{
  const db=new PGlite(); await db.waitReady;
  const pool:DailyPool={connect:async()=>({query:async<T>(q:string,p:unknown[]=[])=>({rows:(await db.query<T>(q,p)).rows}),release:()=>{}})};
  const gate={explicitSynthetic:true,environment:"test" as const}, disabled={explicitSynthetic:false,environment:"test" as const};
  const before=new Date("2027-01-02T16:09:59Z"),due=new Date("2027-01-02T16:10:00Z");
  const ids=[1,2,3,4].map(n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"));
  try{
    await db.exec(`CREATE TABLE accounts(id uuid PRIMARY KEY,lifecycle_state text NOT NULL DEFAULT 'active');
      CREATE TABLE policies(id uuid PRIMARY KEY,account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,lifecycle_state text NOT NULL DEFAULT 'active',superseded_at timestamptz);
      CREATE TABLE input_outcomes(account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,input text,place text,outcome text,problems text[] NOT NULL,created_at timestamptz);
      CREATE TABLE reading_report_cards(account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,policy_id uuid PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,problems text[],read_at timestamptz);
      CREATE TABLE synthetic_daily_jobs(idempotency_key text PRIMARY KEY,payload jsonb NOT NULL);`);
    await db.exec(await readFile("scripts/fixtures/daily-learning-review.sql","utf8"));
    const enqueue=async(j:SyntheticJob)=>{
      assert.equal(j.jobType,"daily_learning_review_test");
      const r=await db.query("INSERT INTO synthetic_daily_jobs(idempotency_key,payload) VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING RETURNING idempotency_key",[j.idempotencyKey,JSON.stringify(j.payload)]);
      return r.rows.length===1;
    };
    assert.deepEqual(await syntheticDueCheck(disabled,due,enqueue),{status:"disabled"});
    assert.deepEqual(await syntheticDueCheck({explicitSynthetic:true,environment:"production"},due,enqueue),{status:"disabled"});
    const add=async(a:string)=>db.query("INSERT INTO input_outcomes VALUES($1,'question','ask','failed',ARRAY['raw synthetic sentinel'],'2027-01-02T15:59:59Z')",[a]);
    for(const a of ids)await db.query("INSERT INTO accounts(id) VALUES($1)",[a]);
    for(const a of ids.slice(0,3))await add(a);
    const early=await syntheticDueCheck(gate,before,enqueue);
    assert.equal(early.status,"due");if(early.status==="due")assert.equal(early.key,"daily-learning-test:2027-01-01");
    const first=await syntheticDueCheck(gate,due,enqueue);
    assert.deepEqual(first,{status:"due",created:true,key:"daily-learning-test:2027-01-02"});
    assert.deepEqual(await syntheticDueCheck(gate,due,enqueue),{status:"due",created:false,key:"daily-learning-test:2027-01-02"});
    assert.equal((await db.query("SELECT 1 FROM synthetic_daily_jobs WHERE idempotency_key='daily-learning-test:2027-01-02'")).rows.length,1);
    const payload=(await db.query<{payload:unknown}>("SELECT payload FROM synthetic_daily_jobs WHERE idempotency_key='daily-learning-test:2027-01-02'")).rows[0].payload;
    assert.deepEqual(await runSyntheticReview(gate,pool,due,{reviewDay:"2027-01-02",raw:"private sentinel"}),{status:"stale_or_invalid"});
    const result=await runSyntheticReview(gate,pool,due,payload);assert.equal(result.status,"built");if(result.status==="built")assert.equal(result.created,1);
    const retry=await runSyntheticReview(gate,pool,due,payload);assert.equal(retry.status,"built");if(retry.status==="built")assert.equal(retry.created,0);
    let view=await readDailyLearningQueue(pool,true,due);assert.equal(view.status,"ready");if(view.status==="ready"){
      assert.equal(view.tasks[0].key,"question.ask.failed");assert.equal(view.tasks[0].evidence?.households,3);
      assert.equal(JSON.stringify(view).includes("sentinel"),false);assert.equal(JSON.stringify(view).includes(ids[0]),false);
    }
    await add(ids[3]);
    const catchup=await syntheticMaintenanceCatchup(gate,pool,new Date("2027-01-03T03:00:00Z"));
    assert.equal(catchup.status,"built");if(catchup.status==="built")assert.equal(catchup.created,0);
    assert.equal((await db.query<{households:number}>("SELECT households FROM daily_learning_observations WHERE problem_key='question.ask.failed'")).rows[0].households,4);
    // Simulate mandatory source erasure succeeding while optional aggregate cache clear is unavailable/skipped.
    // Read-through renderer must not re-expose old qualifying counts even though stale cache still exists.
    await db.query("UPDATE daily_learning_tasks SET state='fixing' WHERE problem_key='question.ask.failed'");
    await withDailyLearningTransaction(pool,lock=>lock.db.query("DELETE FROM accounts WHERE id=ANY($1::uuid[])",[[ids[0],ids[1]]]));
    assert.equal((await db.query<{households:number}>("SELECT households FROM daily_learning_observations WHERE problem_key='question.ask.failed'")).rows[0].households,4);
    view=await readDailyLearningQueue(pool,true,due);assert.equal(view.status,"ready");if(view.status==="ready")
      assert.deepEqual(view.tasks.map(t=>[t.key,t.visibility,t.evidence]),[["question.ask.failed","retained_without_evidence",null]]);
    await withDailyLearningTransaction(pool,clearDailyLearningEvidence);
    assert.equal((await db.query("SELECT 1 FROM daily_learning_observations")).rows.length,0);
    const receipts:unknown[]=[];
    assert.deepEqual(await syntheticIncident(gate,"citation_held",async a=>{receipts.push(a);return true}),{status:"not_incident"});
    assert.deepEqual(await syntheticIncident(gate,"unsafe_advice_released",async a=>{receipts.push(a);return true}),{status:"synthetic_acknowledged"});
    assert.equal(receipts.length,1); assert.equal(JSON.stringify(receipts).includes("sentinel"),false);
  }finally{await db.close();}
});
