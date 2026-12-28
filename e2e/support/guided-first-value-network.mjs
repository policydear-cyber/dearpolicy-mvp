/** Private synthetic runner network guard for app/worker/Playwright Node processes.
 * Unlike coverage/no-network.ts this preserves the fixed fake-scanner key.
 * No external host is permitted. Node-level guard, not OS sandbox.
 */
import net from "node:net";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import http2 from "node:http2";
import { appendFileSync, readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
import path from "node:path";
assert.equal(process.env.DEARPOLICY_GUIDED_FIRST_VALUE_E2E,"1");
assert.equal(process.env.DEARPOLICY_BETA_GUIDED_FACTS,"1");
const role=process.env.GUIDED_E2E_PROCESS_ROLE;
assert.ok(["app","worker","browser","fake","schema","build"].includes(role),"guarded process role required");
// Turbopack evaluates the local font fixture from its directory, not the repo cwd.
// Bind build subprocesses to the exact checked-out preload module, retaining the
// caller cwd for ordinary runtime and the isolated reserved-negative control.
const root=role==="build"?path.resolve(import.meta.dirname,"../.."):process.cwd();
if(role==="build"&&process.env.GITHUB_WORKSPACE!==undefined)assert.equal(process.env.GITHUB_WORKSPACE,root);
assert.equal(process.env.STORAGE_DRIVER,"local");
if(role==="build"){
 assert.equal(process.env.NODE_ENV,"production");
 for(const key of ["DATABASE_URL","DATABASE_SSL","DEARPOLICY_TEST_AUTH_ADAPTER","DEARPOLICY_DETERMINISTIC_MODEL","SUPABASE_URL","SUPABASE_ANON_KEY","MALWARE_SCANNER_PROVIDER","VIRUSTOTAL_API_BASE_URL","VIRUSTOTAL_API_KEY","VIRUSTOTAL_UPLOAD_FILES"])assert.equal(process.env[key],undefined,key);
 assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,"http://127.0.0.1:4020");
 assert.equal(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,"synthetic-e2e-anon-key");
 assert.equal(process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES,path.resolve(root,"e2e-results/guided-first-value-font.json"));
}else{
 assert.notEqual(process.env.NODE_ENV,"production");
 if(role==="app")assert.equal(process.env.NODE_ENV,"test");
 assert.equal(process.env.DEARPOLICY_TEST_AUTH_ADAPTER,"fake-gotrue");
 assert.equal(process.env.DEARPOLICY_DETERMINISTIC_MODEL,"synthetic-e2e");
 assert.equal(process.env.SUPABASE_URL,"http://127.0.0.1:4020");
 assert.equal(process.env.VIRUSTOTAL_API_BASE_URL,"http://127.0.0.1:4010/vt");
 assert.equal(process.env.VIRUSTOTAL_API_KEY,"synthetic-e2e-virustotal-key");
}
assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV&&!process.env.DEV_AUTH_ENABLED);
const file=process.env.GUIDED_E2E_REFUSAL_FILE;
assert.equal(file,path.resolve(root,"e2e-results/guided-first-value-network-refused"));
const readyFile=process.env.GUIDED_E2E_GUARD_READY_FILE;
assert.equal(readyFile,path.resolve(root,"e2e-results/guided-first-value-network-guard-ready"));
appendFileSync(readyFile,role+"\n");
const local=h=>["localhost","127.0.0.1","::1","[::1]"].includes(String(h).toLowerCase());
const phaseFile=path.resolve(root,"e2e-results/guided-first-value-phase");
const detailFile=path.resolve(root,"e2e-results/guided-first-value-network-detail");
const phases=["schema","build","prewarm","journey","signup-a","signup-b","pre-upload","upload-a","upload-b","guided","membership","revoke","teardown"];
const phase=()=>{try{const p=readFileSync(phaseFile,"utf8").trim();return phases.includes(p)?p:"unknown";}catch{return "unknown";}};
const destinationClass=host=>{
 const h=String(host??"").toLowerCase();
 if(["fonts.googleapis.com","fonts.gstatic.com"].includes(h))return "font";
 if(["telemetry.nextjs.org","telemetry.vercel.com"].includes(h))return "telemetry";
 if(["registry.npmjs.org","registry.yarnpkg.com","api.github.com"].includes(h))return "package";
 if(["generativelanguage.googleapis.com","api.openai.com","api.anthropic.com"].includes(h))return "model";
 if(["www.virustotal.com","api.virustotal.com"].includes(h))return "scanner";
 if(["api.resend.com","api.sendgrid.com"].includes(h))return "mail";
 return "unknown";
};
const callerClass=stack=>{
 const frames=String(stack??"").slice(0,8192);
 if(/next[\\/]dist[\\/].*(?:font[\\/]|fetch-css-from-google-fonts)/.test(frames))return "next-font";
 if(/next[\\/]dist[\\/].*(?:telemetry|version-info|check-for-updates)/.test(frames))return "next-internal";
 if(/e2e[\\/]support[\\/]auth-cleanup/.test(frames))return "fixture-cleanup";
 if(/e2e[\\/]support[\\/]journey/.test(frames))return "fixture-journey";
 if(/lib[\\/](?:ai|documents|rag)[\\/]/.test(frames))return "app-document";
 if(/lib[\\/](?:auth|household)[\\/]/.test(frames))return "app-auth";
 return "unknown";
};
const refuse=(kind,host)=>{
 appendFileSync(file,kind+"\n");
 // Preserve the original fatal marker even if optional diagnostic metadata fails.
 try{appendFileSync(detailFile,[role,phase(),kind,destinationClass(host),callerClass(new Error().stack)].join(":")+"\n");}catch{}
 throw Error("synthetic first-value test refused nonlocal "+kind);
};
const originalFetch=globalThis.fetch;
globalThis.fetch=async(input,init)=>{
 const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
 if(!local(u.hostname))return refuse("fetch",u.hostname);
 // Manual redirects never silently reach an external host. These local fake
 // service APIs do not need Server-side automatic redirect following.
 const response=await originalFetch(input,{...init,redirect:"manual"});
 if(response.status>=300&&response.status<400&&response.headers.get("location")){
  const next=new URL(response.headers.get("location"),u);
  if(!local(next.hostname))return refuse("fetch-redirect",next.hostname);
  if((init?.redirect??"follow")==="follow")return refuse("unexpected-local-redirect");
 }
 return response;
};
for(const mod of [http,https])for(const k of ["request","get"]){
 const original=mod[k];
 mod[k]=function(...args){
  const first=args[0],opts=typeof first==="string"||first instanceof URL?new URL(first):first??{};
  const host=opts.hostname??opts.host??"localhost";
  const normalized=String(host).includes(":")&&!String(host).includes("::")?String(host).replace(/:\d+$/,""):String(host);
  if(!local(normalized))return refuse("http");
  return Reflect.apply(original,this,args);
 };
}
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 let first=args[0];if(Array.isArray(first))first=first[0];
 // Allow the compiler's own local Unix IPC, never remote sockets.
 if(typeof first==="string"&&first.startsWith("/")||first&&typeof first==="object"&&first.path)return Reflect.apply(connect,this,args);
 const host=typeof first==="object"&&first?first.host??"localhost":typeof args[1]==="string"?args[1]:"localhost";
 if(!local(host))return refuse("socket");
 return Reflect.apply(connect,this,args);
};
const tc=tls.connect;
tls.connect=function(...args){
 const first=args[0],opts=first&&typeof first==="object"?first:{host:typeof args[1]==="string"?args[1]:"localhost"};
 if(!local(opts.host??opts.servername??"localhost"))return refuse("tls");
 return Reflect.apply(tc,this,args);
};
const h2=http2.connect;
http2.connect=function(authority,...rest){
 if(!local(new URL(authority).hostname))return refuse("http2");
 return Reflect.apply(h2,this,[authority,...rest]);
};
for(const target of [dns,dns.promises]){
 const lookup=target.lookup;
 target.lookup=function(host,...args){if(!local(host))return refuse("dns");return Reflect.apply(lookup,this,[host,...args]);};
 for(const k of ["resolve","resolve4","resolve6","resolveAny","resolveCname","resolveMx","resolveNs","resolveTxt","reverse"])if(typeof target[k]==="function"){
  const orig=target[k];target[k]=function(host,...rest){if(!local(host))return refuse("dns");return Reflect.apply(orig,this,[host,...rest]);};
 }
}
dgram.createSocket=function(){return refuse("udp");};
syncBuiltinESMExports();
