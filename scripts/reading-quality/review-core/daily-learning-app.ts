/** Server-only app integration. No release, schedule, disclosure or recording is enabled by this source. */
import { pool } from "@/lib/db/client";
import { dailyLearningEnabled } from "./daily-learning-gate";
import { enqueueJob, type BackgroundJobRow } from "@/lib/jobs/queue";
import { dueSingaporeDays } from "./daily-learning";
import { rebuildDailyLearning,readDailyLearningQueue,withDailyLearningTransaction,clearDailyLearningEvidence,lockDailyLearningTransaction,dailyScopedSourcesReady,DAILY_CHOICE_VALID_SQL,type DailyPool,type DailyDb } from "./daily-learning-store";
import { PROBLEM_FIXES } from "@/lib/inputs/fixes";
import type { QueryResultRow } from "pg";

export const DAILY_WORDING_VERSION="daily-v1";
export const DAILY_LEARNING_JOB_TYPE="daily_learning_review";
// Effective disclosure gate checked inside every build and read transaction via current().
const scope={current:()=>dailyLearningEnabled()};
const dailyPool:DailyPool={connect:async()=>{
 const client=await pool.connect();
 return {query:async<T>(sql:string,params:unknown[]=[])=>({rows:(await client.query<QueryResultRow>(sql,params)).rows as T[]}),release:()=>client.release()};
}};
/** Choice reads/withdrawal and admission metadata cannot wait on the optional nightly advisory lock. */
async function withChoiceTransaction<T>(dbPool:DailyPool,work:(db:DailyDb)=>Promise<T>):Promise<T>{
 const client=await dbPool.connect();
 try{
  await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  await client.query("SET LOCAL lock_timeout='2s'");
  await client.query("SET LOCAL statement_timeout='2s'");
  const result=await work(client);await client.query("COMMIT");return result;
 }catch(error){await client.query("ROLLBACK").catch(()=>undefined);throw error;}finally{client.release();}
}
const ready=dailyScopedSourcesReady;
export async function enqueueDailyLearningDue(now=new Date(),catchup=false){
 if(!dailyLearningEnabled())return {status:"disabled" as const};
 // No source data read by due check; tables and explicit gate must be present.
 const ok=await withChoiceTransaction(dailyPool,db=>scope.current()?ready(db):Promise.resolve(false));
 if(!ok)return {status:"unavailable" as const};
 const reviewDay=dueSingaporeDays(now)[0];
 const idempotencyKey=(catchup?"daily-learning-catchup:":"daily-learning:")+reviewDay;
 const job=await enqueueJob(pool,{jobType:DAILY_LEARNING_JOB_TYPE,idempotencyKey,payload:{reviewDay},maxAttempts:3,accountId:null});
 return {status:"queued" as const,created:job.created};
}
export async function processDailyLearningJob(job:BackgroundJobRow,now=new Date()){
 if(!dailyLearningEnabled())return;
 const payload=job.payload as Record<string,unknown>|null;
 if(job.job_type!==DAILY_LEARNING_JOB_TYPE||job.account_id!==null||!payload||Object.keys(payload).length!==1||
    typeof payload.reviewDay!=="string"||![`daily-learning:${payload.reviewDay}`,`daily-learning-catchup:${payload.reviewDay}`].includes(job.idempotency_key))throw Error("Invalid daily review job");
 if(!dueSingaporeDays(now).includes(payload.reviewDay))return; // stale durable job; next due/catchup covers bounded days
 const result=await rebuildDailyLearning(dailyPool,true,now,PROBLEM_FIXES.map(f=>f.problem),scope);
 if(result.status==="unavailable")throw Error("Daily review unavailable");
}
export async function dailyBacklog(now=new Date()){
 if(!dailyLearningEnabled())return {status:"disabled" as const};
 try {return await readDailyLearningQueue(dailyPool,true,now,scope);}
 catch{return {status:"unavailable" as const};}
}
export type GuidedRecordedOutcome="answered"|"unknown"|"unavailable"|"failed";
export type DailyGuidedAdmission={accountId:string;actorId:string;actorEpoch:string;consentEpoch:string;observedAt:string};
/** Capture before admitted lookup. This token is server-only memory, never a client payload or retained actor ID. */
export async function readGuidedAdmission(db:DailyDb,accountId:string,actorId:string):Promise<DailyGuidedAdmission|null>{
 const r=await db.query<{actor_epoch:string;consent_epoch:string;observed_at:string}>(`SELECT m.daily_learning_role_epoch::text AS actor_epoch,ch.consent_epoch::text,clock_timestamp()::text AS observed_at
 FROM daily_learning_choices ch JOIN household_members m ON m.household_id=ch.account_id
 WHERE ch.account_id=$1 AND m.user_id=$2 AND ch.chosen_at<=clock_timestamp() AND ${DAILY_CHOICE_VALID_SQL}`,[accountId,actorId]);
 const row=r.rows[0];return row?{accountId,actorId,actorEpoch:row.actor_epoch,consentEpoch:row.consent_epoch,observedAt:row.observed_at}:null;
}
export async function captureDailyGuidedAdmission(accountId:string,actorId:string):Promise<DailyGuidedAdmission|null>{
 if(!dailyLearningEnabled())return null;
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  // Bounded user-visible wait; a timed-out read may finish, but its result is discarded and cannot write.
  return await Promise.race([withChoiceTransaction(dailyPool,async db=>scope.current()&&await ready(db)?readGuidedAdmission(db,accountId,actorId):null),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),750)})]);
 }catch{return null;}finally{if(timer)clearTimeout(timer);}
}
/** No raw response or actor ID is retained. Same valid choice/membership epoch and observed server time are rechecked. */
export async function insertGuidedAdmission(db:DailyDb,admission:DailyGuidedAdmission,outcome:GuidedRecordedOutcome){
 if(!["answered","unknown","unavailable","failed"].includes(outcome))return false;
 const written=await db.query(`INSERT INTO daily_learning_guided_events(account_id,outcome,created_at)
 SELECT ch.account_id,$2,$5::timestamptz FROM daily_learning_choices ch
 JOIN household_members m ON m.household_id=ch.account_id AND m.user_id=$3 AND m.daily_learning_role_epoch=$4
 WHERE ch.account_id=$1 AND ch.consent_epoch=$6 AND ch.chosen_at<=$5::timestamptz
 AND $5::timestamptz<=clock_timestamp() AND ${DAILY_CHOICE_VALID_SQL} RETURNING id`,
 [admission.accountId,outcome,admission.actorId,admission.actorEpoch,admission.observedAt,admission.consentEpoch]);
 return written.rows.length===1;
}
export async function recordDailyGuided(admission:DailyGuidedAdmission,outcome:GuidedRecordedOutcome){
 if(!dailyLearningEnabled())return;
 try{await withDailyLearningTransaction(dailyPool,async lock=>{if(scope.current()&&await ready(lock.db))await insertGuidedAdmission(lock.db,admission,outcome);});}
 catch{/* optional telemetry never changes product answer */}
}
async function currentOwner(db:DailyDb,accountId:string,userId:string){
 const r=await db.query("SELECT 1 FROM household_members m JOIN accounts a ON a.id=m.household_id AND a.lifecycle_state='active' WHERE m.household_id=$1 AND m.user_id=$2 AND m.role='owner' FOR SHARE OF m",[accountId,userId]);
 return r.rows.length===1;
}
const emptyChoice={offered:false,enabled:false,stored:false,version:DAILY_WORDING_VERSION};
export async function getDailyChoice(accountId:string,userId:string,dbPool:DailyPool=dailyPool){
 return withChoiceTransaction(dbPool,async db=>{
  if(!await currentOwner(db,accountId,userId))return emptyChoice;
  const present=await db.query<{present:boolean}>("SELECT to_regclass('public.daily_learning_choices') IS NOT NULL AS present");
  if(!present.rows[0]?.present)return emptyChoice;
  // Even if the ledger/owner epoch/ACL is not ready, an existing row must still be withdrawable.
  const r=await db.query<{stored:boolean}>("SELECT EXISTS(SELECT 1 FROM daily_learning_choices WHERE account_id=$1) AS stored",[accountId]);
  const stored=r.rows[0]?.stored===true;
  await db.query("SAVEPOINT daily_choice_read");
  try{
   const offered=scope.current()&&await ready(db);
   const valid=offered?await db.query<{enabled:boolean}>(`SELECT EXISTS(SELECT 1 FROM daily_learning_choices ch WHERE ch.account_id=$1 AND ${DAILY_CHOICE_VALID_SQL}) AS enabled`,[accountId]):{rows:[]};
   await db.query("RELEASE SAVEPOINT daily_choice_read");
   return {stored,offered,enabled:valid.rows[0]?.enabled===true,version:DAILY_WORDING_VERSION};
  }catch{await db.query("ROLLBACK TO SAVEPOINT daily_choice_read");await db.query("RELEASE SAVEPOINT daily_choice_read");return {...emptyChoice,stored};}
 });
}
export async function setDailyChoice(accountId:string,userId:string,share:boolean,version:string,dbPool:DailyPool=dailyPool){
 if(share){
  if(!dailyLearningEnabled()||version!==DAILY_WORDING_VERSION)return false;
  return withDailyLearningTransaction(dbPool,async lock=>{
   const db=lock.db;if(!await currentOwner(db,accountId,userId)||!scope.current()||!await ready(db))return false;
   const pending=await db.query("SELECT 1 FROM deletion_requests WHERE account_id=$1 AND resource_type IN ('policy_document','policy','claim_evidence','family_member','household_member','household_leave','household') AND lifecycle_state IN ('pending_deletion','failed_recoverable') LIMIT 1",[accountId]);
   if(pending.rows.length)return false;
   await db.query(`INSERT INTO daily_learning_choices AS ch(account_id,wording_version,chosen_by,owner_epoch,consent_epoch,chosen_at)
     SELECT a.id,$2,m.user_id,m.daily_learning_role_epoch,gen_random_uuid(),clock_timestamp()
     FROM accounts a JOIN household_members m ON m.household_id=a.id AND m.user_id=$3 AND m.role='owner'
     WHERE a.id=$1 AND a.lifecycle_state='active'
     ON CONFLICT(account_id) DO UPDATE SET wording_version=EXCLUDED.wording_version,chosen_by=EXCLUDED.chosen_by,owner_epoch=EXCLUDED.owner_epoch,consent_epoch=EXCLUDED.consent_epoch,chosen_at=EXCLUDED.chosen_at
     WHERE NOT (${DAILY_CHOICE_VALID_SQL}) RETURNING account_id`,[accountId,version,userId]);
   const confirmed=await db.query(`SELECT 1 FROM daily_learning_choices ch WHERE ch.account_id=$1 AND ${DAILY_CHOICE_VALID_SQL}`,[accountId]);return confirmed.rows.length===1;
  });
 }
 // Authoritative consent delete is independent of optional advisory lock. Return only after commit; errors propagate.
 return withChoiceTransaction(dbPool,async db=>{
  if(!await currentOwner(db,accountId,userId))return false;
  const present=await db.query<{present:boolean}>("SELECT to_regclass('public.daily_learning_choices') IS NOT NULL AS present");
  if(!present.rows[0]?.present)return true;
  await db.query("DELETE FROM daily_learning_choices WHERE account_id=$1",[accountId]);
  await db.query("SAVEPOINT daily_choice_optional_cleanup");
  try{
   const available=await db.query<{locked:boolean}>("SELECT pg_try_advisory_xact_lock(73499412) AS locked");
   if(available.rows[0]?.locked){
    const guided=await db.query<{present:boolean}>("SELECT to_regclass('public.daily_learning_guided_events') IS NOT NULL AS present");
    if(guided.rows[0]?.present)await db.query("DELETE FROM daily_learning_guided_events WHERE account_id=$1",[accountId]);
    await clearDailyLearningEvidence(await lockDailyLearningTransaction(db));
   }
   await db.query("RELEASE SAVEPOINT daily_choice_optional_cleanup");
  }catch{await db.query("ROLLBACK TO SAVEPOINT daily_choice_optional_cleanup");await db.query("RELEASE SAVEPOINT daily_choice_optional_cleanup");}
  return true;
 });
}
export async function forgetDailyGuidedEvents(){
 // Retention is required even if the feature is later turned off; optional missing table is safe.
 try{await withDailyLearningTransaction(dailyPool,async lock=>{
  const present=await lock.db.query<{present:boolean}>("SELECT to_regclass('public.daily_learning_guided_events') IS NOT NULL AS present");
  if(present.rows[0]?.present){
   // Durable request exclusion remains true even if same-transaction optional cleanup could not acquire the lock.
   await lock.db.query(`DELETE FROM daily_learning_choices ch WHERE NOT (${DAILY_CHOICE_VALID_SQL})`);
   await lock.db.query(`DELETE FROM daily_learning_guided_events e WHERE created_at<now()-interval '180 days' OR NOT EXISTS(SELECT 1 FROM daily_learning_choices ch WHERE ch.account_id=e.account_id AND ${DAILY_CHOICE_VALID_SQL} AND ch.chosen_at<=e.created_at)`);
   await clearDailyLearningEvidence(lock);
  }
 });}catch{/* maintenance retries; no raw error */}
}
