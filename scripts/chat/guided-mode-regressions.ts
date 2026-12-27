/** Pure, private synthetic release-mode contract. Independent route/PGlite tests still required. */
import assert from "node:assert/strict";
import { guidedChatHeld,guidedFactsEnabled,legacyFlowHeld,archiveDownloadAcknowledged } from "@/lib/chat/guided-mode";
const off={NODE_ENV:"test" as const},disabled={NODE_ENV:"test" as const,DEARPOLICY_BETA_GUIDED_FACTS:"0"},on={NODE_ENV:"test" as const,DEARPOLICY_BETA_GUIDED_FACTS:"1"},invalid={NODE_ENV:"test" as const,DEARPOLICY_BETA_GUIDED_FACTS:"typo"};
for(const env of [off,disabled]){assert.equal(guidedChatHeld(env),false);assert.equal(guidedFactsEnabled(env),false);}
assert.equal(guidedChatHeld(invalid),true);assert.equal(guidedFactsEnabled(invalid),false);
assert.equal(guidedChatHeld(on),true);assert.equal(guidedFactsEnabled(on),true);
const id="61616161-6161-4616-8616-616161616161";
for(const [path,method] of [["/api/chat","POST"],["/api/chat/","POST"],["/api/chat/history/"+id,"GET"],["/api/chat/jobs/"+id,"GET"],["/api/claims","GET"],["/api/claims/"+id,"GET"],["/api/claims/"+id+"/pack","GET"],["/api/claims/evidence/upload","POST"],["/api/claims/evidence/"+id,"PATCH"]]) {
  assert.equal(legacyFlowHeld(path,method,on),true,path);
  assert.equal(legacyFlowHeld(path,method,invalid),true,path);
  assert.equal(legacyFlowHeld(path,method,off),false,path);
}
for(const [path,method] of [["/api/chat/guided","GET"],["/api/chat/guided","POST"],["/api/chat/history","GET"],["/api/chat/history","DELETE"],["/api/chat/jobs/"+id,"DELETE"],["/api/claims/evidence/"+id,"DELETE"],["/api/household/export","POST"],["/api/household","DELETE"],["/api/policies","GET"]]) {
  assert.equal(legacyFlowHeld(path,method,on),false,path);
}
for(const env of [off,disabled])assert.equal(archiveDownloadAcknowledged(null,env),true);
for(const env of [on,invalid]) {
  assert.equal(archiveDownloadAcknowledged(null,env),false);
  assert.equal(archiveDownloadAcknowledged("true",env),false);
  assert.equal(archiveDownloadAcknowledged("1",env),true);
}
console.log("guided beta mode and export archive contract passed (pure; no network)");
