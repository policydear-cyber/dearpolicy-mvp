/** Optional aggregate invalidation in the lifecycle caller's already checked-out READ COMMITTED transaction.
 * Never hold another pool connection. No change to core erasure rights if the optional recorder is missing/busy.
 */
import { dailyLearningEnabled } from "./daily-learning-gate";
type Db = {query:<T extends Record<string,unknown>>(sql:string,params?:unknown[])=>Promise<{rows:T[]}>};
async function optional(db:Db,fn:()=>Promise<boolean>){
 await db.query("SAVEPOINT daily_learning_erase");
 try{const result=await fn();await db.query("RELEASE SAVEPOINT daily_learning_erase");return result;}
 catch{await db.query("ROLLBACK TO SAVEPOINT daily_learning_erase");await db.query("RELEASE SAVEPOINT daily_learning_erase");return false;}
}
export async function lockDailyLearningErasure(db:Db,enabled=dailyLearningEnabled()){
 if(!enabled)return false;
 // Cheap deliberate try-lock: never queue mandatory erasure behind optional nightly reviewer.
 return optional(db,async()=> (await db.query<{locked:boolean}>("SELECT pg_try_advisory_xact_lock(73499412) AS locked")).rows[0]?.locked===true);
}
/** Actual content scrub's SERVICE transaction. RLS user transaction never reads/writes service tables.
 * No resource-linked guided data stored; conservatively erase household's recent guided signals on document erasure.
 * Read-through renderer recomputes from source if cache clear cannot run.
 */
export async function clearDailyLearningAfterScrub(db:Db,accountId:string,locked:boolean){
 return optional(db,async()=>{
  const r=await db.query<{guided:boolean;cached:boolean}>("SELECT to_regclass('public.daily_learning_guided_events') IS NOT NULL AS guided,to_regclass('public.daily_learning_observations') IS NOT NULL AS cached");
  if(r.rows[0]?.guided)await db.query("DELETE FROM daily_learning_guided_events WHERE account_id=$1",[accountId]);
  if(r.rows[0]?.cached&&locked)await db.query("DELETE FROM daily_learning_observations");
  return true;
 });
}
