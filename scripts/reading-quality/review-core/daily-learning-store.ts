/** Review-only daily job store. Called in an authorized internal service transaction, never a browser route.
 * Group counts in DB; no per-household rows, arbitrary text, raw documents or reports read here.
 * Do NOT register in production or create tables automatically until disclosure, Security + QA and owner release approval.
 */
import { buildDailyTasks, DAILY_RULES, dueSingaporeDays, MAX_NEW_TASKS, taskVisibility, type TaskState, type Aggregate } from "./daily-learning";
export type DailyDb = { query: <T = Record<string,unknown>>(sql:string, values?:unknown[])=>Promise<{rows:T[]}> };
export type DailyPool = { connect:()=>Promise<DailyDb & {release:()=>void}> };
const lockMarker=Symbol("daily-learning-transaction");
export const DAILY_REVIEW_WALL_BUDGET_MS=25000;
// Only app-owned approval gate can supply a current scoped reader. Prior isolated fixture calls are test-only.
export type DailyScope = { current:()=>boolean };
/** A durable real lifecycle request is authoritative even when optional erasure lock/cleanup cannot run.
 * A new request (including a conservatively held/failed request) excludes older cohort consent; pending retries cannot
 * be re-enabled. No resource or actor IDs leave the database. This uses the actual coordinator ledger. */
export const DAILY_CHOICE_VALID_SQL = `ch.wording_version='daily-v1' AND ch.consent_epoch IS NOT NULL AND EXISTS(SELECT 1 FROM accounts ca WHERE ca.id=ch.account_id AND ca.lifecycle_state='active')
 AND EXISTS(SELECT 1 FROM household_members cm WHERE cm.household_id=ch.account_id AND cm.user_id=ch.chosen_by AND cm.role='owner' AND cm.daily_learning_role_epoch=ch.owner_epoch)
 AND NOT EXISTS(
 SELECT 1 FROM deletion_requests d WHERE d.account_id=ch.account_id AND d.resource_type IN
 (\'policy_document\',\'policy\',\'claim_evidence\',\'family_member\',\'household_member\',\'household_leave\',\'household\')
 AND (d.requested_at>=ch.chosen_at OR d.updated_at>=ch.chosen_at OR d.lifecycle_state IN (\'pending_deletion\',\'failed_recoverable\'))) `;
export type DailyLock = { db: DailyDb; [lockMarker]: true };

/** For an existing lifecycle transaction: call before source changes, then clear evidence using the same lock before commit.
 * This must be a checked-out READ COMMITTED connection, never pool.query or repeatable-read snapshot from before lock.
 */
export async function lockDailyLearningTransaction(db: DailyDb): Promise<DailyLock> {
  await db.query("SELECT pg_advisory_xact_lock(73499412)");
  return {db,[lockMarker]:true};
}
/** Bounded shared transaction. Errors roll back and propagate to the durable job for a safe retry. */
export async function withDailyLearningTransaction<T>(pool:DailyPool, work:(lock:DailyLock)=>Promise<T>):Promise<T>{
  const client=await pool.connect();
  const deadline=Date.now()+DAILY_REVIEW_WALL_BUDGET_MS;
  const checkDeadline=()=>{if(Date.now()>=deadline)throw Error("daily learning budget elapsed");};
  const bounded:DailyDb={query:async<T>(sql:string,values:unknown[]=[])=>{checkDeadline();return client.query<T>(sql,values);}};
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL statement_timeout='5s'");
    const lock=await lockDailyLearningTransaction(bounded);
    const result=await work(lock);
    checkDeadline();
    await client.query("COMMIT");
    return result;
  } catch(error) { await client.query("ROLLBACK").catch(()=>undefined); throw error; }
  finally {client.release();}
}

