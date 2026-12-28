/** PRIVATE REVIEW ONLY. See evidence note for strict env -i invocation with guard preload.
 * scripts/reading-quality/daily-learning-postgres-race-test.mjs
 * Requires existing local PostgreSQL binaries (PG_TEST_BINDIR absolute directory)
 * and repository's pinned pg package. No externally supplied DB URL. No networking.
 * This creates its own temporary PostgreSQL cluster/socket and removes it on exit.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, chmod, readFile, rm, access, constants } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { allowFixtureSocket, assertNoNetworkRefusals, assertStrictEnvironment } from "./daily-learning-pg-no-network.mjs";
import pg from "pg";
import { withDailyLearningTransaction, clearDailyLearningEvidence, readDailyLearningQueue, rebuildDailyLearning } from "./review-core/daily-learning-store.ts";
import { setDailyChoice } from "./review-core/daily-learning-app.ts";
import { lockDailyLearningErasure } from "./review-core/daily-learning-erasure.ts";
import { syntheticDueCheck, runSyntheticReview, syntheticMaintenanceCatchup } from "./daily-learning-job-review.ts";

const now = new Date("2027-01-02T16:10:00Z");
const at = "2027-01-02T15:59:59Z";
const gate = { explicitSynthetic:true, environment:"test" };
const payload = { reviewDay:"2027-01-02" };
const lockSql = "SELECT pg_advisory_xact_lock(73499412)";
const key = "question.ask.failed";
const ids = [1,2,3,4].map(n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0"));
function deferred() {
  let resolve;
  const promise = new Promise(r=>{resolve=r});
  return {promise,resolve};
}
function deadline(p,label,ms=3500) {
  let timer;
  return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+" timeout")),ms)})]).finally(()=>clearTimeout(timer));
}
function cli(bin,args,env) {
  const r=spawnSync(bin,args,{env,encoding:"utf8",timeout:30000,stdio:["ignore","pipe","pipe"]});
  if(r.error||r.status!==0)throw Error("isolated cluster command failed: "+bin.split("/").at(-1)+" "+(r.error?.code??r.status));
}
async function disposable(run) {
  assertStrictEnvironment();
  assertNoNetworkRefusals();
  assert.deepEqual(globalThis.__refusedRequests,[],"existing coverage network preload required");
  assert.equal(process.env.NODE_ENV,"test");
  assert.ok(process.getuid?.()!==0,"run unprivileged");
  const bindir=process.env.PG_TEST_BINDIR;
  assert.ok(bindir&&isAbsolute(bindir),"set PG_TEST_BINDIR to installed local PG bin directory");
  for(const bin of ["initdb","pg_ctl","postgres"])await access(join(bindir,bin),constants.X_OK);
  // Do not inherit PG*, DATABASE_URL, or cloud credentials. Socket path private.
  const root=await mkdtemp(join(tmpdir(),"dp-daily-pg-"));
  const data=join(root,"data"),sock=join(root,"socket"),log=join(root,"postgres.log");
  const env={PATH:bindir+":/usr/bin:/bin",HOME:root,LANG:"C",LC_ALL:"C",TZ:"UTC"};
  const port=54329;
  let started=false, stopped=false, pool;
  // Restrict path syntax before constructing pg_ctl -o (which is shell-interpreted).
  try {
    assert.match(root,/^\/[A-Za-z0-9_./-]+$/);
    await chmod(root,0o700);await mkdir(sock,{mode:0o700});
    cli(join(bindir,"initdb"),["-D",data,"-U","dp_fixture","--auth-local=trust","--auth-host=reject","--no-locale","--encoding=UTF8"],env);
    // A unique Unix socket directory, no TCP listeners and no remote URL.
    // Even a failed start must be cleaned up; pg_ctl start can time out after process starts.
    started=true;
    cli(join(bindir,"pg_ctl"),["-D",data,"-l",log,"-w","-t","15","-o","-k "+sock+" -p "+port+" -c listen_addresses='' -c unix_socket_permissions=0700","start"],env);
    allowFixtureSocket(join(sock,".s.PGSQL."+port));
    pool=new pg.Pool({host:sock,port,user:"dp_fixture",database:"postgres",password:"",ssl:false,application_name:"dp_synthetic_daily_race",max:4,connectionTimeoutMillis:3000,idleTimeoutMillis:1000,statement_timeout:5000,query_timeout:8000});
    const proof=(await pool.query("SELECT current_user AS role,current_database() AS db,inet_server_addr() IS NULL AS socket,current_setting('data_directory') AS datadir,current_setting('listen_addresses') AS listen")).rows[0];
    assert.deepEqual(proof,{role:"dp_fixture",db:"postgres",socket:true,datadir:data,listen:""});
    assert.equal((await pool.query("SHOW transaction_isolation")).rows[0].transaction_isolation,"read committed");
    await run(pool);
  } finally {
    try {
      if(pool)await deadline(pool.end(),"isolated pool end",3000);
    }finally {
    try {
    if(started) {
      const r=spawnSync(join(bindir,"pg_ctl"),["-D",data,"-w","-t","15","-m","immediate","stop"],{env,encoding:"utf8",timeout:20000});
      stopped=r.status===0;
      // pg_ctl status=3 means no running server. Never remove a live cluster.
      if(!stopped)stopped=spawnSync(join(bindir,"pg_ctl"),["-D",data,"status"],{env,timeout:5000}).status===3;
    }
    if(!started||stopped)await rm(root,{recursive:true,force:true});
    else throw Error("isolated PostgreSQL stop not confirmed; local temp cluster retained for manual cleanup "+root);
    }finally{try{assertNoNetworkRefusals();}finally{assert.deepEqual(globalThis.__refusedRequests,[],"coverage preload refusal counter");}}
    }
  }
}
function adapter(client,{hold=null,afterSQL=null}={}) {
  // Test-owned reserved session. Core releases its adapter; outer test releases actual client.
  return {connect:async()=>({query:async(sql,params=[])=>{
    const r=await client.query(sql,params);
    if(sql===lockSql&&hold){hold.entered.resolve();await deadline(hold.go.promise,"lock-held barrier",4000)}
    if(afterSQL)await afterSQL(sql,r);
    return {rows:r.rows};
  },release:()=>{}})};
}
function barrier(){return {entered:deferred(),go:deferred()}}
async function blocked(observer,blocker,waiter) {
  assert.notEqual(blocker.processID,waiter.processID);
  const until=Date.now()+2500;
  while(Date.now()<until) {
    const {rows:[row]}=await observer.query(
      "SELECT $1::int=ANY(pg_blocking_pids($2::int)) AS blocked, EXISTS(SELECT 1 FROM pg_locks WHERE pid=$2 AND locktype='advisory' AND NOT granted AND classid=0 AND objid=73499412 AND objsubid=1) AS waiting",
      [blocker.processID,waiter.processID]);
    if(row.blocked&&row.waiting)return;
    await delay(10);
  }
  throw Error("expected real shared advisory-lock wait was not observed");
}
async function schema(q) {
  await q.query(`CREATE TABLE accounts(id uuid PRIMARY KEY,lifecycle_state text NOT NULL DEFAULT 'active');
    CREATE TABLE policies(id uuid PRIMARY KEY,account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,lifecycle_state text NOT NULL DEFAULT 'active',superseded_at timestamptz);
    CREATE TABLE input_outcomes(account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,input text NOT NULL,place text NOT NULL,outcome text NOT NULL,problems text[] NOT NULL,created_at timestamptz NOT NULL);
    CREATE TABLE household_members(household_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,user_id uuid NOT NULL,role text NOT NULL,PRIMARY KEY(household_id,user_id));
    CREATE TABLE deletion_requests(account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,resource_type text NOT NULL,lifecycle_state text NOT NULL,requested_at timestamptz NOT NULL,updated_at timestamptz NOT NULL);
    CREATE TABLE reading_report_cards(account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,policy_id uuid PRIMARY KEY REFERENCES policies(id) ON DELETE CASCADE,problems text[] NOT NULL,read_at timestamptz NOT NULL);
    CREATE TABLE synthetic_daily_jobs(idempotency_key text PRIMARY KEY,payload jsonb NOT NULL);`);
  await q.query(await readFile("scripts/fixtures/daily-learning-app-review.sql","utf8"));
}
async function reset(q) {
  await q.query("TRUNCATE accounts,policies,input_outcomes,reading_report_cards,daily_learning_observations,daily_learning_tasks,synthetic_daily_jobs,daily_learning_choices,daily_learning_guided_events,deletion_requests,household_members");
  for(const a of ids){await q.query("INSERT INTO accounts(id) VALUES($1)",[a]);await q.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'owner')",[a,ids[3]]);}
  for(const a of ids.slice(0,3))await q.query("INSERT INTO input_outcomes VALUES($1,'question','ask','failed',ARRAY['synthetic-private-marker'],$2::timestamptz)",[a,at]);
}
async function counts(q) {
  const {rows:[r]}=await q.query("SELECT (SELECT count(*)::int FROM daily_learning_tasks) AS tasks,(SELECT count(*)::int FROM daily_learning_observations) AS observations,(SELECT max(households) FROM daily_learning_observations) AS households");
  return r;
}
const erase=async(pool,clear)=>withDailyLearningTransaction(pool,async lock=>{
  await lock.db.query("DELETE FROM accounts WHERE id=$1",[ids[0]]);
  if(clear)await clearDailyLearningEvidence(lock);
});
function visible(view,expected) {
  assert.equal(view.status,"ready");
  assert.deepEqual(view.tasks.map(t=>[t.key,t.visibility,t.evidence?.households??null]),expected);
  assert.ok(!JSON.stringify(view).includes("synthetic-private-marker"));
  for(const id of ids)assert.ok(!JSON.stringify(view).includes(id));
}
async function race(a,b,observer,first,second) {
  const hold=barrier();
  const p1=first(adapter(a,{hold}));
  // Collect errors without an unhandled rejection while observing lock.
  p1.catch(()=>{});
  let p2;
  try {
    await deadline(hold.entered.promise,"first advisory lock");
    p2=second(adapter(b));p2.catch(()=>{});
    await blocked(observer,a,b);
  } finally {
    hold.go.resolve();
    // Await completion on both sides before releasing sessions even on assertion failure.
    if(!p2)await Promise.allSettled([p1]);
    else await Promise.allSettled([p1,p2]);
  }
  return [await p1,await p2];
}
test("exact daily review v2 + inert addendum: independent PG sessions serialize replay, erase, read and retry",{timeout:90000},async()=>{
  await disposable(async pool=>{
    await schema(pool);
    let a,b,o;
    try {
      a=await pool.connect();b=await pool.connect();o=await pool.connect();
      const ap=adapter(a),bp=adapter(b);
      // Same due key on independent sessions, not an in-memory set.
      await reset(o);
      const enqueue=c=>async j=> {
        assert.equal(j.jobType,"daily_learning_review_test");
        return (await c.query("INSERT INTO synthetic_daily_jobs VALUES($1,$2::jsonb) ON CONFLICT DO NOTHING RETURNING idempotency_key",[j.idempotencyKey,JSON.stringify(j.payload)])).rowCount===1;
      };
      const queued=await Promise.all([syntheticDueCheck(gate,now,enqueue(a)),syntheticDueCheck(gate,now,enqueue(b))]);
      assert.deepEqual(queued.map(x=>x.created).sort(),[false,true]);
      assert.equal((await o.query("SELECT * FROM synthetic_daily_jobs")).rowCount,1);
      const [r1,r2]=await race(a,b,o,p=>runSyntheticReview(gate,p,now,payload),p=>runSyntheticReview(gate,p,now,payload));
      assert.deepEqual([r1.status,r1.created,r2.status,r2.created],["built",1,"built",0]);
      assert.deepEqual(await counts(o),{tasks:1,observations:1,households:3});
      visible(await readDailyLearningQueue(ap,true,now),[[key,"current",3]]);
      // Late arrival at same closed day recomputes evidence without new task.
      await o.query("INSERT INTO input_outcomes VALUES($1,'question','ask','failed',ARRAY[]::text[],$2::timestamptz)",[ids[3],at]);
      assert.equal((await syntheticMaintenanceCatchup(gate,bp,new Date("2027-01-03T03:00:00Z"))).created,0);
      assert.deepEqual(await counts(o),{tasks:1,observations:1,households:4});
      // Rebuild winner followed by queued required erasure; no stale cache/task shown.
      await reset(o);
      await race(a,b,o,p=>runSyntheticReview(gate,p,now,payload),p=>erase(p,true));
      assert.deepEqual(await counts(o),{tasks:1,observations:0,households:null});
      visible(await readDailyLearningQueue(ap,true,now),[]);
      // Erasure first: rebuild must use fresh READ COMMITTED snapshot after lock.
      await reset(o);
      const [,afterErase]=await race(a,b,o,p=>erase(p,true),p=>runSyntheticReview(gate,p,now,payload));
      assert.equal(afterErase.created,0);
      assert.deepEqual(await counts(o),{tasks:0,observations:0,households:null});
      // Reader wins: pre-erasure result is linearized before acknowledged erasure; next read must hide it.
      await reset(o);await runSyntheticReview(gate,ap,now,payload);
      const [beforeErase]=await race(a,b,o,p=>readDailyLearningQueue(p,true,now),p=>erase(p,true));
      visible(beforeErase,[[key,"current",3]]);
      visible(await readDailyLearningQueue(ap,true,now),[]);
      assert.deepEqual(await counts(o),{tasks:1,observations:0,households:null});
      // Existing stale cache, erase wins, reader waits and must never render old 3-count.
      await reset(o);await runSyntheticReview(gate,ap,now,payload);
      await o.query("UPDATE daily_learning_tasks SET state='fixing' WHERE problem_key=$1",[key]);
      const [,view]=await race(a,b,o,p=>erase(p,false),p=>readDailyLearningQueue(p,true,now));
      assert.deepEqual(await counts(o),{tasks:1,observations:1,households:3}); // intentional stale cache
      visible(view,[[key,"retained_without_evidence",null]]);
      // Rebuild refreshes/removes now-sparse stale cached cohort, task remains adopted.
      assert.equal((await runSyntheticReview(gate,bp,now,payload)).created,0);
      assert.deepEqual(await counts(o),{tasks:1,observations:0,households:null});
      // SQL insert executes then fails before COMMIT. A second session waits on actual lock.
      await reset(o);
      const inserted=barrier();
      const p1=runSyntheticReview(gate,adapter(a,{afterSQL:async(sql,r)=>{
        if(sql.startsWith("INSERT INTO daily_learning_tasks")&&r.rows.length){
          inserted.entered.resolve();await deadline(inserted.go.promise,"post-insert fault barrier",4000);
          throw Error("synthetic post-insert failure");
        }
      }}),now,payload);
      p1.catch(()=>{});
      let p2;
      try {
        await deadline(inserted.entered.promise,"post-insert barrier");
        assert.deepEqual(await counts(o),{tasks:0,observations:0,households:null},"uncommitted insert invisible");
        p2=runSyntheticReview(gate,bp,now,payload);p2.catch(()=>{});
        await blocked(o,a,b);
      }finally{
        inserted.go.resolve();
        await Promise.allSettled(p2?[p1,p2]:[p1]);
      }
      await assert.rejects(p1,/synthetic post-insert failure/);
      assert.equal((await p2).created,1);
      assert.deepEqual(await counts(o),{tasks:1,observations:1,households:3});
      assert.equal((await runSyntheticReview(gate,ap,now,payload)).created,0);
      // Actual withdrawal must commit even when an independent reader holds optional lock.
      await reset(o);for(const id of ids.slice(0,3))await o.query("INSERT INTO daily_learning_choices(account_id,wording_version,chosen_by,owner_epoch,consent_epoch,chosen_at) SELECT household_id,'daily-v1',user_id,daily_learning_role_epoch,gen_random_uuid(),'2027-01-02T00:00:00Z' FROM household_members WHERE household_id=$1 AND role='owner'",[id]);
      const withdrawScope={current:()=>true};await rebuildDailyLearning(ap,true,now,[],withdrawScope);
      const withdrawHold=barrier();const withdrawing=readDailyLearningQueue(adapter(a,{hold:withdrawHold}),true,now,withdrawScope);withdrawing.catch(()=>{});
      try{
        await deadline(withdrawHold.entered.promise,"withdrawal held reader");
        assert.equal(await deadline(setDailyChoice(ids[0],ids[3],false,"daily-v1",bp),"withdrawal independent of daily lock"),true);
        assert.equal((await o.query("SELECT 1 FROM daily_learning_choices WHERE account_id=$1",[ids[0]])).rowCount,0);
        assert.deepEqual(await counts(o),{tasks:1,observations:1,households:3});
      }finally{withdrawHold.go.resolve();await Promise.allSettled([withdrawing]);}
      visible(await withdrawing,[]);
      // Actual production-scope fallback: a family-member erasure cannot wait for the optional global lock.
      // Durable deletion request invalidates its cohort even while stale count is cached and first reader holds lock.
      await reset(o);
      for(const id of ids.slice(0,3))await o.query("INSERT INTO daily_learning_choices(account_id,wording_version,chosen_by,owner_epoch,consent_epoch,chosen_at) SELECT household_id,'daily-v1',user_id,daily_learning_role_epoch,gen_random_uuid(),'2027-01-02T00:00:00Z' FROM household_members WHERE household_id=$1 AND role='owner'",[id]);
      const scope={current:()=>true};
      assert.equal((await rebuildDailyLearning(ap,true,now,[],scope)).created,1);
      const readerHold=barrier();
      const reading=readDailyLearningQueue(adapter(a,{hold:readerHold}),true,now,scope);reading.catch(()=>{});
      try{
        await deadline(readerHold.entered.promise,"scoped reader advisory lock");
        await b.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        try{
          assert.equal(await lockDailyLearningErasure(b,true),false,"mandatory deletion must not queue behind nightly lock");
          await b.query("INSERT INTO deletion_requests VALUES($1,'family_member','permanently_deleted','2027-01-02T15:45:00Z','2027-01-02T15:50:00Z')",[ids[0]]);
          await b.query("COMMIT");
        }catch(error){await b.query("ROLLBACK");throw error;}
        assert.deepEqual(await counts(o),{tasks:1,observations:1,households:3},"stale cache deliberately retained");
      }finally{readerHold.go.resolve();await Promise.allSettled([reading]);}
      visible(await reading,[]);
      visible(await readDailyLearningQueue(bp,true,now,scope),[]);
      assert.equal((await rebuildDailyLearning(ap,true,now,[],scope)).created,0);
      assert.deepEqual(await counts(o),{tasks:1,observations:0,households:null});
      // If deletion commits after one day has already been read, final valid-choice recount discards an in-flight view.
      await reset(o);for(const id of ids.slice(0,3))await o.query("INSERT INTO daily_learning_choices(account_id,wording_version,chosen_by,owner_epoch,consent_epoch,chosen_at) SELECT household_id,'daily-v1',user_id,daily_learning_role_epoch,gen_random_uuid(),'2027-01-02T00:00:00Z' FROM household_members WHERE household_id=$1 AND role='owner'",[id]);
      await rebuildDailyLearning(ap,true,now,[],scope);
      const midway=barrier();let paused=false;
      const inflight=readDailyLearningQueue(adapter(a,{afterSQL:async(sql)=>{if(!paused&&sql.startsWith("WITH bounds")){paused=true;midway.entered.resolve();await deadline(midway.go.promise,"mid-read deletion");}}}),true,now,scope);inflight.catch(()=>{});
      try{await deadline(midway.entered.promise,"first day aggregated");
        await b.query("BEGIN");
        try{
          await b.query("DELETE FROM daily_learning_choices WHERE account_id=$1",[ids[0]]);
          await b.query("INSERT INTO daily_learning_choices(account_id,wording_version,chosen_by,owner_epoch,consent_epoch,chosen_at) SELECT household_id,'daily-v1',user_id,daily_learning_role_epoch,gen_random_uuid(),'2027-01-02T00:00:00Z' FROM household_members WHERE household_id=$1 AND role='owner'",[ids[3]]);
          await b.query("COMMIT");
        }catch(e){await b.query("ROLLBACK");throw e;}
        assert.equal((await o.query("SELECT count(*)::int AS n FROM daily_learning_choices")).rows[0].n,3,"equal-count choice churn");
      }
      finally{midway.go.resolve();await Promise.allSettled([inflight]);}
      assert.deepEqual(await inflight,{status:"unavailable"});
      visible(await readDailyLearningQueue(bp,true,now,scope),[]);
      // Missing source makes stale task evidence unavailable, never exposes cache.
      await o.query("ALTER TABLE input_outcomes RENAME TO unavailable_source");
      assert.deepEqual(await readDailyLearningQueue(ap,true,now),{status:"unavailable"});
      assert.deepEqual(await runSyntheticReview(gate,bp,now,payload),{status:"unavailable"});
    }finally{
      // Release each reserved session even if another acquire/release failed. Destroy rather than re-use.
      try{a?.release(true);}finally{try{b?.release(true);}finally{o?.release(true);}}
    }
  });
});
