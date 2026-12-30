/** Private Node-only network guard; preload before tsx and dependencies.
 * Not an OS sandbox. Permits exactly one newly created fixture's Unix socket.
 * PostgreSQL child process separately trusted local binary, no TCP listeners.
 */
import assert from "node:assert/strict";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import http from "node:http";
import https from "node:https";
import http2 from "node:http2";
import { syncBuiltinESMExports } from "node:module";
const allowedEnv=new Set(["PATH","HOME","NODE_ENV","PG_TEST_BINDIR","LANG","LC_ALL","TZ","NODE_TEST_CONTEXT"]);
export function assertStrictEnvironment(){
  assert.equal(process.env.NODE_ENV,"test","strict fixture environment required");
  assert.ok(process.env.PATH&&process.env.HOME&&process.env.PG_TEST_BINDIR,"strict fixture environment missing");
  // Do not echo environment values or names.
  assert.ok(Object.keys(process.env).every(k=>allowedEnv.has(k)),"unexpected environment variable; use documented env -i");
}
assertStrictEnvironment();
let socketPath=null;
const counters={socket:0,listen:0,tls:0,dns:0,udp:0,http:0,fetch:0};
const socketOrigins={tsxLoader:0,nativeResolver:0,fixture:0,nodeInternal:0,other:0};
function noteSocketOrigin(){
  const stack=new Error().stack??"";
  const kind=/[\\/]node_modules[\\/]tsx[\\/]/.test(stack)?"tsxLoader":stack.includes("daily-learning-native-types.mjs")?"nativeResolver":stack.includes("daily-learning-postgres-race-test.mjs")?"fixture":stack.includes("node:internal")?"nodeInternal":"other";
  socketOrigins[kind]++;
}
export function refusalCounts(){return {...counters}}
const deny=kind=>function(){counters[kind]++;throw Error("synthetic fixture network refused: "+kind)};
function replace(target,key,kind){if(typeof target?.[key]==="function")target[key]=deny(kind)}
export function allowFixtureSocket(path){
  assert.equal(socketPath,null,"fixture socket only set once");
  assert.match(path,/^\/tmp\/dp-daily-pg-[A-Za-z0-9]+\/socket\/\.s\.PGSQL\.54329$/);
  socketPath=path;
}
const realConnect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
  // Node net.connect may send normalized [options,callback]; raw pg sends pathname.
  let first=args[0];if(Array.isArray(first))first=first[0];
  const path=typeof first==="string"?first:(first&&typeof first==="object"&&typeof first.path==="string"&&!first.host&&!first.port?first.path:null);
  if(!socketPath||path!==socketPath){noteSocketOrigin();return deny("socket")();}
  return Reflect.apply(realConnect,this,args);
};
replace(net.Server.prototype,"listen","listen");
replace(tls,"connect","tls");
replace(tls,"createServer","tls");
replace(dgram,"createSocket","udp");
for(const mod of [http,https])for(const method of ["get","request","createServer"])replace(mod,method,"http");
for(const method of ["connect","createServer","createSecureServer"])replace(http2,method,"http");
for(const target of [dns,dns.promises,dns.Resolver.prototype,dns.promises.Resolver.prototype]){
  for(const method of ["lookup","lookupService","resolve","resolve4","resolve6","resolveAny","resolveCaa","resolveCname","resolveMx","resolveNaptr","resolveNs","resolvePtr","resolveSoa","resolveSrv","resolveTlsa","resolveTxt","reverse"])replace(target,method,"dns");
}
if(typeof globalThis.fetch==="function")globalThis.fetch=deny("fetch");
syncBuiltinESMExports();
export function assertNoNetworkRefusals(){
  assert.deepEqual(refusalCounts(),{socket:0,listen:0,tls:0,dns:0,udp:0,http:0,fetch:0},"unexpected non-fixture network attempt; socket origin categories "+JSON.stringify(socketOrigins));
}

/** PGlite suites cannot authorize any socket (not even loopback or a private PG socket). */
Object.defineProperty(globalThis,"__dailyFixtureAssertNoSocketRefusals",{value:()=>{
  assert.equal(socketPath,null,"in-process fixture must not allow any socket");
  assertNoNetworkRefusals();
},writable:false,configurable:false});