export async function collectDailyCounts(lock: DailyLock, day: string, scope?:DailyScope): Promise<Aggregate[]> {
  const db=lock.db;
  const inputKeys=Object.keys(DAILY_RULES).filter(k=>DAILY_RULES[k].source==="input_events");
  const snapshotKeys=Object.keys(DAILY_RULES).filter(k=>DAILY_RULES[k].source==="latest_document_snapshot");
  const {rows}=await db.query<Aggregate>(
    `WITH bounds AS (
      SELECT $1::date::timestamp AT TIME ZONE 'Asia/Singapore' AS lo,
             ($1::date+1)::timestamp AT TIME ZONE 'Asia/Singapore' AS hi
    ), day_inputs AS (
      SELECT o.account_id,o.input,o.place,o.outcome,o.problems
      FROM ${scope ? "(SELECT account_id,input,place,outcome,problems,created_at FROM input_outcomes UNION ALL SELECT account_id,'guided_lookup','guided',outcome,ARRAY[]::text[],created_at FROM daily_learning_guided_events)" : "input_outcomes"} o
      JOIN accounts a ON a.id=o.account_id AND a.lifecycle_state='active', bounds b
      WHERE o.created_at>=b.lo AND o.created_at<b.hi
        ${scope ? `AND EXISTS(SELECT 1 FROM daily_learning_choices ch WHERE ch.account_id=o.account_id AND ${DAILY_CHOICE_VALID_SQL} AND ch.chosen_at<=o.created_at)` : ""}
        AND (
          (o.input='question' AND o.place='ask' AND o.outcome IN ('answered','not_found','asked_back','refused','failed'))
          OR (o.input='guided_lookup' AND o.place='guided' AND o.outcome IN ('answered','unknown','conflict','citation_held','failed'))
          OR (o.input='document' AND o.place IN ('upload','reread') AND o.outcome IN ('refused','failed'))
          OR (o.input='claim_paper' AND o.place='evidence' AND o.outcome IN ('saved','refused','failed'))
          OR (o.input='detail' AND o.place IN ('family','household','renewal') AND o.outcome IN ('saved','refused','failed'))
          OR (o.input='correction' AND o.place IN ('family','household','benefit','figure','cover','person','document','renewal')
            AND o.outcome IN ('saved','refused','failed'))
        )
    ), input_candidates AS (
      SELECT account_id,input,input||'.'||place||'.'||outcome AS key FROM day_inputs
      UNION ALL
      SELECT i.account_id,i.input,'answer.'||p AS key FROM day_inputs i,
        LATERAL (SELECT DISTINCT unnest(i.problems) AS p) x WHERE i.input='question' AND i.outcome IN ('answered','not_found','asked_back')
    ), input_totals AS (SELECT input,count(*)::int AS denominator FROM day_inputs GROUP BY input),
    input_counts AS (
      SELECT c.key,'input_events' AS source,count(DISTINCT c.account_id)::int AS households,count(*)::int AS times,t.denominator
      FROM input_candidates c JOIN input_totals t ON c.input=t.input
      WHERE c.key=ANY($2::text[]) GROUP BY c.key,t.denominator HAVING count(DISTINCT c.account_id)>=3
    ), cards AS (
      SELECT c.account_id,c.problems FROM reading_report_cards c
      JOIN policies p ON p.id=c.policy_id AND p.account_id=c.account_id AND p.lifecycle_state='active' AND p.superseded_at IS NULL
      JOIN accounts a ON a.id=c.account_id AND a.lifecycle_state='active', bounds b
      WHERE c.read_at>=b.lo AND c.read_at<b.hi
        ${scope ? `AND EXISTS(SELECT 1 FROM daily_learning_choices ch WHERE ch.account_id=c.account_id AND ${DAILY_CHOICE_VALID_SQL} AND ch.chosen_at<=c.read_at)` : ""}
    ), snapshot_counts AS (
      SELECT 'reading.'||x.p AS key,'latest_document_snapshot' AS source,count(DISTINCT c.account_id)::int AS households,
        count(*)::int AS times,(SELECT count(*)::int FROM cards) AS denominator
      FROM cards c,LATERAL (SELECT DISTINCT unnest(c.problems) AS p) x
      WHERE 'reading.'||x.p=ANY($3::text[]) GROUP BY x.p HAVING count(DISTINCT c.account_id)>=3
    ) SELECT * FROM input_counts UNION ALL SELECT * FROM snapshot_counts`,
    [day,inputKeys,snapshotKeys]);
  return rows;
}

/** Run inside ONE transaction; absence of source/queue tables means not observed, not zero.
 * Serialized across all review days; replay only refreshes observations, never reopens/duplicates tasks.
 */
