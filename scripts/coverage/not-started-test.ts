/** A cover whose every document prints a start after today is shown as "Starts <date>" on Home, never "Covered" (TE2 round
 * 67 #2: a visitor's medical plan for 1 Jan to 30 Jun 2027 was "Covered" on 22 Dec 2026). A cover with any started, undated
 * or untied document stays "Covered". Policy dates says "Cover from <start> until <end>". Invented documents; pure
 * functions and source pins; no database, no network.
 *   npm run -s coverage:not-started-test */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { datedStarts, namesWithStarts, partsWithStarts, noteTileDocument, notStartedCategories, resetTileDocuments, tileDocuments, type StartDocument } from "@/lib/coverage/not-started";
import { policyDates, type DatedContract } from "@/lib/policies/policy-dates";
import { homeCardSource, homePolicyName } from "@/lib/coverage/home-card";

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
test("N7a a part that starts later is named with its start and left out of the total", () => {
  const docs: Record<string, (string | null)[]> = { A: ["now"], B: ["visit"], C: ["now", "visit"], D: [null], E: ["undated"] };
  const run = (names: string[], total: number | null, at = 1000) => partsWithStarts(names.map((name) => ({ name, amount: at })), total, (p) => docs[p.name], starts, TODAY);
  const r = run(["A", "B"], 2000);
  assert.equal(r.total, 1000); assert.deepEqual(r.parts.map((p) => p.startsText), [undefined, "1 Jan 2027"]);
  // A started, undated or unknown document keeps a part, and the total, as they are.
  for (const name of ["C", "D", "E", "unknown"]) assert.deepEqual([run(["A", name], 2000).total, run(["A", name], 2000).later], [2000, false], name);
  // No total becomes one, and a total that is not the parts' plain sum gives none.
  assert.equal(run(["A", "B"], null).total, null);
  assert.equal(run(["A", "B"], 1500).total, null);
  assert.equal(run(["B"], 1000).total, null);
});
test("N8 an early renewal that supersedes today's schedule (same number): Covered (Critic on PR 1136, MED)", () => {
  const renewal: StartDocument = { id: "r", document_role: "personal_schedule", effective_date: "2027-01-01", policy_number: "HL-4471" };
  const current: StartDocument = { id: "c", document_role: "personal_schedule", effective_date: "2026-01-01", policy_number: "hl 4471" };
  const t = tileDocuments(); noteTileDocument(t, "Hospitalisation", "r");
  assert.equal(notStartedCategories(t, datedStarts([renewal], [renewal, current], TODAY), TODAY).size, 0);
  const undatedSibling: StartDocument = { ...current, effective_date: null };
  assert.equal(notStartedCategories(t, datedStarts([renewal], [renewal, undatedSibling], TODAY), TODAY).size, 0, "a sibling with no printed start may be current");
  const nextYear: StartDocument = { ...current, id: "n", effective_date: "2027-01-01" };
  assert.equal(notStartedCategories(t, datedStarts([renewal], [renewal, nextYear], TODAY), TODAY).get("Hospitalisation"), "1 Jan 2027", "only future siblings: Starts");
  const other: StartDocument = { ...current, policy_number: "HL-9999" };
  assert.equal(notStartedCategories(t, datedStarts([renewal], [renewal, other], TODAY), TODAY).get("Hospitalisation"), "1 Jan 2027", "another number is another policy");
});
test("N8b an endorsement dated after today adds its own cover from then; the policy's started covers stay Covered (TE2 round 148)", () => {
  const schedule: StartDocument = { id: "s", document_role: "personal_schedule", effective_date: "2022-05-01", policy_number: "TP-20418856" };
  const rider: StartDocument = { id: "e", document_role: "endorsement", effective_date: "2027-01-01", policy_number: "tp 20418856" };
  const starts = (docs: StartDocument[], others: StartDocument[]) => datedStarts(docs, others, TODAY);
  // Critical illness is found only on the endorsement; death is on the schedule and restated on the endorsement.
  const t = tileDocuments(); noteTileDocument(t, "Critical Illness", "e"); noteTileDocument(t, "Death", "s"); noteTileDocument(t, "Death", "e");
  const out = notStartedCategories(t, starts([schedule, rider], [schedule, rider]), TODAY);
  assert.equal(out.get("Critical Illness"), "1 Jan 2027");
  assert.equal(out.has("Death"), false);
  const only = tileDocuments(); noteTileDocument(only, "Critical Illness", "e");
  // No schedule of the policy on file, or only one that has not started or prints no start, or of another number: Covered.
  assert.equal(notStartedCategories(only, starts([rider], [rider]), TODAY).size, 0, "no schedule on file");
  assert.equal(notStartedCategories(only, starts([rider], [rider, { ...schedule, effective_date: null }]), TODAY).size, 0, "schedule prints no start");
  assert.equal(notStartedCategories(only, starts([rider], [rider, { ...schedule, policy_number: "TP-99999999" }]), TODAY).size, 0, "another policy");
  assert.equal(notStartedCategories(only, starts([rider], [rider, { ...schedule, document_role: "policy_wording" }]), TODAY).size, 0, "a wording does not date the policy");
  // An endorsement already in effect, or printing no date: Covered.
  for (const eff of ["2026-12-01", null]) assert.equal(notStartedCategories(only, starts([{ ...rider, effective_date: eff }], [schedule]), TODAY).size, 0, String(eff));
  // A started endorsement beside a future one of the same number: the future one still dates its own cover.
  assert.equal(notStartedCategories(only, starts([rider], [rider, schedule, { ...rider, id: "e0", effective_date: "2024-01-01" }]), TODAY).get("Critical Illness"), "1 Jan 2027");
});
test("N8c a rider issued as its own paper is dated the same way; with the schedule still to start, the later date is said", () => {
  const schedule: StartDocument = { id: "s", document_role: "personal_schedule", effective_date: "2022-05-01", policy_number: "TP-20418856" };
  const rider: StartDocument = { id: "e", document_role: "rider", effective_date: "2027-01-01", policy_number: "TP-20418856" };
  const only = tileDocuments(); noteTileDocument(only, "Critical Illness", "e");
  const said = (docs: StartDocument[], others: StartDocument[]) => notStartedCategories(only, datedStarts(docs, others, TODAY), TODAY).get("Critical Illness");
  assert.equal(said([rider], [rider, schedule]), "1 Jan 2027");
  assert.equal(said([rider], [rider]), undefined, "no schedule on file");
  assert.equal(said([{ ...rider, effective_date: "2026-06-01" }], [schedule]), undefined, "a rider in effect");
  // The schedule starts on 1 March 2027, the endorsement is dated 1 January 2027: nothing starts before the policy.
  for (const role of ["rider", "endorsement"]) {
    assert.equal(said([{ ...rider, document_role: role }], [{ ...schedule, effective_date: "2027-03-01" }]), "1 Mar 2027", role);
    assert.equal(said([{ ...rider, document_role: role, effective_date: "2027-06-01" }], [{ ...schedule, effective_date: "2027-03-01" }]), "1 Jun 2027", role);
    // One schedule of the number prints no start: it may be current, so nothing is said.
    assert.equal(said([{ ...rider, document_role: role }], [schedule, { ...schedule, id: "s2", effective_date: null }]), undefined, role);
  }
});
test("N9 only a schedule or certificate dates the cover (Critic on PR 1136, LOW)", () => {
  const t = tileDocuments(); noteTileDocument(t, "Travel", "w");
  for (const role of ["policy_wording", "product_summary", "renewal_notice", null])
    assert.equal(notStartedCategories(t, datedStarts([{ id: "w", document_role: role, effective_date: "2027-01-01", policy_number: null }], [], TODAY), TODAY).size, 0, String(role));
  assert.equal(notStartedCategories(t, datedStarts([{ id: "w", document_role: "certificate", effective_date: "2027-01-01", policy_number: null }], [], TODAY), TODAY).get("Travel"), "1 Jan 2027");
});
test("N8 a tile's names: a policy that starts later is named with its start beside one in force (TE2 round 100 #3)", () => {
  const names = new Map([["mum", "MumAndBaby Care"], ["shield", "CareShield Prime A"]]);
  const docs = new Map<string, Set<string | null>>([["mum", new Set(["visit"])], ["shield", new Set(["now"])]]);
  assert.deepEqual(namesWithStarts(names, docs, starts, TODAY), ["CareShield Prime A", "MumAndBaby Care (starts 1 Jan 2027)"], "the policy in force first");
  // TE2 on #1257: Home's card keeps the start, never stripped as a trailing code; with one name's room, the one in force.
  assert.equal(homePolicyName("MumAndBaby Care (starts 15 Jan 2027)"), "MumAndBaby Care (starts 15 Jan 2027)");
  assert.equal(homePolicyName("PruFlexiCash Protection Plus (7th Series) (EJ7) (starts 15 Jan 2027)"), "PruFlexiCash Protection Plus (starts 15 Jan 2027)");
  assert.equal(homeCardSource({ sources: namesWithStarts(names, docs, starts, TODAY), count: 2 } as never), "CareShield Prime A +\u00a01\u00a0more");
  assert.equal(homeCardSource({ sources: namesWithStarts(new Map([["mum", "Mum Care"]]), docs, starts, TODAY), count: 1 } as never), "Mum Care (starts 1 Jan 2027)");
  // A name with a started, undated, unknown or untied document beside it stays as it is.
  for (const other of ["now", "undated", "missing", null]) {
    const d = new Map<string, Set<string | null>>([["mum", new Set(["visit", other])], ["shield", new Set(["now"])]]);
    assert.deepEqual(namesWithStarts(names, d, starts, TODAY), ["MumAndBaby Care", "CareShield Prime A"], String(other));
  }
  // No documents noted for a name: as it is. The whole tile not started: its own "Starts" line says it.
  assert.deepEqual(namesWithStarts(names, new Map(), starts, TODAY), ["MumAndBaby Care", "CareShield Prime A"]);
  assert.deepEqual(namesWithStarts(names, docs, starts, TODAY, true), ["MumAndBaby Care", "CareShield Prime A"]);
  assert.deepEqual(namesWithStarts(undefined, docs, starts, TODAY), []);
});
test("N7 source pins: the dashboard notes every tile's documents and sends startsText; Home shows Starts", () => {
  const route = readFileSync("app/api/dashboard/route.ts", "utf8"), page = readFileSync("app/page.tsx", "utf8"), dates = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(route, /const docSource=\(category:string,documentId:string\|null\|undefined,\.\.\.names:\(string\|null\|undefined\)\[\]\)=>\{noteTileDocument\(tileDocs,category,documentId\);/);
  assert.match(route, /for\(const r of rows\)noteTileDocument\(tileDocs,category,/);
  assert.match(route, /const starts=datedStarts\(startRows\.rows,siblingRows\.rows,today\);\s*const notStarted=notStartedCategories\(tileDocs,starts,today\);/);
  // TE2 round 100 #3: the names the card shows carry a later start.
  assert.match(route, /sources:statusOf\(category\)==="covered"\?namesWithStarts\(sources\.get\(category\),sourceDocs\.get\(category\),starts,today,notStarted\.has\(category\)\):\[\]/);
  assert.match(route, /noteSourceDoc\(category,addSource\(category,d\?\.key\?\?null,d\?\.product,\.\.\.names,d\?\.insurer\),documentId\)/);
  assert.match(route, /statusOf\(category\)==="covered"&&notStarted\.has\(category\)\?\{startsText:notStarted\.get\(category\)\}/);
  assert.match(page, /c\.startsText\?<strong className="coverage-status" data-testid="home-cover-starts"><Icon name="clock"\/>Starts \{c\.startsText\}/);
  assert.match(dates, /p\.startsText \? <>Cover from <b>\{p\.startsText\}<\/b> until/);
});

if (failures.length) { console.error(failures.join("\n")); console.error(`not-started: ${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`not-started: ${passed} passed`);
