/** Scripted test: when Home could not load, it says so once and shows nothing else about the household: no "no cover card / no
 * document on file" card and no ask box (Live tester, 26 Nov: with the API failing, Home said both "couldn't load your family's
 * cover" and "No document for this person is on file yet. Upload a policy", so a household might upload documents that are safe).
 * Source checks on app/page.tsx. No model, network or database.
 *   npm run -s format:home-load-error-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const page = readFileSync("app/page.tsx", "utf8");

test("E1 the error alert is shown, and says the documents are safe", () => {
  assert.match(page, /data\?\.error&&<div className="alert error" role="alert"><strong>DearPolicy couldn&rsquo;t load your family&rsquo;s cover just now\.<\/strong><small>Your documents are safe\. Please try again in a moment\.<\/small>\{invalidEntry\.current\?<a href="\/" className="button secondary alert-retry">Open Home<\/a>:rememberedRecovery\?<button[^\n]+?>Open Home<\/button>:<button type="button" className="button secondary alert-retry" data-testid="home-try-again" disabled=\{loading\} onClick=\{\(\)=>void load\(want\.current\)\}>\{loading\?"Trying…":"Try again"\}<\/button>\}/);
});
test("E2 on a failed load the cards area shows nothing (no 'no cover card' or 'no policy document on file' card)", () => {
  assert.match(page, /loading&&!data\?<HomeLoading\/>:data\?\.error\?null:personEmpty\?/);
});
test("E3 on a failed load the ask box and the Ask button are not offered", () => {
  assert.match(page, /\{!switching&&!data\?\.error&&!data\?\.coverageResponsePartial&&<HomeAsk key=[^\n]+memberId=/);
  assert.match(page, /\{!switching&&!emptyPortfolio&&!data\?\.error&&<Link href=\{`\/chat/);
  assert.match(page, /guidedMode==="guided"&&!switching&&!emptyPortfolio&&!data\?\.error&&<Link/);
});
test("E4 a loaded Home still shows the cards, the ask box and the Ask button", () => {
  assert.match(page, /personEmpty\?<PersonNothingYet name=/);
  assert.match(page, /data-testid="home-no-cards"/);
  assert.doesNotMatch(page, /\{!data\?\.error&&!data\?\.error/);
});
test("E5 only a transient quiet fetch of the exact current person may retain its good page", () => {
  assert.match(page, /if\(n!==seq\.current\|\|memberId!==want\.current\)return;/);
  assert.match(page, /if\(payload\.error\)\{[\s\S]*?const transient=status===0\|\|status>=500;/);
  assert.match(page, /setData\(prev=>quiet&&transient&&!!memberId&&prev&&!prev\.error&&prev\.activeMember\?\.id===memberId\?\{\.\.\.prev,refreshWarning:true\}:payload\)/);
  assert.match(page, /body\.activeMember\?\.id!==memberId\)\{[\s\S]*?status=409;/);
  assert.match(page, /Showing the last confirmed information\./);
});

console.log(`home load error: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