/** Private ephemeral exact set; never stored, logged or sent to UI. A same-size swap is not stable. */
async function approvedChoiceSnapshot(db:DailyDb){
  const result=await db.query<{account_id:string;chosen_by:string;owner_epoch:string;consent_epoch:string;chosen_at:string}>(`SELECT ch.account_id::text,ch.chosen_by::text,ch.owner_epoch::text,ch.consent_epoch::text,ch.chosen_at::text
    FROM daily_learning_choices ch WHERE ${DAILY_CHOICE_VALID_SQL} ORDER BY ch.account_id`);
  return JSON.stringify(result.rows.map(r=>[r.account_id,r.chosen_by,r.owner_epoch,r.consent_epoch,r.chosen_at]));
}
const DAILY_PRIVATE_TABLES=["daily_learning_choices","daily_learning_guided_events","daily_learning_observations","daily_learning_tasks"];
/** Required only for the real scoped engine; fail closed on effective inherited/table/column ACL drift or missing restrictive deny. */
export async function dailyScopedSourcesReady(db:DailyDb){
  const required=["accounts","household_members","deletion_requests","input_outcomes","reading_report_cards",...DAILY_PRIVATE_TABLES];
  const present=await db.query<{ready:boolean}>("SELECT bool_and(to_regclass('public.'||t) IS NOT NULL) AS ready FROM unnest($1::text[]) t",[required]);
  if(present.rows[0]?.ready!==true)return false;
  const acl=await db.query<{ready:boolean}>(`SELECT NOT EXISTS(
    SELECT 1 FROM pg_roles r CROSS JOIN unnest($1::text[]) t
    WHERE r.rolname IN ('anon','authenticated') AND
      (has_table_privilege(r.oid,to_regclass('public.'||t),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
       OR has_any_column_privilege(r.oid,to_regclass('public.'||t),'SELECT,INSERT,UPDATE,REFERENCES'))
    ) AND NOT EXISTS(
      SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace
      WHERE ns.nspname='public' AND c.relname=ANY($1::text[]) AND
       (NOT c.relrowsecurity OR NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid AND NOT p.polpermissive
         AND p.polcmd='*' AND p.polroles=ARRAY[0]::oid[] AND pg_get_expr(p.polqual,p.polrelid)='false'
         AND pg_get_expr(p.polwithcheck,p.polrelid)='false'))
    ) AND EXISTS(SELECT 1 FROM pg_trigger g JOIN pg_proc pr ON pr.oid=g.tgfoid
      WHERE g.tgrelid=to_regclass('public.household_members') AND g.tgname='daily_learning_membership_epoch'
      AND g.tgtype=23 AND g.tgenabled IN ('O','A') AND NOT g.tgisinternal AND NOT pr.prosecdef
      AND g.tgfoid=to_regprocedure('public.daily_learning_membership_epoch()')) AS ready`,[DAILY_PRIVATE_TABLES]);
  return acl.rows[0]?.ready===true;
}
async function rebuildLocked(lock: DailyLock, now: Date, registeredFixKeys: readonly string[] = [], scope?:DailyScope) {
  const db=lock.db;
  const present=await db.query<{ready:boolean}>(
    `SELECT bool_and(to_regclass('public.'||t) IS NOT NULL) AS ready FROM unnest(ARRAY[
       'input_outcomes','reading_report_cards','daily_learning_observations','daily_learning_tasks'${scope ? ", 'daily_learning_choices','daily_learning_guided_events','deletion_requests'" : ""}]) t`);
  if (!present.rows[0]?.ready || (scope&&!await dailyScopedSourcesReady(db))) return {status:"unavailable" as const};
  const initialChoices=scope?await approvedChoiceSnapshot(db):null;
  const days=dueSingaporeDays(now);
  const allocation=await db.query<{n:number}>("SELECT count(*)::int AS n FROM daily_learning_tasks WHERE allocated_day=$1::date",[days[0]]);
  let globalRemaining=Math.max(0,MAX_NEW_TASKS-(allocation.rows[0]?.n??0));
  let created=0;
  for (const day of days) {
    const raw=await collectDailyCounts(lock,day,scope);
    const existing=await db.query<{problem_key:string;created_day:string}>("SELECT problem_key,created_day::text AS created_day FROM daily_learning_tasks");
    const tracked=[...registeredFixKeys,...existing.rows.map(r=>r.problem_key)];
    const remaining=Math.max(0,Math.min(globalRemaining,MAX_NEW_TASKS-existing.rows.filter(r=>r.created_day===day).length));
    const plan=buildDailyTasks(day,raw,tracked,remaining);
    // Recompute only the closed-day cohort. Deleted/sparse or now-missing codes lose their stored count.
    await db.query("DELETE FROM daily_learning_observations WHERE review_day=$1::date AND NOT(problem_key=ANY($2::text[]))",
      [day,plan.eligible.map(r=>r.key)]);
    // One bounded bulk upsert per day, explicit count/code projection only.
    if(plan.eligible.length)await db.query(
      `INSERT INTO daily_learning_observations(review_day,problem_key,source,households,times,denominator,evidence_version)
        SELECT $1::date,x.key,x.source,x.households,x.times,x.denominator,'daily-v1'
        FROM jsonb_to_recordset($2::jsonb) AS x(key text,source text,households integer,times integer,denominator integer)
        ON CONFLICT(review_day,problem_key) DO UPDATE SET source=EXCLUDED.source,households=EXCLUDED.households,times=EXCLUDED.times,
          denominator=EXCLUDED.denominator,evidence_version=EXCLUDED.evidence_version`,
      [day,JSON.stringify(plan.eligible.map(t=>({key:t.key,source:t.source,households:t.households,times:t.times,denominator:t.denominator})))]);
    for(const task of plan.selected) {
      const r=await db.query("INSERT INTO daily_learning_tasks(problem_key,created_day,allocated_day,area,severity) VALUES($1,$2::date,$3::date,$4,$5) ON CONFLICT(problem_key) DO NOTHING RETURNING problem_key",
        [task.key,day,days[0],task.area,task.severity]);
      created+=r.rows.length;
      globalRemaining-=r.rows.length;
    }
  }
  // No long-lived household counts. Generic already adopted engineering tasks can remain;
  // queue renderer must hide unreviewed found tasks lacking a current qualifying observation.
  await db.query("DELETE FROM daily_learning_observations WHERE review_day<$1::date",[days.at(-1)]);
  if(scope&&await approvedChoiceSnapshot(db)!==initialChoices)throw Error("Daily choices changed during review");
  return {status:"built" as const,created,days};
}

