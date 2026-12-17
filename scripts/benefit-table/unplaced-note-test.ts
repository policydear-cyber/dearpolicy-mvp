/** Scripted test: the Coverage page's "parts not in this summary" notice says what it means for the answers and what to do,
 * for one part and for many (Live tester, 26 Nov: "67 parts couldn't be placed under a cover" had no next step). No model, network or database.
 *   npm run -s benefit-table:unplaced-note-test */
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BenefitTableCoverage, unplacedByDocument, withoutShownParts, type BenefitTableData } from "@/components/benefit-table-coverage";
import { untitledPartTitle } from "@/lib/benefit-table/unplaced-title";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`); }
}
const part = (i: number) => ({ section: { key: "k" + i, section: "Part " + i, column: null, document: "Policy booklet" }, why: "not linked to any cover", source: null });
const render = (n: number) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: Array.from({ length: n }, (_, i) => part(i)) } as unknown as BenefitTableData }));

test("U1 many parts: says they are missing from summary and chat, that a benefit may be missing, and what to do", () => {
  const html = render(67);
  assert.match(html, /67 parts of your documents aren.t in this summary or in the chat\.<\/summary>/);
  assert.match(html, /data-testid="table-unplaced-note"/);
  assert.match(html, /A benefit in them may be missing from your answers\. Use the page link beside a part to read them in your own document, or ask your insurer\./);
  assert.doesNotMatch(html, /placed under a cover/);
});
test("U2 one part: singular wording", () => {
  const html = render(1);
  assert.match(html, /One part of your documents isn.t in this summary or in the chat\./);
  assert.match(html, /A benefit in it may be missing from your answers\. Use the page link beside a part to read it in your own document, or ask your insurer\./);
});
test("U3 no parts: no notice", () => {
  assert.doesNotMatch(render(0), /table-unplaced/);
});
test("U4 an unmatched cover and no unplaced parts: the section shows but not the notice", () => {
  const html = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], unmatchedCovers: [{ person: "Someone Else", product: "Plan", cover: "Cover", plan: null, source: { documentId: "d1", page: 1 } }], illustrationCovers: [], unlinkedSections: [] } as unknown as BenefitTableData }));
  assert.match(html, /table-also-found/);
  assert.doesNotMatch(html, /table-unplaced/);
});
test("U5 the parts are grouped per document with a count, and a heading printed again is shown once with how many times", () => {
  const p = (key: string, section: string, document: string) => ({ section: { key, section, column: null, document }, source: null });
  const groups = unplacedByDocument([p("1", "Premium table", "Plan A"), p("2", "Premium table", "Plan A"), p("3", "Premium table", "Plan A"), p("4", "Benefits", "Plan A"), p("5", "Notes", "Plan B")]);
  assert.deepEqual(groups.map((g) => [g.document, g.count, g.parts.map((x) => [x.title, x.times])]), [["Plan A", 4, [["Premium table", 3], ["Benefits", 1]]], ["Plan B", 1, [["Notes", 1]]]]);
  const html = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [p("1", "Premium table", "Plan A"), p("2", "Premium table", "Plan A"), p("5", "Notes", "Plan B")] } as unknown as BenefitTableData }));
  assert.equal((html.match(/data-testid="table-unplaced-doc"/g) ?? []).length, 2, "one group per document");
  assert.match(html, /<strong>Plan A<\/strong> <small>2 parts<\/small>/);
  assert.match(html, /Premium table<small>2 times<\/small>/);
  assert.match(html, /<strong>Plan B<\/strong> <small>1 part<\/small>/);
});
test("U6 a repeated heading keeps every page link; two documents with one name stay two groups", () => {
  const q = (key: string, section: string, document: string, documentId: string, page: number) => ({ section: { key, section, column: null, document }, source: { documentId, document, page, excerpt: "" } });
  const groups = unplacedByDocument([q("1", "Premium table", "Policy wording", "d1", 4), q("2", "Premium table", "Policy wording", "d1", 9), q("3", "Premium table", "Policy wording", "d1", 9), q("4", "Premium table", "Policy wording", "d2", 4)]);
  assert.equal(groups.length, 2, "same name, different documents");
  assert.deepEqual(groups[0].parts[0].sources.map((x) => x.page), [4, 9], "each distinct page once");
  assert.equal(groups[0].parts[0].times, 3);
  const html = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [q("1", "Premium table", "Policy wording", "d1", 4), q("2", "Premium table", "Policy wording", "d1", 9)] } as unknown as BenefitTableData }));
  assert.match(html, /file#page=4/); assert.match(html, /file#page=9/);
});
test("U7 a part with no page link joins the one document of the same name; it never splits one document in two", () => {
  const withLink = { section: { key: "1", section: "Benefits", column: null, document: "Plan A" }, source: { documentId: "d1", document: "Plan A", page: 2, excerpt: "" } };
  const noLink = { section: { key: "2", section: "Notes", column: null, document: "Plan A" }, source: null };
  const groups = unplacedByDocument([noLink, withLink]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].id, "d1");
});
test("U8 two documents with one name and a part with no link: three groups; one heading in two columns stays two parts", () => {
  const q = (key: string, section: string, column: string | null, id: string | null) => ({ section: { key, section, column, document: "Policy wording" }, source: id ? { documentId: id, document: "Policy wording", page: 1, excerpt: "" } : null });
  const groups = unplacedByDocument([q("1", "Benefits", null, "d1"), q("2", "Benefits", null, "d2"), q("3", "Notes", null, null)]);
  assert.equal(groups.length, 3, "a no-link part never picks one of two same-named documents");
  const cols = unplacedByDocument([q("1", "Benefits", "Plan A", "d1"), q("2", "Benefits", "Plan B", "d1")]);
  assert.deepEqual(cols[0].parts.map((x) => x.title), ["Benefits (Plan A)", "Benefits (Plan B)"]);
  const untitled = unplacedByDocument([{ section: { key: "9", section: null, column: null, document: "Plan A" }, source: null }]);
  assert.equal(untitled[0].parts[0].title, "Part with no heading");
});

test("U8b a part with no heading is named by its own first words, never a figure; too few words keep 'Part with no heading' (TE2 round 40 #6)", () => {
  const u = (key: string, excerpt: string) => ({ section: { key, section: null, column: null, document: "Group certificate" }, source: { documentId: "d1", document: "Group certificate", page: 1, excerpt } });
  const groups = unplacedByDocument([u("1", "Hospital cash benefit per day of admission S$100"), u("2", "Outpatient cancer treatment: up to 3 times"), u("3", "S$25,000"), u("4", "Plan 2"), u("5", "")]);
  assert.deepEqual(groups[0].parts.map((x) => x.title), ["Starts \u201cHospital cash benefit per day of\u2026\u201d", "Starts \u201cOutpatient cancer treatment up to\u2026\u201d", "Part with no heading"]);
  assert.equal(groups[0].count, 5);
  for (const t of groups[0].parts.map((x) => x.title)) assert.doesNotMatch(t, /\d/, "no figure is quoted: " + t);
  assert.equal(untitledPartTitle("Employee: Mei Tan, Member certificate no. 0921"), "Starts \u201cEmployee Mei Tan Member certificate no\u2026\u201d");
  assert.equal(untitledPartTitle("USD 50,000 overseas"), "Part with no heading");
  assert.equal(untitledPartTitle(null), "Part with no heading");
  // A number in words is a figure too: never quoted (Critic #985).
  assert.equal(untitledPartTitle("Death benefit one hundred thousand dollars payable"), "Starts \u201cDeath benefit\u2026\u201d");
  assert.equal(untitledPartTitle("Sum insured: one million"), "Starts \u201cSum insured\u2026\u201d");
  assert.equal(untitledPartTitle("Pays twenty five percent of the bill"), "Part with no heading");
  assert.equal(untitledPartTitle("Waiting period of thirty (30) days"), "Starts \u201cWaiting period of\u2026\u201d");
  assert.equal(untitledPartTitle("Total ten thousand S$"), "Part with no heading", "a currency code left before the cut is not kept");
  assert.equal(untitledPartTitle("Up to $25,000 for each admission"), "Part with no heading", "two short words say nothing");
  for (const x of ["Benefit 10%", "Limit fifty dollars", "Pays per cent"]) assert.doesNotMatch(untitledPartTitle(x), /\d|%|fifty|dollar|cent/i, x);
});

test("U8c a part whose first line is a row or cover the page shows is not said to be missing (TE2 #985)", () => {
  const src = (documentId: string, page: number, excerpt: string) => ({ documentId, document: "Group certificate", page, excerpt });
  const part = (key: string, s: ReturnType<typeof src> | null) => ({ section: { key, section: null, column: null, document: "Group certificate" }, source: s });
  const people = [{ covers: [{ source: src("d1", 1, "Group Term Life S$100,000") }], rows: [{ source: src("d1", 1, "Group Hospital and Surgical Up to S$25,000") }] }];
  const kept = withoutShownParts([
    part("shown", src("d1", 1, "Group Hospital and Surgical up to S$25,000 per year")),
    part("same words", src("d1", 1, "group hospital and surgical: up to S$25,000")),
    part("cover", src("d1", 1, "Group Term Life: S$100,000")),
    part("other page", src("d1", 2, "Group Hospital and Surgical Up to S$25,000")),
    part("other doc", src("d2", 1, "Group Hospital and Surgical Up to S$25,000")),
    part("other words", src("d1", 1, "Outpatient specialist visits Up to S$500")),
    part("short", src("d1", 1, "Group")),
    part("says more", src("d1", 1, "Group Hospital and Surgical Up to S$25,000 extension for children under 5")),
    part("mid-word", src("d1", 1, "Group Hospital and Surg")),
    part("no link", null),
  ], people).map((u) => u.section.key);
  assert.deepEqual(kept, ["other page", "other doc", "other words", "short", "says more", "mid-word", "no link"]);
});

test("U8e a cover listed under Also in your documents is not listed again as a part not in this summary (TE2 #1007)", () => {
  const src = (excerpt: string) => ({ documentId: "d9", document: "Term Life Certificate", page: 1, excerpt });
  const part = (key: string, excerpt: string) => ({ section: { key, section: null, column: null, document: "Term Life Certificate" }, source: src(excerpt), chosenBy: null });
  const render = (parts: ReturnType<typeof part>[]) => renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], illustrationCovers: [],
    unmatchedCovers: [{ person: "Sam Okafor", product: "Term Life", cover: "Term Life", plan: null, source: src("Life Assured: Sam Okafor Term Life sum assured S$200,000") }],
    unlinkedSections: parts } as unknown as BenefitTableData }));
  const once = render([part("own", "Life Assured: Sam Okafor Term Life sum assured S$200,000")]);
  assert.match(once, /Sam Okafor/);
  assert.doesNotMatch(once, /table-unplaced/, "its own line is not a second entry");
  assert.match(render([part("own", "Life Assured: Sam Okafor Term Life sum assured S$200,000"), part("other", "Total permanent disability benefit up to S$200,000")]), /One part of your documents/, "another part of it still is");
});

test("U8d a column or another heading of a shown line is still a part not shown (Live tester #985)", () => {
  const src = (page: number, excerpt: string) => ({ documentId: "d1", document: "Illustration", page, excerpt });
  const line = "End of year 10 Total basic premiums paid to date 24,000 Death benefit guaranteed 100,000";
  const people = [{ covers: [{ source: src(2, "ReadyBuilder 10 Basic plan S$100,000"), product: "ReadyBuilder 10", cover: "Basic plan" }],
    rows: [{ source: src(38, line), benefit: "Total Basic Premiums Paid To-Date" }] }];
  const part = (key: string, section: string | null, column: string | null, excerpt = line) => ({ section: { key, section, column, document: "Illustration" }, source: src(38, excerpt) });
  const kept = withoutShownParts([
    part("column", "READYBUILDER 10 DEATH BENEFIT", "Guaranteed"),
    part("other heading", "Total Distribution Cost", null),
    part("same heading", "Total basic premiums paid to-date", null),
    part("no heading", null, null),
  ], people).map((u) => u.section.key);
  assert.deepEqual(kept, ["column", "other heading"]);
  // Filler words and numbers in a heading don't make it another part (TE2 #993).
  const hs = [{ covers: [], rows: [{ source: src(5, "Group Hospital and Surgical Up to S$25,000 per year"), benefit: "Group Hospital and Surgical" }] }];
  const hp = (key: string, section: string) => ({ section: { key, section, column: null, document: "Illustration" }, source: src(5, "Group Hospital and Surgical Up to S$25,000 per year") });
  assert.deepEqual(withoutShownParts([hp("benefit word", "Hospital & Surgical Benefit"), hp("section number", "Section 2 - Group Hospital and Surgical"),
    hp("other name", "Hospital Cash"), hp("only filler", "Section 2 Benefits")], hs).map((u) => u.section.key), ["other name", "only filler"]);
});

test("U9 headings that differ only in their numbers are one line; each folded heading stays named with its own page links; a different wording stays its own line", () => {
  const q = (key: string, section: string, page: number) => ({ section: { key, section, column: null, document: "CareShield" }, source: { documentId: "d1", document: "CareShield", page, excerpt: "" } });
  const groups = unplacedByDocument([q("1", "What does it offer? (Year of claim: 2026)", 3), q("2", "What does it offer? (Year of claim: 2027)", 4), q("3", "What does it offer? (Year of claim: 2028)", 5), q("4", "Exclusions", 8), q("5", "Plan 1 or Plan 2", 9)]);
  assert.equal(groups[0].count, 5);
  assert.deepEqual(groups[0].parts.map((x) => [x.others.map((o) => o.title), x.sources.map((y) => y.page), x.others.flatMap((o) => o.sources.map((y) => y.page))]), [[["What does it offer? (Year of claim: 2027)", "What does it offer? (Year of claim: 2028)"], [3], [4, 5]], [[], [8], []], [[], [9], []]]);
  const html = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: [q("1", "Age 0-17", 3), q("2", "Age 18-65", 4)] } as unknown as BenefitTableData }));
  assert.match(html, /1 more like this/);
  assert.match(html, /Age 18-65/, "the folded heading is still named");
  assert.match(html, /file#page=3/); assert.match(html, /file#page=4/);
});
test("U10 the count is the same whichever part comes first, and identical repeats are counted", () => {
  const q = (key: string, section: string) => ({ section: { key, section, column: null, document: "Plan" }, source: null });
  const a = unplacedByDocument([q("1", "Plan 1"), q("2", "Plan 1"), q("3", "Plan 2")])[0].parts;
  const b = unplacedByDocument([q("1", "Plan 2"), q("2", "Plan 1"), q("3", "Plan 1")])[0].parts;
  assert.equal(a.length, 1); assert.equal(b.length, 1);
  assert.deepEqual([a[0].times, a[0].others.map((o) => [o.title, o.times])], [2, [["Plan 2", 1]]]);
  assert.deepEqual([b[0].times, b[0].others.map((o) => [o.title, o.times])], [1, [["Plan 1", 2]]]);
});

test("U11 plural wording and exact count for three folded headings; commas and decimals fold as one number; headings sharing only a prefix stay apart", () => {
  const q = (key: string, section: string, page: number) => ({ section: { key, section, column: null, document: "Plan" }, source: { documentId: "d1", document: "Plan", page, excerpt: "" } });
  const three = [q("1", "Band 1", 1), q("2", "Band 2", 2), q("3", "Band 3", 3), q("4", "Band 4", 4)];
  const html = renderToStaticMarkup(createElement(BenefitTableCoverage, { data: { enabled: true, people: [], documents: [], unmatchedCovers: [], illustrationCovers: [], unlinkedSections: three } as unknown as BenefitTableData }));
  assert.match(html, /3 more like this/);
  for (const n of [1, 2, 3, 4]) assert.match(html, new RegExp(`file#page=${n}`));
  const g = unplacedByDocument([q("1", "Limit 1,000.50 a year", 1), q("2", "Limit 25,000 a year", 2)]);
  assert.equal(g[0].parts.length, 1);
  assert.equal(g[0].parts[0].others.length, 1);
  const prefix = unplacedByDocument([q("1", "Hospital cover 1", 1), q("2", "Hospital stay 2", 2), q("3", "Hospital cover", 3)]);
  assert.equal(prefix[0].parts.length, 3, "same start, different words: not folded");
});

console.log(`unplaced note: ${passed} passed, ${failures.length} failed`);
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
