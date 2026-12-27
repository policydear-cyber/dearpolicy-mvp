import assert from "node:assert/strict";
import {readFile,mkdtemp,rm} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {createHash} from "node:crypto";
import {setEnv,startHarness,type HarnessHousehold} from "./fixtures/rag2-loop/harness";
import type {FxMember} from "./fixtures/rag2/household";
import * as fx from "./fixtures/rag2-loop/household";
const uid=(n:number)=>"64000000-0000-4000-8000-"+String(n).padStart(12,"0");
// Same household/doc/member fixture; only map account defaults to valid RFC UUIDs.
const A=uid(101),B=uid(102);
const account=(value:string|undefined)=>value===fx.OTHER_ACCOUNT?B:value===fx.ACCOUNT?A:value;
const H:HarnessHousehold={ACCOUNT:A,OTHER_ACCOUNT:B,DOCS:fx.DOCS.map(d=>({...d,account:account(d.account)})),M:Object.fromEntries(Object.entries(fx.M).map(([k,p])=>[k,{...p,account:account((p as FxMember).account)}]))};
const member=uid(1),revoked=uid(2),own=uid(3),foreign=uid(4),queued=uid(5),complete=uid(6),foreignJob=uid(7),claim=uid(8),evidence=uid(9),foreignClaim=uid(10);
const marker="SYNTHETIC_OLD_UNVERIFIED_ADVICE", otherMarker="SYNTHETIC_FOREIGN_ADVICE";
setEnv(H);process.env.DEARPOLICY_BETA_GUIDED_FACTS="1";process.env.JOB_DRAIN_ON_REQUEST="0";process.env.STORAGE_DRIVER="local";
async function main(){
 const h=await startHarness(H), db=h.db;
 for(const f of ["household-plans.sql","reading-quality.sql","claim-evidence.sql"])await db.exec(await readFile("sql/"+f,"utf8"));
 const av=(await db.query("SELECT id FROM family_members WHERE account_id=$1 LIMIT 1",[A])).rows[0].id;
 const bv=(await db.query("SELECT id FROM family_members WHERE account_id=$1 LIMIT 1",[B])).rows[0].id;
 await db.query("INSERT INTO household_members(household_id,user_id,role) VALUES($1,$2,'member'),($3,$3,'owner')",[A,member,B]);
 for(const [i,a,p,m] of [[own,A,av,marker],[foreign,B,bv,otherMarker]]){
  await db.query("INSERT INTO chat_conversations(id,account_id,family_member_id,title,state,last_answer,revision) VALUES($1,$2,$3,$4,$5::jsonb,$5::jsonb,3)",[i,a,p,m,JSON.stringify({summary:m})]);
  await db.query("INSERT INTO chat_messages(account_id,conversation_id,family_member_id,role,content,answer_json) VALUES($1,$2,$3,'assistant',$4,$5::jsonb)",[a,i,p,m,JSON.stringify({summary:m})]);
 }
 const req={accountId:A,familyMemberId:av,question:marker,conversationId:own,scope:"member"};
 for(const [i,a,c,p,status,m] of [[queued,A,own,av,"queued",marker],[complete,A,own,av,"complete",marker],[foreignJob,B,foreign,bv,"queued",otherMarker]]){
 await db.query("INSERT INTO chat_analysis_jobs(id,account_id,conversation_id,family_member_id,status,request_json,result_json) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)",[i,a,c,p,status,JSON.stringify({...req,accountId:a}),JSON.stringify({summary:m})]);}
 for(const [i,a,c,p,m] of [[claim,A,own,av,marker],[foreignClaim,B,foreign,bv,otherMarker]])await db.query("INSERT INTO claim_sessions(id,account_id,family_member_id,conversation_id,event_summary,decision_packet) VALUES($1,$2,$3,$4,$5,$6::jsonb)",[i,a,p,c,m,JSON.stringify({summary:m})]);
 const {NextRequest}=await import("next/server");
 const guided=await import("@/app/api/chat/guided/route"),chat=await import("@/app/api/chat/route"),history=await import("@/app/api/chat/history/route"),detail=await import("@/app/api/chat/history/[id]/route"),jobRoute=await import("@/app/api/chat/jobs/[id]/route"),claims=await import("@/app/api/claims/route"),claimDetail=await import("@/app/api/claims/[id]/route"),pack=await import("@/app/api/claims/[id]/pack/route"),indicative=await import("@/app/api/claims/[id]/indicative/route"),reviewer=await import("@/app/api/reviewer/assignments/route"),exportRoute=await import("@/app/api/household/export/route");
 const evidenceRoute=await import("@/app/api/claims/evidence/[id]/route");
 const {prepareChat,runChatWorkflow}=await import("@/lib/chat/workflow"),{enqueueChat,processChatAnalysisJob,CHAT_ANALYSIS_JOB_TYPE}=await import("@/lib/chat/jobs"),{enqueueClaimEvidenceProcessing,CLAIM_EVIDENCE_PROCESSING_JOB_TYPE}=await import("@/lib/claims/evidence/queue"),{processClaimEvidence,reprocessNeedsAttention}=await import("@/lib/claims/evidence/pipeline"),{processClaimEvidenceProcessingJob}=await import("@/lib/jobs/processors"),{claimAndProcessOne}=await import("@/lib/jobs/worker-runtime"),{enqueueJob}=await import("@/lib/jobs/queue"),{pool}=await import("@/lib/db/client");
 const request=(path:string,method="GET",body?:any,cookie=A)=>new NextRequest("http://localhost"+path,{method,headers:{"content-type":"application/json",cookie:"dp_household="+cookie,"x-guided-mode":"off"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const param=(id:string)=>({params:Promise.resolve({id})});
 const r=async (res:Response|Promise<Response>,status:number,checkNoLeak=true)=>{const x=await res, t=await x.text();assert.equal(x.status,status,t);if(checkNoLeak)assert.doesNotMatch(t,new RegExp(marker+"|"+otherMarker));return JSON.parse(t)};
 const count=async()=>{const result:Record<string,number>={};for(const table of ["background_jobs","chat_analysis_jobs","chat_conversations","chat_messages","claim_sessions","model_usage","model_executions","household_question_counts","input_outcomes"])result[table]=Number((await db.query("SELECT count(*) AS n FROM "+table)).rows[0].n);return result};
 let passed=0;const failures:string[]=[];const T=async(name:string,fn:()=>Promise<void>)=>{try{await fn();passed++;console.log("PASS",name)}catch(e){failures.push(name+": "+String(e));console.log("FAIL",name,String(e))}};
 const baseline=await count();
 await T("QG01 owner GET positive own selector",async()=>{const x=await r(guided.GET(request("/api/chat/guided")),200);assert.equal(x.enabled,true);assert.equal(x.owner,true);assert.ok(x.people.some((p:{id:string})=>p.id===av));assert.ok(!x.people.some((p:{id:string})=>p.id===bv));assert.equal(x.topics.length,4)});
 await T("QG01 member GET and revoked fallback",async()=>{process.env.DEV_ACCOUNT_ID=member;try{const x=await r(guided.GET(request("/api/chat/guided")),200);assert.equal(x.owner,false);assert.ok(x.people.some((p:{id:string})=>p.id===av));process.env.DEV_ACCOUNT_ID=revoked;await r(guided.GET(request("/api/chat/guided")),404)}finally{process.env.DEV_ACCOUNT_ID=A}});
 await T("QG03 strict fields + QG04 foreign/stale household",async()=>{const base={household:A,memberId:av,topic:"life_limit"};for(const extra of [{question:marker},{policyId:foreign},{guided:false},{topic:"claim"}])await r(guided.POST(request("/api/chat/guided","POST",{...base,...extra})),400);await r(guided.POST(request("/api/chat/guided","POST",{...base,household:B})),409);await r(guided.POST(request("/api/chat/guided","POST",{...base,memberId:bv})),404)});
 await T("QG05 sync and async no flag override",async()=>{for(const asynchronous of [false,true])await r(chat.POST(request("/api/chat","POST",{...req,household:A,asynchronous,guided:false})),409)});
 await T("QG06 direct freeform enqueue/prepare/run",async()=>{for(const f of [()=>enqueueChat(req as any),()=>prepareChat(req as any),()=>runChatWorkflow({request:req} as any)])await assert.rejects(f,/Free-text Ask/)});
 await T("QG08/09 historical job/status/detail held; owner generic history only",async()=>{for(const i of [queued,complete,foreignJob])await r(jobRoute.GET(request("/api/chat/jobs/"+i),param(i)),409);for(const i of [own,foreign])await r(detail.GET(request("/api/chat/history/"+i),param(i)),409);const list=await r(history.GET(request("/api/chat/history")),200);assert.equal(list.conversations.length,1);assert.equal(list.conversations[0].id,own);assert.equal(list.conversations[0].title,"Previous chat");process.env.DEV_ACCOUNT_ID=member;try{assert.deepEqual((await r(history.GET(request("/api/chat/history")),200)).conversations,[])}finally{process.env.DEV_ACCOUNT_ID=A}});
 await T("QG10 claim list/detail/pack/indicative/reviewer refuse",async()=>{await r(claims.GET(request("/api/claims")),409);await r(claimDetail.GET(request("/api/claims/"+claim),param(claim)),409);await r(pack.GET(request("/api/claims/"+claim+"/pack"),param(claim)),409);await r(indicative.GET(request("/api/claims/"+claim+"/indicative"),param(claim)),409);await r(reviewer.GET(request("/api/reviewer/assignments")),403)});
 await T("QG12 off/malformed/forged mode",async()=>{
  const base={household:A,memberId:av,topic:"life_limit"};
  try{
   for(const mode of [undefined,"0","typo"]){
    if(mode===undefined)delete process.env.DEARPOLICY_BETA_GUIDED_FACTS;else process.env.DEARPOLICY_BETA_GUIDED_FACTS=mode;
    const response=await guided.GET(request("/api/chat/guided"));
    assert.equal(response.headers.get("cache-control"),"no-store");
    const body=await r(response,mode==="typo"?503:200);
    assert.deepEqual(body,mode==="typo"?{error:"Guided document facts are not available."}:{enabled:false});
    await r(guided.POST(request("/api/chat/guided","POST",base)),403);
    if(mode==="typo")await r(chat.POST(request("/api/chat","POST",{...req,asynchronous:false})),409);
   }
  }finally{process.env.DEARPOLICY_BETA_GUIDED_FACTS="1";}
 });
 await T("QG02-10 blocked requests no writes to chat/claim/jobs/model/question/input rows",async()=>assert.deepEqual(await count(),baseline));
 await T("QG07 old queued actual worker terminal no model; second claim empty",async()=>{await enqueueJob(pool,{jobType:CHAT_ANALYSIS_JOB_TYPE,idempotencyKey:queued,accountId:A,payload:{chatJobId:queued}});assert.equal(await claimAndProcessOne({jobType:CHAT_ANALYSIS_JOB_TYPE,workerId:uid(20),process:processChatAnalysisJob,idempotencyKey:queued}),"failed");assert.equal((await db.query("SELECT status FROM chat_analysis_jobs WHERE id=$1",[queued])).rows[0].status,"cancelled");assert.equal((await db.query("SELECT status FROM background_jobs WHERE idempotency_key=$1",[queued])).rows[0].status,"dead_letter");assert.equal(await claimAndProcessOne({jobType:CHAT_ANALYSIS_JOB_TYPE,workerId:uid(20),process:processChatAnalysisJob,idempotencyKey:queued}),"empty")});
 await T("QG07 old claim worker terminal + direct queue/resume refuse",async()=>{const args={accountId:A,documentId:evidence};for(const f of [()=>enqueueClaimEvidenceProcessing(args),()=>processClaimEvidence(args),()=>reprocessNeedsAttention(A,claim)])await assert.rejects(f,/Free-text Ask/);await enqueueJob(pool,{jobType:CLAIM_EVIDENCE_PROCESSING_JOB_TYPE,idempotencyKey:evidence,accountId:A,payload:{documentId:evidence}});assert.equal(await claimAndProcessOne({jobType:CLAIM_EVIDENCE_PROCESSING_JOB_TYPE,workerId:uid(21),process:processClaimEvidenceProcessingJob,idempotencyKey:evidence}),"failed");assert.equal((await db.query("SELECT status FROM background_jobs WHERE idempotency_key=$1",[evidence])).rows[0].status,"dead_letter");assert.equal(await claimAndProcessOne({jobType:CLAIM_EVIDENCE_PROCESSING_JOB_TYPE,workerId:uid(21),process:processClaimEvidenceProcessingJob,idempotencyKey:evidence}),"empty")});
 await T("QG11 individual evidence removal held without mutation; old scope validation off",async()=>{
  // A distinct actual document is used; the earlier worker fixture deliberately has no document.
  const e=uid(30), other=uid(31);
  for(const [i,a,p,c,m] of [[e,A,av,claim,marker],[other,B,bv,foreignClaim,otherMarker]]) {
   await db.query("INSERT INTO claim_evidence_documents(id,account_id,family_member_id,claim_session_id,document_type,original_filename,storage_key,mime_type,byte_size,file_hash) VALUES($1,$2,$3,$4,'other_official_document',$5,$6,'application/pdf',1,$7)",[i,a,p,c,m+".pdf",m+"-key",m+"-hash"]);
  }
  const snapshot=async()=>{const result:Record<string,unknown>={};for(const table of ["claim_evidence_documents","claim_evidence_audit_log","deletion_requests","deletion_audit_log","claim_sessions","background_jobs"])result[table]=(await db.query("SELECT * FROM "+table+" ORDER BY id")).rows;return result;};
  const before=await snapshot(), u="/api/claims/evidence/"+e, legacy="?familyMemberId="+av+"&claimSessionId="+claim;
  try {
   for(const mode of ["1","typo"]) {
    process.env.DEARPOLICY_BETA_GUIDED_FACTS=mode;
    for(const [suffix,body] of [["",undefined],[legacy,undefined],["?archive=1&household="+A,undefined],["?archive=1&archive=1&household="+A,undefined],["?archive=1&household="+B,{guided:false}],["?archive=1&household="+A+"&extra=1",undefined]] as const){
     const res=await evidenceRoute.DELETE(request(u+suffix,"DELETE",body),param(e));
     assert.equal(res.headers.get("cache-control"),"no-store");
     assert.deepEqual(await r(res,503),{error:"Individual claim document removal is not available in this beta."});
    }
    const foreignRes=await evidenceRoute.DELETE(request("/api/claims/evidence/"+other+"?archive=1&household="+A,"DELETE"),param(other));
    assert.equal(foreignRes.headers.get("cache-control"),"no-store");
    assert.deepEqual(await r(foreignRes,503),{error:"Individual claim document removal is not available in this beta."});
    for(const id of [uid(32),"-".repeat(36)]) {
     const absent=await evidenceRoute.DELETE(request("/api/claims/evidence/"+id+"?archive=1&household="+A,"DELETE"),param(id));
     assert.equal(absent.headers.get("cache-control"),"no-store");
     assert.deepEqual(await r(absent,503),{error:"Individual claim document removal is not available in this beta."});
    }
    // A short malformed route path does not match the existing scoped DELETE boundary.
    const malformed=await evidenceRoute.DELETE(request("/api/claims/evidence/not-an-id","DELETE"),param("not-an-id"));
    assert.equal(malformed.headers.get("cache-control"),"no-store");await r(malformed,409);
    process.env.DEV_ACCOUNT_ID=member;try{const denied=await evidenceRoute.DELETE(request(u+legacy,"DELETE"),param(e));assert.equal(denied.headers.get("cache-control"),"no-store");await r(denied,403)}finally{process.env.DEV_ACCOUNT_ID=A;}
    process.env.DEV_ACCOUNT_ID=revoked;try{const denied=await evidenceRoute.DELETE(request(u+legacy,"DELETE"),param(e));assert.equal(denied.headers.get("cache-control"),"no-store");await r(denied,404)}finally{process.env.DEV_ACCOUNT_ID=A;}
   }
   assert.deepEqual(await snapshot(),before);
   // The explicit legacy path is unchanged; its actual existing scope validation remains reachable.
   // Full old successful deletion is covered by the existing lifecycle suite, not faked in this single-connection harness.
   for(const mode of [undefined,"0"]) {
    if(mode===undefined)delete process.env.DEARPOLICY_BETA_GUIDED_FACTS;else process.env.DEARPOLICY_BETA_GUIDED_FACTS=mode;
    assert.deepEqual(await r(evidenceRoute.DELETE(request(u,"DELETE"),param(e)),400),{error:"familyMemberId and claimSessionId are required."});
   }
   assert.deepEqual(await snapshot(),before);
  } finally {process.env.DEARPOLICY_BETA_GUIDED_FACTS="1";process.env.DEV_ACCOUNT_ID=A;}
 });
 await T("QG11 owner delete preserved foreign control/member denied",async()=>{process.env.DEV_ACCOUNT_ID=member;try{await r(history.DELETE(request("/api/chat/history","DELETE",{household:A,conversationId:own})),403)}finally{process.env.DEV_ACCOUNT_ID=A}await r(history.DELETE(request("/api/chat/history","DELETE",{household:A,conversationId:own})),200);assert.equal((await db.query("SELECT count(*) n FROM chat_conversations WHERE id=$1",[own])).rows[0].n,0);assert.equal((await db.query("SELECT count(*) n FROM chat_conversations WHERE id=$1",[foreign])).rows[0].n,1)});
 await T("QG11 owner export list preserved member denied",async()=>{await r(exportRoute.GET(request("/api/household/export")),200);process.env.DEV_ACCOUNT_ID=member;try{await r(exportRoute.GET(request("/api/household/export")),403)}finally{process.env.DEV_ACCOUNT_ID=A}});
 await T("QG11 historical ready export acknowledgement and exact owner archive",async()=>{
  const dir=await mkdtemp(path.join(os.tmpdir(),"guided-export-test-"));process.env.LOCAL_HOUSEHOLD_EXPORT_DIR=dir;
  const {createOrGetExportRequest,markExportRunning,markExportReady}=await import("@/lib/household/export-store");
  const {saveHouseholdExportFile}=await import("@/lib/storage");
  const download=await import("@/app/api/household/export/[id]/download/route");
  const status=await import("@/app/api/household/export/[id]/route");
  const oldBytes=Buffer.from(JSON.stringify({schemaVersion:1,claims:[{decisionPacket:{summary:marker}}]}));
  try{
    const {row}=await createOrGetExportRequest(pool,{householdId:A,requestedBy:A,idempotencyKey:"synthetic-prior-ready-archive"});
    assert.ok(await markExportRunning(pool,row.id));
    const storageKey=await saveHouseholdExportFile({householdId:A,exportId:row.id,bytes:oldBytes});
    assert.ok(await markExportReady(pool,row.id,{storageKey,byteSize:oldBytes.length,manifestHash:createHash("sha256").update(oldBytes).digest("hex"),expiresAt:new Date(Date.now()+60_000)}));
    const url="/api/household/export/"+row.id+"/download", ack=url+"?archive=1";
    const before=Number((await db.query("SELECT count(*) AS n FROM household_export_audit_log WHERE export_id=$1 AND action='downloaded'",[row.id])).rows[0].n);
    const state=await r(status.GET(request("/api/household/export/"+row.id),param(row.id)),200);assert.match(state.archiveNotice,/historical archive data/i);
    const withheld=await r(download.GET(request(url),param(row.id)),409);assert.equal(withheld.code,"archive_notice_required");assert.match(withheld.error,/historical archive data/i);
    assert.equal(Number((await db.query("SELECT count(*) AS n FROM household_export_audit_log WHERE export_id=$1 AND action='downloaded'",[row.id])).rows[0].n),before);
    process.env.DEV_ACCOUNT_ID=member;try{await r(download.GET(request(ack),param(row.id)),403)}finally{process.env.DEV_ACCOUNT_ID=A}
    process.env.DEV_LAST_SIGN_IN_AT=new Date(Date.now()-86_400_000).toISOString();try{await r(download.GET(request(ack),param(row.id)),401)}finally{delete process.env.DEV_LAST_SIGN_IN_AT;}
    const {row:foreignExport}=await createOrGetExportRequest(pool,{householdId:B,requestedBy:B,idempotencyKey:"synthetic-foreign-archive"});
    await r(download.GET(request("/api/household/export/"+foreignExport.id+"/download?archive=1"),param(foreignExport.id)),404);
    const good=await download.GET(request(ack),param(row.id));assert.equal(good.status,200);
    assert.equal(good.headers.get("cache-control"),"no-store");assert.match(good.headers.get("x-dearpolicy-archive-notice")??"",/historical archive data/i);
    assert.deepEqual(Buffer.from(await good.arrayBuffer()),oldBytes);
    assert.equal(Number((await db.query("SELECT count(*) AS n FROM household_export_audit_log WHERE export_id=$1 AND action='downloaded'",[row.id])).rows[0].n),before+1);
    process.env.DEARPOLICY_BETA_GUIDED_FACTS="0";try{const off=await download.GET(request(url),param(row.id));assert.equal(off.status,200);assert.deepEqual(Buffer.from(await off.arrayBuffer()),oldBytes);}finally{process.env.DEARPOLICY_BETA_GUIDED_FACTS="1";}
  }finally{delete process.env.LOCAL_HOUSEHOLD_EXPORT_DIR;await rm(dir,{recursive:true,force:true});}
 });
 await T("QG no extra model, expenditure or question counts",async()=>{const now=await count();for(const t of ["model_usage","model_executions","household_question_counts"])assert.equal(now[t],baseline[t],t);assert.deepEqual(h.networkCalls,[])});
 console.log(JSON.stringify({passed,failures,network:h.networkCalls.length}));await db.close();process.exit(failures.length||passed!==16?1:0)
}
main().catch(e=>{console.error(e);process.exit(1)});
