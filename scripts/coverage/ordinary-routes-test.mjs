// Synthetic route contract. Real GET handlers and authorization transaction wrapper,
// fake pool and fixture reads. This does not execute SQL or establish RLS behavior.
// Run in its own process on Node 22.15+ with --experimental-strip-types.
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {pathToFileURL} from "node:url";
import {existsSync} from "node:fs";
assert.equal(typeof globalThis.__dailyFixtureAssertNoSocketRefusals,"function","strict no-socket preload required");
let poolQueries=0,tableChecks=0;
const member="11111111-1111-4111-8111-111111111111",ctx={role:"member",userId:"22222222-2222-4222-8222-222222222222",householdId:"33333333-3333-4333-8333-333333333333"};
let guardReads=0,errors=[];
let tableRow,premium,mode,refs,calls,terminal;
let original, pageText, proofRows, reads;
const verified=r=>r.confirmed&&r.evidence_verified;
function held(sql){
 if(sql.includes("FROM policy_pages pp WHERE")||sql.startsWith("SELECT pp.policy_id::text AS policy_id,pp.page_number,pp.text"))return {rows:[{policy_id:"p",page_number:1,text:pageText}]};
 if(sql.startsWith("SELECT pd.policy_id::text AS policy_id,pd.detected_name,"))return {rows:people.map(x=>({policy_id:"p",detected_name:x.name,mine:x.mine}))};
}

