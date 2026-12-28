/** Node's native TypeScript runner for this disposable fixture only. No tsx IPC or network exceptions.
 * Keep package/builtin resolution native; add only repo-root-contained local @/ and extensionless TS.
 */
import assert from "node:assert/strict";
import { readFileSync,realpathSync,statSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname,extname,isAbsolute,join,relative,resolve,sep } from "node:path";
import { fileURLToPath,pathToFileURL } from "node:url";

function contained(root,p){
  const rel=relative(root,p);
  return !isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+sep)&&!rel.split(sep).includes("node_modules");
}
/** Root is already canonical. Optional fs functions support isolated resolver controls without changing behavior. */
export function localReviewResolver(root,{realpath=realpathSync,stat=statSync}={}){
  function target(p){
    if(!contained(root,p))throw Error("fixture local import escapes repository");
    let actual;
    try{actual=realpath(p);}
    catch(error){if(error?.code==="ENOENT"||error?.code==="ENOTDIR")return null;throw error;}
    if(!contained(root,actual))throw Error("fixture local import resolves outside repository");
    return stat(actual).isFile()?actual:null;
  }
  return function resolveReviewImport(specifier,context,nextResolve){
    const alias=specifier.startsWith("@/");
    const parentPath=context.parentURL?.startsWith("file:")?fileURLToPath(context.parentURL):null;
    const relLocal=(specifier.startsWith("./")||specifier.startsWith("../"))&&parentPath!==null&&contained(root,parentPath);
    if(!alias&&!relLocal)return nextResolve(specifier,context);
    // Explicit relative filenames are already supported by Node; do not rewrite them.
    if(!alias&&extname(specifier))return nextResolve(specifier,context);
    if(/[?#%\\]/.test(specifier)||specifier.includes("\0"))throw Error("unsupported fixture local import");
    const candidate=alias?resolve(root,specifier.slice(2)):resolve(dirname(parentPath),specifier);
    if(!contained(root,candidate))throw Error("fixture local import escapes repository");
    // Only a canonical local explicit .ts alias or extensionless .ts/index.ts.
    if(extname(candidate)){
      if(extname(candidate)!==".ts")throw Error("unsupported fixture alias extension");
      const actual=target(candidate);
      if(!actual)throw Error("fixture local import unavailable");
      return nextResolve(pathToFileURL(actual).href,context);
    }
    for(const name of [candidate+".ts",join(candidate,"index.ts")]){
      const actual=target(name);
      if(actual)return nextResolve(pathToFileURL(actual).href,context);
    }
    throw Error("fixture extensionless TypeScript import unavailable");
  };
}
const root=realpathSync(process.cwd());
const manifest=JSON.parse(readFileSync(join(root,"package.json"),"utf8"));
assert.equal(manifest.name,"dearpolicy-mvp","fixture must run at the repository root");
const hook=localReviewResolver(root);
const check=(specifier,parentURL)=>hook(specifier,{parentURL},url=>url);
const entry=pathToFileURL(join(root,"scripts/reading-quality/daily-learning-consent-test.ts")).href;
assert.equal(check("@/lib/privacy/published",entry),pathToFileURL(join(root,"lib/privacy/published.ts")).href);
assert.equal(check("./review-core/daily-learning",entry),pathToFileURL(join(root,"scripts/reading-quality/review-core/daily-learning.ts")).href);
assert.equal(check("pg",entry),"pg");
assert.throws(()=>check("@/../outside",entry),/escapes repository/);
registerHooks({resolve:hook});
// Actual native import positive control in the real repository, still under the strict preloaded guard.
assert.equal((await import("@/lib/privacy/published")).PRIVACY_NOTICE_FINAL,false);
assert.equal(typeof (await import("./review-core/daily-learning")).buildDailyTasks,"function");