/** Public-to-service entry only. Approved recording/disclosure gate must be independently verified by caller.
 * A disabled recorder never locks or queries data. Caller reports failed/unavailable evidence honestly.
 */
export async function rebuildDailyLearning(pool:DailyPool, approved:boolean, now: Date, registeredFixKeys:readonly string[]=[],scope?:DailyScope){
  if(!approved||(!scope&&process.env.NODE_ENV!=="test"))return {status:"disabled" as const};
  return withDailyLearningTransaction(pool,async lock=>{
    if(scope&&!scope.current())return {status:"disabled" as const};
    return rebuildLocked(lock,now,registeredFixKeys,scope);
  });
}

/** Invoke within approved household/document/feedback erasure flow before acknowledgement to avoid stale cached counts.
 * No household identifiers retained in queue, so conservatively clear all counts; next trusted rebuild recomputes.
 */
export async function clearDailyLearningEvidence(lock: DailyLock) {
  const db=lock.db;
  const r=await db.query<{present:boolean}>("SELECT to_regclass('public.daily_learning_observations') IS NOT NULL AS present");
  if(!r.rows[0]?.present) return;
  await db.query("DELETE FROM daily_learning_observations");
}

/** Operator-only read boundary; caller must enforce admin authorization and approved recording gate.
 * Project fields explicitly even though SQL restricts keys. Never render sparse, stale or unknown evidence.
 */
export async function readDailyLearningQueue(pool:DailyPool, approved:boolean, now:Date, scope?:DailyScope){
  if(!approved||(!scope&&process.env.NODE_ENV!=="test"))return {status:"disabled" as const};
  return withDailyLearningTransaction(pool,async lock=>{
    const db=lock.db;
    if(scope&&!scope.current())return {status:"disabled" as const};
    const present=await db.query<{ready:boolean}>(
      `SELECT bool_and(to_regclass('public.'||t) IS NOT NULL) AS ready FROM unnest(ARRAY['input_outcomes','reading_report_cards','daily_learning_tasks','daily_learning_observations'${scope ? ", 'daily_learning_choices','daily_learning_guided_events','deletion_requests'" : ""}]) t`);
    if(!present.rows[0]?.ready||(scope&&!await dailyScopedSourcesReady(db)))return {status:"unavailable" as const};
    const initialChoices=scope?await approvedChoiceSnapshot(db):null;
    const days=dueSingaporeDays(now);
    // Do not trust cached daily observations at render time. Recompute current qualifying aggregates from
    // the authoritative source under this same lock. An optional cache-clear failure cannot re-expose
    // stale household counts after source erasure; if source query fails, the caller gets unavailable.
    const evidenceByKey=new Map<string,{day:string;source:Aggregate["source"];households:number;times:number;denominator:number}>();
    for(const day of days) {
      const plan=buildDailyTasks(day,await collectDailyCounts(lock,day,scope),[],0);
      for(const t of plan.eligible) if(!evidenceByKey.has(t.key))evidenceByKey.set(t.key,{day,source:t.source,households:t.households,times:t.times,denominator:t.denominator});
    }
    const {rows}=await db.query<{problem_key:string;state:TaskState;reviewed_through_day:string|null}>(
      "SELECT problem_key,state,reviewed_through_day::text FROM daily_learning_tasks WHERE problem_key=ANY($1::text[])",[Object.keys(DAILY_RULES)]);
    const allowedStates:readonly TaskState[]=["found","fixing","ready_for_qa","live","settled"];
    const tasks=rows.flatMap(row=>{
      if(!Object.prototype.hasOwnProperty.call(DAILY_RULES,row.problem_key)||!allowedStates.includes(row.state))return [];
      const rule=DAILY_RULES[row.problem_key];
      const evidence=evidenceByKey.get(row.problem_key)??null;
      const visibility=taskVisibility(row.state,evidence?.day??null,row.reviewed_through_day,days);
      return visibility==="hidden"?[]:[{key:row.problem_key,state:row.state,area:rule.area,severity:rule.severity,reproduce:rule.reproduce,accept:rule.accept,visibility,evidence}];
    });
    if(scope&&await approvedChoiceSnapshot(db)!==initialChoices)return {status:"unavailable" as const};
    return {status:"ready" as const,tasks};
  });
}
