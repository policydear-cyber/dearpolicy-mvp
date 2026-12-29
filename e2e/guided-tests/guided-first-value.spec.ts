/** Private candidate: one actual local browser/Auth/upload/job/guided-source journey.
 * No mocked application API responses, no customer material, no hosted scanner/model/Auth.
 * Use dedicated synthetic job based on v11-auth, not the existing legacy sharded suites.
 * This fixture is unrun and must fail rather than seed a missing fact.
 */
import { test, expect, type Page, type BrowserContext, type Browser } from "@playwright/test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFileSync, renameSync } from "node:fs";
import { existsSync, lstatSync, realpathSync, readdirSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import JSZip from "jszip";
import { api, emailFor, newPassword, outboxLink, authUserId, recordHousehold, hardenNavigation, hideDevOverlay, signInThroughUi } from "../support/journey";
import { addedId, cases, schedule, verifyFact, verifyPreview, type Schedule } from "../support/duplicate-schedules";
import { PREFIX } from "../support/synthetic";

const NAME="Avery Example", INSURER="Synthetic Test Assurance (fictitious)";
const MIME="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const required=(k:string,v:string)=>assert.equal(process.env[k],v,k);
const phase=(value:"signup-a"|"signup-b"|"pre-upload"|"upload-a"|"upload-b"|"guided"|"membership"|"revoke"|"teardown")=>{
 const file=path.resolve("e2e-results/guided-first-value-phase");
 writeFileSync(file+".tmp",value+"\n");renameSync(file+".tmp",file);
};
function guard(){
 required("DEARPOLICY_GUIDED_FIRST_VALUE_E2E","1");
 required("DEARPOLICY_BETA_GUIDED_FACTS","1");
 required("DEARPOLICY_TEST_AUTH_ADAPTER","fake-gotrue");
 required("DEARPOLICY_DETERMINISTIC_MODEL","synthetic-e2e");
 required("STORAGE_DRIVER","local");
 required("VIRUSTOTAL_API_BASE_URL","http://127.0.0.1:4010/vt");
 required("VIRUSTOTAL_UPLOAD_FILES","true");
 required("SUPABASE_URL","http://127.0.0.1:4020");
 required("E2E_AUTH_BASE_URL","http://localhost:3100");
 assert.ok(process.env.E2E_RUN_ID && /^[a-zA-Z0-9_-]+$/.test(process.env.E2E_RUN_ID));
 assert.ok(!process.env.DEV_AUTH_ENABLED && !process.env.VERCEL && !process.env.VERCEL_ENV);
 assert.ok(!process.env.MALWARE_SCANNING_INTENTIONALLY_DISABLED && !process.env.DP_GATE_DEBUG);
 const u=new URL(process.env.DATABASE_URL??"");
 assert.ok(["localhost","127.0.0.1"].includes(u.hostname));
 assert.equal(u.port,"5432");assert.equal(u.pathname,"/dearpolicy");
 assert.equal(u.username,"dearpolicy");assert.equal(u.password,"dearpolicy");
 assert.equal(u.search,"");assert.equal(u.hash,"");
 // No real provider credentials in the dedicated synthetic job.
 assert.ok(!Object.keys(process.env).some(k=>/OPENAI|ANTHROPIC|GEMINI|BAIDU|PINECONE|GOOGLE_AI/i.test(k)&&!!process.env[k]));
}
async function nativeFixture(tag:"A"|"B",amount:number){
 const product=PREFIX+" GuidedLife"+tag, number=PREFIX+"-LIFE-"+tag;
 const line="Death sum assured: S$"+amount.toLocaleString("en-US")+(tag==="A"?", until age 65":"");
 const payload={documentType:"Policy Schedule",documentRole:"personal_schedule",documentNotes:[],insurer:INSURER,
  productName:product,productsMentioned:[],policyNumber:number,groupPolicyNumber:null,policyType:"Life",policyholder:null,
  personalCoverageConfirmed:true,startDate:"2025-01-01",renewalOrExpiryDate:null,
  insuredPeople:[{name:NAME,relationshipHint:null,coverages:[{category:"Death",productName:product,policyNumber:null,amount,currency:"SGD",notes:null,sourcePage:1,evidenceText:line,evidenceVerified:false}]}],
  referenceCoverages:[],premium:{amount:null,currency:null,frequency:null},paymentRecords:[],keyExclusions:[],waitingPeriods:[],deductiblesAndCoinsurance:[],riders:[]};
 const encoded=Buffer.from(JSON.stringify(payload)).toString("base64");
 const xml=(s:string)=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
 const para=(s:string)=>'<w:p><w:r><w:t xml:space="preserve">'+xml(s)+'</w:t></w:r></w:p>';
 const first=["Policy Schedule", "SYNTHETIC TEST DOCUMENT - NOT A REAL POLICY", "Issued by "+INSURER, product,
  "Policy number: "+number,"Effective date: 2025-01-01","Life assured: "+NAME,line,"Cancellation requires written notice to the insurer."];
 const body=[...first.map(para),'<w:p><w:r><w:br w:type="page"/></w:r></w:p>',
  ...["Synthetic extraction control block (test harness only)","DPTEST-EXTRACTION:",...(encoded.match(/.{1,80}/g)??[]),":DPTEST-END"].map(para)].join("");
 const zip=new JSZip();
 zip.file("[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
 zip.file("_rels/.rels",'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
 zip.file("word/document.xml",'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'</w:body></w:document>');
 const buffer=await zip.generateAsync({type:"nodebuffer",compression:"DEFLATE"});
 return {tag,product,number,line,amount,buffer,name:PREFIX+"-guided-"+tag+".docx",hash:createHash("sha256").update(buffer).digest("hex")};
}
// Next 16.3.5 App Router uses this exact same-origin development HMR endpoint.
// Connecting it triggers an unrelated package-registry version lookup on SYNC.
// The browser fixture does not need hot reload; preserve every product HTTP API.
const isDevHmr=(u:URL)=>u.protocol==="ws:"&&u.hostname==="localhost"&&u.port==="3100"&&u.pathname==="/_next/hmr"&&!u.username&&!u.password&&!u.hash&&u.searchParams.size===1&&!!u.searchParams.get("id");
async function ownContext(browser:Browser, external:string[]){
 const ctx=await browser.newContext({baseURL:"http://localhost:3100",serviceWorkers:"block"});
 let hmrBlocked=0;
 // Playwright's routed WebSocket never contacts the server without connectToServer().
 // Leave this exact tooling socket open silently; send no mocked HMR messages.
 await ctx.routeWebSocket(isDevHmr,()=>{hmrBlocked++;});
 await ctx.route("**/*",route=>{
  const u=new URL(route.request().url());
  if(["http:","https:"].includes(u.protocol)&&(!["localhost","127.0.0.1"].includes(u.hostname)||!["3100","4010","4020"].includes(u.port))){
   external.push(u.origin);return route.abort();
  }
  return route.continue();
 });
 const page=hardenNavigation(await ctx.newPage());
 // Only fixed counts: no raw exceptions, URLs, response bodies, or credentials.
 const errors={hydration:0,chunk:0,module:0,other:0};
 const failed={script:{http4xx:0,http5xx:0,requestFailed:0},rsc:{http4xx:0,http5xx:0,requestFailed:0}};
 const diagnosticKind=(request:import("@playwright/test").Request):"script"|"rsc"|null=>{
  const u=new URL(request.url());
  if(u.origin!=="http://localhost:3100")return null;
  if(request.resourceType()==="script")return "script";
  if(u.searchParams.has("_rsc")||request.headers().rsc==="1")return "rsc";
  return null;
 };
 page.on("pageerror",error=>{
  const message=error.message;
  if(/hydration|hydrate|server rendered/i.test(message))errors.hydration++;
  else if(/chunkload|loading chunk|failed to load chunk/i.test(message))errors.chunk++;
  else if(/module|import/i.test(message))errors.module++;
  else errors.other++;
 });
 page.on("response",response=>{
  const kind=diagnosticKind(response.request());
  if(kind&&response.status()>=500)failed[kind].http5xx++;
  else if(kind&&response.status()>=400)failed[kind].http4xx++;
 });
 page.on("requestfailed",request=>{const kind=diagnosticKind(request);if(kind)failed[kind].requestFailed++;});
 await hideDevOverlay(page);
 return {ctx,page,hmrCount:()=>hmrBlocked,diagnostics:()=>({hmrBlocked,errors,failed})};
}
async function invitedSignup(page:Page,email:string,householdName:string){
 const initial=newPassword(),final=newPassword();
 await page.goto("/signup");await expect(page.locator("#su-email")).toBeVisible();
 await expect(page.locator("#su-household, #su-currency")).toHaveCount(0);
 // Wait for actual SignupForm React interaction before entering any credentials.
 // The server-rendered HTML alone cannot change password visibility.
 const password=page.locator("#su-password");
 // A state-derived hint also recovers a harmless character typed before
 // hydration via SignupForm’s existing useTypedEarly mount effect.
 const hint=page.locator("#su-password-hint");
 await expect(hint).toHaveText("At least 8 characters.");
 await password.fill("x");
 await expect(hint).toHaveText("7 more characters needed.",{timeout:15_000});
 await password.fill("");
 await expect(hint).toHaveText("At least 8 characters.",{timeout:15_000});
 await page.getByRole("button",{name:"Show password",exact:true}).click();
 await expect(password).toHaveAttribute("type","text",{timeout:15_000});
 await expect(page.getByRole("button",{name:"Hide password",exact:true})).toBeVisible({timeout:15_000});
 await page.getByRole("button",{name:"Hide password",exact:true}).click();
 await expect(password).toHaveAttribute("type","password",{timeout:15_000});
 await page.locator("#su-email").fill(email);await password.fill(initial);
 const submit=page.getByRole("button",{name:"Create account"});
 await expect(submit).toBeEnabled({timeout:15_000});
 await submit.click();
 await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
 const link=await outboxLink(email);assert.ok(["localhost","127.0.0.1"].includes(new URL(link).hostname));
 await page.goto(link);await page.waitForURL(u=>u.pathname==="/update-password");
 await expect(page.getByRole("heading",{level:1})).toHaveText("Finish setting up");
 await page.locator("#up-password").fill(final);await page.locator("#up-household").fill(householdName);await page.locator("#up-currency").selectOption("SGD");
 await page.getByRole("button",{name:"Save and continue"}).click();await page.waitForURL(u=>u.pathname==="/");
 const hh=await api(page,"/api/household");expect(hh.status).toBe(200);expect(hh.body.activeHouseholdName).toBe(householdName);
 const householdId=hh.body.activeHouseholdId as string;recordHousehold(householdId);
 // Actual second sign-in, not a dev identity or a seeded membership.
 await page.context().clearCookies();await signInThroughUi(page,email,final);
 const after=await api(page,"/api/household");expect(after.body.activeHouseholdId).toBe(householdId);
 const people=await api(page,"/api/family",{method:"POST",body:{displayName:NAME,relationship:"self"}});
 expect(people.status).toBe(201);const memberId=people.body.member.id as string;
 const m=await api(page,"/api/chat/guided");expect(m.status).toBe(200);expect(m.body).toMatchObject({enabled:true,householdId,owner:true});expect(m.body.people).toContainEqual({id:memberId,name:NAME});
 return {householdId,memberId,userId:await authUserId(email)};
}
const ask=(page:Page,h:string,m:string)=>api(page,"/api/chat/guided",{method:"POST",body:{household:h,memberId:m,topic:"life_limit"}});
function noFact(r:{status:number;body:any},secret:string,expectedStatus:number,foreignPolicyId?:string){
 expect(r.status).toBe(expectedStatus);
 if(r.status===200){expect(["uncertain","unavailable"]).toContain(r.body.status);expect(r.body.facts).toEqual([]);}
 else if(r.body&&typeof r.body==="object"&&"facts" in r.body)expect(r.body.facts).toEqual([]);
 const raw=JSON.stringify(r.body);
 expect(raw).not.toContain(secret);expect(raw.replace(/,/g,"")).not.toContain(secret.replace(/,/g,""));
 if(foreignPolicyId)expect(raw).not.toContain(foreignPolicyId);
}
async function uploadAndVerify(db:Client,page:Page,h:string,m:string,d:Awaited<ReturnType<typeof nativeFixture>>){
 await page.goto("/policies");
 await page.locator(".upload-form select").selectOption({value:m});
 await page.locator(".upload-form input[type=file]").setInputFiles({name:d.name,mimeType:MIME,buffer:d.buffer});
 await page.getByRole("button",{name:"Upload and read"}).click();
 await expect(page.locator(".upload-panel .upload-status")).toContainText(/DearPolicy is reading it now/i,{timeout:120_000});
 let policyId="";
 await expect.poll(async()=>{
  const r=await api(page,"/api/policies");expect(r.status).toBe(200);
  const rows=r.body.policies.filter((p:any)=>p.original_filename===d.name);if(!rows.length)return "waiting";
  expect(rows).toHaveLength(1);policyId=rows[0].id;
  if(rows[0].processing_status==="failed")throw Error("synthetic actual upload reading failed");
  const j=(await db.query("SELECT status,attempt_count FROM background_jobs WHERE job_type='policy_processing' AND account_id=$1 AND idempotency_key=$2",[h,policyId])).rows;
  if(j.some(x=>x.status==="dead_letter"))throw Error("synthetic actual processing job dead-lettered");
  return rows[0].quarantine_status+"/"+rows[0].processing_status+"/"+(j[0]?.status??"waiting");
 },{timeout:300_000,intervals:[1000,1500,2500]}).toBe("scan_clean/ready/succeeded");
 const p=(await db.query("SELECT id,file_hash,policy_number,document_role,personal_coverage_confirmed,family_member_id,scan_provider,scanned_at,processing_status FROM policies WHERE account_id=$1 AND id=$2",[h,policyId])).rows;
 expect(p).toHaveLength(1);expect(p[0]).toMatchObject({file_hash:d.hash,policy_number:d.number,document_role:"personal_schedule",personal_coverage_confirmed:true,family_member_id:m,processing_status:"ready"});
 expect(p[0].scan_provider).toBeTruthy();expect(p[0].scanned_at).toBeTruthy();
 const pg=(await db.query("SELECT page_number,text,extraction_method FROM policy_pages WHERE account_id=$1 AND policy_id=$2 ORDER BY page_number",[h,policyId])).rows;
 expect(pg.length).toBeGreaterThan(0);expect(pg.every(x=>x.extraction_method==="native")).toBe(true);expect(pg[0].text).toContain(d.line);
 const cov=(await db.query("SELECT category,amount::text AS amount,currency,source_page,evidence_text,evidence_verified,confirmed,passage_verified FROM policy_coverages WHERE account_id=$1 AND family_member_id=$2 AND policy_id=$3 AND category='Death'",[h,m,policyId])).rows;
 expect(cov).toHaveLength(1);expect(cov[0]).toMatchObject({currency:"SGD",source_page:1,evidence_verified:true,confirmed:true,passage_verified:true});expect(Number(cov[0].amount)).toBe(d.amount);
 expect(cov[0].evidence_text).toContain(d.line);
 const result=await ask(page,h,m);expect(result.status).toBe(200);expect(result.body.status).toBe("answer");expect(result.body.facts).toHaveLength(1);
 expect(result.body.facts[0]).toMatchObject({kind:"printed_limit",policyId,page:1,excerpt:d.line,amountText:"S$"+d.amount.toLocaleString("en-US")});
 return policyId;
}
// Actual failed intake -> recovery. Only the synthetic local storage subtree
// for the freshly invited account is inspected. Empty parent directories are
// not uploaded objects; any retained file is a failure.
function localObjects(h:string){
 assert.match(h,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
 const root=path.resolve(".guided-first-value-storage");
 required("LOCAL_STORAGE_DIR",root);
 assert.ok(lstatSync(root).isDirectory()&&!lstatSync(root).isSymbolicLink()&&realpathSync(root)===root&&path.dirname(root)===realpathSync(process.cwd()));
 const folder=path.join(root,h);
 const names:string[]=[];
 function walk(dir:string){
  assert.ok(dir.startsWith(root+path.sep)&&realpathSync(dir)===dir&&lstatSync(dir).isDirectory()&&!lstatSync(dir).isSymbolicLink());
  for(const name of readdirSync(dir)){
   const file=path.join(dir,name),st=lstatSync(file);
   assert.ok(!st.isSymbolicLink()&&realpathSync(file)===file&&file.startsWith(folder+path.sep));
   if(st.isDirectory())walk(file);else{assert.ok(st.isFile());names.push(path.relative(folder,file));}
  }
 }
 if(existsSync(folder))walk(folder);
 return names.sort();
}
async function refusedWordThenRecover(db:Client,page:Page,h:string,m:string,stats:()=>Promise<unknown>){
 const snapshot=async()=>{
  const rows=await db.query("SELECT (SELECT count(*)::int FROM policies WHERE account_id=$1) AS policies,(SELECT count(*)::int FROM background_jobs WHERE account_id=$1 AND job_type='policy_processing') AS jobs",[h]);
  return {counts:rows.rows[0],objects:localObjects(h),scan:await stats()};
 };
 const before=await snapshot();expect(before.counts).toEqual({policies:0,jobs:0});expect(before.objects).toEqual([]);
 const zip=new JSZip();zip.file("readme.txt","Harmless synthetic ZIP, not a Word document");
 const buffer=await zip.generateAsync({type:"nodebuffer"});
 await page.goto("/policies");
 await page.locator(".upload-form select").selectOption({value:m});
 const input=page.locator(".upload-form input[type=file]"),upload=page.getByRole("button",{name:"Upload and read"});
 await input.setInputFiles({name:PREFIX+"-damaged.docx",mimeType:MIME,buffer});
 await expect(upload).toBeEnabled();
 const response=page.waitForResponse(r=>new URL(r.url()).origin==="http://localhost:3100"&&new URL(r.url()).pathname==="/api/policies/upload/finalize"&&r.request().method()==="POST");
 await upload.click();
 const refused=await response;expect(refused.status()).toBe(400);
 const reason="This Word file looks damaged. Open it in Word and save it again, or download it again, then upload it.";
 expect(await refused.json()).toEqual({error:reason,reasonCode:"CORRUPTED_FILE"});
 await expect(page.locator(".upload-panel .upload-status[role=alert]")).toContainText("Not uploaded.");
 await expect(page.locator(".upload-panel .upload-status[role=alert]")).toContainText(reason);
 await expect(input).toHaveValue("");await expect(upload).toBeDisabled();
 expect(await snapshot()).toEqual(before);
 noFact(await ask(page,h,m),"250,000",200);
 console.log("GUIDED RECOVERY REFUSAL: real damaged Word rejected; choice cleared; no document, job, stored object or scan");
}
async function currentFile(page:Page,id:string){
 return page.evaluate(async(policyId)=>{
  const r=await fetch("/api/policies/"+encodeURIComponent(policyId)+"/file",{redirect:"manual",cache:"no-store"});
  let digest:string|null=null;
  if(r.status===200){const data=await r.arrayBuffer();digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");}
  return {status:r.status,digest,cache:r.headers.get("cache-control")};
 },id);
}
async function withdrawCitedPolicy(db:Client,page:Page,h:string,m:string,policyId:string,d:Awaited<ReturnType<typeof nativeFixture>>){
 // Positive raw-file control before mutation; digest only, no raw content.
 const before=await currentFile(page,policyId);expect(before.status).toBe(200);
 expect(before.digest).toBe(d.hash.replace(/^sha256:/,""));expect(before.cache).toContain("no-store");
 await page.goto("/policies");
 const card=page.locator("#doc-"+policyId);await expect(card).toBeVisible();
 const remove=card.getByRole("button",{name:"Delete",exact:true});
 await remove.click();
 await expect(card.getByRole("button",{name:"Confirm delete",exact:true})).toBeVisible();
 const still=(await db.query("SELECT lifecycle_state FROM policies WHERE account_id=$1 AND id=$2",[h,policyId])).rows;
 expect(still).toEqual([{lifecycle_state:"active"}]);
 const response=page.waitForResponse(r=>new URL(r.url()).origin==="http://localhost:3100"&&new URL(r.url()).pathname==="/api/policies/"+policyId&&r.request().method()==="DELETE");
 await card.getByRole("button",{name:"Confirm delete",exact:true}).click();
 const deleted=await response;expect(deleted.status()).toBe(200);
 expect(await deleted.json()).toMatchObject({deleted:true,id:policyId,status:"completed"});
 await expect(page.getByTestId("library-notice")).toContainText(/Deleted .*no longer used in answers/);
 await expect(card).toHaveCount(0);
 const active=(await db.query("SELECT id FROM policies WHERE account_id=$1 AND id=$2 AND lifecycle_state='active'",[h,policyId])).rows;
 expect(active).toEqual([]);
 const list=await api(page,"/api/policies");expect(list.status).toBe(200);expect(list.body.policies.some((p:any)=>p.id===policyId)).toBe(false);
 const raw=await currentFile(page,policyId);expect(raw.status).toBe(404);expect(raw.digest).toBeNull();expect(raw.cache).toContain("no-store");
 const answer=await ask(page,h,m);noFact(answer,d.amount.toLocaleString("en-US"),200,policyId);
 expect(answer.body.status).toBe("uncertain");
 expect(answer.body.message).toContain("This does not mean there is no cover.");
 const home=await api(page,"/api/dashboard?familyMemberId="+encodeURIComponent(m)+"&poll=1");expect(home.status).toBe(200);expect(home.body.activeMember?.id).toBe(m);
 expect(home.body.coverages.filter((c:any)=>c.category==="Death"&&["covered","on_file"].includes(c.status))).toEqual([]);
 const coverage=await api(page,"/api/coverage?familyMemberId="+encodeURIComponent(m)+"&category=Death");
 expect(coverage.status).toBe(200);expect(coverage.body.member.id).toBe(m);expect(coverage.body.verdict).toBe("not_found");
 expect(coverage.body.confirmed).toEqual([]);expect(coverage.body.derived).toEqual([]);expect(coverage.body.reference).toEqual([]);
 for(const payload of [home.body,coverage.body,answer.body])for(const marker of [policyId,"GuidedLife"+d.tag,d.amount.toLocaleString("en-US"),String(d.amount),d.line])expect(JSON.stringify(payload)).not.toContain(marker);
 await page.goto("/");
 await expect(page.getByRole("heading",{name:"Let’s read your first policy."})).toBeVisible();
 await expect(page.locator("a.coverage-card").filter({hasText:"Death"})).toHaveCount(0);
 await page.goto("/coverage?member="+encodeURIComponent(m)+"&category=Death");
 await expect(page.getByRole("heading",{name:"Not found in your documents",exact:true})).toBeVisible();
 await expect(page.getByText(/That is not the same as having no cover/)).toBeVisible();
 await expect(page.locator(".evidence-card")).toHaveCount(0);
 await page.goto("/chat");const guided=page.getByTestId("guided-ask");await expect(guided).toBeVisible();
 await page.getByLabel("Whose policy?").selectOption(m);await page.getByLabel("What would you like to check?").selectOption("life_limit");
 await page.getByRole("button",{name:"Check policy"}).click();
 const result=page.getByTestId("guided-result");await expect(result).toContainText("This does not mean there is no cover.");
 await expect(result.getByRole("link",{name:/cited page/})).toHaveCount(0);
 await expect(result).not.toContainText(d.amount.toLocaleString("en-US"));
 console.log("GUIDED RECOVERY DELETION: owner confirmed source removal; Documents/Home/Coverage/Ask withhold old source; raw read denied");
}
// E7: re-use the exact uploaded source, no extra seeded fact or model call.
// Home intentionally displays a source-labelled status, not an amount. Its
// actual payload supplies Coverage's amount. Assert both layers honestly.
async function crossSurface(page:Page,memberId:string,policyId:string,d:Awaited<ReturnType<typeof nativeFixture>>,foreign:Awaited<ReturnType<typeof nativeFixture>>,foreignPolicyId:string){
 const amount="S$"+d.amount.toLocaleString("en-US"), foreignAmount=foreign.amount.toLocaleString("en-US");
 const homePath="/api/dashboard?familyMemberId="+encodeURIComponent(memberId)+"&poll=1";
 const home=await api(page,homePath);expect(home.status).toBe(200);expect(home.body.activeMember?.id).toBe(memberId);
 const death=home.body.coverages.filter((c:any)=>c.category==="Death");expect(death).toHaveLength(1);
 expect(death[0]).toMatchObject({status:"covered",amount:d.amount,currency:"SGD",reviewRequired:false,count:1});
 expect(JSON.stringify([death[0].policyNames,death[0].sources])).toContain("GuidedLife"+d.tag);
 expect(JSON.stringify(home.body)).not.toContain(foreignPolicyId);expect(JSON.stringify(home.body)).not.toContain("GuidedLife"+foreign.tag);
 expect(JSON.stringify(home.body)).not.toContain(foreignAmount);expect(JSON.stringify(home.body)).not.toContain(String(foreign.amount));
 const coverPath="/coverage?member="+encodeURIComponent(memberId)+"&category=Death";
 const coverage=await api(page,"/api/coverage?familyMemberId="+encodeURIComponent(memberId)+"&category=Death");
 expect(coverage.status).toBe(200);expect(coverage.body.member).toMatchObject({id:memberId,name:NAME});expect(coverage.body.verdict).toBe("covered");
 const lines=coverage.body.confirmed.filter((r:any)=>r.policy_id===policyId);expect(lines).toHaveLength(1);
 expect(lines[0]).toMatchObject({currency:"SGD",source_page:1,evidence_verified:true,evidence_text:d.line});expect(Number(lines[0].amount)).toBe(d.amount);
 expect(JSON.stringify(coverage.body)).not.toContain(foreignPolicyId);expect(JSON.stringify(coverage.body)).not.toContain("GuidedLife"+foreign.tag);
 expect(JSON.stringify(coverage.body)).not.toContain(foreignAmount);expect(JSON.stringify(coverage.body)).not.toContain(String(foreign.amount));
 await page.goto("/");
 const person=page.getByRole("group",{name:"Whose cover"}).getByRole("button",{name:/Avery Example/});
 await expect(person).toHaveCount(1);await person.click();await expect(person).toHaveAttribute("aria-pressed","true");
 const card=page.getByTestId("home-cards").locator("a.coverage-card").filter({hasText:"Death"});
 await expect(card).toHaveCount(1);await expect(card).toHaveAttribute("href",coverPath);
 await expect(card).toContainText("Cover found");await expect(card).toContainText(new RegExp("GuidedLife"+d.tag,"i"));
 // This status-only product design is intentional: don't fabricate an amount
 // or age qualifier on Home. The authenticated API provides the amount.
 await expect(card).not.toContainText(amount);await expect(card).not.toContainText(foreignAmount);
 await card.click();await expect(page).toHaveURL(u=>u.pathname==="/coverage"&&u.searchParams.get("member")===memberId&&u.searchParams.get("category")==="Death");
 const sourceCard=page.locator(".evidence-card").filter({hasText:new RegExp("GuidedLife"+d.tag,"i")}).filter({has:page.locator(".source-details")});
 await expect(sourceCard).toHaveCount(1);await expect(sourceCard.locator(".evidence-amount")).toContainText(amount);
 await expect(sourceCard.locator(".evidence-meta")).toContainText("Page 1");
 const details=sourceCard.locator("details.source-details");await details.locator("summary").click();
 await expect(details.locator("blockquote")).toHaveText("“"+d.line+"”");await expect(details.locator("blockquote")).toBeVisible();
 await expect(sourceCard).not.toContainText(foreignAmount);
}
async function crossSurfaceForeign(page:Page,foreignMemberId:string,ownMemberId:string,foreignPolicyId:string,foreign:Awaited<ReturnType<typeof nativeFixture>>){
 // Dashboard deliberately falls back to a current household member on an
 // unknown requested id, whereas Coverage's exact subject returns 404.
 const home=await api(page,"/api/dashboard?familyMemberId="+encodeURIComponent(foreignMemberId)+"&poll=1");
 expect(home.status).toBe(200);expect(home.body.activeMember?.id).toBe(ownMemberId);
 const secret=foreign.amount.toLocaleString("en-US");
 for(const value of [foreignPolicyId,"GuidedLife"+foreign.tag,secret,String(foreign.amount)])expect(JSON.stringify(home.body)).not.toContain(value);
 const coverage=await api(page,"/api/coverage?familyMemberId="+encodeURIComponent(foreignMemberId)+"&category=Death");
 expect(coverage.status).toBe(404);
 for(const value of [foreignPolicyId,"GuidedLife"+foreign.tag,secret,String(foreign.amount)])expect(JSON.stringify(coverage.body)).not.toContain(value);
}

// Separate final-page completeness witness: real three-page native PDF, no stored page or evidence seeded.
async function clearThreePagePdf(){
 const {PDFDocument,StandardFonts}=await import("pdf-lib");
 const product=PREFIX+" Guided Clear PDF",number=PREFIX+"-CLEAR-PDF",amount=345000;
 const line="Death sum assured: S$345,000, until age 67";
 const cancellation="Cancellation requires written notice to the insurer.";
 const payload={documentType:"Policy Schedule",documentRole:"personal_schedule",documentNotes:[],insurer:INSURER,
  productName:product,productsMentioned:[],policyNumber:number,groupPolicyNumber:null,policyType:"Life",policyholder:null,
  personalCoverageConfirmed:true,startDate:"2025-01-01",renewalOrExpiryDate:null,
  insuredPeople:[{name:NAME,relationshipHint:null,coverages:[{category:"Death",productName:product,policyNumber:null,amount,currency:"SGD",notes:null,sourcePage:3,evidenceText:line,evidenceVerified:false}]}],
  referenceCoverages:[],premium:{amount:null,currency:null,frequency:null},paymentRecords:[],keyExclusions:[],waitingPeriods:[],deductiblesAndCoinsurance:[],riders:[]};
 const control=Buffer.from(JSON.stringify(payload)).toString("base64");
 const authored=[
  ["Policy Schedule","SYNTHETIC TEST DOCUMENT - NOT A REAL POLICY","Issued by "+INSURER,product,"Policy number: "+number,"Effective date: 2025-01-01","Life assured: "+NAME,cancellation],
  ["Administrative information","Correspondence address is recorded separately.","Please quote the policy number in correspondence."],
  ["Schedule of Benefits","Policy number: "+number,"Life assured: "+NAME,line],
 ];
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
 authored.forEach((words,i)=>{
  const page=pdf.addPage([595,842]);
  const text=i===1?[...words,"Synthetic extraction control block (test harness only)","DPTEST-EXTRACTION:",...(control.match(/.{1,80}/g)??[]),":DPTEST-END"]:words;
  text.forEach((word,j)=>page.drawText(word,{x:48,y:790-j*18,size:9,font}));
  page.drawText("Page "+(i+1)+" of 3",{x:260,y:30,size:8,font});
 });
 const buffer=Buffer.from(await pdf.save());
 expect((await PDFDocument.load(buffer)).getPageCount()).toBe(3);
 return {name:PREFIX+"-clear-three-page.pdf",number,product,amount,line,cancellation,authored,buffer,hash:createHash("sha256").update(buffer).digest("hex")};
}
async function uploadClearThreePagePdf(db:Client,page:Page,h:string,m:string,d:Awaited<ReturnType<typeof clearThreePagePdf>>){
 await page.goto("/policies");
 await page.locator(".upload-form select").selectOption({value:m});
 await page.locator(".upload-form input[type=file]").setInputFiles({name:d.name,mimeType:"application/pdf",buffer:d.buffer});
 await page.getByRole("button",{name:"Upload and read"}).click();
 await expect(page.locator(".upload-panel .upload-status")).toContainText(/DearPolicy is reading it now/i,{timeout:120_000});
 let id="";
 await expect.poll(async()=>{
  const r=await api(page,"/api/policies");expect(r.status).toBe(200);
  const found=r.body.policies.filter((p:any)=>p.original_filename===d.name);if(!found.length)return "waiting";
  expect(found).toHaveLength(1);id=found[0].id;
  if(found[0].processing_status==="failed")throw Error("clear synthetic PDF failed");
  const jobs=(await db.query("SELECT status,attempt_count FROM background_jobs WHERE job_type='policy_processing' AND account_id=$1 AND idempotency_key=$2",[h,id])).rows;
  if(jobs.some(j=>j.status==="dead_letter"))throw Error("clear synthetic PDF job dead-lettered");
  return found[0].quarantine_status+"/"+found[0].processing_status+"/"+(jobs[0]?.status??"waiting");
 },{timeout:300_000,intervals:[1000,1500,2500]}).toBe("scan_clean/ready/succeeded");
 const policy=(await db.query("SELECT id,file_hash,policy_number,document_role,personal_coverage_confirmed,family_member_id,page_count,scan_provider,scanned_at,processing_status,processing_message FROM policies WHERE account_id=$1 AND id=$2",[h,id])).rows;
 expect(policy).toHaveLength(1);expect(policy[0]).toMatchObject({id,file_hash:d.hash,policy_number:d.number,document_role:"personal_schedule",personal_coverage_confirmed:true,family_member_id:m,page_count:3,processing_status:"ready"});
 expect(policy[0].scan_provider).toBeTruthy();expect(policy[0].scanned_at).toBeTruthy();
 expect(policy[0].processing_message).toMatch(/^Ready\./);expect(policy[0].processing_message).not.toMatch(/not read|could not be read|not checked|read in part|not fully read|try again/i);
 const pages=(await db.query("SELECT page_number,text,extraction_method FROM policy_pages WHERE account_id=$1 AND policy_id=$2 ORDER BY page_number",[h,id])).rows;
 expect(pages.map(p=>[p.page_number,p.extraction_method])).toEqual([[1,"native"],[2,"native"],[3,"native"]]);
 for(const [i,words] of d.authored.entries()){
  const text=pages[i].text;for(const word of words)expect(text).toContain(word);
  expect(text).toContain("Page "+(i+1)+" of 3");expect(text).not.toContain("[This page could not be checked");
 }
 // The actual coverage row must find its own final-page phrase, not the model marker or another page.
 expect(pages[0].text).not.toContain(d.line);expect(pages[1].text).not.toContain(d.line);
 const cov=(await db.query("SELECT category,amount::text AS amount,currency,source_page,evidence_text,evidence_verified,confirmed,passage_verified FROM policy_coverages WHERE account_id=$1 AND family_member_id=$2 AND policy_id=$3",[h,m,id])).rows;
 expect(cov).toHaveLength(1);expect(cov[0]).toMatchObject({category:"Death",currency:"SGD",source_page:3,evidence_text:d.line,evidence_verified:true,confirmed:true,passage_verified:true});expect(Number(cov[0].amount)).toBe(d.amount);
 const jobs=(await db.query("SELECT status,attempt_count FROM background_jobs WHERE job_type='policy_processing' AND account_id=$1 AND idempotency_key=$2",[h,id])).rows;
 expect(jobs).toHaveLength(1);expect(jobs[0]).toMatchObject({status:"succeeded",attempt_count:1});
 await page.goto("/policies");const card=page.locator("#doc-"+id);await expect(card).toBeVisible();
 await expect(card.getByTestId("document-status")).toHaveText("Ready");await expect(card.getByTestId("document-status")).not.toHaveClass(/partial/);
 for(const state of ["read-in-part","pages-not-read","pages-not-read-yet","cover-reading-pending"])await expect(card.getByTestId(state)).toHaveCount(0);
 return id;
}

async function verifyScheduleCoverage(db:Client,h:string,id:string,m:string,d:Schedule){
  const cov=(await db.query("SELECT family_member_id,category,amount,currency,source_page,evidence_text,evidence_verified,confirmed,passage_verified FROM policy_coverages WHERE account_id=$1 AND policy_id=$2",[h,id])).rows;
  expect(cov).toHaveLength(1);
  expect(cov[0]).toMatchObject({family_member_id:m,category:"Death",currency:"SGD",source_page:d.page,evidence_text:d.line,evidence_verified:true,confirmed:true,passage_verified:true});
  expect(Number(cov[0].amount)).toBe(d.amount);
}

async function duplicateSchedules(db:Client,page:Page,h:string){
 const inventory=async():Promise<{id:string;processing_status:string}[]>=>{
  const r=await api(page,"/api/policies");expect(r.status).toBe(200);
  return r.body.policies;
 };
 const docs:{d:Schedule;id:string;m:string}[]=[];
 for(const c of cases){
  const d=await schedule(await import("pdf-lib"),PREFIX,INSURER,c);
  const person=await api(page,"/api/family",{method:"POST",body:{displayName:d.person,relationship:"child"}});
  expect(person.status).toBe(201);
  const m=person.body.member.id as string;
  await page.goto("/policies");
  await page.locator(".upload-form select").selectOption({value:m});
  const before=(await inventory()).map(p=>p.id);
  await page.locator(".upload-form input[type=file]").setInputFiles({name:"schedule.pdf",mimeType:"application/pdf",buffer:d.buffer});
  await page.getByRole("button",{name:"Upload and read"}).click();
  let id="";
  await expect.poll(async()=>{
   const snapshot=await inventory();
   const next=addedId(before,snapshot.map(p=>p.id));
   if(!next)return false;
   if(id)expect(next).toBe(id);
   id=next;
   const state=snapshot.find(p=>p.id===id)!.processing_status;
   expect(state).not.toBe("failed");
   if(state==="ready")await verifyScheduleCoverage(db,h,id,m,d);
   const jobs=(await db.query("SELECT status,attempt_count FROM background_jobs WHERE job_type='policy_processing' AND account_id=$1 AND idempotency_key=$2",[h,id])).rows;
   if(!jobs.length)return false;
   expect(jobs).toHaveLength(1);
   expect(jobs[0].status).not.toBe("dead_letter");
   if(jobs[0].status!=="succeeded")return false;
   expect(jobs[0].attempt_count).toBe(1);
   return true;
  },{timeout:300000,intervals:[1000,1500,2500]}).toBe(true);
  docs.push({d,id,m});
 }
 const [a,b]=docs;
 expect(a.id).not.toBe(b.id);expect(a.m).not.toBe(b.m);expect(a.d.hash).not.toBe(b.d.hash);
 phase("guided");
 const models=async()=>Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n);
 const count=await models();
 await page.goto("/policies");await page.reload();
 const current=(await inventory()).map(p=>p.id);
 for(const {d,id,m} of docs){
  expect(current).toContain(id);
  const other=id===a.id?b:a;
  const card=page.locator("#doc-"+id);
  await expect(card).toBeVisible();
  await expect(card.locator(".document-for,.matched-names").filter({hasText:d.person}).first()).toBeVisible();
  const cardText=await card.innerText();
  for(const marker of [other.d.person,other.d.product,other.d.number,other.d.money,String(other.d.amount)])expect(cardText).not.toContain(marker);
  expect(cardText.replaceAll(d.money,"")).not.toMatch(/[$€£¥]|\bSGD\b/i);
  await expect(card.getByTestId("document-status")).toHaveText("Ready");
  await expect(card.getByTestId("document-status")).not.toHaveClass(/partial/);
  const rows=(await db.query("SELECT original_filename,file_hash,family_member_id,policy_number,page_count,quarantine_status,processing_status FROM policies WHERE account_id=$1 AND id=$2 AND lifecycle_state='active' AND superseded_at IS NULL",[h,id])).rows;
  expect(rows).toEqual([{original_filename:"schedule.pdf",file_hash:d.hash,family_member_id:m,policy_number:d.number,page_count:2,quarantine_status:"scan_clean",processing_status:"ready"}]);
  const pages=(await db.query("SELECT page_number,text,extraction_method FROM policy_pages WHERE account_id=$1 AND policy_id=$2 ORDER BY page_number",[h,id])).rows;
  expect(pages.map(p=>[p.page_number,p.extraction_method])).toEqual([[1,"native"],[2,"native"]]);
  for(const [i,words] of d.authored.entries()){
   for(const word of words){if(word.startsWith("DPTEST-EXTRACTION:"))break;expect(pages[i].text).toContain(word);}
   expect(pages[i].text).toContain("Page "+(i+1)+" of 2");
   expect(pages[i].text).not.toContain(other.d.line);
   if(i+1!==d.page)expect(pages[i].text).not.toContain(d.line);
  }
  await verifyScheduleCoverage(db,h,id,m,d);
  const link=card.getByRole("link",{name:/^Preview /});
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href","/api/policies/"+id+"/file");
  const bytes=await link.evaluate(async el=>{
   const r=await fetch((el as HTMLAnchorElement).href,{cache:"no-store",redirect:"error",mode:"same-origin"});
   if(r.status!==200||!r.headers.get("cache-control")?.includes("no-store"))throw Error("Expected private Preview");
   return Array.from(new Uint8Array(await r.arrayBuffer()));
  });
  verifyPreview(d,Buffer.from(bytes));
 }
 for(const {d,id,m} of docs){
  const other=id===a.id?b:a;
  await page.goto("/chat");
  await page.getByLabel("Whose policy?").selectOption(m);
  await page.getByLabel("What would you like to check?").selectOption("life_limit");
  const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/chat/guided"&&r.request().method()==="POST");
  await page.getByRole("button",{name:"Check policy"}).click();
  const r=await response;expect(r.status()).toBe(200);
  expect(r.request().postDataJSON()).toMatchObject({memberId:m,household:h,topic:"life_limit"});
  const body=await r.json();verifyFact(d,id,body);
  const result=page.getByTestId("guided-result");
  await expect(result).toContainText(d.person);
  await expect(result.locator("article")).toHaveCount(1);
  await expect(result.locator("blockquote")).toHaveText("“"+d.line+"”");
  const visible=await result.innerText();
  expect(visible).not.toContain(other.d.person);
  expect(visible.split(d.money)).toHaveLength(3);
  expect(visible.replaceAll(d.money,"").replace(body.facts[0].document,"")).not.toMatch(/[$€£¥]|\bSGD\b|\d[\d,]{3,}/i);
  const citation=result.getByRole("link",{name:new RegExp("cited page "+d.page+"$")});
  await expect(citation).toHaveAttribute("href","/policies#doc-"+id);
  await citation.click();await expect(page.locator("#doc-"+id)).toBeVisible();
  for(const topic of ["critical_illness_limit","accident_limit","cancellation_terms"]){
   const held=await api(page,"/api/chat/guided",{method:"POST",body:{household:h,memberId:m,topic}});
   noFact(held,d.money,200,other.id);
   expect(held.body.status).toBe("uncertain");
   expect(JSON.stringify(held.body)).not.toMatch(/[0-9$€£¥]/);
  }
 }
 expect(await models()).toBe(count);
}

// Dedicated synthetic native schedule; real parser/worker and original source
// are mandatory before the customer-facing GET can be considered proven.
async function scheduleHoldPdf(){
 const {PDFDocument,StandardFonts}=await import("pdf-lib");
 const product=PREFIX+" Schedule Hold",number=PREFIX+"-SCHEDULE-HOLD",limit="Personal accident sum insured: S$123,000";
 const held=["Loss of speech","10–25% of S$5,000"] as const;
 const rows=[
  [["Fracture of leg","S$5,000"],held,["Fracture of wrist","S$5,000"],["Fracture of arm","S$1,000"]],
  [["Accidental medical expenses","Up to S$800 per event"]],
  [["Hospital cash","S$100 per day"]],
  [["Deductible","S$120"]],
  [["Loss of sight","25% of the sum assured, up to S$7,500"]],
 ] as const;
 const exclusion="Excludes intentionally self-inflicted injury.";
 const payload={documentType:"Policy Schedule",documentRole:"personal_schedule",documentNotes:[],insurer:INSURER,productName:product,productsMentioned:[],policyNumber:number,groupPolicyNumber:null,policyType:"Personal Accident",policyholder:null,
  personalCoverageConfirmed:true,startDate:"2025-01-01",renewalOrExpiryDate:null,
  insuredPeople:[{name:NAME,relationshipHint:null,coverages:[{category:"Personal Accident",productName:product,policyNumber:null,amount:123000,currency:"SGD",notes:null,sourcePage:1,evidenceText:limit,evidenceVerified:false}]}],
  referenceCoverages:[],premium:{amount:null,currency:null,frequency:null},paymentRecords:[],keyExclusions:[],waitingPeriods:[],deductiblesAndCoinsurance:[],riders:[]};
 const code=Buffer.from(JSON.stringify(payload)).toString("base64");
 const pages:(string|readonly [string,string])[][]=[
  ["Policy Schedule","SYNTHETIC TEST DOCUMENT - NOT A REAL POLICY","Issued by "+INSURER,product,"Policy number: "+number,"Effective date: 2025-01-01","Insured person: "+NAME,limit],
  ...rows.map(r=>["Schedule of Benefits",...r] as (string|readonly [string,string])[]),
  [exclusion,"Synthetic extraction control block (test harness only)","DPTEST-EXTRACTION:",...(code.match(/.{1,80}/g)??[]),":DPTEST-END"]
 ];
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
 pages.forEach((lines,i)=>{const page=pdf.addPage([595,842]);lines.forEach((line,j)=>{const y=790-j*18;
  if(typeof line==="string")page.drawText(line,{x:48,y,size:9,font});else{page.drawText(line[0],{x:48,y,size:9,font});page.drawText(line[1],{x:330,y,size:9,font});}
 });page.drawText("Page "+(i+1)+" of "+pages.length,{x:260,y:30,size:8,font});});
 const buffer=Buffer.from(await pdf.save());expect((await PDFDocument.load(buffer)).getPageCount()).toBe(7);
 return {product,number,limit,held,rows,exclusion,buffer,hash:createHash("sha256").update(buffer).digest("hex"),name:PREFIX+"-schedule-hold.pdf"};
}
async function uploadScheduleHold(db:Client,page:Page,h:string,m:string,d:Awaited<ReturnType<typeof scheduleHoldPdf>>){
 await page.goto("/policies");await page.locator(".upload-form select").selectOption({value:m});
 await page.locator(".upload-form input[type=file]").setInputFiles({name:d.name,mimeType:"application/pdf",buffer:d.buffer});
 await page.getByRole("button",{name:"Upload and read"}).click();
 await expect(page.locator(".upload-panel .upload-status")).toContainText(/DearPolicy is reading it now/i,{timeout:120_000});
 let id="";
 await expect.poll(async()=>{
   const r=await api(page,"/api/policies");expect(r.status).toBe(200);
   const found=r.body.policies.filter((p:any)=>p.original_filename===d.name);if(!found.length)return "waiting";
   expect(found).toHaveLength(1);id=found[0].id;expect(found[0].processing_status).not.toBe("failed");
   const jobs=(await db.query("SELECT status,attempt_count FROM background_jobs WHERE job_type='policy_processing' AND account_id=$1 AND idempotency_key=$2",[h,id])).rows;
   if(jobs.some(j=>j.status==="dead_letter"))throw Error("schedule fixture job dead-lettered");
   return found[0].quarantine_status+"/"+found[0].processing_status+"/"+(jobs[0]?.status??"waiting")+"/"+(jobs[0]?.attempt_count??0);
 },{timeout:300_000,intervals:[1000,1500,2500]}).toBe("scan_clean/ready/succeeded/1");
 const [p]=(await db.query("SELECT file_hash,page_count,document_role,personal_coverage_confirmed,family_member_id,scanned_at,scan_provider FROM policies WHERE account_id=$1 AND id=$2",[h,id])).rows;
 expect(p).toMatchObject({file_hash:d.hash,page_count:7,document_role:"personal_schedule",personal_coverage_confirmed:true,family_member_id:m});expect(p.scanned_at).toBeTruthy();expect(p.scan_provider).toBeTruthy();
 const pages=(await db.query("SELECT page_number,text,extraction_method FROM policy_pages WHERE account_id=$1 AND policy_id=$2 ORDER BY page_number",[h,id])).rows;
 expect(pages.map(p=>[p.page_number,p.extraction_method])).toEqual([[1,"native"],[2,"native"],[3,"native"],[4,"native"],[5,"native"],[6,"native"],[7,"native"]]);
 for(const [i,rows] of d.rows.entries())for(const [label,cell] of rows)expect(pages[i+1].text.split(/\r?\n/).some((line:string)=>line.replace(/\s+/g," ").trim()===label+" "+cell)).toBe(true);
 expect(pages[6].text).toContain(d.exclusion);expect((await currentFile(page,id)).digest).toBe(d.hash);
 const stored=(await db.query("SELECT id,benefit_name,formula_kind,formula_value::text,currency,source_page,quote,row_kind,passage_verified,source_text_start,source_text_end FROM policy_benefits WHERE account_id=$1 AND policy_id=$2",[h,id])).rows;
 const by=(name:string)=>{const hits=stored.filter(r=>r.benefit_name===name);expect(hits).toHaveLength(1);return hits[0];};
 expect(by("Loss of speech")).toMatchObject({formula_kind:"none",formula_value:null,source_page:2});
 for(const [label,amount,kind,sourcePage] of [["Fracture of arm",1000,"fixed",2],["Fracture of leg",5000,"fixed",2],["Fracture of wrist",5000,"fixed",2],["Accidental medical expenses",800,"expense_cap",3],["Hospital cash",100,"daily",4]] as const){const b=by(label);expect(b).toMatchObject({formula_kind:kind,currency:"SGD",source_page:sourcePage,passage_verified:true});expect(Number(b.formula_value)).toBe(amount);}
 const symbolic=by("Loss of sight");expect(symbolic).toMatchObject({formula_kind:"sum_insured",source_page:6,passage_verified:true});expect(Number(symbolic.formula_value)).toBe(.25);
 const payer=by("Deductible");expect(payer).toMatchObject({formula_kind:"none",row_kind:"deductible",source_page:5});if(payer.formula_value!=null){expect(Number(payer.formula_value)).toBe(120);expect(payer.passage_verified).toBe(true);}
 return {id,held:by("Loss of speech"),neighbor:by("Fracture of wrist"),symbolic,payer,pages};
}
async function scheduleHeldPayload(page:Page,memberId:string,policyId:string,heldId:string,quote:boolean){
 const response=await api(page,"/api/benefits?familyMemberId="+encodeURIComponent(memberId));expect(response.status).toBe(200);
 const hits=response.body.benefits.filter((b:any)=>b.id===heldId);expect(hits).toHaveLength(1);
 const held=hits[0];expect(held).toMatchObject({attention:"typed_hold",formulaKind:"none",formulaValue:null,currency:null,wholeSum:null,foundSum:false,calculatedAgainst:[],conditions:[],requirements:[],paidClaim:null,fallsNote:null,replacedNote:null,startsLater:null,planColumns:false,planFigure:null,alternatives:null,needsConfirmation:false});
 expect(held.policyId).toBe(policyId);expect(held.tableFigure).toBeUndefined();expect(held.currencyFromSettings).toBeUndefined();
 if(quote){expect(held.benefitName).toBe("Loss of speech");expect(held.sourcePage).toBe(2);expect(held.quote.replace(/\s+/g," ")).toBe("Loss of speech 10–25% of S$5,000");}
 else{expect(held.sourcePage).toBeNull();expect(held.quote).toBe("");}
 expect(JSON.stringify({...held,quote:""})).not.toMatch(/(?:5,000|5000|1,250|1250|not covered|clearer copy)/i);
 return response.body;
}
async function scheduleNoForeign(page:Page,m:string,id:string,product:string){
 const r=await api(page,"/api/benefits?familyMemberId="+encodeURIComponent(m));expect(r.status).toBe(200);
 const raw=JSON.stringify(r.body);for(const marker of [id,product,"Loss of speech","10–25% of S$5,000"])expect(raw).not.toContain(marker);
}
test("invited accounts, real native upload and worker, cited guided fact, household member/revoke and isolation",async({browser})=>{
 test.setTimeout(15*60_000);guard();
 // Positive exact HMR boundary and negative nonmatching origin/path/query controls.
 expect(isDevHmr(new URL("ws://localhost:3100/_next/hmr?id=synthetic"))).toBe(true);
 for(const other of ["wss://localhost:3100/_next/hmr?id=x","ws://127.0.0.1:3100/_next/hmr?id=x","ws://localhost:3000/_next/hmr?id=x","ws://localhost:3100/_next/webpack-hmr?id=x","ws://localhost:3100/api/chat/guided?id=x","ws://localhost:3100/_next/hmr","ws://localhost:3100/_next/hmr?id=x&other=y","ws://localhost.evil.invalid:3100/_next/hmr?id=x"])expect(isDevHmr(new URL(other))).toBe(false);
 const db=new Client({connectionString:process.env.DATABASE_URL});await db.connect();
 const old=(await db.query("SELECT value FROM site_settings WHERE key='signup_mode'")).rows;
 const emails=[emailFor("guided-a"),emailFor("guided-b")];const external:string[]=[];
 let a:Awaited<ReturnType<typeof ownContext>>|undefined,b:Awaited<ReturnType<typeof ownContext>>|undefined;
 try{
  await db.query("INSERT INTO site_settings(key,value) VALUES('signup_mode','invite') ON CONFLICT(key) DO UPDATE SET value='invite'");
  for(const e of emails)await db.query("INSERT INTO signup_invites(entry) VALUES($1)",[e]);
  a=await ownContext(browser,external);b=await ownContext(browser,external);
  phase("signup-a");const A=await invitedSignup(a.page,emails[0],PREFIX+" Guided A");
  phase("signup-b");const B=await invitedSignup(b.page,emails[1],PREFIX+" Guided B");
  phase("pre-upload");
  expect(A.householdId).not.toBe(B.householdId);expect(A.memberId).not.toBe(B.memberId);
  noFact(await ask(a.page,A.householdId,A.memberId),"250,000",200);noFact(await ask(b.page,B.householdId,B.memberId),"250,000",200);
  const stats=async()=>{const r=await fetch("http://127.0.0.1:4010/__stats");expect(r.status).toBe(200);return await r.json() as {submissions:number;analysisPolls:number;rejectedAuth:number;providerErrors:number;verdicts:{clean:number;malicious:number;pending:number}};};
  const beforeScan=await stats();
  const da=await nativeFixture("A",250000),dbb=await nativeFixture("B",999000);
  phase("upload-a");await refusedWordThenRecover(db,a.page,A.householdId,A.memberId,stats);
  phase("upload-a");const pa=await uploadAndVerify(db,a.page,A.householdId,A.memberId,da);
  phase("upload-b");const pb=await uploadAndVerify(db,b.page,B.householdId,B.memberId,dbb);expect(pa).not.toBe(pb);
  const afterScan=await stats();expect(afterScan.submissions-beforeScan.submissions).toBe(2);expect(afterScan.verdicts.clean-beforeScan.verdicts.clean).toBe(2);expect(afterScan.analysisPolls-beforeScan.analysisPolls).toBeGreaterThanOrEqual(2);expect(afterScan.rejectedAuth).toBe(beforeScan.rejectedAuth);expect(afterScan.providerErrors).toBe(beforeScan.providerErrors);expect(afterScan.verdicts.malicious).toBe(beforeScan.verdicts.malicious);expect(afterScan.verdicts.pending).toBe(beforeScan.verdicts.pending);
  phase("guided");const modelBefore=Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n);
  await crossSurface(a.page,A.memberId,pa,da,dbb,pb);
  await crossSurface(b.page,B.memberId,pb,dbb,da,pa);
  await crossSurfaceForeign(b.page,A.memberId,B.memberId,pa,da);
  // UI selects the same actual person/source and follows the real document link.
  await a.page.goto("/chat");const g=a.page.getByTestId("guided-ask");await expect(g).toBeVisible();await expect(g.locator("textarea")).toHaveCount(0);
  await a.page.getByLabel("Whose policy?").selectOption(A.memberId);await a.page.getByLabel("What would you like to check?").selectOption("life_limit");
  await a.page.getByRole("button",{name:"Check policy"}).click();const result=a.page.getByTestId("guided-result");
  await expect(result).toContainText("S$250,000");await expect(result).toContainText("until age 65");await expect(result).not.toContainText("999,000");
  const citation=result.getByRole("link",{name:/cited page 1/});await expect(citation).toHaveAttribute("href","/policies#doc-"+pa);await citation.click();await expect(a.page.locator("#doc-"+pa)).toBeVisible();
  const rawA=await currentFile(a.page,pa);expect(rawA.status).toBe(200);expect(rawA.digest).toBe(da.hash);expect(rawA.cache).toContain("no-store");
  const rawForeignBefore=await currentFile(b.page,pa);expect(rawForeignBefore.status).toBe(404);expect(rawForeignBefore.digest).toBeNull();expect(rawForeignBefore.cache).toContain("no-store");
  // Before joining A, B can only see B, never A by guessed IDs or forged shown household.
  const bm=await api(b.page,"/api/chat/guided");expect(bm.body.householdId).toBe(B.householdId);expect(bm.body.people).not.toContainEqual({id:A.memberId,name:NAME});
  noFact(await ask(b.page,A.householdId,A.memberId),"250,000",409,pa);noFact(await ask(b.page,B.householdId,A.memberId),"250,000",404,pa);
  phase("membership");const inv=await api(a.page,"/api/household/invitations",{method:"POST",body:{email:emails[1],role:"member"}});expect(inv.status).toBe(201);expect(inv.body.token).toBeTruthy();
  const accept=await api(b.page,"/api/household/invitations/accept",{method:"POST",body:{token:inv.body.token}});expect(accept.status).toBe(200);expect(accept.body.householdId).toBe(A.householdId);
  const member=await api(b.page,"/api/chat/guided");expect(member.body).toMatchObject({householdId:A.householdId,owner:false});expect(member.body.people).toContainEqual({id:A.memberId,name:NAME});
  const asMember=await ask(b.page,A.householdId,A.memberId);expect(asMember.status).toBe(200);expect(asMember.body.facts).toHaveLength(1);expect(asMember.body.facts[0]).toMatchObject({policyId:pa,page:1,amountText:"S$250,000",excerpt:da.line});
  await crossSurface(b.page,A.memberId,pa,da,dbb,pb);
  await crossSurfaceForeign(b.page,B.memberId,A.memberId,pb,dbb);
  noFact(await ask(b.page,A.householdId,B.memberId),"999,000",404,pb);
  const rawMember=await currentFile(b.page,pa);expect(rawMember.status).toBe(200);expect(rawMember.digest).toBe(da.hash);expect(rawMember.cache).toContain("no-store");
  // The actual member is not allowed to delete this shared household source.
  const beforeMemberDelete=(await db.query("SELECT lifecycle_state FROM policies WHERE account_id=$1 AND id=$2",[A.householdId,pa])).rows;
  const beforeMemberRequests=(await db.query("SELECT count(*)::int AS n FROM deletion_requests WHERE account_id=$1 AND resource_id=$2",[A.householdId,pa])).rows;
  const unauthorized=await api(b.page,"/api/policies/"+pa,{method:"DELETE"});expect(unauthorized.status).toBe(403);
  expect((await db.query("SELECT lifecycle_state FROM policies WHERE account_id=$1 AND id=$2",[A.householdId,pa])).rows).toEqual(beforeMemberDelete);
  expect((await db.query("SELECT count(*)::int AS n FROM deletion_requests WHERE account_id=$1 AND resource_id=$2",[A.householdId,pa])).rows).toEqual(beforeMemberRequests);
  const retained=await ask(a.page,A.householdId,A.memberId);expect(retained.body.facts[0]).toMatchObject({policyId:pa,amountText:"S$250,000",excerpt:da.line});
  phase("revoke");const remove=await api(a.page,"/api/household/members/"+B.userId,{method:"DELETE"});expect(remove.status).toBe(200);
  expect((await db.query("SELECT 1 FROM household_members WHERE household_id=$1 AND user_id=$2",[A.householdId,B.userId])).rows).toEqual([]);
  noFact(await ask(b.page,A.householdId,A.memberId),"250,000",409,pa);
  await crossSurfaceForeign(b.page,A.memberId,B.memberId,pa,da);
  await crossSurface(b.page,B.memberId,pb,dbb,da,pa);
  const ownAgain=await ask(b.page,B.householdId,B.memberId);expect(ownAgain.status).toBe(200);expect(ownAgain.body.facts[0]).toMatchObject({policyId:pb,amountText:"S$999,000"});
  const rawRevoked=await currentFile(b.page,pa);expect(rawRevoked.status).toBe(404);expect(rawRevoked.digest).toBeNull();expect(rawRevoked.cache).toContain("no-store");
  await withdrawCitedPolicy(db,a.page,A.householdId,A.memberId,pa,da);
  await crossSurface(b.page,B.memberId,pb,dbb,da,pa);
  const independent=await ask(b.page,B.householdId,B.memberId);
  expect(independent.status).toBe(200);expect(independent.body.status).toBe("answer");expect(independent.body.facts).toHaveLength(1);
  expect(independent.body.facts[0]).toMatchObject({policyId:pb,page:1,amountText:"S$999,000",excerpt:dbb.line});
  for(const marker of [pa,"GuidedLife"+da.tag,da.amount.toLocaleString("en-US"),String(da.amount),da.line])expect(JSON.stringify(independent.body)).not.toContain(marker);
  const postDeleteScan=await stats();expect(postDeleteScan).toEqual(afterScan);
  console.log("GUIDED RECOVERY: corrected native upload succeeds, member mutation denied, owner deletion invalidates source and other household remains intact");
  expect(Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n)).toBe(modelBefore);
  // New independent current-version witness: same synthetic filename, contract and person, different actual native source and amount. Original E7 assertions above remain unchanged.
  phase("upload-a");
  const replacement=await nativeFixture("A",175000);
  expect(replacement.name).toBe(da.name);expect(replacement.number).toBe(da.number);expect(replacement.product).toBe(da.product);expect(replacement.hash).not.toBe(da.hash);
  const pc=await uploadAndVerify(db,a.page,A.householdId,A.memberId,replacement);
  expect(pc).not.toBe(pa);expect(pc).not.toBe(pb);
  const renewedScan=await stats();expect(renewedScan.submissions-afterScan.submissions).toBe(1);expect(renewedScan.verdicts.clean-afterScan.verdicts.clean).toBe(1);
  expect(renewedScan.analysisPolls).toBeGreaterThan(afterScan.analysisPolls);expect(renewedScan.rejectedAuth).toBe(afterScan.rejectedAuth);expect(renewedScan.providerErrors).toBe(afterScan.providerErrors);expect(renewedScan.verdicts.malicious).toBe(afterScan.verdicts.malicious);expect(renewedScan.verdicts.pending).toBe(afterScan.verdicts.pending);
  const afterReuploadModels=Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n);
  phase("guided");
  const newRaw=await currentFile(a.page,pc);expect(newRaw.status).toBe(200);expect(newRaw.digest).toBe(replacement.hash);expect(newRaw.cache).toContain("no-store");
  for(const [page,id] of [[a.page,pa],[b.page,pa],[b.page,pc]] as const){const r=await currentFile(page,id);expect(r.status).toBe(404);expect(r.digest).toBeNull();expect(r.cache).toContain("no-store");}
  const unaffectedRaw=await currentFile(b.page,pb);expect(unaffectedRaw.status).toBe(200);expect(unaffectedRaw.digest).toBe(dbb.hash);expect(unaffectedRaw.cache).toContain("no-store");
  const currentRows=(await db.query("SELECT id,file_hash FROM policies WHERE account_id=$1 AND family_member_id=$2 AND original_filename=$3 AND lifecycle_state='active' AND superseded_at IS NULL",[A.householdId,A.memberId,da.name])).rows;
  expect(currentRows).toEqual([{id:pc,file_hash:replacement.hash}]);
  await crossSurface(a.page,A.memberId,pc,replacement,dbb,pb);
  const fresh=await ask(a.page,A.householdId,A.memberId);expect(fresh.status).toBe(200);expect(fresh.body.status).toBe("answer");expect(fresh.body.facts).toHaveLength(1);expect(fresh.body.facts[0]).toMatchObject({policyId:pc,page:1,amountText:"S$175,000",excerpt:replacement.line});
  const homeNew=await api(a.page,"/api/dashboard?familyMemberId="+encodeURIComponent(A.memberId)+"&poll=1");
  const coverageNew=await api(a.page,"/api/coverage?familyMemberId="+encodeURIComponent(A.memberId)+"&category=Death");
  expect(homeNew.status).toBe(200);expect(coverageNew.status).toBe(200);
  for(const payload of [fresh.body,homeNew.body,coverageNew.body])for(const marker of [pa,"250,000","250000",da.line])expect(JSON.stringify(payload)).not.toContain(marker);
  await crossSurfaceForeign(b.page,A.memberId,B.memberId,pc,replacement);
  await crossSurface(b.page,B.memberId,pb,dbb,replacement,pc);
  const bAfterReupload=await ask(b.page,B.householdId,B.memberId);expect(bAfterReupload.status).toBe(200);expect(bAfterReupload.body.status).toBe("answer");expect(bAfterReupload.body.facts).toHaveLength(1);
  expect(bAfterReupload.body.facts[0]).toMatchObject({policyId:pb,page:1,amountText:"S$999,000",excerpt:dbb.line});
  for(const marker of [pa,pc,da.product,"250,000","250000",da.line,"175,000","175000",replacement.line])expect(JSON.stringify(bAfterReupload.body)).not.toContain(marker);
  expect(await stats()).toEqual(renewedScan);
  expect(Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n)).toBe(afterReuploadModels);
  console.log("PRIVATE RAW REUPLOAD: current owner digest, old route denied after reupload, member revoked and other household denied, exact new source only; no guided model execution");
  // Preserve all prior E7 and reupload assertions; test a distinct clear PDF as B's only current source.
  await withdrawCitedPolicy(db,b.page,B.householdId,B.memberId,pb,dbb);
  expect(await stats()).toEqual(renewedScan);
  const multi=await clearThreePagePdf();phase("upload-b");
  const pd=await uploadClearThreePagePdf(db,b.page,B.householdId,B.memberId,multi);
  expect(new Set([pa,pb,pc,pd]).size).toBe(4);
  const completeScan=await stats();expect(completeScan.submissions-renewedScan.submissions).toBe(1);expect(completeScan.verdicts.clean-renewedScan.verdicts.clean).toBe(1);
  expect(completeScan.analysisPolls).toBeGreaterThan(renewedScan.analysisPolls);expect(completeScan.rejectedAuth).toBe(renewedScan.rejectedAuth);expect(completeScan.providerErrors).toBe(renewedScan.providerErrors);
  expect(completeScan.verdicts.malicious).toBe(renewedScan.verdicts.malicious);expect(completeScan.verdicts.pending).toBe(renewedScan.verdicts.pending);
  const completeModels=Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n);phase("guided");
  const multiRaw=await currentFile(b.page,pd);expect(multiRaw.status).toBe(200);expect(multiRaw.digest).toBe(multi.hash);expect(multiRaw.cache).toContain("no-store");
  const obsoleteRaw=await currentFile(b.page,pb);expect(obsoleteRaw.status).toBe(404);expect(obsoleteRaw.digest).toBeNull();
  const forbiddenRaw=await currentFile(a.page,pd);expect(forbiddenRaw.status).toBe(404);expect(forbiddenRaw.digest).toBeNull();
  const life=await ask(b.page,B.householdId,B.memberId);expect(life.status).toBe(200);expect(life.body.status).toBe("answer");expect(life.body.facts).toHaveLength(1);
  expect(life.body.facts[0]).toMatchObject({policyId:pd,page:3,amountText:"S$345,000",excerpt:multi.line});
  const checkTopic=(topic:string)=>api(b!.page,"/api/chat/guided",{method:"POST",body:{household:B.householdId,memberId:B.memberId,topic}});
  const cancellation=await checkTopic("cancellation_terms");expect(cancellation.status).toBe(200);expect(cancellation.body.status).toBe("answer");expect(cancellation.body.facts).toHaveLength(1);
  expect(cancellation.body.facts[0]).toMatchObject({kind:"printed_clause",policyId:pd,page:1,excerpt:multi.cancellation});
  for(const topic of ["critical_illness_limit","accident_limit"]){const held=await checkTopic(topic);noFact(held,"345,000",200);expect(held.body.status).toBe("uncertain");}
  const multiHome=await api(b.page,"/api/dashboard?familyMemberId="+encodeURIComponent(B.memberId)+"&poll=1");
  const multiCoverage=await api(b.page,"/api/coverage?familyMemberId="+encodeURIComponent(B.memberId)+"&category=Death");
  expect(multiHome.status).toBe(200);expect(multiHome.body.activeMember?.id).toBe(B.memberId);
  const multiHomeDeath=multiHome.body.coverages.filter((c:any)=>c.category==="Death");expect(multiHomeDeath).toHaveLength(1);expect(multiHomeDeath[0]).toMatchObject({status:"covered",amount:345000,currency:"SGD",reviewRequired:false,count:1});
  expect(multiCoverage.status).toBe(200);expect(multiCoverage.body.member.id).toBe(B.memberId);expect(multiCoverage.body.verdict).toBe("covered");
  expect(multiCoverage.body.confirmed).toHaveLength(1);expect(multiCoverage.body.confirmed[0]).toMatchObject({policy_id:pd,source_page:3,currency:"SGD",evidence_text:multi.line,evidence_verified:true});
  expect(Number(multiCoverage.body.confirmed[0].amount)).toBe(345000);
  for(const result of [life.body,cancellation.body,multiHome.body,multiCoverage.body])for(const marker of [pb,dbb.product,"999,000","999000",pc,replacement.product,"175,000","175000"])expect(JSON.stringify(result)).not.toContain(marker);
  await b.page.goto("/chat");await expect(b.page.getByTestId("guided-ask")).toBeVisible();
  await b.page.getByLabel("Whose policy?").selectOption(B.memberId);await b.page.getByLabel("What would you like to check?").selectOption("life_limit");
  await b.page.getByRole("button",{name:"Check policy"}).click();const finalResult=b.page.getByTestId("guided-result");await expect(finalResult).toContainText("S$345,000");await expect(finalResult).toContainText("until age 67");
  const finalCitation=finalResult.getByRole("link",{name:/cited page 3/});await expect(finalCitation).toHaveAttribute("href","/policies#doc-"+pd);await finalCitation.click();await expect(b.page.locator("#doc-"+pd)).toBeVisible();
  noFact(await ask(a.page,A.householdId,B.memberId),"345,000",404,pd);
  const otherCurrent=await ask(a.page,A.householdId,A.memberId);expect(otherCurrent.status).toBe(200);expect(otherCurrent.body.status).toBe("answer");expect(otherCurrent.body.facts).toHaveLength(1);
  expect(otherCurrent.body.facts[0]).toMatchObject({policyId:pc,page:1,amountText:"S$175,000",excerpt:replacement.line});
  for(const marker of [pd,multi.product,"345,000","345000",multi.line])expect(JSON.stringify(otherCurrent.body)).not.toContain(marker);
  expect(await stats()).toEqual(completeScan);expect(Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n)).toBe(completeModels);
  console.log("PRIVATE CLEAR PDF COMPLETENESS: all three native pages, source page 3 complete qualifier, page 1 printed cancellation, no phantom Ready or foreign source; one scan, no guided model");
  await test.step("Two current schedule.pdf files in one family",async()=>{
   phase("upload-a");
   await duplicateSchedules(db,a!.page,A.householdId);
   const end=await stats();
   expect(end.submissions-completeScan.submissions).toBe(2);
   expect(end.verdicts.clean-completeScan.verdicts.clean).toBe(2);
   expect(end.providerErrors).toBe(completeScan.providerErrors);
   expect(end.rejectedAuth).toBe(completeScan.rejectedAuth);
  });
  await test.step("Actual Benefits schedule: readable unsupported rule, exact source, separate roles and revocation",async()=>{
   const before=await stats();phase("upload-a");
   const d=await scheduleHoldPdf(),fixture=await uploadScheduleHold(db,a!.page,A.householdId,A.memberId,d),id=fixture.id;
   const after=await stats();expect(after.submissions-before.submissions).toBe(1);expect(after.verdicts.clean-before.verdicts.clean).toBe(1);expect(after.providerErrors).toBe(before.providerErrors);expect(after.rejectedAuth).toBe(before.rejectedAuth);
   const models=Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n);phase("guided");
   // A deliberately wrong derived condition from the held printed operand:
   // only the disposable synthetic database is modified, not source/pass bits.
   const badCondition=(await db.query("INSERT INTO policy_cover_conditions(account_id,policy_id,product_name,condition_kind,amount,amount_basis,scope,source_page,quote) VALUES($1,$2,$3,'aggregate_cap',5000,'fixed','aggregate',2,$4) RETURNING id",[A.householdId,id,d.product,"S$5,000"])).rows[0].id;
   const separate=(await db.query("INSERT INTO policy_cover_conditions(account_id,policy_id,product_name,condition_kind,cause,source_page,quote) VALUES($1,$2,$3,'exclusion','self_inflicted',7,$4) RETURNING id",[A.householdId,id,d.product,d.exclusion])).rows[0].id;
   try{
    const own=await scheduleHeldPayload(a!.page,A.memberId,id,fixture.held.id,true);
    for(const [name,amount,kind] of [["Fracture of arm",1000,"fixed"],["Fracture of leg",5000,"fixed"],["Accidental medical expenses",800,"expense_cap"],["Hospital cash",100,"daily"]] as const)
     expect(own.benefits.some((b:any)=>b.policyId===id&&b.benefitName===name&&b.formulaKind===kind&&b.formulaValue===amount&&b.currency==="SGD"&&b.attention!=="typed_hold")).toBe(true);
    const symbolic=own.benefits.find((b:any)=>b.id===fixture.symbolic.id);expect(symbolic).toMatchObject({attention:"typed_source_rule",formulaKind:"none",formulaValue:null,currency:null,sourcePage:6,pays:"25% of the sum assured, up to S$7,500",wholeSum:null,calculatedAgainst:[],alternatives:null,conditions:[]});
    expect(symbolic.quote.replace(/\s+/g," ")).toBe("Loss of sight 25% of the sum assured, up to S$7,500");expect(symbolic.tableFigure).toBeUndefined();
    const payer=own.benefits.find((b:any)=>b.id===fixture.payer.id);expect(payer).toBeTruthy();
    if(fixture.payer.formula_value==null){expect(payer).toMatchObject({typedSourceTerm:true,formulaValue:null,attention:"typed_hold"});}
    else expect(payer).toMatchObject({rowKind:"deductible",formulaKind:"none",formulaValue:120,currency:"SGD"});
    expect(own.conditions.some((c:any)=>c.id===badCondition)).toBe(false);expect(own.conditions.some((c:any)=>c.id===separate&&c.sourcePage===7&&c.quote===d.exclusion)).toBe(true);
    // One genuine equal value before the concerning row and another after it.
    // Clip both rows' persisted quotes in this disposable DB only; the real
    // old affirmative neighbor span remains, no source/pass-bit edits.
    const raw="S$5,000",sourcePage=fixture.pages[1].text;
    const clipOffset=(label:string,cell:string)=>{
      const line=sourcePage.split(/\r?\n/).find((v:string)=>v.trim().replace(/\s+/g," ")===label+" "+cell);expect(line).toBeTruthy();
      return sourcePage.indexOf(line)+line.lastIndexOf(raw);
    };
    const badAt=clipOffset("Loss of speech","10–25% of S$5,000"),goodAt=clipOffset("Fracture of wrist","S$5,000");
    expect(sourcePage.indexOf(raw)).toBeLessThan(badAt);expect(goodAt).toBeGreaterThan(badAt);
    try{
      for(const [row,at] of [[fixture.held,badAt],[fixture.neighbor,goodAt]] as const)
        await db.query("UPDATE policy_benefits SET quote=$3,formula_kind='fixed',formula_value=5000,currency='SGD',source_text_start=$4,source_text_end=$5 WHERE account_id=$1 AND id=$2",[A.householdId,row.id,raw,at,at+raw.length]);
      const clipped=await scheduleHeldPayload(a!.page,A.memberId,id,fixture.held.id,false);
      expect(clipped.benefits.find((row:any)=>row.id===fixture.neighbor.id)).toMatchObject({benefitName:"Fracture of wrist",formulaKind:"fixed",formulaValue:5000,currency:"SGD",quote:raw});
      expect(clipped.benefits.find((row:any)=>row.id===fixture.neighbor.id).attention).not.toBe("typed_hold");
    }finally{for(const row of [fixture.held,fixture.neighbor])await db.query("UPDATE policy_benefits SET quote=$3,formula_kind=$4,formula_value=$5::numeric,currency=$6,source_text_start=$7,source_text_end=$8 WHERE account_id=$1 AND id=$2",[A.householdId,row.id,row.quote,row.formula_kind,row.formula_value,row.currency,row.source_text_start,row.source_text_end]);}
    await scheduleHeldPayload(a!.page,A.memberId,id,fixture.held.id,true);
    // A condition overlapping a valid original cap may change the amount;
    // never hide it and keep displaying an apparently unqualified cap.
    const conflict=(await db.query("INSERT INTO policy_cover_conditions(account_id,policy_id,product_name,condition_kind,amount,amount_basis,scope,source_page,quote) VALUES($1,$2,$3,'sub_limit',400,'fixed','per_claim',3,$4) RETURNING id",[A.householdId,id,d.product,"Up to S$800 per event"])).rows[0].id;
    try{
      const heldCap=await api(a!.page,"/api/benefits?familyMemberId="+encodeURIComponent(A.memberId));expect(heldCap.status).toBe(200);
      expect(heldCap.body.benefits.find((b:any)=>b.policyId===id&&b.benefitName==="Accidental medical expenses")).toMatchObject({attention:"typed_hold",formulaValue:null,currency:null,sourcePage:3});
      expect(heldCap.body.conditions.some((c:any)=>c.id===conflict)).toBe(false);
      expect(heldCap.body.benefits.some((b:any)=>b.policyId===id&&b.benefitName==="Fracture of arm"&&b.formulaValue===1000)).toBe(true);
    }finally{await db.query("DELETE FROM policy_cover_conditions WHERE account_id=$1 AND policy_id=$2 AND id=$3",[A.householdId,id,conflict]);}
    const restoredCap=await api(a!.page,"/api/benefits?familyMemberId="+encodeURIComponent(A.memberId));expect(restoredCap.status).toBe(200);
    expect(restoredCap.body.benefits.find((b:any)=>b.policyId===id&&b.benefitName==="Accidental medical expenses")).toMatchObject({formulaKind:"expense_cap",formulaValue:800,currency:"SGD"});
    const originalSize=a!.page.viewportSize();
    try{
     for(const width of [390,1440]){
      await a!.page.setViewportSize({width,height:900});await a!.page.goto("/schedule");await a!.page.locator("#schedule-person").selectOption(A.memberId);
      const item=a!.page.getByTestId("benefit-item").filter({hasText:"Loss of speech"});await expect(item).toHaveCount(1);await expect(item.getByTestId("schedule-typed-hold")).toBeVisible();
      await expect(item).toHaveAttribute("data-established","no");await expect(item.getByTestId("schedule-typed-hold")).not.toContainText(/not covered|clearer copy|5,000|1250/i);
      await expect(item.getByRole("button")).toHaveCount(0);
      const rule=a!.page.locator("[data-benefit-id='"+fixture.symbolic.id+"']");await expect(rule.getByTestId("schedule-symbolic-rule")).toHaveText("25% of the sum assured, up to S$7,500");await expect(rule).toContainText("not a payment estimate");await expect(rule).toHaveAttribute("data-established","no");await expect(rule.getByRole("button")).toHaveCount(0);
      const source=item.getByTestId("schedule-typed-source");await expect(source).not.toHaveAttribute("open","");await source.locator("summary").click();
      await expect(source.locator("blockquote")).toContainText("10–25% of S$5,000");await expect(source).toContainText("not a confirmed amount");await expect(source.getByRole("link",{name:"Open policy document"})).toHaveAttribute("href","/policies#doc-"+id);
      const neighbor=a!.page.getByTestId("benefit-item").filter({hasText:"Fracture of arm"});await expect(neighbor).toContainText("1,000");await expect(neighbor).toHaveAttribute("data-established","yes");
      expect(await a!.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
      if(width===390){await source.getByRole("link",{name:"Open policy document"}).click();await expect(a!.page.locator("#doc-"+id)).toBeVisible();}
     }
    }finally{if(originalSize)await a!.page.setViewportSize(originalSize);}
    await scheduleNoForeign(b!.page,A.memberId,id,d.product);await scheduleNoForeign(b!.page,B.memberId,id,d.product);
    // Current own page no longer contains its stored rule. The raw stored
    // expression may trigger a hold, but not disclose stale source or page.
    const pageText=fixture.pages[1].text;
    try{await db.query("UPDATE policy_pages SET text=$3 WHERE account_id=$1 AND policy_id=$2 AND page_number=2",[A.householdId,id,"Schedule of Benefits\nFracture of arm\tS$1,000\nFracture of leg\tS$5,000"]);
     await scheduleHeldPayload(a!.page,A.memberId,id,fixture.held.id,false);
     await a!.page.goto("/schedule");await a!.page.locator("#schedule-person").selectOption(A.memberId);
     const staleRow=a!.page.locator("[data-benefit-id='"+fixture.held.id+"']");
     await expect(staleRow).toContainText("Benefit amount");await expect(staleRow.getByTestId("schedule-typed-hold")).toHaveText("Amount not confirmed from the current documents.");
     await expect(staleRow.getByTestId("schedule-typed-source")).toHaveCount(0);await expect(staleRow.getByRole("button")).toHaveCount(0);
    }finally{await db.query("UPDATE policy_pages SET text=$3 WHERE account_id=$1 AND policy_id=$2 AND page_number=2",[A.householdId,id,pageText]);}
    await scheduleHeldPayload(a!.page,A.memberId,id,fixture.held.id,true);
    phase("membership");
    const inv=await api(a!.page,"/api/household/invitations",{method:"POST",body:{email:emails[1],role:"member"}});expect(inv.status).toBe(201);
    const accept=await api(b!.page,"/api/household/invitations/accept",{method:"POST",body:{token:inv.body.token}});expect(accept.status).toBe(200);expect(accept.body.householdId).toBe(A.householdId);
    await scheduleHeldPayload(b!.page,A.memberId,id,fixture.held.id,true);
    await b!.page.goto("/schedule");await b!.page.locator("#schedule-person").selectOption(A.memberId);
    const memberRow=b!.page.locator("[data-benefit-id='"+fixture.held.id+"']");await expect(memberRow.getByTestId("schedule-typed-hold")).toBeVisible();await expect(memberRow.getByRole("button")).toHaveCount(0);
    const memberSource=memberRow.getByTestId("schedule-typed-source");await memberSource.locator("summary").click();await expect(memberSource.locator("blockquote")).toContainText("10–25% of S$5,000");
    await memberSource.getByRole("link",{name:"Open policy document"}).click();await expect(b!.page.locator("#doc-"+id)).toBeVisible();expect((await currentFile(b!.page,id)).digest).toBe(d.hash);
    await scheduleNoForeign(b!.page,B.memberId,id,d.product);
    phase("revoke");const revoked=await api(a!.page,"/api/household/members/"+B.userId,{method:"DELETE"});expect(revoked.status).toBe(200);
    await scheduleNoForeign(b!.page,A.memberId,id,d.product);await scheduleNoForeign(b!.page,B.memberId,id,d.product);
    await b!.page.goto("/schedule");await expect(b!.page.locator("[data-benefit-id='"+fixture.held.id+"']")).toHaveCount(0);await expect(b!.page.getByText("10–25% of S$5,000",{exact:false})).toHaveCount(0);
    // Actual owner removal of this separate policy, rather than a fake UI or
    // change to the original E7 source/deletion assertions.
    await a!.page.goto("/policies");const card=a!.page.locator("#doc-"+id);await expect(card).toBeVisible();await card.getByRole("button",{name:"Delete",exact:true}).click();const removedResponse=a!.page.waitForResponse(r=>new URL(r.url()).origin==="http://localhost:3100"&&new URL(r.url()).pathname==="/api/policies/"+id&&r.request().method()==="DELETE");await card.getByRole("button",{name:"Confirm delete",exact:true}).click();const removed=await removedResponse;expect(removed.status()).toBe(200);expect(await removed.json()).toMatchObject({deleted:true,id,status:"completed"});
    await expect.poll(async()=>((await api(a!.page,"/api/policies")).body.policies??[]).some((p:any)=>p.id===id)).toBe(false);
    await scheduleNoForeign(a!.page,A.memberId,id,d.product);
    expect(await stats()).toEqual(after);expect(Number((await db.query("SELECT count(*) n FROM model_executions")).rows[0].n)).toBe(models);
   }finally{await db.query("DELETE FROM policy_cover_conditions WHERE account_id=$1 AND policy_id=$2 AND id=ANY($3::uuid[])",[A.householdId,id,[badCondition,separate]]);}
   console.log("PRIVATE SCHEDULE HOLD: actual native source, no confirmed operand/derived condition; independent fixed/cap/day/payer, owner/member/foreign/stale/revoke/delete");
  });
  expect(a.hmrCount(),"owner development HMR socket was intercepted").toBeGreaterThanOrEqual(1);
  expect(b.hmrCount(),"second browser development HMR socket was intercepted").toBeGreaterThanOrEqual(1);
  expect(external).toEqual([]);
  console.log("GUIDED E7 CROSS SURFACE: same source native upload, Home status and amount payload, Coverage exact row/qualifier/page, Ask source, member and revoke/foreign controls");
  console.log("GUIDED FIRST VALUE: actual invite signup + two uploads/jobs + exact cited native facts + membership/revocation and no foreign fact; no guided model execution");
 }finally{
  try{phase("teardown");}finally{
  try{console.log("guided first-value fixed browser diagnostics:",JSON.stringify({first:a?.diagnostics()??null,second:b?.diagnostics()??null}));}finally{
  try{if(a)await a.ctx.close();if(b)await b.ctx.close();for(const e of emails)await db.query("DELETE FROM signup_invites WHERE entry=$1",[e]);
   if(old.length)await db.query("UPDATE site_settings SET value=$1 WHERE key='signup_mode'",[old[0].value]);else await db.query("DELETE FROM site_settings WHERE key='signup_mode'");
  }finally{await db.end();}
  }
  }
 }
});
