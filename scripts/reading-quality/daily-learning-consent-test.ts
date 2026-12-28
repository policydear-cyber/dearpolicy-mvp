/** Private synthetic scoped-source test. No production settings or real data. */
import { test,after } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { getDailyChoice,setDailyChoice,readGuidedAdmission,insertGuidedAdmission } from "./review-core/daily-learning-app";
import { dailyLearningEnabled } from "./review-core/daily-learning-gate";
import { rebuildDailyLearning,readDailyLearningQueue,dailyScopedSourcesReady,type DailyPool,type DailyDb } from "./review-core/daily-learning-store";
after(()=>{
  const strict=(globalThis as {__dailyFixtureAssertNoSocketRefusals?:()=>void}).__dailyFixtureAssertNoSocketRefusals;
  try{assert.deepEqual((globalThis as {__refusedRequests?:unknown[]}).__refusedRequests,[]);}
  finally{assert.equal(typeof strict,"function","strict no-socket preload required");strict!();}
});
test("daily gate requires current disclosure and explicit on",()=>{
 assert.equal(dailyLearningEnabled({NODE_ENV:"test",DEARPOLICY_DAILY_LEARNING:"on"},false),false);
 assert.equal(dailyLearningEnabled({NODE_ENV:"test"},true),false);
 assert.equal(dailyLearningEnabled({NODE_ENV:"test",DEARPOLICY_DAILY_LEARNING:"on"},true),true);
});
test("actual scoped aggregation: pre-choice, nonconsenting, withdrawn and unavailable observations never become tasks",async()=>{
 const db=new PGlite();await db.waitReady;
 const pool:DailyPool={connect:async()=>({query:async<T>(q:string,p:unknown[]=[])=>({rows:(await db.query<T>(q,p)).rows}),release:()=>{}})};
 const now=new Date("2027-01-02T16:10:00Z"),scope={current:()=>true},ids=[1,2,3,4].map(n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"));
 try{
  await db.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE daily_fixture_inherited NOLOGIN;
    GRANT daily_fixture_inherited TO authenticated; GRANT USAGE ON SCHEMA public TO anon,authenticated,daily_fixture_inherited;
    CREATE TABLE accounts(id uuid PRIMARY KEY,lifecycle_state text NOT NULL DEFAULT 'active');
    CREATE TABLE policies(id uuid PRIMARY KEY,account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,lifecycle_state text NOT NULL DEFAULT 'active',superseded_at timestamptz);
    CREATE TABLE input_outcomes(account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,input text,place text,outcome text,problems text[] NOT NULL,created_at timestamptz);
    CREATE TABLE household_members(household_id uuid REFERENCES accounts(id) ON DELETE CASCADE,user_id uuid NOT NULL,role text NOT NULL,PRIMARY KEY(household_id,user_id));
    CREATE TABLE deletion_requests(account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,resource_type text NOT NULL,lifecycle_state text NOT NULL,requested_at timestamptz NOT NULL,updated_at timestamptz NOT NULL);
    CREATE TABLE reading_report_cards(account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,policy_id uuid PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,problems text[],read_at timestamptz);`);
  const ddl=await readFile("scripts/fixtures/daily-learning-app-review.sql","utf8");
  assert.equal(ddl.split("$daily_learning$").length,3,"exact named migration delimiters");
  assert.ok(ddl.includes("DO $daily_learning$\n")&&ddl.includes("END $daily_learning$;"));
  assert.equal(ddl.split("$daily_epoch$").length,3,"exact membership epoch function delimiters");
  await db.exec(ddl);
  await db.exec(ddl); // exact optional migration is idempotent
  for(const id of ids)await db.query("INSERT INTO accounts(id) VALUES($1)",[id]);
  const owner=ids[3],member=ids[2], dbAdapter:DailyDb={query:async<T>(q:string,p:unknown[]=[])=>({rows:(await db.query<T>(q,p)).rows})};
  for(const id of ids)await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')",[id,owner]);
  for(const id of [ids[0],ids[3]])await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'member')",[id,member]);
  const choose=async(id:string,at:string)=>db.query(`INSERT INTO daily_learning_choices(account_id,wording_version,chosen_by,owner_epoch,consent_epoch,chosen_at)
    SELECT m.household_id,'daily-v1',m.user_id,m.daily_learning_role_epoch,gen_random_uuid(),$2::timestamptz FROM household_members m WHERE m.household_id=$1 AND m.role='owner'`,[id,at]);
  for(const id of ids.slice(0,3))await choose(id,"2027-01-02T04:00:00Z");
  assert.equal(await dailyScopedSourcesReady(dbAdapter),true);
  await db.exec("GRANT SELECT ON daily_learning_tasks TO daily_fixture_inherited");
  assert.equal(await dailyScopedSourcesReady(dbAdapter),false,"inherited table grant drift");
  await db.exec("REVOKE SELECT ON daily_learning_tasks FROM daily_fixture_inherited; GRANT SELECT(problem_key) ON daily_learning_tasks TO authenticated");
  assert.equal(await dailyScopedSourcesReady(dbAdapter),false,"column grant drift");
  await db.exec("REVOKE SELECT(problem_key) ON daily_learning_tasks FROM authenticated");
  assert.equal(await dailyScopedSourcesReady(dbAdapter),true);
  // Actual admission against a disposable fourth household, never a pre-consent request.
  assert.equal(await readGuidedAdmission(dbAdapter,ids[3],member),null);
  await choose(ids[3],new Date(Date.now()-60000).toISOString());
  const admitted=await readGuidedAdmission(dbAdapter,ids[3],member);assert.ok(admitted);
  assert.equal(await insertGuidedAdmission(dbAdapter,{...admitted,observedAt:"2000-01-01T00:00:00Z"},"failed"),false);
  assert.equal(await insertGuidedAdmission(dbAdapter,admitted,"failed"),true);
  assert.equal((await db.query<{correct:boolean}>("SELECT created_at=$2::timestamptz AS correct FROM daily_learning_guided_events WHERE account_id=$1",[ids[3],admitted.observedAt])).rows[0]?.correct,true);
  const epoch=async(user:string)=>(await db.query<{epoch:string}>("SELECT daily_learning_role_epoch::text AS epoch FROM household_members WHERE household_id=$1 AND user_id=$2",[ids[3],user])).rows[0]?.epoch;
  const firstOwnerEpoch=await epoch(owner),firstActorEpoch=await epoch(member);
  // Caller-supplied random epoch cannot replace existing server-controlled revision.
  await db.exec("GRANT SELECT,UPDATE(daily_learning_role_epoch) ON household_members TO authenticated; SET ROLE authenticated");
  try{await db.query("UPDATE household_members SET daily_learning_role_epoch=$3 WHERE household_id=$1 AND user_id=$2",[ids[3],owner,member]);}
  finally{await db.exec("RESET ROLE; REVOKE SELECT,UPDATE(daily_learning_role_epoch) ON household_members FROM authenticated");}
  assert.equal(await epoch(owner),firstOwnerEpoch);
  await db.exec("BEGIN");await db.query("UPDATE household_members SET role='member' WHERE household_id=$1 AND user_id=$2",[ids[3],owner]);await db.exec("ROLLBACK");
  assert.equal(await epoch(owner),firstOwnerEpoch);
  await db.query("UPDATE household_members SET role=CASE WHEN user_id=$2 THEN 'member' ELSE 'owner' END WHERE household_id=$1",[ids[3],owner]);
  assert.equal(await readGuidedAdmission(dbAdapter,ids[3],member),null);
  await db.query("UPDATE household_members SET role=CASE WHEN user_id=$2 THEN 'owner' ELSE 'member' END WHERE household_id=$1",[ids[3],owner]);
  assert.notEqual(await epoch(owner),firstOwnerEpoch);assert.equal(await readGuidedAdmission(dbAdapter,ids[3],member),null,"transfer back does not revive choice");
  assert.equal(await insertGuidedAdmission(dbAdapter,admitted,"failed"),false);
  await db.query("DELETE FROM daily_learning_choices WHERE account_id=$1",[ids[3]]);
  await choose(ids[3],new Date(Date.now()-1000).toISOString());
  assert.equal(await insertGuidedAdmission(dbAdapter,admitted,"failed"),false,"old choice epoch rejected after reconsent");
  const reAdmitted=await readGuidedAdmission(dbAdapter,ids[3],member);assert.ok(reAdmitted);
  await db.query("DELETE FROM household_members WHERE household_id=$1 AND user_id=$2",[ids[3],member]);
  await db.query("INSERT INTO household_members(household_id,user_id,role,daily_learning_role_epoch) VALUES($1,$2,'member',$3)",[ids[3],member,firstActorEpoch]);
  assert.notEqual(await epoch(member),firstActorEpoch);
  assert.equal(await insertGuidedAdmission(dbAdapter,reAdmitted,"failed"),false,"rejoined actor invalidates in-flight observation");
  await db.query("UPDATE accounts SET lifecycle_state='pending_deletion' WHERE id=$1",[ids[3]]);
  assert.equal(await readGuidedAdmission(dbAdapter,ids[3],member),null);
  await db.query("UPDATE accounts SET lifecycle_state='active' WHERE id=$1",[ids[3]]);
  await db.query("INSERT INTO deletion_requests VALUES($1,'household','pending_deletion',clock_timestamp(),clock_timestamp())",[ids[3]]);
  assert.equal(await readGuidedAdmission(dbAdapter,ids[3],member),null,"whole-household pre-mutation ledger invalidates choice");
  await db.query("DELETE FROM deletion_requests WHERE account_id=$1",[ids[3]]);
  await db.query("DELETE FROM daily_learning_choices WHERE account_id=$1",[ids[3]]);
  await db.query("DELETE FROM daily_learning_guided_events WHERE account_id=$1",[ids[3]]);
  for(const id of ids){
    await db.query("INSERT INTO input_outcomes VALUES($1,'document','upload','failed',ARRAY[]::text[],'2027-01-02T14:00:00Z')",[id]);
    await db.query("INSERT INTO input_outcomes VALUES($1,'document','upload','failed',ARRAY[]::text[],'2027-01-02T02:00:00Z')",[id]);
    await db.query("INSERT INTO daily_learning_guided_events(account_id,outcome,created_at) VALUES($1,'failed','2027-01-02T14:00:00Z'),($1,'unavailable','2027-01-02T14:00:00Z'),($1,'failed','2027-01-02T02:00:00Z')",[id]);
  }
  assert.deepEqual(await rebuildDailyLearning(pool,true,now,[],{current:()=>false}),{status:"disabled"});
  const first=await rebuildDailyLearning(pool,true,now,[],scope);assert.equal(first.status,"built");if(first.status==="built")assert.equal(first.created,2);
  const view=await readDailyLearningQueue(pool,true,now,scope);assert.equal(view.status,"ready");
  if(view.status==="ready")assert.deepEqual(view.tasks.map(t=>[t.key,t.evidence?.households,t.evidence?.times,t.evidence?.denominator]).sort(),[["document.upload.failed",3,3,3],["guided_lookup.guided.failed",3,3,3]]);
  await db.exec("CREATE POLICY daily_fixture_overlap ON daily_learning_tasks FOR SELECT TO authenticated USING(true); GRANT SELECT ON daily_learning_tasks TO authenticated");
  assert.equal(await dailyScopedSourcesReady(dbAdapter),false);
  await db.exec("SET ROLE authenticated");
  assert.equal((await db.query("SELECT * FROM daily_learning_tasks")).rows.length,0,"restrictive deny beats permissive overlap");
  await db.exec("RESET ROLE; DROP POLICY daily_fixture_overlap ON daily_learning_tasks; REVOKE SELECT ON daily_learning_tasks FROM authenticated");
  assert.equal((await getDailyChoice(ids[0],member,pool)).stored,false);
  assert.equal(await setDailyChoice(ids[0],member,false,"daily-v1",pool),false);
  const saved=await getDailyChoice(ids[0],owner,pool);assert.equal(saved.enabled,false);assert.equal(saved.stored,true);
  assert.equal(await setDailyChoice(ids[0],owner,true,"daily-v1",pool),false,"unpublished disclosure cannot enable");
  assert.equal(await setDailyChoice(ids[0],owner,false,"daily-v1",pool),true);
  assert.equal((await db.query("SELECT 1 FROM daily_learning_guided_events WHERE account_id=$1",[ids[0]])).rows.length,0);
  assert.equal((await getDailyChoice(ids[0],owner,pool)).enabled,false);
  const after=await readDailyLearningQueue(pool,true,now,scope);assert.deepEqual(after,{status:"ready",tasks:[]});
  const replay=await rebuildDailyLearning(pool,true,now,[],scope);assert.equal(replay.status,"built");if(replay.status==="built")assert.equal(replay.created,0);
  // Re-consent does not backfill records before its new choice timestamp.
  await choose(ids[0],"2027-01-02T15:00:00Z");
  assert.deepEqual(await readDailyLearningQueue(pool,true,now,scope),{status:"ready",tasks:[]});
  // Fresh post-choice input restores 3 eligible households; an actual durable family-member deletion request then
  // excludes the affected household even if optional lock/cache clear was skipped. Existing stored cache stays stale.
  await db.query("INSERT INTO input_outcomes VALUES($1,'document','upload','failed',ARRAY[]::text[],'2027-01-02T15:30:00Z')",[ids[0]]);
  await rebuildDailyLearning(pool,true,now,[],scope);
  assert.equal((await db.query<{households:number}>("SELECT households FROM daily_learning_observations WHERE problem_key='document.upload.failed'")).rows[0]?.households,3);
  await db.query("INSERT INTO deletion_requests VALUES($1,'family_member','permanently_deleted','2027-01-02T15:45:00Z','2027-01-02T15:50:00Z')",[ids[1]]);
  assert.equal((await db.query<{households:number}>("SELECT households FROM daily_learning_observations WHERE problem_key='document.upload.failed'")).rows[0]?.households,3);
  assert.deepEqual(await readDailyLearningQueue(pool,true,now,scope),{status:"ready",tasks:[]});
  await rebuildDailyLearning(pool,true,now,[],scope);
  assert.equal((await db.query("SELECT 1 FROM daily_learning_observations")).rows.length,0);
  await db.query("ALTER TABLE deletion_requests RENAME TO unavailable_deletion_requests");
  assert.deepEqual(await readDailyLearningQueue(pool,true,now,scope),{status:"unavailable"});
  assert.equal((await getDailyChoice(ids[0],owner,pool)).stored,true,"missing ledger still exposes stored withdrawal choice");
  assert.equal(await setDailyChoice(ids[0],owner,false,"daily-v1",pool),true);
  assert.equal((await getDailyChoice(ids[0],owner,pool)).stored,false);
 }finally{await db.close()}
});
