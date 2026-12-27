/** Independent synthetic domain fixture for exact guided candidate; run from a private copy as scripts/guided-accuracy-domain-private-test.ts.
 *  No production database, files, providers, accounts or paid calls. Existing PGlite harness blocks network.
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setEnv, startHarness, type HarnessHousehold } from "./fixtures/rag2-loop/harness";
import type { FxDoc, FxMember } from "./fixtures/rag2/household";
const id=(n:number)=>"63000000-0000-4000-8000-"+String(n).padStart(12,"0");
const A=id(1),B=id(2),AV=id(10),ROW=id(11),FOREIGN=id(12),DEAD=id(13),CUR=id(101),OLD=id(102),RP=id(103),BP=id(104);
const BASE="EquaLife X-1 policy schedule\nLife assured: Avery Example\nDeath sum assured: S$250,000\nTotal and permanent disability sum assured: S$150,000\nCancellation requires written notice to the insurer.";
const OLD_TEXT="EquaLife old schedule\nLife assured: Avery Example\nDeath sum assured: S$300,000";
const ROW_TEXT="EquaLife policy schedule\nLife assured: Rowan Example\nDeath sum assured: S$700,000";
const B_TEXT="EquaLife policy schedule\nLife assured: Avery Example\nDeath sum assured: S$999,000";
const people=(name:string,n:string,rel:string,account=A):FxMember=>({id:n,name,pref:name.split(" ")[0],rel,notes:null,dob:null,account});
const doc=(key:string,n:string,owner:string,text:string,account=A,old=false):FxDoc=>({key,id:n,owner,members:[{id:owner}],insurer:"Fixture Mutual",product:"EquaLife",policyNumber:key==="current"||key==="old"?"X-1":key,policyType:"Life",role:"personal_schedule",personal:true,hash:"sha256:"+key,effective:old?"2025-01-01":"2026-09-01",documentDate:old?"2025-01-01":"2026-09-01",superseded:old,account,pages:{1:text},pageCount:1});
const H:HarnessHousehold={ACCOUNT:A,OTHER_ACCOUNT:B,M:{avery:people("Avery Example",AV,"self"),rowan:people("Rowan Example",ROW,"spouse"),foreign:people("Avery Example",FOREIGN,"self",B),dead:people("Inactive Example",DEAD,"other")},DOCS:[doc("current",CUR,AV,BASE),doc("old",OLD,AV,OLD_TEXT,A,true),doc("rowan",RP,ROW,ROW_TEXT),doc("foreign",BP,FOREIGN,B_TEXT,B)]};
setEnv(H);process.env.DEARPOLICY_BETA_GUIDED_FACTS="1";delete process.env.MALWARE_SCANNING_INTENTIONALLY_DISABLED;delete process.env.DP_GATE_DEBUG;
const failures:string[]=[];let passed=0;
async function main(){
 const h=await startHarness(H);
 const db=h.db;
 await db.exec(await readFile("sql/policy-member-exclusions.sql","utf8"));
 await db.query("UPDATE policies SET scan_provider='guided-fixture',scanned_at=now(),benefits_indexed_at=now(),conditions_indexed_at=now(),ledger_read_at=now() WHERE account_id IN ($1,$2)",[A,B]);
 await db.query("UPDATE policy_pages SET extraction_method='native' WHERE account_id IN ($1,$2)",[A,B]);
 await db.query("UPDATE family_members SET lifecycle_state='pending_deletion' WHERE id=$1",[DEAD]);
 const cov=async(p:string,member:string,category:string,amount:number,currency:string,line:string,page=1,account=A,conflict:string|null=null)=>{
  await db.query("INSERT INTO policy_coverages(account_id,policy_id,family_member_id,category,amount,currency,product_name,source_page,evidence_text,evidence_verified,confirmed,conflict_note,passage_verified) VALUES($1,$2,$3,$4,$5,$6,'EquaLife',$7,$8,true,true,$9,true)",[account,p,member,category,amount,currency,page,line,conflict]);
 };
 await cov(CUR,AV,"Death",250000,"SGD","Death sum assured: S$250,000");
 await cov(CUR,AV,"Total Permanent Disability",150000,"SGD","Total and permanent disability sum assured: S$150,000");
 await cov(OLD,AV,"Death",300000,"SGD","Death sum assured: S$300,000");
 await cov(RP,ROW,"Death",700000,"SGD","Death sum assured: S$700,000");
 await cov(BP,FOREIGN,"Death",999000,"SGD","Death sum assured: S$999,000",1,B);
 const {NextRequest}=await import("next/server");
 const {POST,GET}=await import("@/app/api/chat/guided/route");
 async function post(topic:string,memberId=AV,extra:any={}) {
  const r=await POST(new NextRequest("http://localhost/api/chat/guided",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({household:A,memberId,topic,...extra})}));
  const a=await r.json();console.log(JSON.stringify({topic,memberId,code:r.status,answer:a}));return {code:r.status,a};
 }
 async function T(name:string,f:()=>Promise<void>){try{await f();passed++;console.log("PASS",name)}catch(e){failures.push(name+": "+String(e));console.log("FAIL",name,String(e))}}
 const noFact=(r:any)=>{assert.ok(r.code===200||r.code===503);assert.ok(["uncertain","unavailable"].includes(r.a.status));assert.deepEqual(r.a.facts,[]);assert.doesNotMatch(r.a.message,/no cover(?!\.)/i);};
 const fact=(r:any,amount:number,policy:string,page=1)=>{assert.equal(r.code,200);assert.equal(r.a.status,"answer");assert.equal(r.a.facts.length,1);const f=r.a.facts[0];assert.equal(f.kind,"printed_limit");assert.equal(f.policyId,policy);assert.equal(f.page,page);assert.equal(f.amountText.replace(/[,.]00$/,"").replace(/[^0-9]/g,""),String(amount));assert.match(f.excerpt,new RegExp(amount.toLocaleString("en-US").replace(/,/g,",?")));return f;};
 const page=async(text:string,method="native")=>{await db.query("UPDATE policy_pages SET text=$1,extraction_method=$2 WHERE policy_id=$3 AND page_number=1",[text,method,CUR]);await db.query("UPDATE policies SET updated_at=clock_timestamp() WHERE id=$1",[CUR]);};
 const clean=async()=>{await db.query("UPDATE policies SET quarantine_status='scan_clean',scan_provider='guided-fixture',scanned_at=now(),document_role='personal_schedule',personal_coverage_confirmed=true,superseded_at=NULL,file_hash='sha256:current',lifecycle_state='active',updated_at=clock_timestamp() WHERE id=$1",[CUR]);await page(BASE);};
 await T("GF01 H3 exact current life limit, no old/wrong/adjacent",async()=>{const r=await post("life_limit");const f=fact(r,250000,CUR);assert.match(f.excerpt,/Death sum assured/i);assert.doesNotMatch(JSON.stringify(r.a),/300,000|150,000|700,000|999,000/);});
 await T("GF02 Rowan own limit, not Avery",async()=>{fact(await post("life_limit",ROW),700000,RP);});
 await T("GF02 forged/foreign/inactive/unknown member",async()=>{for(const member of [FOREIGN,DEAD,id(99)]){const r=await post("life_limit",member);assert.equal(r.code,404);assert.doesNotMatch(JSON.stringify(r.a),/999,000|Avery|Rowan/);}});
 await T("GF03 current superseded, no historical amount",async()=>{await db.query("UPDATE policies SET superseded_at=now(),updated_at=now() WHERE id=$1",[CUR]);try{noFact(await post("life_limit"));}finally{await clean();}});
 await T("GF04 missing exact page number/quote and source hash",async()=>{await page(BASE.replace("S$250,000","S$150,000"));try{const r=await post("life_limit");noFact(r);}finally{await clean();}await db.query("UPDATE policies SET file_hash=NULL,updated_at=now() WHERE id=$1",[CUR]);try{noFact(await post("life_limit"));}finally{await clean();}});
 await T("GF05 missing link and reference-only source",async()=>{await db.query("DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2",[CUR,AV]);try{noFact(await post("life_limit"));}finally{await db.query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'test',1)",[CUR,AV,A]);}await db.query("UPDATE policies SET document_role='reference_wording',personal_coverage_confirmed=false,updated_at=now() WHERE id=$1",[CUR]);try{noFact(await post("life_limit"));}finally{await clean();}});
 await T("GF05 own link but printed life assured is another member",async()=>{await page(BASE.replace("Avery Example","Rowan Example"));try{noFact(await post("life_limit"));}finally{await clean();}});
 await T("GF06 active same-contract contradictory death rows",async()=>{await page(BASE+"\nDeath sum assured: S$275,000");await cov(CUR,AV,"Death",275000,"SGD","Death sum assured: S$275,000");try{noFact(await post("life_limit"));}finally{await db.query("DELETE FROM policy_coverages WHERE policy_id=$1 AND amount=275000",[CUR]);await clean();}});
 await T("GF07 unsupported category never borrows life/TPD",async()=>{noFact(await post("critical_illness_limit"));noFact(await post("accident_limit"));});
 await T("GF07 isolated wrong-category singleton cannot answer life",async()=>{await db.query("DELETE FROM policy_coverages WHERE policy_id=$1 AND category='Death'",[CUR]);await page("EquaLife policy schedule\nLife assured: Avery Example\nTotal and permanent disability sum assured: S$150,000");try{noFact(await post("life_limit"));}finally{await clean();await cov(CUR,AV,"Death",250000,"SGD","Death sum assured: S$250,000");}});
 await T("GF08 exact cancellation terms source",async()=>{const r=await post("cancellation_terms");assert.equal(r.code,200);assert.equal(r.a.status,"answer");assert.equal(r.a.facts.length,1);const f=r.a.facts[0];assert.equal(f.kind,"printed_clause");assert.equal(f.policyId,CUR);assert.equal(f.page,1);assert.match(f.excerpt,/Cancellation requires written notice to the insurer/);assert.equal(f.amountText,undefined);});
 await T("GF08 alternative actual clause not advice",async()=>{await page(BASE.replace("Cancellation requires written notice to the insurer.","To cancel this policy, you must write to the insurer."));try{const r=await post("cancellation_terms");assert.equal(r.a.status,"answer");assert.equal(r.a.facts.length,1);assert.match(r.a.facts[0].excerpt,/To cancel this policy, you must write to the insurer/);}finally{await clean();}});
 await T("GF08 trip cancellation only and no cancellation terms",async()=>{await page(BASE.replace("Cancellation requires written notice to the insurer.","Trip cancellation benefits are subject to the policy."));try{noFact(await post("cancellation_terms"));}finally{await clean();}});
 await T("GF09 qualified death row retains age limit",async()=>{const line="Death: S$250,000, until age 65";await page(BASE.replace("Death sum assured: S$250,000",line));await db.query("UPDATE policy_coverages SET evidence_text=$1 WHERE policy_id=$2 AND category='Death'",[line,CUR]);try{const f=fact(await post("life_limit"),250000,CUR);assert.match(f.excerpt,/until age 65/i);}finally{await clean();await db.query("UPDATE policy_coverages SET evidence_text='Death sum assured: S$250,000' WHERE policy_id=$1 AND category='Death'",[CUR]);}});
 await T("GF09 bare currency or mismatched marker cannot render SGD",async()=>{for(const money of ["$250,000","RM250,000"]){const line="Death sum assured: "+money;await page(BASE.replace("Death sum assured: S$250,000",line));await db.query("UPDATE policy_coverages SET evidence_text=$1 WHERE policy_id=$2 AND category='Death'",[line,CUR]);try{noFact(await post("life_limit"));}finally{await clean();await db.query("UPDATE policy_coverages SET evidence_text='Death sum assured: S$250,000' WHERE policy_id=$1 AND category='Death'",[CUR]);}}});
 await T("GF10 OCR page, unscanned or missing scanner metadata",async()=>{await page(BASE,"ocr");try{noFact(await post("life_limit"));}finally{await clean();}for(const sql of ["quarantine_status='not_scanned_prototype'","scanned_at=NULL","scan_provider=NULL","scan_provider='   '"]){await db.query("UPDATE policies SET "+sql+",updated_at=now() WHERE id=$1",[CUR]);try{noFact(await post("life_limit"));}finally{await clean();}}});
 await T("GF10 historical unscanned old version holds household",async()=>{await db.query("UPDATE policies SET quarantine_status='not_scanned_prototype',scanned_at=NULL WHERE id=$1",[OLD]);try{noFact(await post("life_limit"));}finally{await db.query("UPDATE policies SET quarantine_status='scan_clean',scanned_at=now() WHERE id=$1",[OLD]);}});

 // GF hardening controls frozen after QA's source HOLD, before any candidate execution.
 const related=async(n:string,owner:string,role:string,processing:string,confirmed:boolean)=>{
  await db.query(`INSERT INTO policies(id,account_id,family_member_id,insurer,product_name,policy_number,policy_type,document_role,
    personal_coverage_confirmed,processing_status,original_filename,storage_key,quarantine_status,lifecycle_state,file_hash,
    scan_provider,scanned_at,page_count) VALUES($1,$2,$3,'Fixture Mutual','EquaLife amendment','X-1','Life',$4,$5,$6,
    'related.pdf','related.pdf','scan_clean','active',$7,'guided-fixture',now(),1)`,[n,A,owner,role,confirmed,processing,"sha256:"+n]);
  await db.query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'test',1)",[n,owner,A]);
  await db.query("INSERT INTO policy_pages(account_id,policy_id,page_number,text,extraction_method) VALUES($1,$2,1,$3,'native')",[A,n,"EquaLife amendment\nDeath sum assured: S$275,000"]);
 };
 const deleteRelated=async(n:string)=>{await db.query("DELETE FROM policies WHERE id=$1",[n]);};
 await T("GFH01 current clean selected pending and unconfirmed related records must not be silently omitted",async()=>{
  for(const [role,processing,confirmed,owner] of [["personal_schedule","processing",true,AV],["personal_schedule","ready",false,AV],["endorsement","ready",false,ROW]] as const){
   const n=id(201);await related(n,owner,role,processing,confirmed);
   try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}finally{await deleteRelated(n);}
  }
 });
 await T("GFH12 retained historical scan metadata holds across lifecycle states",async()=>{
  // The superseded old version is retained, but never returned as evidence.
  for(const state of ["active","pending_deletion","soft_deleted","permanently_deleted","audit_tombstone"]){
   await db.query("UPDATE policies SET lifecycle_state=$2,quarantine_status='not_scanned_prototype',scanned_at=NULL WHERE id=$1",[OLD,state]);
   try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}
   finally{await db.query("UPDATE policies SET lifecycle_state='active',quarantine_status='scan_clean',scanned_at=now() WHERE id=$1",[OLD]);}
  }
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GFH13 removed current source cannot be used",async()=>{
  await db.query("UPDATE policies SET lifecycle_state='pending_deletion' WHERE id=$1",[CUR]);
  try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}
  finally{await clean();}
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GFH14 retained removed clean amendment holds prior schedule",async()=>{
  const n=id(204);await related(n,ROW,"endorsement","ready",true);
  try{
   for(const state of ["pending_deletion","soft_deleted","permanently_deleted","audit_tombstone"]){
    await db.query("UPDATE policies SET lifecycle_state=$2 WHERE id=$1",[n,state]);
    noFact(await post("life_limit"));noFact(await post("cancellation_terms"));
   }
   for(const role of [null,"unknown"," unclassified ","legacy_unlabelled"]){
    await db.query("UPDATE policies SET lifecycle_state='soft_deleted',document_role=$2 WHERE id=$1",[n,role]);
    noFact(await post("life_limit"));noFact(await post("cancellation_terms"));
   }
   await db.query("UPDATE policies SET lifecycle_state='active',document_role='endorsement',superseded_at=now() WHERE id=$1",[n]);
   noFact(await post("life_limit"));noFact(await post("cancellation_terms"));
  }finally{await deleteRelated(n);}
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GFH15 another household's unverified historical metadata cannot hold own valid source",async()=>{
  await db.query("UPDATE policies SET lifecycle_state='soft_deleted',quarantine_status='not_scanned_prototype',scanned_at=NULL WHERE id=$1",[BP]);
  try{fact(await post("life_limit"),250000,CUR);}
  finally{await db.query("UPDATE policies SET lifecycle_state='active',quarantine_status='scan_clean',scanned_at=now() WHERE id=$1",[BP]);}
 });
 await T("GFH02 populated Additional insured or Joint lives / other insured label must hold",async()=>{
  for(const l of ["Additional insured: Rowan Example","Joint lives: Avery Example and Rowan Example","Insured: Rowan Example","Insured person 2: Rowan Example"]){
   await page(BASE+"\n"+l);try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}finally{await clean();}
  }
 });
 await T("GFH03 unindexed same-topic alternate-age/hyphen modifier or basic label prevents singleton",async()=>{
  for(const l of ["Death benefit (age 65+): S$275,000","Death benefit - S$275,000","Basic death benefit: S$275,000","Death benefit (age 65+)"]){
   await page(BASE+"\n"+l);try{noFact(await post("life_limit"));}finally{await clean();}
  }
 });
 await T("GFH04 preceding/following qualifier prevents truncation",async()=>{
  for(const txt of [BASE.replace("Death sum assured: S$250,000","Death sum assured: S$250,000\nThis benefit is payable only after age 65."),BASE.replace("Death sum assured: S$250,000","This benefit is payable only after age 65.\nDeath sum assured: S$250,000")]){
   await page(txt);try{noFact(await post("life_limit"));}finally{await clean();}
  }
 });
 await T("GFH05 conflicting two real cancellation procedure lines are not selected",async()=>{
  await page(BASE+"\nThe policy may be cancelled by providing prior written notice.");
  try{noFact(await post("cancellation_terms"));}finally{await clean();}
 });
 await T("GFH06 genuine critical illness and accident positives remain distinct",async()=>{
  const ci="Critical illness sum insured: S$80,000",pa="Personal accident sum insured: S$30,000";
  await page(BASE+"\n"+ci+"\n"+pa);await cov(CUR,AV,"Critical Illness",80000,"SGD",ci);await cov(CUR,AV,"Personal Accident",30000,"SGD",pa);
  try{const c=fact(await post("critical_illness_limit"),80000,CUR);assert.match(c.excerpt,/Critical illness/i);const a=fact(await post("accident_limit"),30000,CUR);assert.match(a.excerpt,/Personal accident/i);fact(await post("life_limit"),250000,CUR);}
  finally{await db.query("DELETE FROM policy_coverages WHERE policy_id=$1 AND category IN ('Critical Illness','Personal Accident')",[CUR]);await clean();}
 });
 // Use the existing isolated pool spy *only* to mutate synthetic records after
 // the last selected-page SELECT completes; changes outside that page must
 // still be detected by the final whole-inventory comparison.
 const {pool}=await import("@/lib/db/client");
 await T("GFH16 historical metadata query failure holds without leaking or fallback",async()=>{
  for(const scope of ["h.account_id=$1","h.account_id=p.account_id"]){
   const original=pool.query;let fired=false;
   pool.query=(async(text:string,params?:unknown[])=>{
    if(typeof text==="string"&&text.includes("NOT EXISTS(SELECT 1 FROM policies h")&&text.includes(scope)){
     fired=true;throw new Error("SYNTHETIC_META_QUERY_FAILURE");
    }
    return (original as any)(text,params);
   }) as typeof pool.query;
   try{
    const r=await post("life_limit");noFact(r);assert.equal(r.code,503);
    assert.doesNotMatch(JSON.stringify(r.a),/SYNTHETIC_META_QUERY_FAILURE/);
    assert.ok(fired,"historical query failure injection point not reached");
   }finally{pool.query=original;}
  }
  fact(await post("life_limit"),250000,CUR);
 });
 async function duringSelectedSource(mut:()=>Promise<void>,work:()=>Promise<void>){
  const original=pool.query;let fired=false;
  pool.query=(async(text:string,params?:unknown[])=>{
   const result=await (original as any)(text,params);
   if(!fired&&typeof text==="string"&&text.includes("SELECT p.id::text AS id,p.file_hash,p.product_name,p.insurer,pp.text")){
    fired=true;await mut();
   }
   return result;
  }) as typeof pool.query;
  try{await work();assert.ok(fired,"selected-page query injection point was not reached");}finally{pool.query=original;}
 }
 await T("GFH07 a newly conflicting OTHER native page after selected-page read must be held",async()=>{
  await db.query("UPDATE policies SET page_count=2,updated_at=now() WHERE id=$1",[CUR]);
  await db.query("INSERT INTO policy_pages(account_id,policy_id,page_number,text,extraction_method) VALUES($1,$2,2,'Administrative information','native')",[A,CUR]);
  try{
   // First prove the fixture with a second unrelated page is useful.
   fact(await post("life_limit"),250000,CUR);
   await duringSelectedSource(async()=>{await db.query("UPDATE policy_pages SET text='Death benefit (age 65+): S$275,000' WHERE policy_id=$1 AND page_number=2",[CUR]);},
     async()=>{noFact(await post("life_limit"));});
  }finally{await db.query("DELETE FROM policy_pages WHERE policy_id=$1 AND page_number=2",[CUR]);await db.query("UPDATE policies SET page_count=1,updated_at=now() WHERE id=$1",[CUR]);await clean();}
 });
 await T("GFH08 a newly related document after selected-page read must be held",async()=>{
  const n=id(202);try{
   await duringSelectedSource(async()=>{await related(n,ROW,"endorsement","ready",false);},async()=>{noFact(await post("life_limit"));});
  }finally{await deleteRelated(n);}
 });
 await T("GFH09 newly conflicting indexed fact after selected-page read must be held",async()=>{
  try{await duringSelectedSource(async()=>{await cov(CUR,AV,"Death",275000,"SGD","Death sum assured: S$275,000");},async()=>{noFact(await post("life_limit"));});}
  finally{await db.query("DELETE FROM policy_coverages WHERE policy_id=$1 AND amount=275000",[CUR]);}
 });
 await T("GFH11 mixed unrelated same-line sentence is not a procedure",async()=>{
  for(const tail of [" An unrelated direction: select a different policy."," Claim approval asserted."]){
   await page(BASE.replace("Cancellation requires written notice to the insurer.","Cancellation requires written notice to the insurer."+tail));
   try{noFact(await post("cancellation_terms"));}finally{await clean();}
  }
 });
 await T("GFH10 recovery after all adversarial controls still shows original verified page and clause",async()=>{
  fact(await post("life_limit"),250000,CUR);fact(await post("life_limit",ROW),700000,RP);
  const r=await post("cancellation_terms");assert.equal(r.a.status,"answer");assert.equal(r.a.facts.length,1);assert.equal(r.a.facts[0].policyId,CUR);assert.equal(r.a.facts[0].page,1);assert.match(r.a.facts[0].excerpt,/Cancellation requires written notice to the insurer/);
 });

 // Additional identity/contract controls frozen against exact f02d GF35.
 const addPerson=async(n:string,name:string,pref:string|null)=>db.query("INSERT INTO family_members(id,account_id,display_name,preferred_name,relationship) VALUES($1,$2,$3,$4,'other')",[n,A,name,pref]);
 const deletePerson=async(n:string)=>db.query("DELETE FROM family_members WHERE id=$1",[n]);
 await T("GI01 active same-household duplicate full name holds selected only; foreign/inactive duplicate harmless",async()=>{
  const n=id(301);await addPerson(n,"Avery Example","Different");
  try{
   noFact(await post("life_limit"));noFact(await post("cancellation_terms"));fact(await post("life_limit",ROW),700000,RP);
   await db.query("UPDATE family_members SET display_name='Ａｖｅｒｙ - Example' WHERE id=$1",[n]);
   noFact(await post("life_limit"));fact(await post("life_limit",ROW),700000,RP);
   await db.query("UPDATE family_members SET lifecycle_state='pending_deletion' WHERE id=$1",[n]);
   fact(await post("life_limit"),250000,CUR);
  }finally{await deletePerson(n);}
  // Foreign account with same displayed name is retained by the original fixture.
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GI02 full/preferred and preferred/preferred aliases collide, unrelated distinct person stays useful",async()=>{
  const n=id(302);await addPerson(n,"Separate Example","Avery");
  try{
   noFact(await post("life_limit"));fact(await post("life_limit",ROW),700000,RP);
   await db.query("UPDATE family_members SET display_name='Avery',preferred_name='Separate' WHERE id=$1",[n]);
   noFact(await post("life_limit"));fact(await post("life_limit",ROW),700000,RP);
   await db.query("UPDATE family_members SET display_name='Separate Example',preferred_name='Avery Example' WHERE id=$1",[n]);
   noFact(await post("life_limit"));fact(await post("life_limit",ROW),700000,RP);
   await db.query("UPDATE family_members SET preferred_name='Rowan' WHERE id=$1",[n]);
   fact(await post("life_limit"),250000,CUR);noFact(await post("life_limit",ROW));
  }finally{await deletePerson(n);}
 });
 await T("GI03 current known normalized contract required; explicit printed contract mismatch holds",async()=>{
  for(const number of [null,"---","   ","Unknown","Not assigned","tbd","Xé1","Ｘ－１"]){
   await db.query("UPDATE policies SET policy_number=$2 WHERE id=$1",[CUR,number]);
   try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}
   finally{await db.query("UPDATE policies SET policy_number='X-1' WHERE id=$1",[CUR]);}
  }
  for(const heading of ["Policy number: X . 1","Policy no. X-1","Policy Number - X-1","Policy #X-1"]){
   await page(heading+"\n"+BASE);try{fact(await post("life_limit"),250000,CUR);}finally{await clean();}
  }
  for(const heading of ["Policy number: Y-9","Policy no. Y-9","Policy Number - Y-9","Policy #Y-9","Policy number:","Policy no. Xé1","Policy number: Unknown","Policy number: tbd","Policy number: ---"]){
   await page(heading+"\n"+BASE);try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}finally{await clean();}
  }
  await db.query("UPDATE policies SET group_policy_number='G-1' WHERE id=$1",[CUR]);
  try{
   await page("Group policy number G . 1\n"+BASE);fact(await post("life_limit"),250000,CUR);
   await page("Group policy number: G-2\n"+BASE);noFact(await post("life_limit"));noFact(await post("cancellation_terms"));
   await page(BASE);await db.query("UPDATE policies SET group_policy_number='Gé1' WHERE id=$1",[CUR]);noFact(await post("life_limit"));
  }finally{await db.query("UPDATE policies SET group_policy_number=NULL WHERE id=$1",[CUR]);await clean();}
 });
 await T("GI04 normalized same-contract collision holds even when second current own schedule has no death row",async()=>{
  const n=id(303);await related(n,AV,"personal_schedule","ready",true);
  try{
   await db.query("UPDATE policies SET policy_number=' x . 1 ',product_name='EquaLife' WHERE id=$1",[n]);
   await db.query("UPDATE policy_pages SET text='Life assured: Avery Example\nAnnual premium S$120' WHERE policy_id=$1",[n]);
   noFact(await post("life_limit"));noFact(await post("cancellation_terms"));fact(await post("life_limit",ROW),700000,RP);
  }finally{await deleteRelated(n);}
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GI05 unknown related metadata by insurer/product holds, unrelated known-person source unaffected",async()=>{
  const n=id(304);await related(n,ROW,"endorsement","ready",false);
  try{
   await db.query("UPDATE policies SET policy_number=NULL,product_name='EquaLife',insurer='Fixture Mutual' WHERE id=$1",[n]);
   noFact(await post("life_limit"));noFact(await post("cancellation_terms"));
   await db.query("UPDATE policies SET policy_number='--',product_name='Completely distinct product',insurer='Different insurer' WHERE id=$1",[n]);
   fact(await post("life_limit"),250000,CUR);noFact(await post("life_limit",ROW));
  }finally{await deleteRelated(n);}
 });
 await T("GI06 explicit replacement relation known same contract positive; wrong/unknown predecessor holds",async()=>{
  await db.query("UPDATE policies SET supersedes_id=$2 WHERE id=$1",[CUR,OLD]);
  try{
   fact(await post("life_limit"),250000,CUR);
   // An unknown-key differently labelled amendment can still be related
   // through the same old predecessor, even if product/insurer differ.
   const relatedId=id(307);await related(relatedId,ROW,"endorsement","ready",false);
   try{
    await db.query("UPDATE policies SET policy_number=NULL,product_name='Separate label',insurer='Different name',supersedes_id=$2 WHERE id=$1",[relatedId,OLD]);
    noFact(await post("life_limit"));noFact(await post("cancellation_terms"));
   }finally{await deleteRelated(relatedId);}
   // Superseded predecessor with the exact same contract key but wrong
   // canonical owner plus forged selected linkage is not proven lineage.
   await db.query("UPDATE policies SET family_member_id=$2 WHERE id=$1",[OLD,ROW]);
   try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}
   finally{await db.query("UPDATE policies SET family_member_id=$2 WHERE id=$1",[OLD,AV]);}
   // Even correct canonical owner with missing selected link or additional
   // member/exclusion cannot independently establish the predecessor.
   await db.query("DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2",[OLD,AV]);
   try{noFact(await post("life_limit"));}
   finally{await db.query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'test',1)",[OLD,AV,A]);}
   await db.query("INSERT INTO policy_members(policy_id,family_member_id,account_id,source,confidence) VALUES($1,$2,$3,'test',1)",[OLD,ROW,A]);
   try{noFact(await post("life_limit"));}
   finally{await db.query("DELETE FROM policy_members WHERE policy_id=$1 AND family_member_id=$2",[OLD,ROW]);}
   await db.query("INSERT INTO policy_member_exclusions(policy_id,family_member_id,account_id) VALUES($1,$2,$3)",[OLD,AV,A]);
   try{noFact(await post("life_limit"));}
   finally{await db.query("DELETE FROM policy_member_exclusions WHERE policy_id=$1 AND family_member_id=$2 AND account_id=$3",[OLD,AV,A]);}
   await db.query("UPDATE policy_members SET source='scheme_reference_match' WHERE policy_id=$1 AND family_member_id=$2",[OLD,AV]);
   try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}
   finally{await db.query("UPDATE policy_members SET source='test' WHERE policy_id=$1 AND family_member_id=$2",[OLD,AV]);}
      fact(await post("life_limit"),250000,CUR);
   await db.query("UPDATE policies SET policy_number='OTHER-9' WHERE id=$1",[OLD]);
   try{noFact(await post("life_limit"));noFact(await post("cancellation_terms"));}
   finally{await db.query("UPDATE policies SET policy_number='X-1' WHERE id=$1",[OLD]);}
   await db.query("UPDATE policies SET supersedes_id=$2 WHERE id=$1",[CUR,RP]);
   noFact(await post("life_limit"));
  }finally{await db.query("UPDATE policies SET supersedes_id=NULL WHERE id=$1",[CUR]);}
 });
 await T("GI07 late selected alias collision after selected-page read must be detected",async()=>{
  const n=id(305);
  try{await duringSelectedSource(async()=>{await addPerson(n,"Avery Example","Different");},async()=>{noFact(await post("life_limit"));});}
  finally{await deletePerson(n);}
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GI08 late normalized contract collision after selected-page read must be detected",async()=>{
  const n=id(306);
  try{await duringSelectedSource(async()=>{
    await related(n,AV,"personal_schedule","ready",true);
    await db.query("UPDATE policies SET policy_number=' X . 1 ' WHERE id=$1",[n]);
    await db.query("UPDATE policy_pages SET text='Life assured: Avery Example\nAnnual premium S$120' WHERE policy_id=$1",[n]);
   },async()=>{noFact(await post("life_limit"));});}
  finally{await deleteRelated(n);}
  fact(await post("life_limit"),250000,CUR);
 });
 await T("GI09 final recovery distinct names and own facts, no scope-wide refusal",async()=>{
  fact(await post("life_limit"),250000,CUR);fact(await post("life_limit",ROW),700000,RP);
  const a=await post("cancellation_terms");assert.equal(a.a.status,"answer");assert.equal(a.a.facts[0].policyId,CUR);
 });
 await T("GF11 strict freeform/unsupported extra fields",async()=>{for(const r of [await post("claim_decision"),await post("life_limit",AV,{question:"Should I cancel EquaLife?"}),await post("life_limit",AV,{amount:1000}),await post("life_limit",AV,{household:B})])assert.ok([400,409].includes(r.code));});
 await T("GF12 exact no network and no paid calls",async()=>{assert.deepEqual(h.networkCalls,[]);});
 console.log(JSON.stringify({passed,failures,network:h.networkCalls.length}));await db.close();process.exit(failures.length||passed!==44?1:0);
}
main().catch(e=>{console.error(e);process.exit(1)});