const mock={
 "@/lib/documents/paid-part":{paidPartNote:()=>{throw Error("unexpected table")}},
 "@/lib/coverage/held-line":{heldLines:async(_db,_a,_m,rows)=>{assert.equal(rows.length,0);return []}},
 "next/server":{NextResponse:Response},

 "@/lib/db/once-per-request":{sharingReads:f=>f()},
 "@/lib/auth/request-context":{requireHouseholdContext:async()=>ctx,routeErrorResponse:e=>{throw e}},
 "@/lib/db/client":{isUuid:id=>id===member||id===ctx.userId,POOL_WAIT_MS:100,pool:{connect:async()=>{
   const last=++calls===(mode.emptyFamily?1:2);let checked=false;
   const setup=["BEGIN","SET LOCAL ROLE authenticated","SELECT set_config('request.jwt.claim.sub', $1, true)"];
   let committed=false;
   return {release(){assert.ok(committed)},query:async(sql,args)=>{
     if(setup.length){assert.equal(sql,setup.shift());if(!setup.length)assert.deepEqual(args,[ctx.userId]);return {rows:[]}}
     if(sql==="COMMIT"){committed=true;return {rows:[]}}
     if(sql==="ROLLBACK"){committed=true;if(mode.fault!=="exception")errors.push("unexpected rollback");return {rows:[]}}

     if(last)terminal++;
     if(sql.includes("hm.user_id AS actor_id")){
       guardReads++;
       const expected=mode.emptyFamily?null:member;
       const terms=["FROM accounts a","hm.household_id=a.id","hm.user_id=$1::uuid","f.account_id=a.id","f.id=$4::uuid","f.lifecycle_state='active'","a.id=$2::uuid","a.lifecycle_state='active'","current_setting('request.jwt.claim.sub',true)=$1::uuid::text","hm.role::text=$3::text","hm.role IN ('owner','member')","($4::uuid IS NULL OR f.id IS NOT NULL)"];
       if(!last||checked||terms.some(x=>!sql.includes(x))||JSON.stringify(args)!==JSON.stringify([ctx.userId,ctx.householdId,ctx.role,expected])||/limit\s+1/i.test(sql))errors.push("bad final SQL or params "+mode.name);
       checked=true;
       if(mode.fault==="exception")throw Error("synthetic database detail");
       const pass={actor_id:ctx.userId,account_id:ctx.householdId,role:ctx.role,member_id:expected};
       const faults={actor_id:"wrong",account_id:"wrong",member_id:"wrong",role:ctx.role==="owner"?"member":"owner"};
       if(mode.fault in faults)return {rows:[{...pass,[mode.fault]:faults[mode.fault]}]};
       if(mode.fault==="duplicate")return {rows:[pass,pass]};
       if(mode.revoke||["inactive-account","inactive-person","jwt-mismatch","revoked","role-changed"].includes(mode.fault))return {rows:[]};
       return {rows:[pass]};
     }
     if(checked)errors.push("query after scope");

     if(sql.includes("AS page,")){
       assert.deepEqual(args,[ctx.householdId,member,original.filter(verified).map(r=>r.id).sort(),ctx.userId,ctx.role??null]);
       for(const term of ["hm.role=$5::text","hm.user_id=$4::uuid","current_setting('request.jwt.claim.sub',true)","pc.family_member_id=$2","pc.account_id=$1","p.account_id=pc.account_id","pp.account_id=p.account_id","pp.page_number=pc.source_page","m.family_member_id=f.id","m.source<>'scheme_reference_match'","p.superseded_at IS NULL","pc.confirmed AND pc.evidence_verified"])assert.ok(sql.includes(term),term);
       reads++;
       return {rows:structuredClone((mode.revoke||mode.change)&&last?[]:proofRows)};
     }
     if(held(sql))return held(sql);
     if(sql.includes("SELECT display_name"))return {rows:mode.missingPerson?[]:[{display_name:family[1].display_name}]};
     if(sql.includes("policy_reference_coverages")){assert.equal(args[1],member);return {rows:refs}};
     if(sql.includes("FROM policy_coverages")){
       assert.equal(args[1],member);
       return {rows:structuredClone(sql.includes("pc.confirmed=true")?original.filter(verified):original.filter(r=>r.category===args[2]))}
     }
     throw Error(sql);
   }};
 }}},
 "@/lib/benefit-table/app":{appDb:{},benefitTableLive:async()=>{tableChecks++;return mode.channel.endsWith("table")}},
 "@/lib/benefit-table/service":{tableFor:async(db,account)=>{
   assert.equal(account,ctx.householdId);
   return {documents:[],table:{people:[{name:"Noor Aziz",id:mode.channel==="table"?member:"sibling",rows:[tableRow],covers:[]}]}};
 }},
 "@/lib/policies/name-to-check-notes":{nameToCheckNotes:async()=>new Map()},
 "@/lib/policies/not-fully-read":{notFullyRead:async()=>null,notFullyReadNote:()=>null},
 "@/lib/policies/policy-dates-load":{notRenewedDocumentIds:async()=>new Set()},
 "@/lib/policies/trips-over":{endedTripsOf:async()=>new Map()},
};
import {readFileSync} from "node:fs";
const empty=async()=>[], none=()=>null;
const file=process.cwd()+"/app/api/dashboard/route.ts";
const family=[{id:"sibling",display_name:"Hana Lim",relationship:"self",cover_count:1},{id:member,display_name:"Noor Aziz",relationship:"spouse",cover_count:1}];
mock["@/lib/db/client"].query=async(sql,args)=>{poolQueries++;
 assert.equal(args[0],ctx.householdId);
 if(sql.includes("policy_reference_coverages")){assert.equal(args[1],member);return {rows:refs}};
 if(sql==="family")return {rows:family};
 if(held(sql))return held(sql);
 if(sql.includes("AS policy_key")){assert.equal(args[1],member);return {rows:structuredClone(original.filter(verified))}}
 if(sql.includes("NOT (pc.confirmed=true")){assert.equal(args[1],member);return {rows:structuredClone(original.filter(r=>!verified(r)))}}
 if(sql.includes("AS personal_docs"))return {rows:[{personal_docs:1,needs_review:0,reference_docs:0}]};
 if(!/^SELECT/i.test(sql.trim()))throw Error("unexpected query");
 return {rows:[]};
};
Object.assign(mock,{
 "@/lib/family/opening-person":{FAMILY_WITH_COUNTS_SQL:()=>"family",openingPerson:rows=>rows[0]},
 "@/lib/http/background":{runAfterResponse:()=>{throw Error("no background work")}},
 "@/lib/coverage/paper-only":{paperOnlyKinds:empty},
 "@/lib/documents/messy":{NO_COVER_READING_ROLES:[],noCoverReadingSql:()=>"false"},
 "@/lib/documents/not-insurance":{NOT_INSURANCE_SQL:()=>"false"},
 "@/lib/policies/policy-dates-load":{printedEndMembers:empty,loadPolicyDates:empty,notRenewedDocumentIds:async()=>new Set()},
 "@/lib/policies/not-fully-read":{notFullyRead:async()=>({count:0,coverUnknown:0}),notFullyReadNote:none,unownedNotFullyRead:async()=>({ids:[]}),householdNotFullyRead:async()=>({ids:[]}),OWNED_BY_MEMBER:""},
 "@/lib/policies/name-dismissals":{notDismissedCondition:async()=>null,notDismissedClause:()=>""},
 "@/lib/policies/counted-premiums":{countedPremiums:async(account,person)=>{assert.equal(account,ctx.householdId);assert.equal(person.id,member);return {items:mode.channel==="premium"?[premium]:[]}}},
 "@/lib/home/unclaimed-here":{unclaimedForHome:()=>[]},
 "@/lib/family/name-change-load":{nameChangeNotes:async()=>new Map()},
 "@/lib/family/said-died":{personSaidDied:async()=>false},
});
for(const [,symbols,path] of readFileSync(file,"utf8").matchAll(/^import \{([^}]+)\} from "(@\/lib\/(?:policies|home|family)\/[^"]+)"/gm)){
 if(mock[path]||path.endsWith("/document-name")||path.endsWith("/policy-dates"))continue;
 mock[path]={};
 for(const name of symbols.split(",").map(s=>s.trim()).filter(n=>!n.startsWith("type ")))mock[path][name]=empty;
}
mock["@/lib/policies/age-limit-rules"].CHILD_RELATION=/child/i;
delete mock["@/lib/coverage/held-line"];
mock["@/lib/db/additive-schema"]={runAdditive:()=>{throw Error("schema")}};
delete mock["@/lib/documents/messy"];
delete mock["@/lib/policies/trusted"];
globalThis.__ordinary=mock;
registerHooks({resolve(spec,ctx,next){
 if(spec==="./client"&&ctx.parentURL.endsWith("/lib/db/authz-client.ts"))spec="@/lib/db/client";
 if(mock[spec])return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent("export const {"+Object.keys(mock[spec]).join(",")+"}=globalThis.__ordinary["+JSON.stringify(spec)+"]")};
 if(spec.startsWith("@/"))spec=pathToFileURL(process.cwd()+"/"+spec.slice(2)).href;
 if(spec.startsWith(".")||spec.startsWith("file:")){
   const u=new URL(spec,ctx.parentURL);
   if(existsSync(new URL(u.href+".ts")))return {shortCircuit:true,url:u.href+".ts"};
 }
 if(!/^(?:node:|file:|\.)/.test(spec))throw Error("Unexpected external dependency: "+spec);
 return next(spec,ctx);
}});
const {GET}=await import(pathToFileURL(process.cwd()+"/app/api/dashboard/route.ts"));
const {GET:detailGET}=await import(pathToFileURL(process.cwd()+"/app/api/coverage/route.ts"));
const me="Insured person: Noor Aziz", other="Insured person: Hana Lim";
const row={id:"a",policy_id:"p",category:"Personal Accident",amount:"4000",currency:"SGD",source_page:1,version:"file1",coverage_product_name:"Tern Senior Accident",confirmed:true,evidence_verified:true,evidence_text:"Fractures: S$4,000",notes:null};
const people=[{mine:true,name:"Noor Aziz"},{mine:false,name:"Hana Lim"}];
const pa="Personal Accident",plain="Personal accident protection included",q=row.evidence_text;
const non={...row,amount:null,evidence_text:plain};
{
// Separate ancillary proof, revocation, and empty-family controls.
const quote="Death: S$50,000";
const death={...row,category:"Death",evidence_text:quote,amount:"50000",policy_key:"P1",policy_type:"Life",document_product_name:"Tern",document_role:"personal_schedule",document_authority:95,created_at:"2026-01-01",effective_date:"2026-01-01",original_filename:"Tern.pdf",insurer:"Example"};
const ref={id:"ref",policy_id:"r",category:"Death",product_name:row.coverage_product_name,insurer:"Example",notes:"Reference sentinel",source_page:2,original_filename:"Wording.pdf",document_role:"reference",doc_type:"Life",doc_product:"Tern",doc_insurer:"Example"};
const owner={...death,category:"Personal Accident",evidence_text:q,amount:"4000"};
premium={id:"premium",amount:321,currency:"SGD",frequency:"Annual",payment_date:"2026-01-01",product_name:"Premium sentinel"};
tableRow={coverKey:"d1",benefit:"Death benefit",section:null,cover:"Life",product:"Example Life",plan:"Test",pays:"amount",qualifier:null,fromDay:null,maxDays:null,conditions:[],figure:{kind:"printed",amount:72000,currency:"SGD"},source:{documentId:"tbl",document:"Schedule",page:1,excerpt:"Death benefit: S$72,000"}};
const results=[],holds=[];
for(const [name,source,channel="none",revoke=false] of [
 ["current","present"],["lost","present","none",true],["initial-empty","empty"],["empty-revoked","empty","none",true],
 ["no-ids-revoked","none","none",true],["ref-only","none","reference"],["ref-unmatched","empty","reference"],
 ["derived","owner","reference"],["derived-invalid","owner-empty","reference"],["derived-revoke","owner","reference",true],
 ["table","none","table"],["table-other","none","other-table"],["table-unverified","empty","table"],
 ["premium","none","premium"],["premium-unverified","empty","premium"],
 ...["reference","table","premium"].flatMap(c=>["none","empty","present"].map(s=>[c+"-"+s+"-revoke",s,c,true]))
]){
 mode={name,source,channel,revoke};
 original=source==="none"?[]:[source.startsWith("owner")?owner:death];
 pageText=[me,original[0]?.evidence_text].join("\n");
 proofRows=["present","owner"].includes(source)?original.map(r=>({...r,page:pageText,people,members:2})):[];
 refs=channel==="reference"?[ref]:[];
 reads=0;calls=0;terminal=0;
 const h=await GET(new Request("https://fixture.invalid/api/dashboard?poll=1&familyMemberId="+member));
 const dash=await h.json(),hr=reads,hc=calls,ht=terminal;
 reads=0;calls=0;terminal=0;
 const c=await detailGET(new Request("https://fixture.invalid/api/coverage?familyMemberId="+member+"&category=Death"));
 const detail=await c.json(),tile=dash.coverages?.find(r=>r.category==="Death");
 const result={name,http:[h.status,c.status],proofReads:[hr,reads],terminalQueries:[ht,terminal],scopes:[hc,calls],verdict:[tile?.status,detail.verdict],home:[tile?.amount,tile?.displayAmount],confirmed:detail.confirmed?.map(r=>[r.amount,r.evidence_verified,r.evidence_text]),table:detail.table?.map(r=>r.figure),ref:detail.reference?.map(r=>r.notes),derived:detail.derived?.map(r=>[r.amount,r.display_amount,r.ownership_evidence_text]),premium:dash.premiums?.items?.map(r=>r.amount),revocationSimulated:revoke};
 console.log(JSON.stringify(result));
 assert.deepEqual(result.scopes,[2,2]);
 const ids=source!=="none";
 assert.deepEqual(result.terminalQueries,ids?[2,2]:[1,1]);
 assert.deepEqual(result.proofReads,ids?[2,2]:[0,0]);
 const withdrawn=revoke;
 for(const response of [h,c])assert.equal(response.headers.get("cache-control"),"no-store");
 assert.deepEqual(result.http,withdrawn?[409,409]:[200,200]);
 if(withdrawn){
   assert.deepEqual(Object.keys(dash),["error"]);assert.deepEqual(Object.keys(detail),["error"]);
 }else{
   const covered=channel==="table"||source==="owner"||source==="present";
   const onFile=channel==="reference"||source==="empty";
   assert.deepEqual(result.verdict,covered?["covered","covered"]:onFile?["on_file","on_file"]:["not_covered","not_found"]);
   assert.deepEqual(result.table,channel==="table"?["S$72,000"]:[]);
   assert.deepEqual(result.ref,channel==="reference"?["Reference sentinel"]:[]);
   assert.deepEqual(result.derived,source==="owner"?[[null,null,null]]:[]);
   assert.deepEqual(result.premium,channel==="premium"?[321]:[]);
   assert.deepEqual(result.confirmed,source==="present"?[["50000",true,quote]]:source==="empty"?[[null,false,null]]:[]);
   if(source!=="present")assert.ok(result.home.every(v=>v==null));
   if(revoke){assert.ok(dash.activeMember&&detail.member);holds.push(name)}
 }
 results.push(result);
}
console.log(JSON.stringify({characterized:results.length,terminalHold:holds}));
assert.equal(results.length,24);assert.equal(holds.length,0);assert.equal(guardReads,48);assert.deepEqual(errors,[]);
// Keep the source snapshot stable during these authority-only changes.
const extra=[];
async function probe(name,route,expected,requested=member){
 guardReads=0;calls=0;terminal=0;reads=0;
 const url="https://fixture.invalid/api/"+route+"?poll=1&category=Death"+(requested===null?"":"&familyMemberId="+requested);
 const response=await (route==="dashboard"?GET:detailGET)(new Request(url));
 const body=await response.json();
 assert.equal(response.status,expected,name+" "+route);
 assert.equal(response.headers.get("cache-control"),"no-store");
 if(expected!==200)assert.deepEqual(body,{error:expected===404?"Family member not found":"Your documents changed. Refresh to check this cover."});
 else if(mode.emptyFamily){assert.equal(body.activeMember,null);assert.deepEqual(body.family,[]);assert.equal(body.empty,true)}
 else if(route==="dashboard"){assert.equal(body.activeMember.id,member);assert.equal(body.coverages.find(c=>c.category==="Death").amount,50000)}
 else assert.equal(body.confirmed[0].amount,"50000");
 assert.equal(guardReads,expected===404||!["member","owner"].includes(ctx.role)?0:1);
 assert.deepEqual(errors,[]);
 const result={name,route,status:response.status,proof:reads,scope:guardReads,cache:response.headers.get("cache-control"),errorOnly:expected!==200};
 console.log(JSON.stringify(result));extra.push(result);
}
const listed=family.slice();
const faults=["actor_id","account_id","member_id","role","duplicate","inactive-account","inactive-person","jwt-mismatch","revoked","role-changed","exception"];
for(const source of ["none","empty","present"]){
 original=source==="none"?[]:[death];proofRows=source==="present"?[{...death,page:me+"\n"+quote,people,members:2}]:[];
 for(const fault of faults){
   mode={name:source+"-"+fault,channel:"table",fault};
   for(const route of ["dashboard","coverage"])await probe(mode.name,route,409);
 }
}
mode={channel:"none"};
for(const role of ["owner","member","viewer",undefined]){
 ctx.role=role;
 for(const route of ["dashboard","coverage"])await probe("explicit-role-"+role,route,role==="owner"||role==="member"?200:409);
}
ctx.role="member";
mode={channel:"none",name:"source-change",change:true};
for(const route of ["dashboard","coverage"])await probe("source-change",route,409);
mode={channel:"none",name:"no-substitution"};
family.reverse();
await probe("opening-no-request","dashboard",200,null);
family.reverse();
// Singleton request contract. Use only the synthetic people already in the fixture.
const rejected=[];
let duplicateCalls=0;
const key="familyMemberId",otherId="44444444-4444-4444-8444-444444444444";
for(const [label,params] of [
 ["same",key+"="+member+"&"+key+"="+member],
 ["different",key+"="+member+"&"+key+"="+otherId],
 ["unknown-first",key+"="+otherId+"&"+key+"="+member],
 ["blank-first",key+"=&"+key+"="+member],
 ["blank-last",key+"="+member+"&"+key+"="],
 ["both-empty",key+"&"+key+"="],
 ["decoded-key",key+"="+member+"&familyMember%49d="+member],
 ["triple",key+"="+member+"&"+key+"="+member+"&"+key+"="+otherId]
]){
 for(const route of ["dashboard","coverage"]){
   guardReads=0;calls=0;terminal=0;reads=0;poolQueries=0;tableChecks=0;
   const req=new Request("https://fixture.invalid/api/"+route+"?poll=1&category=Death&"+params);
   const response=await (route==="dashboard"?GET:detailGET)(req);
   const body=await response.json();
   const ok=response.status===400&&response.headers.get("cache-control")==="no-store"&&
     JSON.stringify(body)===JSON.stringify({error:"Specify only one family member."})&&
     [guardReads,calls,terminal,reads,poolQueries,tableChecks].every(n=>n===0);
   console.log(JSON.stringify({label,route,http:response.status,keys:Object.keys(body),calls,poolQueries,tableChecks,ok}));
   duplicateCalls++;
   if(!ok)rejected.push([label,route]);
 }
}
const missingCoverage=await detailGET(new Request("https://fixture.invalid/api/coverage?category=Death"));
assert.equal(missingCoverage.status,400);
assert.deepEqual(await missingCoverage.json(),{error:"familyMemberId and category are required"});
console.log("Coverage still requires an explicit member");
assert.equal(duplicateCalls,16);
assert.deepEqual(rejected,[]);
console.log("16 duplicate query rejections passed");
await probe("unknown-person","dashboard",404,"unavailable");
await probe("blank-person","dashboard",404,"");
await probe("unknown-person","coverage",404,"unavailable");
mode.missingPerson=true;
await probe("active-person-not-found","coverage",404);
family.splice(0);
original=[];proofRows=[];
for(const fault of ["ok","actor_id","account_id","role","duplicate","inactive-account","jwt-mismatch","revoked","member_id","exception"]){
 mode={channel:"none",name:"empty-family-"+fault,emptyFamily:true,fault};
 await probe(mode.name,"dashboard",fault==="ok"?200:409,null);
}
mode={channel:"none",emptyFamily:true};
ctx.role="owner";await probe("empty-owner","dashboard",200,null);
ctx.role="member";await probe("requested-empty","dashboard",404);
family.push(...listed);
assert.equal(extra.length,93);console.log(JSON.stringify({extra:extra.length,errors}));

guardReads=0;
}
// Replay only the owner and reference shape. No SQL or table service.
{
const product="Kestrel Shield Protector",insurer="Kestrel Life";
const source=readFileSync("scripts/coverage/home-coverage-verdict-test.ts","utf8");
for(const fragment of ['await line(own, ana, "Death", 200000, "Kestrel Shield Protector", true)','${o.product}\\nPolicy schedule','${product}\\tSum Assured S$${amount.toLocaleString("en-US")}'])assert.ok(source.includes(fragment));
family[1].display_name="Ana Lim";family[1].relationship="child";
mode={channel:"reference",revoke:false};
refs=[{id:"wording",policy_id:"wording-doc",category:"Critical Illness",product_name:product,doc_product:product,doc_type:"Life",doc_insurer:insurer,document_role:"product_summary",original_filename:product+".pdf",insurer,source_page:1}];
for(const good of [false,true]){
 const quote=good?"Death: S$200,000":product+"\tSum Assured S$200,000";
 pageText=good?"Insured person: Ana Lim\n"+quote:product+"\nPolicy schedule";
 original=[{...row,version:good?"file-version":null,category:"Death",amount:"200000",coverage_product_name:product,policy_key:"P1",policy_type:"Life",document_product_name:product,document_role:"personal_schedule",document_authority:95,original_filename:product+".pdf",insurer,evidence_text:quote}];
 proofRows=original.map(r=>({...r,page:pageText,people:good?[{name:"Ana Lim",mine:true}]:[],members:1}));
 reads=0;calls=0;terminal=0;
 const h=await GET(new Request("https://fixture.invalid/api/dashboard?poll=1&familyMemberId="+member));
 const dash=await h.json();assert.equal(reads,2);assert.equal(h.status,200);
 reads=0;calls=0;terminal=0;
 const c=await detailGET(new Request("https://fixture.invalid/api/coverage?familyMemberId="+member+"&category=Critical%20Illness"));
 const detail=await c.json();assert.equal(reads,2);assert.equal(c.status,200);
 const tile=dash.coverages.find(t=>t.category==="Critical Illness");
 console.log(JSON.stringify({v5:good?"separate-sourced-positive":"historical-shape",verdict:[tile.status,detail.verdict],derived:detail.derived.length,total:tile.amount}));
 assert.equal(tile.amount,null);assert.equal(tile.status,good?"covered":"on_file");assert.equal(detail.verdict,tile.status);assert.equal(detail.derived.length,good?1:0);
 assert.ok(detail.derived.every(r=>r.amount===null&&r.display_amount===null&&r.ownership_evidence_text===null));
}
family[1].display_name="Ada Tan";family[1].relationship="spouse";
}
mode={channel:"none",revoke:false};refs=[];
{
// Numeric and explicit inclusion cases use both routes.
const fixtures=[];
const add=(id,rows,page,expected,amounts,expectedReads,extra={})=>fixtures.push({id,rows,page,expected,amounts,expectedReads,...extra});
const d="Death: S$50,000", ci="Critical illness: S$30,000", ex="Only for Plan B members";
const ada="Insured person: Ada Tan";
people[0].name="Ada Tan";
function price(id,page,ok=false,evidence_text=d,amount="50000",currency="SGD"){
 add(id,[{...row,category:"Death",currency,amount,evidence_text}],page,ok?"covered":"on_file",[ok?amount:null],2,{category:"Death",total:ok?Number(amount):null});
}
price("exact-Ada",[ada,d,ci,ex]);
price("clean-neighbor",[ada,d,ci],true);
price("equal-clean",[ada,d,"Critical illness: S$50,000"],true);
price("distant-exclusion",[ada,d,ci,"All benefits are excluded for this person."]);
price("unknown",[ada,d,ci,"See endorsement X"]);
price("before",[ex,ada,d,ci]);
price("distant-life",[ada,d,other,ci,ex]);
price("footer",[ada,d,"Page 1",ex]);
price("after-premium",[ada,d,"Premium: S$200",ex]);
price("mixed-age",[ada,d,"From age 70, every benefit is 50% of the amount shown above.",ex]);
price("other-only",[other,d,ci]);
price("neighbor-conditional",[ada,d,ci+" for eligible members"]);
price("plan-condition",[ada,d,ci,"Plan: Gold members only"]);
price("ambiguous-quote",[ada,d+" depending on plan"],false,d+" depending on plan");
for(const [v,a,ok=false,currency="SGD"] of [["S$1,,,000","1000"],["S$1..2","1.2"],["S$50,00,0","50000"],["S$0","0"],["S$0.00","0"],["S$50,000.","50000"],["S$50,000.01","50000.01",true],["S$50,000.00","50000.0000",true],["S$50,000","50000.000000000001"],["S$9007199254740993","9007199254740992"],["CAD 50,000","50000",true,"CAD"],["CAD 50,000","50000"],["S$50,000","30000"],["ZZZ 50,000","50000",false,"ZZZ"]]){
 const text="Death: "+v;
 price("sum-"+v+"-"+currency,[ada,text],ok,text,a,currency);
}
const inc="Death: Included";
add("own-inclusion",[{...non,category:"Death",evidence_text:inc}],[ada,inc,ci],"covered",[null],2,{category:"Death",total:null});
const results=[];
for(const t of fixtures){
 original=t.rows.map(r=>({...r,policy_key:"P1",policy_type:pa,document_product_name:"Tern",document_role:"personal_schedule",document_authority:95,created_at:"2026-01-01",effective_date:"2026-01-01",original_filename:"Tern.pdf",insurer:"Example"}));
 pageText=t.page.join("\n");
 proofRows=t.noSource?[]:original.filter(verified).map(r=>({...r,page:pageText,people,members:2}));
 reads=0;calls=0;terminal=0;
 const h=await GET(new Request("https://fixture.invalid/api/dashboard?poll=1&familyMemberId="+member));
 const dash=await h.json(),hr=reads;assert.equal(calls,2);assert.equal(terminal,2);
 reads=0;calls=0;terminal=0;
 const c=await detailGET(new Request("https://fixture.invalid/api/coverage?familyMemberId="+member+"&category="+encodeURIComponent(t.category??pa)));
 const detail=await c.json();
 assert.equal(calls,2);assert.equal(terminal,2);
 const tile=dash.coverages?.find(r=>r.category===(t.category??pa));
 const statuses=[tile?.status??String(h.status),detail.verdict??String(c.status)],amounts=detail.confirmed?.map(r=>r.amount)??[];
 const failures=[]; if(JSON.stringify([dash,detail]).includes("private@example.invalid"))failures.push("raw note");
 if(statuses[0]!== (t.expected==="not_found"?"not_covered":t.expected)||statuses[1]!==t.expected)failures.push("status");
 if(JSON.stringify(amounts)!==JSON.stringify(t.amounts))failures.push("amount");
 if(hr!==t.expectedReads||reads!==t.expectedReads)failures.push("read count");
 if(tile?.amount!==t.total)failures.push("total"); if(t.total==null&&tile&&[tile.amount,tile.displayAmount,tile.partialAmount,tile.partialDisplay].some(x=>x!=null))failures.push("headline");
 if(JSON.stringify(detail).includes("9,000"))failures.push("other-cell");
 if(t.id==="age"&&!detail.confirmed[0].notes?.includes("50%"))failures.push("missing condition");
 if(t.id==="probe-archived-V15"&&JSON.stringify(detail).includes("80,000"))failures.push("other-cell");
 const shown=detail.confirmed??[];
 for(const r of shown){
  if(!r.confirmed||!r.evidence_verified){
    if(r.amount!==null||r.period!==null||r.evidence_text!==null||r.confirmed!==false||r.evidence_verified!==false)failures.push("unproven disclosure");
    if(!r.notes||/\d|Hana Lim|Kim Ann|Lee Ann/.test(r.notes))failures.push("unsafe notes");
  }
 }
 if(t.id==="verified-nonmonetary"&&shown[0]?.evidence_text!==plain)failures.push("nonmonetary citation lost");
 if(t.id==="nonmoney-column"&&shown[0]?.evidence_text!=="Included")failures.push("wrong status excerpt");
 if(t.id==="joint-explicit"&&shown[0]?.evidence_text!=="S$4,000")failures.push("wrong joint excerpt");
 if(t.expected==="on_file"&&shown.some(r=>r.evidence_verified))failures.push("verified badge");
 if(t.expected==="409"&&(detail.confirmed||dash.coverages))failures.push("race leaked payload");
 console.log(t.id,JSON.stringify({statuses,amounts,total:tile?.amount,partial:tile?.partial,proofReads:[hr,reads],excerpts:shown.map(r=>r.evidence_text),badges:shown.map(r=>r.evidence_verified),failures}));
 results.push({id:t.id,probe:!!t.probe,dash,detail,failures});
}

assert.equal(results.length,29);

assert.deepEqual(results.filter(t=>t.failures.length).map(t=>[t.id,t.failures]),[]);console.log(results.length,"mandatory paired GET cases passed");

}

assert.equal(guardReads,62);assert.deepEqual(errors,[]);console.log("PASS 55 prior pairs and 93 extra route probes");
