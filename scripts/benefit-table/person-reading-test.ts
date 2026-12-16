// A person whose only document is still being read: Coverage names it instead of "no cover is shown … Tell us", and the
// owner's own Home says "Your document" (TE2 new-household round 22). Run: npm run benefit-table:person-reading-test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readingFor, stillReadingLine, STILL_READING } from "../../lib/benefit-table/person-reading";
import { documentsOnFile } from "../../lib/home/documents-on-file";
import { readingLinksSql } from "../../lib/benefit-table/person-reading-sql";
import { UNSURE_KEY } from "../../lib/policies/upload-owner";

const ok = (name: string, fn: () => void) => { fn(); console.log("ok -", name); };
const docs = [
  { id: "d1", name: "Shield Schedule", state: "waiting" },
  { id: "d2", name: "Life Certificate", state: "read" },
  { id: "d3", name: "Travel Policy", state: "stalled" },
  { id: "d4", name: "Term Schedule", state: "waiting" },
  { id: "d5", name: "Held File", state: "held" },
  { id: "d6", name: "Unread Table", state: "table_unread" },
];

ok("only reading under way counts; stalled, held and not-read-in keep the usual card", () => {
  assert.deepEqual([...STILL_READING], ["waiting"]);
  const links = ["d1", "d2", "d3", "d5", "d6"].map((doc) => ({ doc, member: "p1" }));
  assert.deepEqual(readingFor("p1", docs, links), ["Shield Schedule"]);
});
ok("only this person's documents, each once", () => {
  const links = [{ doc: "d1", member: "p1" }, { doc: "d1", member: "p1" }, { doc: "d4", member: "p2" }];
  assert.deepEqual(readingFor("p1", docs, links), ["Shield Schedule"]);
  assert.deepEqual(readingFor("p2", docs, links), ["Term Schedule"]);
  assert.deepEqual(readingFor("p3", docs, links), []);
});
ok("the card line", () => {
  assert.equal(stillReadingLine("Wei Ming", []), null);
  assert.equal(stillReadingLine("Wei Ming", ["Shield Schedule"]), "Wei Ming’s Shield Schedule is still being read. Its cover shows here when DearPolicy has finished.");
  assert.equal(stillReadingLine("Wei Ming", ["A", "B"]), "2 of Wei Ming’s documents are still being read. Their cover shows here when DearPolicy has finished.");
});
ok("Home: you on your own Home, they on anyone else's", () => {
  assert.equal(documentsOnFile(1, true), "Your document is");
  assert.equal(documentsOnFile(3, true), "Your 3 documents are");
  assert.equal(documentsOnFile(1, false), "Their document is");
  assert.equal(documentsOnFile(2, false), "Their 2 documents are");
});
ok("wired: the API sends each person's reading list; the card shows it with no Tell us; Home asks who is viewing", () => {
  const route = readFileSync("app/api/benefit-table/route.ts", "utf8");
  assert.match(route, /reading:readingFor\(p\.id,/);
  const card = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  const none = card.slice(card.indexOf("function NoCoverShown"), card.indexOf("/** \"page 23\""));
  const early = none.slice(none.indexOf("if(reading)"), none.indexOf("</section>;") + 11);
  assert.match(early, /data-testid="table-person-reading"/);
  assert.doesNotMatch(early, /TellUs/);
  const home = readFileSync("app/page.tsx", "utf8");
  assert.match(home, /documentsOnFile\(active!\.policy_count\?\?0,role==="owner"&&active\?\.relationship==="self"\)/);
});
ok("the query: a Not sure upload or one linked to someone is not its upload owner's; no cache column, no upload owners (Critic, PR 909; the disposable-DB case is benefit-table:person-reading-db-test)", () => {
  const withCache = readingLinksSql(true);
  assert.ok(withCache.includes(`AND NOT coalesce(p.reading_cache ? '${UNSURE_KEY}',false)`));
  assert.match(withCache, /AND NOT EXISTS\(SELECT 1 FROM policy_members pm WHERE pm\.policy_id=p\.id AND pm\.account_id=p\.account_id\)/);
  assert.doesNotMatch(readingLinksSql(false), /FROM policies/);
  assert.match(readFileSync("app/api/benefit-table/route.ts", "utf8"), /readingLinksSql\(await readingCacheReady\(\)\.catch\(\(\)=>false\)\)/);
});
