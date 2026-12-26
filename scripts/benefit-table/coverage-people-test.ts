/** Coverage's benefit-table view (components/benefit-table-coverage.tsx) lists everyone in the family once anyone has
 * cover there: a person with none (a child with only a premium record) gets a line saying no cover is shown for them yet,
 * instead of silently missing from the page and its person links. With no cover for anyone, the page's own empty state
 * stands. Made-up households. Renders the real component; no database, no network.
 *   node --import tsx scripts/benefit-table/coverage-people-test.ts */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, type BenefitTableData } from "@/components/benefit-table-coverage";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const source = { documentId: "d1", document: "Family Health Plan", page: 1, excerpt: "" };
const cover = (personId: string) => ({ personId, coverKey: "family health", product: "Family Health Plan", cover: "Family Health Plan", plan: null, riderOf: null, policyNumber: null,
  sumInsured: 20000, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "KES", source });
const person = (id: string, name: string, covered: boolean) => ({ id, name, covers: covered ? [cover(id)] : [], rows: [] });
type P = ReturnType<typeof person> & { scheduleLines?: { policyId: string; category: string }[] };
const data = (people: P[], documents: { id: string; name: string; state: string }[] = []): BenefitTableData =>
  ({ enabled: true, people, documents, unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [] } as unknown as BenefitTableData);
