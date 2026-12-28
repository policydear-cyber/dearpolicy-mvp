/** Inert review harness ONLY. Never imported by production routes or registered in PRODUCTION_JOB_TYPES.
 * Exercises the due-key/worker/maintenance contract against disposable stores, no external delivery.
 */
import { dueSingaporeDays, immediateSafetyTask } from "./review-core/daily-learning";
import { rebuildDailyLearning, type DailyPool } from "./review-core/daily-learning-store";
type Gate = { explicitSynthetic: boolean; environment: "test"|"production" };
export type SyntheticJob = { jobType:"daily_learning_review_test"; idempotencyKey:string; payload:{reviewDay:string} };
const allowed=(gate:Gate)=>gate.explicitSynthetic===true&&gate.environment==="test"&&process.env.NODE_ENV==="test";

export async function syntheticDueCheck(gate:Gate, now:Date, enqueue:(job:SyntheticJob)=>Promise<boolean>){
  if(!allowed(gate))return {status:"disabled" as const};
  const reviewDay=dueSingaporeDays(now)[0];
  const job:SyntheticJob={jobType:"daily_learning_review_test",idempotencyKey:"daily-learning-test:"+reviewDay,payload:{reviewDay}};
  return {status:"due" as const,created:await enqueue(job),key:job.idempotencyKey};
}
export async function runSyntheticReview(gate:Gate,pool:DailyPool,now:Date,payload:unknown){
  if(!allowed(gate))return {status:"disabled" as const};
  if(!payload||typeof payload!=="object"||Array.isArray(payload)||Object.keys(payload).length!==1||!("reviewDay" in payload)||
    typeof payload.reviewDay!=="string"||!dueSingaporeDays(now).includes(payload.reviewDay))return {status:"stale_or_invalid" as const};
  // Trusted actual now, not job payload, controls bounded late catch-up; repeated worker is idempotent.
  return rebuildDailyLearning(pool,true,now);
}
export async function syntheticMaintenanceCatchup(gate:Gate,pool:DailyPool,now:Date){
  return runSyntheticReview(gate,pool,now,{reviewDay:dueSingaporeDays(now)[0]});
}
export async function syntheticIncident(gate:Gate,verifiedCode:unknown,receive:(alert:NonNullable<ReturnType<typeof immediateSafetyTask>>)=>Promise<boolean>){
  if(!allowed(gate))return {status:"disabled" as const};
  const alert=immediateSafetyTask(verifiedCode);
  if(!alert)return {status:"not_incident" as const};
  return {status:await receive(alert)?"synthetic_acknowledged" as const:"synthetic_unacknowledged" as const};
}
