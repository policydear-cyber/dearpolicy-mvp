/**
 * Disposable synthetic production-topology restart rehearsal. No provider,
 * hosted environment or real data. Seeded leases simulate the instant after
 * an interrupted worker; this does not claim to kill an in-flight scan.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync, lstatSync, realpathSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Client } from "pg";

const BASE = "http://127.0.0.1:3100", FAKE = "http://127.0.0.1:4010";
const ROOT = path.resolve(".topology-storage");
type Seed = { household: string; docs: Record<"clean"|"infected"|"deleted", { policyId:string; sha256:string }> };
type Stats = { submissions:number; submittedSha256:string[] };
type Job = { id:string; status:string; attempt_count:number; lease_owner:string|null; lease_expires_at:Date|null; available_at:Date };
type Batch = { ok:boolean; claimed:number; recoveredLeases:number; deadLetteredLeases:number };

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? "";
  const u = new URL(dbUrl);
  assert.ok(u.protocol==="postgresql:" && u.hostname==="localhost" && u.port==="5432" && u.pathname==="/dearpolicy" && u.username==="dearpolicy" && u.password==="dearpolicy" && !u.search && !u.hash, "disposable topology DB only");
  assert.ok(process.env.NODE_ENV==="production" && process.env.DEARPOLICY_LOCAL_PRODUCTION_PROOF==="synthetic-topology" && process.env.STORAGE_DRIVER==="local" && process.env.LOCAL_STORAGE_DIR===ROOT && process.env.VIRUSTOTAL_API_BASE_URL===FAKE+"/vt" && process.env.VIRUSTOTAL_API_KEY==="synthetic-topology-virustotal-key" && process.env.VIRUSTOTAL_UPLOAD_FILES==="true" && process.env.SUPABASE_URL===FAKE+"/synthetic-supabase" && process.env.SUPABASE_SERVICE_ROLE_KEY==="synthetic-topology-service-role" && process.env.SUPABASE_ANON_KEY==="synthetic-topology-anon" && process.env.TELEMETRY_INTENTIONALLY_DISABLED==="true" && !process.env.VERCEL && !process.env.VERCEL_ENV, "disposable topology only");
  assert.ok(lstatSync(ROOT).isDirectory() && !lstatSync(ROOT).isSymbolicLink() && realpathSync(ROOT)===ROOT && path.dirname(ROOT)===realpathSync(process.cwd()), "canonical local topology storage only");
  const secret=process.env.CRON_SECRET??"";
  assert.ok(secret.startsWith("synthetic-topology-") && secret.length>=32, "synthetic cron secret required");
  const original=JSON.parse(readFileSync(".topology-original-seed.json","utf8")) as Seed;
  const next=JSON.parse(readFileSync(".topology-seed.json","utf8")) as Seed;
  const beforeIds=Object.values(original.docs).map(x=>x.policyId);
  const newIds=Object.values(next.docs).map(x=>x.policyId);
  assert.equal(new Set([...beforeIds,...newIds]).size,6);
  assert.equal(new Set([...Object.values(original.docs),...Object.values(next.docs)].map(x=>x.sha256)).size,6);
  assert.notEqual(original.household,next.household);
  const db=new Client({connectionString:dbUrl});
  await db.connect();
  try {
    const account=await db.query("SELECT id FROM accounts WHERE id=ANY($1::uuid[]) AND name LIKE 'SYNTHETIC-DPTEST-topology-%'",[[original.household,next.household]]);
    assert.equal(account.rowCount,2);
    const docs=await db.query("SELECT id,account_id FROM policies WHERE id=ANY($1::uuid[])",[[...beforeIds,...newIds]]);
    assert.equal(docs.rowCount,6);
    assert.ok(docs.rows.every(r=>r.account_id===(beforeIds.includes(r.id)?original.household:next.household)));
    const job=async(id:string):Promise<Job>=>{
      const rows=(await db.query<Job>("SELECT id,status,attempt_count,lease_owner,lease_expires_at,available_at FROM background_jobs WHERE job_type='policy_processing' AND idempotency_key=$1",[id])).rows;
      assert.equal(rows.length,1);return rows[0];
    };
    const oldJobs=()=>Promise.all(beforeIds.map(job));
    const states=async()=> (await db.query("SELECT id,quarantine_status,processing_status,lifecycle_state FROM policies WHERE id=ANY($1::uuid[]) ORDER BY id",[[...beforeIds,...newIds]])).rows;
    const stats=async():Promise<Stats>=>{
      const r=await fetch(FAKE+"/__stats",{redirect:"manual",signal:AbortSignal.timeout(5000)});
      assert.equal(r.status,200);return await r.json() as Stats;
    };
    const health=async()=>assert.equal((await fetch(BASE+"/api/health",{redirect:"manual",signal:AbortSignal.timeout(5000)})).status,200);
    const call=async(auth?:string):Promise<Response>=>fetch(BASE+"/api/internal/jobs/run",{headers:auth?{authorization:auth}:{},redirect:"manual",signal:AbortSignal.timeout(150000)});
    const run=async():Promise<Batch>=>{
      const r=await call("Bearer "+secret);assert.equal(r.status,200);assert.match(r.headers.get("cache-control")??"",/\bno-store\b/);
      const b=await r.json() as Batch;assert.equal(b.ok,true);return b;
    };
    const derived=async()=> {
      const ids=[next.docs.infected.policyId,next.docs.clean.policyId,next.docs.deleted.policyId];
      return Promise.all(["policy_pages","policy_chunks","policy_coverages"].map(async table=>
        Number((await db.query("SELECT count(*) AS n FROM "+table+" WHERE policy_id=ANY($1::uuid[])",[ids])).rows[0].n)));
    };
    const files=()=>{
      const entries:{path:string;sha:string}[]=[];
      const walk=(dir:string)=>{
        assert.ok((dir===ROOT||dir.startsWith(ROOT+path.sep))&&realpathSync(dir)===dir,"storage path escaped topology root");
        for(const name of readdirSync(dir)){
          const absolute=path.join(dir,name), st=lstatSync(absolute);
          assert.ok(!st.isSymbolicLink()&&realpathSync(absolute)===absolute&&absolute.startsWith(ROOT+path.sep),"unexpected topology storage link");
          if(st.isDirectory()){walk(absolute);continue;}
          assert.ok(st.isFile(),"unexpected topology storage entry");
          entries.push({path:path.relative(ROOT,absolute),sha:createHash("sha256").update(readFileSync(absolute)).digest("hex")});
        }
      };
      walk(ROOT);return entries.sort((a,b)=>a.path.localeCompare(b.path));
    };
    const expired=next.docs.infected.policyId, valid=next.docs.clean.policyId;
    const phase=process.argv[2];
    if(phase==="prepare"){
      await health();
      assert.ok((await oldJobs()).every(j=>["succeeded","dead_letter","cancelled"].includes(j.status)));
      for(const id of newIds) assert.equal((await job(id)).status,"queued");
      for(const [id,lease] of [[expired,"now() - interval '2 minutes'"],[valid,"now() + interval '20 minutes'"]] as const){
        const result=await db.query("UPDATE background_jobs SET status='processing',attempt_count=1,lease_owner='synthetic-restart-disconnected-worker',lease_expires_at="+lease+",last_heartbeat_at=now() - interval '3 minutes' WHERE idempotency_key=$1 AND job_type='policy_processing' AND status='queued' AND account_id=$2 AND max_attempts>1",[id,next.household]);
        assert.equal(result.rowCount,1);
      }
      assert.deepEqual(await derived(),[0,0,0]);
      writeFileSync(".topology-restart-baseline.json",JSON.stringify({old:await oldJobs(),valid:await job(valid),expired:await job(expired),stats:await stats(),states:await states(),files:files()}));
      console.log("RESTART_PREPARED: synthetic expired and still-valid leases, zero new derived rows");
      return;
    }
    assert.equal(phase,"prove");
    const baseline=JSON.parse(readFileSync(".topology-restart-baseline.json","utf8"));
    const eq=(a:unknown,b:unknown)=>assert.equal(JSON.stringify(a),JSON.stringify(b));
    await health();
    eq(await oldJobs(),baseline.old);eq(await job(valid),baseline.valid);eq(await job(expired),baseline.expired);eq(await stats(),baseline.stats);eq(await states(),baseline.states);eq(files(),baseline.files);
    assert.equal((await call()).status,401);eq(await job(expired),baseline.expired);eq(await stats(),baseline.stats);
    const first=await run();
    assert.equal(first.recoveredLeases,1);assert.equal(first.deadLetteredLeases,0);
    eq(await job(valid),baseline.valid);eq(await oldJobs(),baseline.old);
    let recovery=await job(expired);
    if(recovery.status==="failed_retryable"){
      assert.equal(recovery.attempt_count,1);assert.equal(recovery.lease_owner,null);
      const delay=Math.max(0,recovery.available_at.getTime()-Date.now())+1000;
      assert.ok(delay<=33000,"bounded actual retry backoff");
      await wait(delay);
      const retry=await run();assert.equal(retry.recoveredLeases,0);assert.equal(retry.deadLetteredLeases,0);assert.equal(retry.claimed,1);
      recovery=await job(expired);
    }
    assert.equal(recovery.status,"succeeded");assert.equal(recovery.attempt_count,2);assert.equal(recovery.lease_owner,null);
    const audit=await db.query("SELECT from_status,to_status,attempt_count FROM background_job_audit_log WHERE job_id=$1 ORDER BY id",[recovery.id]);
    assert.equal(audit.rows.filter(x=>x.from_status==="processing"&&x.to_status==="failed_retryable"&&x.attempt_count===1).length,1);
    assert.equal(audit.rows.filter(x=>x.to_status==="succeeded"&&x.attempt_count===2).length,1);
    const afterStates=await states();
    assert.equal(afterStates.find(x=>x.id===expired)?.quarantine_status,"scan_rejected");
    assert.equal(afterStates.find(x=>x.id===next.docs.deleted.policyId)?.lifecycle_state,"pending_deletion");
    assert.equal((await job(next.docs.deleted.policyId)).status,"succeeded");
    eq(afterStates.filter(x=>beforeIds.includes(x.id)),baseline.states.filter((x:{id:string})=>beforeIds.includes(x.id)));
    const afterStats=await stats();
    assert.equal(afterStats.submissions,baseline.stats.submissions+1);
    assert.deepEqual(afterStats.submittedSha256,[...baseline.stats.submittedSha256,next.docs.infected.sha256]);
    assert.deepEqual(await derived(),[0,0,0]);
    const afterFiles=files(), afterJobs=await Promise.all(newIds.map(job));
    type FileDigest={path:string;sha:string};
    const protectedObjects=(entries:FileDigest[])=>entries.filter(x=>x.path.startsWith(original.household+path.sep)||x.path.split(path.sep).includes(valid));
    const protectedBefore=protectedObjects(baseline.files);
    assert.ok(protectedBefore.some(x=>x.path.startsWith(original.household+path.sep)),"original fixture storage exists");
    assert.equal(protectedBefore.filter(x=>x.path.split(path.sep).includes(valid)&&x.sha===next.docs.clean.sha256).length,1,"still-valid fixture object exists");
    eq(protectedObjects(afterFiles),protectedBefore);
    assert.ok(afterFiles.every(f=>baseline.files.some((old:FileDigest)=>old.path===f.path&&old.sha===f.sha)),"recovery must not create or alter stored artifacts");
    eq(await job(valid),baseline.valid);eq(await oldJobs(),baseline.old);
    for(let i=0;i<2;i++){
      const replay=await run();assert.equal(replay.recoveredLeases,0);assert.equal(replay.deadLetteredLeases,0);assert.equal(replay.claimed,0);
      eq(await stats(),afterStats);eq(await states(),afterStates);eq(await Promise.all(newIds.map(job)),afterJobs);eq(await oldJobs(),baseline.old);eq(files(),afterFiles);assert.deepEqual(await derived(),[0,0,0]);
    }
    await health();
    console.log("RESTART_RECOVERY_PROOF: exact one lease recovered and processed; valid lease untouched; deletion/terminal never resubmitted; replay zero extra artifacts/evidence");
  } finally {await db.end();}
}
main().catch(error=>{console.error(error instanceof Error?error.message:error);process.exit(1);});