const render = (people: P[], documents: { id: string; name: string; state: string }[] = []) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: data(people, documents) }));
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("a person with no cover is listed, linked and told none is shown yet", () => {
  const h = render([person("a", "Wanjiru Kamau", true), person("b", "Baraka Kamau", false)]);
  assert.match(h, /<a href="#person-b"><span class="cov-people-name">Baraka Kamau<\/span> <span>No cover<\/span><\/a>/);
  // The tab count says what it counts ("1 cover"), and a person with none never reads "0 covers".
  assert.match(h, /<a href="#person-a"><span class="cov-people-name">Wanjiru Kamau<\/span> <span>1 cover<\/span><\/a>/);
  assert.match(text(h), /Baraka Kamau No cover found for Baraka Kamau yet\. Upload Baraka Kamau’s schedule or certificate on Documents ?\./);
  assert.doesNotMatch(text(h), /0 covers/);
  assert.equal((h.match(/data-testid="table-person-none"/g) ?? []).length, 1);
  assert.match(text(h), /Wanjiru Kamau 1 cover · 0 benefits/);
});
test("never told to upload what may already be on its way (Critic M1, TE)", () => {
  for (const state of ["waiting", "stalled", "held", "table_unread"]) {
    const t = text(render([person("a", "Wanjiru Kamau", true), person("b", "Baraka Kamau", false)], [{ id: "d9", name: "Baraka schedule", state }]));
    assert.match(t, /No cover found for Baraka Kamau yet\./, state);
    assert.doesNotMatch(t, /Upload Baraka Kamau’s/, state);
  }
  const lines = { ...person("b", "Baraka Kamau", false), scheduleLines: [{ policyId: "p1", category: "Hospitalisation" }] };
  assert.doesNotMatch(text(render([person("a", "Wanjiru Kamau", true), lines])), /Upload Baraka Kamau’s/, "Home counts a schedule line of theirs");
  assert.match(text(render([person("a", "Wanjiru Kamau", true), person("b", "Baraka Kamau", false)], [{ id: "d1", name: "Read", state: "read" }])), /Upload Baraka Kamau’s/, "a read document does not hold the line back");
});
test("a cover's period reads as words, never as ISO dates; a printed date stays as printed (new-household score round 4)", () => {
  const dated = (start: string, end: string) => ({ ...person("a", "Ana Silva", true), covers: [{ ...cover("a"), cover: "Group Term", startDate: start, endDate: end }] }) as unknown as P;
  const t = text(render([dated("2025-01-01", "2027-01-01")]));
  assert.match(t, /1 January 2025 to 1 January 2027/);
  assert.doesNotMatch(t, /2025-01-01|2027-01-01/);
  assert.match(text(render([dated("1 March 2026", "28/02/2027")])), /1 March 2026 to 28\/02\/2027/);
});
test("a household with cover for everyone shows no such line", () => {
  assert.doesNotMatch(render([person("a", "Ana Silva", true), person("b", "Ben Silva", true)]), /table-person-none/);
});
test("nobody with cover: the page's empty state, never a section per person", () => {
  const h = render([person("a", "Ana Silva", false), person("b", "Ben Silva", false)]);
  assert.doesNotMatch(h, /table-person/);
  assert.match(text(h), /No covers yet\./);
});
test("one person, with cover: no person links, as before", () => {
  assert.doesNotMatch(render([person("a", "Ana Silva", true)]), /cov-people/);
});
test("uploading is the owner's: a confirmed member is told who can upload, never to do it (overnight loop, 12 Dec)", () => {
  const src = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  // Per person: the upload sentence and its link sit behind canManage; the member sentence carries no link and no "upload it".
  assert.match(src, /askUpload\?canManage\?<> Upload \{person\.name\}’s schedule or certificate on <Link[^>]*href="\/policies">Documents<\/Link>\.<\/>:<span data-testid="table-person-none-member"> The household owner can upload \{person\.name\}’s schedule or certificate\.<\/span>:null/);
  // Nothing on its way that could be wrong: the step is to upload, so no "Tell us" on that card (TE2 round 30 #7).
  assert.match(src, /\{!askUpload&&<TellUs about=\{\{personId:person\.id\}\} name=\{person\.name\} /);
  // Whole page empty: the same split.
  assert.match(src, /canUpload\?<>No covers yet\. Upload a policy schedule or certificate on the <Link[^>]*href="\/policies">Documents page<\/Link>\.<\/>:<span data-testid="table-empty-member">No covers yet\. The household owner can upload a policy schedule or certificate\.<\/span>/);
  assert.match(src, /const canUpload=useCanManageHousehold\(\);/);
  // Rendered with the role not yet known (as for an owner): the upload step links to Documents, and no member wording shows.
  const h = render([person("a", "Ana Silva", false)]);
  assert.match(h, /No covers yet\. Upload a policy schedule or certificate on the <a class="text-link" href="\/policies">Documents page<\/a>/);
  assert.doesNotMatch(h, /table-empty-member|table-person-none-member/);
});
test("a cover with no benefits listed: a confirmed member is told the owner uploads, never 'upload it' (Critic #707 LOW)", () => {
  const src = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(src, /const NO_BENEFITS_YET_MEMBER="No benefits are listed for it yet\. If the household owner uploads its policy wording or benefit summary, DearPolicy adds what it pays\.";/);
  assert.match(src, /const noBenefitsYet=useCanManageHousehold\(\)\?NO_BENEFITS_YET:NO_BENEFITS_YET_MEMBER;/);
  assert.equal((src.match(/:noBenefitsYet\}/g) ?? []).length, 2, "both places a card says it");
  assert.doesNotMatch(src, /:NO_BENEFITS_YET\}/, "the owner line is never printed without the role check");
  // Rendered with the role not known (as for an owner): the owner line, unchanged.
  const h = text(render([person("a", "Ana Silva", true)]));
  assert.match(h, /No benefits are listed for it yet\. If you have its policy wording or benefit summary, upload it on the Documents page and DearPolicy adds what it pays\./);
  assert.doesNotMatch(h, /household owner uploads/);
});
test("the page-number hint and the amounts footer show whenever anything with a page or a figure is on the page, a figure to check included (round 30, Critic #937)", () => {
  const src = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(src, /const anyShown=listed\.length>0\|\|data\.unmatchedCovers\.length>0\|\|data\.illustrationCovers\.length>0\|\|unlinked\.length>0\|\|!!data\.ambiguousCovers\?\.length\|\|!!data\.figureChecks\?\.length;/);
  assert.match(src, /\{anyShown\?<p className="cov-foot">/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`coverage-people: ${passed} passed, fetches 0`);
