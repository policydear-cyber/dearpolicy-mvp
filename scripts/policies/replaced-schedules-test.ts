import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replacedSchedules } from "@/lib/policies/replaced-schedules";

let failed = 0;
const t = (name: string, fn: () => void) => { try { fn(); console.log("ok - " + name); } catch (e) { failed++; console.error("FAIL - " + name + "\n" + (e as Error).message); } };
const cover = (doc: string, earlier: string[] = [], copies: string[] = []) => ({ source: { documentId: doc }, earlierSchedules: earlier.map((documentId) => ({ documentId })), copyDocuments: copies.map((documentId) => ({ documentId })) });

t("a renewal's earlier schedule is replaced; the latest is not", () => {
  assert.deepEqual([...replacedSchedules({ people: [{ covers: [cover("new", ["old"])] }] })], ["old"]);
});
t("nothing folded: nothing replaced", () => assert.equal(replacedSchedules({ people: [{ covers: [cover("a"), cover("b")] }] }).size, 0));
t("an earlier document that still carries a cover for anyone (another person, a pack's second policy, a copy) is not replaced", () => {
  assert.equal(replacedSchedules({ people: [{ covers: [cover("new", ["old"])] }, { covers: [cover("old")] }] }).size, 0);
  assert.equal(replacedSchedules({ people: [{ covers: [cover("new", ["old"]), cover("x", [], ["old"])] }] }).size, 0);
});
t("Critic #938: an earlier document that still holds an unmatched, quotation, ambiguous or unplaced part is not replaced", () => {
  const people = [{ covers: [cover("new", ["old"])] }], src = { source: { documentId: "old" } };
  assert.equal(replacedSchedules({ people, unmatchedCovers: [src] }).size, 0, "unmatched");
  assert.equal(replacedSchedules({ people, illustrationCovers: [src] }).size, 0, "quotation");
  assert.equal(replacedSchedules({ people, unlinkedSections: [src] }).size, 0, "unplaced part");
  assert.equal(replacedSchedules({ people, ambiguousCovers: [{ documentId: "old" }] }).size, 0, "ambiguous");
  assert.equal(replacedSchedules({ people, unmatchedCovers: [{ source: { documentId: "other" } }] }).size, 1, "another document's part changes nothing");
});
t("three schedules: both earlier ones replaced", () => {
  assert.deepEqual([...replacedSchedules({ people: [{ covers: [cover("y26", ["y25", "y24"])] }] })].sort(), ["y24", "y25"]);
});
t("the Documents route sends it and the card says it, only when not reading", () => {
  const route = readFileSync("app/api/policies/route.ts", "utf8");
  assert.match(route, /replaced = replacedSchedules\(\(await tableFor\(appDb, ctx\.householdId\)\)\.table\)/);
  assert.match(route, /if \(benefitTable && policies\.length > 1 && !inFlightIds\.length\) \{/, "not while a document is being read (Critic #938)");
  assert.match(route, /\.\.\.\(replaced\.has\(p\.id\) \? \{ replaced_by_later: true \} : \{\}\)/);
  assert.match(readFileSync("app/policies/page.tsx", "utf8"), /\{!processing && policy\.replaced_by_later && <p className="document-for" data-testid="document-replaced"><b>Replaced<\/b> by a later schedule of this policy<\/p>\}/);
});
if (failed) process.exit(1);
