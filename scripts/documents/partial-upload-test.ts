/** A document whose first page prints "Page 2 of 4" is part of one: its card says which part and to upload the whole
 * document (TE2 round 54 #1). A whole document, a document that is someone's own cover, or "page 1 of 4" says nothing.
 * The Postgres pattern is checked on a local disposable database when one is set.
 *   node --import tsx scripts/documents/partial-upload-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONTINUED_SQL, PAGE_MARK_SQL, lastPageMark, missingLaterPages, missingLaterPagesLine, pagesOnFileElsewhere, partialPage, partialPageLine } from "../../lib/documents/partial-upload";

let passed = 0; const failures: string[] = [];
const test = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

async function main() {
  // A schedule uploaded as two files (TE2 round 117 #1): together they are the whole document, so neither asks for it.
  await test("a document uploaded in parts: neither part asks for the whole document", async () => {
    const u = (id: string, first: [number, number] | null, last: [number, number] | null, policy_number: string | null = "OLA-ST-8820416", insurer: string | null = "Orchid Life") =>
      ({ id, policy_number, insurer, first: first ? { page: first[0], of: first[1] } : null, last: last ? { last: last[0], of: last[1] } : null });
    assert.deepEqual([...pagesOnFileElsewhere([u("p1", null, [1, 2]), u("p2", [2, 2], [2, 2])])].sort(), ["p1", "p2"]);
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 3]), u("p2", [2, 3], [2, 3])]).size, 0, "page 3 of 3 is still missing");
    assert.deepEqual([...pagesOnFileElsewhere([u("p1", null, [1, 3]), u("p2", [2, 3], [2, 3]), u("p3", [3, 3], [3, 3])])].sort(), ["p1", "p2", "p3"]);
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 2]), u("p2", [2, 2], [2, 2], "OLA-ST-8820417")]).size, 0, "another policy number");
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 2]), u("p2", [2, 2], [2, 2], "OLA-ST-8820416", "Harbour Mutual")]).size, 0, "another insurer");
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 2], "AB12"), u("p2", [2, 2], [2, 2], "AB12")]).size, 0, "a number too short to name one policy");
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 2], null), u("p2", [2, 2], [2, 2], null)]).size, 0, "no number");
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 2]), u("p2", [2, 4], [2, 4])]).size, 0, "different page counts are different documents");
    assert.equal(pagesOnFileElsewhere([u("p1", null, [1, 2])]).size, 0, "one part alone");
    assert.deepEqual([...pagesOnFileElsewhere([u("p1", null, [1, 2]), u("p2", [2, 2], [2, 2], "ola st 8820416", "ORCHID LIFE")])].sort(), ["p1", "p2"], "spacing and case of the number and insurer");
    // Critic on #1295: another year's renewal, another person's certificate, another role, or overlapping parts.
    const w = (id: string, first: [number, number] | null, last: [number, number] | null, extra: { member?: string | null; role?: string | null; start?: string | null }) => ({ ...u(id, first, last), ...extra });
    assert.equal(pagesOnFileElsewhere([w("y1", null, [1, 2], { member: "m1", role: "personal_schedule", start: "2025-04-01" }), w("y2", [2, 2], [2, 2], { member: "m1", role: "personal_schedule", start: "2026-04-01" })]).size, 0, "last year's page 1 and this year's page 2: each still misses a page");
    assert.equal(pagesOnFileElsewhere([w("a", null, [1, 2], { member: "m1", role: "group_certificate" }), w("b", [2, 2], [2, 2], { member: "m2", role: "group_certificate" })]).size, 0, "two people's certificates under one group number");
    assert.equal(pagesOnFileElsewhere([w("a", null, [1, 2], { member: "m1", role: "personal_schedule" }), w("b", [2, 2], [2, 2], { member: "m1", role: "premium_receipt" })]).size, 0, "a schedule's page 1 and a receipt's page 2");
    assert.deepEqual([...pagesOnFileElsewhere([w("a", null, [1, 2], { member: "m1", role: "personal_schedule", start: "2020-09-01" }), w("b", [2, 2], [2, 2], { member: "m1", role: "personal_schedule", start: null })])].sort(), ["a", "b"], "TE2 on #1295: page 2 prints no period and joins page 1's start");
    assert.equal(pagesOnFileElsewhere([w("a", null, [1, 3], { member: "m1", role: "personal_schedule", start: "2025-04-01" }), w("b", [2, 2], [2, 3], { member: "m1", role: "personal_schedule", start: null }), w("c", [3, 3], [3, 3], { member: "m1", role: "personal_schedule", start: "2026-04-01" })]).size, 0, "a group printing two different starts is two documents, even with an undated part between");
    assert.deepEqual([...pagesOnFileElsewhere([w("a", null, [1, 2], { member: "m1", role: "personal_schedule", start: "2026-04-01" }), w("b", [2, 2], [2, 2], { member: "m1", role: "personal_schedule", start: "2026-04-01" })])].sort(), ["a", "b"], "same person, role and start: one document in parts");
    assert.equal(pagesOnFileElsewhere([u("a", null, [2, 2]), u("b", [2, 2], [2, 2])]).size, 0, "overlapping parts are two copies, never one document");
    assert.equal(pagesOnFileElsewhere([u("a", null, [1, 2]), u("b", null, [1, 2]), u("c", [2, 2], [2, 2])]).size, 0, "two copies of page 1 beside page 2: left as they are");
    // An upload whose first stored page prints no page mark (first null) counts from page 1: its first page is page 1 or
    // carries no number at all; partialPage gives a mark for any first page printing "Page N of M" with N >= 2.
    assert.equal(partialPage(["2", "2"], false)?.page, 2, "a first page printing Page 2 of 2 is never counted from page 1");
    const route = readFileSync("app/api/policies/route.ts", "utf8");
    assert.ok(route.includes("member: r.family_member_id ?? null, role: r.document_role, start: r.doc_start") && route.includes("doc_start: _docStart, ...rest"), "the response keeps its shape");
    assert.ok(route.includes("const wholeInParts = pagesOnFileElsewhere(marks);") && route.includes("partial_page: inParts ? null :") && route.includes("missing_pages: inParts ? null :"));
    assert.ok(route.includes("policy_number: sure ? r.policy_number : null"), "a last mark the page rule set aside is left out");
  });
  await test("page 2 of 4, nobody's cover: part of a document", () => {
    assert.deepEqual(partialPage(["2", "4"], false), { page: 2, of: 4 });
  });
  await test("page 1, a one-page count, someone's own cover, or a nonsense count: nothing", () => {
    assert.equal(partialPage(["1", "4"], false), null);
    assert.equal(partialPage(["2", "4"], true), null);
    assert.equal(partialPage(["5", "4"], false), null);
    assert.equal(partialPage(null, false), null);
  });
  await test("the card line, owner and member", () => {
    assert.equal(partialPageLine({ page: 2, of: 4 }, true), "This is page 2 of 4 of a document. Upload the whole document so its cover can be shown.");
    assert.match(partialPageLine({ page: 2, of: 4 }, false), /^This is page 2 of 4 of a document\. The household owner can upload the whole document/);
  });
  await test("a copy that stops at page 1 of 2 says later pages are missing, for any document (TE2 round 63 #3)", () => {
    assert.deepEqual(missingLaterPages(["1", "2"], 1), { last: 1, of: 2 });
    assert.deepEqual(missingLaterPages(["3", "5"], 3), { last: 3, of: 5 });
    assert.equal(missingLaterPages(["2", "2"], 2), null, "the last page is there");
    assert.equal(missingLaterPages(["1", "2"], 5), null, "a pack whose 5th page prints its own 'Page 1 of 2'");
    assert.deepEqual(missingLaterPages(["2", "3"], 1), { last: 2, of: 3, alone: true }, "a lone page 2 of 3 is not the end (TE2 round 100 #2)");
    assert.deepEqual(missingLaterPages(["2", "3"], 1, true), { last: 2, of: 3, alone: true }, "...with 'Continued on page 3' too");
    // A lone page 2 is not a copy that stops at page 2: page 1 is missing too (TE2 on PR 1258).
    assert.equal(missingLaterPagesLine({ last: 2, of: 3, alone: true }, true), "This is only page 2 of 3; the other pages may list more cover. Upload the whole document.");
    assert.equal(missingLaterPagesLine({ last: 1, of: 3 }, true), "This copy stops at page 1 of 3; later pages may list more cover. Upload the whole document.");
    assert.deepEqual(missingLaterPages(["1", "3"], 1), { last: 1, of: 3 }, "a lone page 1 is the start of the copy");
    assert.deepEqual(missingLaterPages(["1", "2"], 5, true), { last: 1, of: 2 }, "a pack's last page that says it continues is not the end either");
    assert.deepEqual(missingLaterPages(["3", "3"], 1), { last: 3, of: 3, alone: true }, "a lone last page: the pages before it are missing (TE2 round 102 #2)");
    assert.equal(missingLaterPagesLine({ last: 3, of: 3, alone: true }, true), "This is only page 3 of 3; the other pages may list more cover. Upload the whole document.");
    assert.equal(missingLaterPages(["3", "3"], 3), null, "a whole copy ending on its own last page");
    assert.equal(missingLaterPages(["1", "1"], 1), null, "a one-page document");
    assert.equal(missingLaterPages(["2", "2"], 5), null, "a pack's last page printing its own last page");
    assert.equal(missingLaterPages(null, 1), null);
    // A last page that prints no count (TE2 round 154 #1: "Page 1 of 4", then a page with none).
    assert.deepEqual(lastPageMark(["1", "4"], null, 2, 2), ["2", "4"]);
    assert.deepEqual(missingLaterPages(lastPageMark(["1", "4"], null, 2, 2), 2), { last: 2, of: 4 });
    assert.deepEqual(lastPageMark(["1", "4"], null, 2, null), ["2", "4"], "no page count stored");
    assert.deepEqual(lastPageMark(["1", "4"], ["3", "4"], 3, 3), ["3", "4"], "the last page's own mark wins");
    assert.equal(missingLaterPages(lastPageMark(["1", "4"], null, 4, 4), 4), null, "every page is there");
    assert.equal(lastPageMark(["1", "2"], null, 5, 5), null, "a pack that opens with a two-page letter");
    assert.equal(missingLaterPages(lastPageMark(["1", "4"], null, 2, 3), 2), null, "a page of the file gave no text: not said to be missing");
    assert.equal(missingLaterPages(lastPageMark(["2", "4"], null, 2, 2), 2), null, "a part that starts at page 2 has its own note");
    // The two files of one policy, neither printing a count on its last page, are the whole document (Critic, TE2).
    const half = (id: string, first: [string, string], stored: number) => {
      const m = lastPageMark(first, null, stored, stored);
      return { id, policy_number: "WL-CC-0553109", insurer: "Wren Life", first: partialPage(first, false), last: m ? { last: Number(m[0]), of: Number(m[1]) } : null };
    };
    assert.deepEqual([...pagesOnFileElsewhere([half("a", ["1", "4"], 2), half("b", ["3", "4"], 2)])].sort(), ["a", "b"]);
    assert.equal(pagesOnFileElsewhere([half("a", ["1", "4"], 2), half("b", ["3", "4"], 1)]).size, 0, "page 4 is still missing");
    assert.equal(lastPageMark(null, null, 2, 2), null);
    assert.ok(readFileSync("app/api/policies/route.ts", "utf8").includes("r.last_page_mark = lastPageMark(r.first_page_mark, r.last_page_mark, r.stored_page_count, r.page_count)"));
    assert.deepEqual(missingLaterPages(null, 1, true), { continued: true }, "'Continued on page 2' on the last page");
    assert.equal(missingLaterPagesLine({ last: 1, of: 2 }, true), "This copy stops at page 1 of 2; later pages may list more cover. Upload the whole document.");
    assert.match(missingLaterPagesLine({ continued: true }, false), /^This copy stops before the document ends; .* The household owner can upload the whole document\.$/);
    // A receipt's later pages list payments; a statement's may list cover or payments (TE2 round 68 #5, Critic on PR 1141).
    assert.equal(missingLaterPagesLine({ last: 1, of: 3 }, true, "annual_statement"), "This copy stops at page 1 of 3; later pages may list more cover or payments. Upload the whole document.");
    assert.equal(missingLaterPagesLine({ last: 1, of: 3 }, true, "renewal_statement"), "This copy stops at page 1 of 3; later pages may list more cover or payments. Upload the whole document.");
    assert.equal(missingLaterPagesLine({ continued: true }, false, "premium_receipt"), "This copy stops before the document ends. The household owner can upload the whole document.");
    assert.equal(missingLaterPagesLine({ last: 1, of: 2 }, true, "personal_schedule"), "This copy stops at page 1 of 2; later pages may list more cover. Upload the whole document.");
    const route = readFileSync("app/api/policies/route.ts", "utf8");
    assert.match(route, /ORDER BY pg\.page_number DESC LIMIT 1\) AS last_page_mark/);
    assert.match(route, /missing_pages: inParts \? null : missingLaterPages\(last_page_mark, stored_page_count, last_page_continued === true\)/);
    const page = readFileSync("app/policies/page.tsx", "utf8");
    assert.match(page, /!policy\.partial_page && policy\.missing_pages && policy\.processing_status === "ready" && !processing && <div className="accuracy-warning compact partial" data-testid="missing-pages">/);
  });
  await test("the route reads the first stored page's mark and the card shows the line", () => {
    const route = readFileSync("app/api/policies/route.ts", "utf8");
    assert.match(route, /regexp_match\(pg\.text,'\$\{PAGE_MARK_SQL\}','i'\) FROM policy_pages pg WHERE pg\.policy_id=p\.id AND pg\.account_id=p\.account_id ORDER BY pg\.page_number LIMIT 1\) AS first_page_mark/);
    assert.match(route, /partial_page: inParts \? null : partialPage\(first_page_mark, rest\.personal_coverage_confirmed\)/);
    const page = readFileSync("app/policies/page.tsx", "utf8");
    assert.match(page, /policy\.partial_page && policy\.processing_status === "ready" && !processing && <div className="accuracy-warning compact partial" data-testid="partial-page"><span>\{partialPageLine\(policy\.partial_page, canManage\)\}/);
  });
  if (process.env.DEARPOLICY_DISPOSABLE_DB === "1" && process.env.DATABASE_URL) {
    const { Client } = await import("pg");
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    const mark = async (text: string) => (await client.query<{ m: string[] | null }>("SELECT regexp_match($1, $2, 'i') AS m", [text, PAGE_MARK_SQL])).rows[0].m;
    await test("the Postgres pattern", async () => {
      assert.deepEqual(await mark("Marlowe Shield Plus\nContinued from page 1\n...\nPage 2 of 4"), ["2", "4"]);
      assert.deepEqual(await mark("PAGE 3/12"), ["3", "12"]);
      assert.deepEqual(await mark("Page 1 of 4\nSee page 2 of the wording"), ["1", "4"]);
      assert.equal(await mark("See the next page of this schedule"), null);
      assert.equal(await mark("homepage 2 of 4"), null);
      assert.deepEqual(await mark("Marlowe Shield Plus | Page 2 of 4\nBenefit table"), ["2", "4"], "a footer after the title");
      // Critic on PR 1065: a contents entry or a cross-reference is not the page's own number.
      assert.equal(await mark("Contents\nDefinitions ........ Page 5 of 40"), null);
      assert.equal(await mark("Please read page 3 of 12 of your policy contract carefully"), null);
      assert.equal(await mark("For exclusions, see Page 3 of 12"), null);
      // TE2 on PR 1065: "continued on page 2 of 4" on a first page points ahead; it is not this page's number.
      assert.equal(await mark("Benefits continued on page 2 of 4"), null);
      assert.deepEqual(await mark("Continued from page 1\nRoom and board S$1,000\nPage 2 of 4"), ["2", "4"], "the page's own footer still counts");
      // TE2 round 77 #3: the page count in the languages policies are printed in.
      for (const [t, want] of [["Escolar Seguro\nPágina 2 de 3", ["2", "3"]], ["PÁGINA 2 DE 3", ["2", "3"]], ["Page 2 sur 4", ["2", "4"]], ["Seite 3 von 5", ["3", "5"]],
        ["Pagina 2 di 3", ["2", "3"]], ["Pagina 2 van 3", ["2", "3"]], ["Halaman 2 dari 3", ["2", "3"]]] as const)
        assert.deepEqual(await mark(t), [...want], t);
      for (const t of ["Exclusiones: véase página 3 de 12", "Ver página 3 de 12 de su póliza", "Voir page 3 sur 12", "Siehe Seite 3 von 12", "Lihat halaman 3 dari 12"])
        assert.equal(await mark(t), null, t);
      // TE2 round 78 #4: Turkish "Sayfa 1 / 3", Polish "Strona 1 z 3" and the slash form after a page word.
      for (const [t, want] of [["Okul Güvence\nSayfa 1 / 3", ["1", "3"]], ["SAYFA 2/3", ["2", "3"]], ["Strona 1 z 3", ["1", "3"]], ["Page 1 / 3", ["1", "3"]], ["Trang 1/3", ["1", "3"]], ["Sivu 2 / 3", ["2", "3"]]] as const)
        assert.deepEqual(await mark(t), [...want], t);
      for (const t of ["Bkz. sayfa 3 / 12", "Ayrıntılar için bakınız sayfa 3/12", "Patrz strona 3 z 12", "Zob. strona 3 z 12", "Issued 1/3/2026", "Share 1 / 3 of the sum"])
        assert.equal(await mark(t), null, t);
    });
    await test("the Postgres 'continued' pattern", async () => {
      const goesOn = async (text: string) => (await client.query<{ c: boolean }>("SELECT $1 ~* $2 AS c", [text, CONTINUED_SQL])).rows[0].c;
      for (const t of ["Schedule of losses continued on page 2", "Continued overleaf", "continued on the next page", "CONTINUED ON REVERSE SIDE"]) assert.equal(await goesOn(t), true, t);
      for (const t of ["Continued from page 1", "Cover continues while premiums are paid", "discontinued on 1 May"]) assert.equal(await goesOn(t), false, t);
    });
    await client.end();
  } else console.log("(Postgres pattern skipped: set DEARPOLICY_DISPOSABLE_DB=1 and a local DATABASE_URL)");
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log(`partial upload: ${passed} passed`);
}
void main();
