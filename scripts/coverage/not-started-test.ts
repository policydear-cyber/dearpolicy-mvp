/** A cover whose every document prints a start after today is shown as "Starts <date>" on Home, never "Covered" (TE2 round
 * 67 #2: a visitor's medical plan for 1 Jan to 30 Jun 2027 was "Covered" on 22 Dec 2026). A cover with any started, undated
 * or untied document stays "Covered". Policy dates says "Cover from <start> until <end>". Invented documents; pure
 * functions and source pins; no database, no network.
 *   npm run -s coverage:not-started-test */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { noteTileDocument, notStartedCategories, resetTileDocuments, tileDocuments } from "@/lib/coverage/not-started";
import { policyDates, type DatedContract } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const day = (iso: string) => Date.parse(iso + "T00:00:00Z") / 86_400_000;
const TODAY = day("2026-12-22");
const starts = new Map<string, string | null>([["visit", "2027-01-01"], ["visit2", "2027-02-15"], ["now", "2026-06-01"], ["today", "2026-12-22"], ["undated", null]]);

test("N1 every document starts after today: the earliest start, as printed text", () => {
  const t = tileDocuments(); noteTileDocument(t, "Travel", "visit"); noteTileDocument(t, "Travel", "visit2");
  assert.deepEqual([...notStartedCategories(t, starts, TODAY)], [["Travel", "1 Jan 2027"]]);
});
test("N2 a started document beside it (a current schedule and next year's renewal): still Covered", () => {
  const t = tileDocuments(); noteTileDocument(t, "Hospitalisation", "visit"); noteTileDocument(t, "Hospitalisation", "now");
  assert.equal(notStartedCategories(t, starts, TODAY).size, 0);
});
test("N3 starting today, no printed start, or a document unknown: Covered", () => {
  for (const id of ["today", "undated", "missing"]) {
    const t = tileDocuments(); noteTileDocument(t, "Travel", id);
    assert.equal(notStartedCategories(t, starts, TODAY).size, 0, id);
  }
});
test("N4 a tile part tied to no document makes its category untied: Covered", () => {
  const t = tileDocuments(); noteTileDocument(t, "Travel", "visit"); noteTileDocument(t, "Travel", null);
  assert.equal(notStartedCategories(t, starts, TODAY).size, 0);
  resetTileDocuments(t, "Travel"); noteTileDocument(t, "Travel", "visit");
  assert.equal(notStartedCategories(t, starts, TODAY).get("Travel"), "1 Jan 2027", "a rebuilt tile starts afresh");
});
test("N5 one category's future start never touches another's", () => {
  const t = tileDocuments(); noteTileDocument(t, "Travel", "visit"); noteTileDocument(t, "Motor", "now");
  assert.deepEqual([...notStartedCategories(t, starts, TODAY).keys()], ["Travel"]);
});
test("N6 Policy dates: a printed start after today is said; a started one is not", () => {
  const c = (eff: string): DatedContract => ({ id: "k", ownerId: "p1", name: "Visitors Emergency Medical", insurer: "Maplecrest", documents: [{ id: "d", effective_date: eff, renewal_or_expiry_date: "2027-06-30", policy_number: null, group_policy_number: null }] });
  assert.equal(policyDates(c("2027-01-01"), [], [], TODAY).startsText, "1 Jan 2027");
  assert.equal(policyDates(c("2026-12-22"), [], [], TODAY).startsText, undefined);
});
test("N7 source pins: the dashboard notes every tile's documents and sends startsText; Home shows Starts", () => {
  const route = readFileSync("app/api/dashboard/route.ts", "utf8"), page = readFileSync("app/page.tsx", "utf8"), dates = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(route, /const docSource=\(category:string,documentId:string\|null\|undefined,\.\.\.names:\(string\|null\|undefined\)\[\]\)=>\{noteTileDocument\(tileDocs,category,documentId\);/);
  assert.match(route, /for\(const r of rows\)noteTileDocument\(tileDocs,category,/);
  assert.match(route, /statusOf\(category\)==="covered"&&notStarted\.has\(category\)\?\{startsText:notStarted\.get\(category\)\}/);
  assert.match(page, /c\.startsText\?<strong className="coverage-status" data-testid="home-cover-starts"><Icon name="clock"\/>Starts \{c\.startsText\}/);
  assert.match(dates, /p\.startsText \? <>Cover from <b>\{p\.startsText\}<\/b> until/);
});

if (failures.length) { console.error(failures.join("\n")); console.error(`not-started: ${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`not-started: ${passed} passed`);
