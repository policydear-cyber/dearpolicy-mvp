/** Word (.docx) uploads, four general rules (made-up documents, several insurers and currencies; pure logic, no database,
 * network or model):
 *  1. A table cell printed empty keeps its place, so a value stays under its own plan or person column. Dropped, every
 *     value after it moved one column left: a benefit Plan B does not print was read as Plan B's amount.
 *  2. A cell merged across columns takes the slots it covers; one merged down from the row above is an empty slot.
 *  3. What Word prints at the top and bottom of each page (the policy number, the insured person) is read once.
 *  4. A text box is read once (Word saves it twice), and the words its paragraph printed before it are kept.
 *   npm run -s documents:docx-table-cells-test */
import assert from "node:assert/strict";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => unknown) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

const p = (x: string) => `<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t xml:space="preserve">${x}</w:t></w:r></w:p>`;
const tc = (x: string, props = "") => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${props}</w:tcPr>${x ? p(x) : "<w:p/>"}</w:tc>`;
const tr = (...cells: string[]) => `<w:tr><w:trPr/>${cells.map((c) => (c.startsWith("<w:tc>") ? c : tc(c))).join("")}</w:tr>`;
const tbl = (...rows: string[]) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.join("")}</w:tbl>`;
const doc = (body: string, lastSection = "<w:sectPr/>") => `<w:document><w:body>${body}${lastSection}</w:body></w:document>`;
/** A section's settings naming the header and footer files it uses: sect({ header: "rId1", footer: "rId2", firstHeader: "rId3" }, "<w:titlePg/>"). */
const sect = (use: { header?: string; footer?: string; firstHeader?: string; evenHeader?: string; firstFooter?: string }, extra = "") => `<w:sectPr>`
  + (use.header ? `<w:headerReference w:type="default" r:id="${use.header}"/>` : "") + (use.firstHeader ? `<w:headerReference w:type="first" r:id="${use.firstHeader}"/>` : "")
  + (use.evenHeader ? `<w:headerReference w:type="even" r:id="${use.evenHeader}"/>` : "") + (use.footer ? `<w:footerReference w:type="default" r:id="${use.footer}"/>` : "")
  + (use.firstFooter ? `<w:footerReference w:type="first" r:id="${use.firstFooter}"/>` : "") + `<w:pgSz w:w="11906" w:h="16838"/>${extra}</w:sectPr>`;
/** The package's list of which file each rId is. */
const rels = (files: Record<string, string>) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
  + Object.entries(files).map(([id, target]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${target.startsWith("header") ? "header" : "footer"}" Target="${target}"/>`).join("") + `</Relationships>`;
const RELS = "word/_rels/document.xml.rels";

async function docxFile(parts: Record<string, string>): Promise<Uint8Array> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`);
  for (const [name, xml] of Object.entries(parts)) zip.file(name, xml);
  return new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
}

async function main() {
  const { docxXmlToPageLines, docxToPages, docxMarginLines } = await import("@/lib/documents/formats");
  const { benefitRowsFromText } = await import("@/lib/documents/layout");
  const lines = (body: string) => docxXmlToPageLines(doc(body)).flat();
  const tiers = (text: string) => benefitRowsFromText(text).map((r) => `${r.label} | ${r.value} | ${r.tier}`);

  // ---- 1. Empty cells keep their place ----
  await test("C1 S$ plan table: a blank middle cell does not move the next plan's amount left", () => {
    const got = lines(tbl(tr("Benefit", "Plan A", "Plan B", "Plan C"), tr("Accidental death", "S$50,000", "S$100,000", "S$200,000"),
      tr("Medical expenses", "S$2,000", "", "S$8,000"), tr("Hospital cash per day", "", "S$150", "S$300"), tr("Fracture benefit", "", "", "S$5,000")));
    assert.deepEqual(got, ["Benefit\tPlan A\tPlan B\tPlan C", "Accidental death\tS$50,000\tS$100,000\tS$200,000", "Medical expenses\tS$2,000\t\tS$8,000",
      "Hospital cash per day\t\tS$150\tS$300", "Fracture benefit\t\t\tS$5,000"]);
    const rows = tiers(got.join("\n"));
    assert.ok(rows.includes("Medical expenses | S$8,000 | Plan C"), rows.join("\n"));
    assert.ok(!rows.some((r) => r.startsWith("Medical expenses") && r.endsWith("Plan B")), "Plan B prints no medical expenses amount");
    assert.ok(rows.includes("Fracture benefit | S$5,000 | Plan C") && !rows.some((r) => r.startsWith("Fracture benefit") && !r.endsWith("Plan C")), rows.join("\n"));
    assert.ok(rows.includes("Hospital cash per day | S$150 | Plan B") && rows.includes("Hospital cash per day | S$300 | Plan C"), rows.join("\n"));
  });
  await test("C2 £ tiers (another insurer's wording): a blank first tier", () => {
    const got = lines(tbl(tr("Section", "Bronze", "Silver", "Gold"), tr("Cancellation", "£1,000", "£3,000", "£5,000"), tr("Winter sports equipment", "", "£500", "£750")));
    assert.equal(got[2], "Winter sports equipment\t\t£500\t£750");
    const rows = tiers(got.join("\n"));
    assert.ok(rows.includes("Winter sports equipment | £500 | Silver") && !rows.some((r) => r.startsWith("Winter") && r.endsWith("Bronze")), rows.join("\n"));
  });
  await test("C3 per-person columns in US$: a person with no amount stays without one", () => {
    const got = lines(tbl(tr("Cover", "Daniel Mbeki", "Grace Mbeki"), tr("Term life", "", "US$250,000"), tr("Critical illness", "US$80,000", "")));
    assert.deepEqual(got.slice(1), ["Term life\t\tUS$250,000", "Critical illness\tUS$80,000"]);
  });
  await test("C4 trailing empty cells leave no trailing tabs; an all-empty row is no line; a full table reads as before", () => {
    assert.deepEqual(lines(tbl(tr("Benefit", "Amount", "Notes"), tr("Death", "RM 100,000", ""), tr("", "", ""), tr("Funeral", "RM 5,000", "Paid once"))),
      ["Benefit\tAmount\tNotes", "Death\tRM 100,000", "Funeral\tRM 5,000\tPaid once"]);
  });
  await test("C5 the stored page keeps a row's leading empty cell (a label printed on the row above)", async () => {
    const file = await docxFile({ "word/document.xml": doc(p("Schedule of Benefits") + tbl(tr("Insured person", "Cover", "Sum insured"), tr("Priya Raman", "Death", "S$100,000"), tr("", "Total permanent disability", "S$100,000"))) });
    const [page] = await docxToPages(file);
    assert.deepEqual(page.text.split("\n"), ["Schedule of Benefits", "Insured person\tCover\tSum insured", "Priya Raman\tDeath\tS$100,000", "\tTotal permanent disability\tS$100,000"]);
  });

  // ---- 2. Merged cells ----
  const span = (text: string, n: number) => tc(text, `<w:gridSpan w:val="${n}"/>`);
  await test("M1 a cell merged across two plan columns takes both slots and is said for both", () => {
    const got = lines(tbl(tr("Benefit", "Plan 1", "Plan 2", "Plan 3"), tr("Outpatient", tc("Not covered", `<w:gridSpan w:val="2"/>`), "A$1,500")));
    assert.equal(got[1], "Outpatient\tNot covered\tNot covered\tA$1,500");
    assert.ok(tiers(got.join("\n")).includes("Outpatient | A$1,500 | Plan 3"));
  });
  await test("M4 an amount merged across plans reaches every plan it covers, whatever the plans are called", () => {
    const abc = lines(tbl(tr("Benefit", "Plan A", "Plan B", "Plan C"), tr("Death", "S$10,000", "S$20,000", "S$30,000"), tr("Funeral expenses", span("S$5,000", 3)), tr("Dental", "S$200", span("S$500", 2))));
    assert.deepEqual(abc.slice(2), ["Funeral expenses\tS$5,000\tS$5,000\tS$5,000", "Dental\tS$200\tS$500\tS$500"]);
    const got = tiers(abc.join("\n"));
    for (const row of ["Funeral expenses | S$5,000 | Plan A", "Funeral expenses | S$5,000 | Plan C", "Dental | S$200 | Plan A", "Dental | S$500 | Plan B", "Dental | S$500 | Plan C"]) assert.ok(got.includes(row), `${row}\n${got.join("\n")}`);
    assert.equal(lines(tbl(tr("Section", "Bronze", "Silver", "Gold"), tr("Baggage", span("£1,500", 2), "£3,000")))[1], "Baggage\t£1,500\t£1,500\t£3,000");
    // The plans named on the second line of the heading, under a cell merged over all of them.
    assert.deepEqual(lines(tbl(tr("Benefit", span("Limit per year", 2)), tr("", "Option 1", "Option 2"), tr("Dental", span("US$750", 2)))), ["Benefit\tLimit per year", "\tOption 1\tOption 2", "Dental\tUS$750\tUS$750"]);
  });
  await test("M5 a merged amount is never given to a column that is not a plan, to another person, or from the row's label", () => {
    for (const headings of [["Cover", "Sum insured", "Premium"], ["Cover", "Plan limit", "Plan premium"], ["Cover", "Daniel Mbeki", "Grace Mbeki"], ["Cover", "Per visit", "Per year"]]) {
      assert.equal(lines(tbl(tr(...headings), tr("Hospital", span("RM 9,000", 2))))[1], "Hospital\tRM 9,000", headings.join("|"));
    }
    assert.equal(lines(tbl(tr("Benefit", "Plan A", "Premium"), tr("Hospital", span("RM 9,000", 2))))[1], "Hospital\tRM 9,000");
    assert.equal(lines(tbl(tr("Benefit", "Plan A", "Plan B"), tr(span("Section 1 Hospital", 3))))[1], "Section 1 Hospital");
    // The next table's columns are its own.
    assert.deepEqual(lines(tbl(tr("Benefit", "Plan A", "Plan B")) + tbl(tr("Cover", "Sum insured", "Premium"), tr("Death", span("S$9,000", 2)))).slice(1), ["Cover\tSum insured\tPremium", "Death\tS$9,000"]);
  });
  await test("M7 a row that adds the plans up is not each plan's amount, and a new heading row ends the plan headings (Critic 2 on #1443)", () => {
    const under = (...row: string[]) => lines(tbl(tr("Benefit", "Basic", "Enhanced"), tr("Death", "S$10,000", "S$20,000"), tr(...row))).slice(2);
    assert.deepEqual(under("Total sum assured", span("S$30,000", 2)), ["Total sum assured\tS$30,000"]);
    assert.deepEqual(under("Total premium", span("S$500", 2)), ["Total premium\tS$500"]);
    for (const shared of ["Total and permanent disability", "Total disablement", "Total annual limit"]) assert.deepEqual(under(shared, span("S$9,000", 2)), [`${shared}\tS$9,000\tS$9,000`]);
    for (const heading of [["Cover", "Sum insured", "Premium"], ["Name", "Wei Tan", "Mei Tan"], ["Member", "Ada Cole", "Ben Cole"], ["Life assured", "Ada Cole", "Ben Cole"]]) {
      assert.deepEqual(lines(tbl(tr("Benefit", "Plan A", "Plan B"), tr("Dental", span("S$500", 2)), tr(...heading), tr("Death", span("S$9,000", 2)))).slice(1), ["Dental\tS$500\tS$500", heading.join("\t"), "Death\tS$9,000"]);
    }
  });
  await test("M8 one person named over every plan does not end the plan headings", () => {
    assert.equal(lines(tbl(tr("Benefit", "Plan A", "Plan B"), tr("Insured", span("Ada Cole", 2)), tr("Dental", span("S$500", 2))))[2], "Dental\tS$500\tS$500");
  });
  await test("M6 a row that starts under a later column keeps its amounts under their own headings", () => {
    const row = `<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>${tc("S$1,000", "")}${tc("S$2,000", "")}</w:tr>`;
    assert.equal(lines(tbl(tr("Benefit", "Plan A", "Plan B"), tr("Death", "S$10,000", "S$20,000"), row))[2], "\tS$1,000\tS$2,000");
  });
  await test("M2 a cell merged down from the row above is an empty slot, not a shift", () => {
    const got = lines(tbl(tr("Person", "Cover", "Sum insured"), tr(tc("Ana Lima", `<w:vMerge w:val="restart"/>`), "Death", "S$100,000"), tr(tc("", "<w:vMerge/>"), "Disability", "S$60,000")));
    assert.deepEqual(got.slice(1), ["Ana Lima\tDeath\tS$100,000", "\tDisability\tS$60,000"]);
  });
  await test("M3 a table nested in a cell still flows into that cell", () => {
    const got = lines(tbl(tr("Benefit", "Limit"), `<w:tr><w:tc>${p("Dental")}</w:tc><w:tc>${p("HK$2,000")}${tbl(tr("per", "year"))}<w:p/></w:tc></w:tr>`));
    assert.deepEqual(got, ["Benefit\tLimit", "Dental\tHK$2,000 per year"]);
  });

  // ---- 3. Headers and footers ----
  const header = `<w:hdr>${`<w:p><w:r><w:t>Northgate Mutual Assurance</w:t><w:tab/><w:t>Policy No: NM-4471902</w:t></w:r></w:p>`}</w:hdr>`;
  const footer = `<w:ftr>${p("Insured: Priya Raman")}<w:p><w:r><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> of </w:t></w:r><w:r><w:t>3</w:t></w:r></w:p></w:ftr>`;
  const twoPages = p("Policy Schedule") + tbl(tr("Benefit", "Sum insured"), tr("Accidental death", "S$100,000")) + `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` + p("General conditions");
  await test("H1 a policy number printed only in the page header, and the insured only in the footer, are read once", async () => {
    const pages = await docxToPages(await docxFile({ "word/document.xml": doc(twoPages, sect({ header: "rId1", footer: "rId2" })), [RELS]: rels({ rId1: "header1.xml", rId2: "footer1.xml" }), "word/header1.xml": header, "word/footer1.xml": footer }));
    assert.equal(pages.length, 2);
    assert.deepEqual(pages[0].text.split("\n"), ["Northgate Mutual Assurance\tPolicy No: NM-4471902", "Policy Schedule", "Benefit\tSum insured", "Accidental death\tS$100,000", "Insured: Priya Raman"]);
    assert.equal(pages[1].text, "General conditions");
  });
  await test("H2 a page counter is not a line; a header line the body already prints is not repeated", async () => {
    assert.deepEqual(docxMarginLines(footer), ["Insured: Priya Raman"]);
    for (const counter of ["Page 2 of 6", "3", "Page 4", "2 / 9", "Page of", "Halaman 1 dari 6", "Seite 2 von 6", "Página 1 de 6", "(Page 1/4)"]) assert.deepEqual(docxMarginLines(`<w:ftr>${p(counter)}</w:ftr>`), [], counter);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Policy 2 of 3 held by this member")}</w:ftr>`), ["Policy 2 of 3 held by this member"]);
    // The counter beside other words (Critic #1360 HIGH): the words are kept, the counter is not.
    const tabbed = `<w:ftr><w:p><w:r><w:t>Form ABC-12</w:t><w:tab/><w:t>Page 1 of 6</w:t></w:r></w:p></w:ftr>`;
    assert.deepEqual(docxMarginLines(tabbed), ["Form ABC-12"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Insurer Ltd | Page 3 of 6")}</w:ftr>`), ["Insurer Ltd"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Harbourline Insurance plc - Page 2")}${p("Policy No: HL-20931 (Page 1/4)")}${p("Ref 2026/04, 3 of 9")}</w:ftr>`), ["Harbourline Insurance plc", "Policy No: HL-20931", "Ref 2026/04, 3 of 9"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("See page 4 for how to claim")}</w:ftr>`), ["See page 4 for how to claim"]);
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Visit our web page")}${p("Claims: see our home page | Page 2 of 2")}</w:ftr>`), ["Visit our web page", "Claims: see our home page"]);
    // A short "P.123" straight after a number's own label is that number, in the same cell or the next one; after any
    // other words, or when it says of how many pages, it is still the counter.
    for (const kept of ["Policy No: P.123", "Policy No. P.123", "Certificate Number: PG 12", "Ref: P.7", "Policy No | P.123"]) assert.deepEqual(docxMarginLines(`<w:ftr>${p(kept)}</w:ftr>`), [kept], kept);
    assert.deepEqual(docxMarginLines(`<w:ftr><w:p><w:r><w:t>Policy No:</w:t><w:tab/><w:t>P.123</w:t></w:r></w:p></w:ftr>`), ["Policy No\tP.123"]);
    for (const [line, words] of [["Policy No: P.123 Page 1 of 4", "Policy No: P.123"], ["Policy No: AB1234 p. 2", "Policy No: AB1234"], ["Harbour Life | P. 3", "Harbour Life"], ["Schedule No: P. 2 of 5", "Schedule No"], ["Policy No: Page 2", "Policy No"], ["Policy No: P. 2/5", "Policy No"], ["Harbour Life Page No: P.3", "Harbour Life Page No"]]) assert.deepEqual(docxMarginLines(`<w:ftr>${p(line)}</w:ftr>`), [words], line);
    // In another language's page words, and with no space before the counter (TE on #1360 F5).
    assert.deepEqual(docxMarginLines(`<w:ftr>${p("Made-Up Takaful | Halaman 1 dari 6")}${p("Beispiel Versicherung AG - Seite 1 von 6")}${p("Seguros Ejemplo, Página 1 de 6")}${p("Made-Up Insurance Ltd.Page 1 of 6")}</w:ftr>`),
      ["Made-Up Takaful", "Beispiel Versicherung AG", "Seguros Ejemplo", "Made-Up Insurance Ltd"]);
    const { PAGE_MARK_SQL } = await import("@/lib/documents/partial-upload");
    const pageMark = new RegExp(PAGE_MARK_SQL.replace(/\\[mM]/g, "\\b"), "i");
    assert.ok(pageMark.test("Schedule\nInsurer Ltd | Page 1 of 6"), "the stand-in for the stored-page mark finds a counter");
    assert.ok(pageMark.test("Schedule\nMade-Up Takaful | Halaman 1 dari 6"));
    for (const foot of [tabbed, `<w:ftr>${p("Insurer Ltd | Page 1 of 6")}</w:ftr>`, footer, `<w:ftr>${p("Made-Up Takaful | Halaman 1 dari 6")}</w:ftr>`, `<w:ftr>${p("Made-Up Insurance Ltd.Page 1 of 6")}</w:ftr>`]) {
      const [only] = await docxToPages(await docxFile({ "word/document.xml": doc(p("Policy Schedule") + tbl(tr("Accidental death", "S$100,000")), sect({ footer: "rId1" })), [RELS]: rels({ rId1: "footer1.xml" }), "word/footer1.xml": foot }));
      assert.ok(only.text.split("\n").length >= 3, `the footer's own words are read:\n${only.text}`);
      assert.ok(!pageMark.test(only.text), `no page mark on the stored page:\n${only.text}`);
    }
    const [page] = await docxToPages(await docxFile({ "word/document.xml": doc(p("Harbourline Insurance plc") + p("Certificate of Insurance"), sect({ header: "rId1" })), [RELS]: rels({ rId1: "header1.xml" }), "word/header1.xml": `<w:hdr>${p("Harbourline  Insurance plc")}</w:hdr>` }));
    assert.equal(page.text, "Harbourline Insurance plc\nCertificate of Insurance");
  });
  await test("H3 a file with no header or footer reads as before", async () => {
    const [page] = await docxToPages(await docxFile({ "word/document.xml": doc(p("Schedule") + tbl(tr("Fracture of arm", "S$1,000"))) }));
    assert.equal(page.text, "Schedule\nFracture of arm\tS$1,000");
  });
  await test("H4 a template's leftover header that no page shows is not read (TE on #1360 F2)", async () => {
    const stale = `<w:hdr>${p("Policy No: OLD-TEMPLATE-999 Insured: Somebody Else")}</w:hdr>`, even = `<w:hdr>${p("Policy No: OLD-EVEN-888")}</w:hdr>`, real = `<w:hdr>${p("Policy No: MU-REAL-001 Insured: Tan Wei Ming")}</w:hdr>`;
    const files = { [RELS]: rels({ rId1: "header1.xml", rId2: "header2.xml", rId3: "header3.xml" }), "word/header1.xml": real, "word/header2.xml": stale, "word/header3.xml": even, "word/header9.xml": stale.replace("999", "777") };
    const read = async (lastSection: string, settings = "<w:settings/>") => (await docxToPages(await docxFile({ ...files, "word/document.xml": doc(p("Policy Schedule") + tbl(tr("Death benefit", "S$100,000")), lastSection), "word/settings.xml": settings })))[0].text;
    // The first-page and even-page headers are in the file and named by the section, but switched off: only the ordinary one shows.
    const off = await read(sect({ header: "rId1", firstHeader: "rId2", evenHeader: "rId3" }));
    assert.equal(off, "Policy No: MU-REAL-001 Insured: Tan Wei Ming\nPolicy Schedule\nDeath benefit\tS$100,000");
    // Switched on, each is on a page and is read; a header file no section names never is.
    const on = await read(sect({ header: "rId1", firstHeader: "rId2", evenHeader: "rId3" }, "<w:titlePg/>"), "<w:settings><w:evenAndOddHeaders/></w:settings>");
    assert.ok(on.includes("OLD-TEMPLATE-999") && on.includes("MU-REAL-001") && on.includes("OLD-EVEN-888") && !on.includes("777"), on);
    assert.ok(!(await read(sect({ header: "rId1", firstHeader: "rId2" }, `<w:titlePg w:val="0"/>`))).includes("OLD-TEMPLATE"));
    // No section names any header: none is read, whatever files the package holds.
    assert.equal(await read("<w:sectPr/>"), "Policy Schedule\nDeath benefit\tS$100,000");
  });
  await test("H5 a document in sections, one per insured person: each section's header stands where that section starts (TE on #1360 F3)", async () => {
    const h = (name: string, no: string) => `<w:hdr>${p("Made-Up Life Assurance")}${p(`Insured: ${name} Policy No: ${no}`)}</w:hdr>`;
    const f = (name: string) => `<w:ftr>${p(`Schedule issued to ${name}`)}</w:ftr>`;
    const sectionBreak = (settings: string) => `<w:p><w:pPr>${settings}</w:pPr></w:p>`;
    const body = p("Member 1") + tbl(tr("Death benefit", "S$100,000")) + sectionBreak(sect({ header: "rId1", footer: "rId3" }))
      + `<w:p><w:r><w:lastRenderedPageBreak/><w:t>Member 2</w:t></w:r></w:p>` + tbl(tr("Death benefit", "S$900,000"));
    const files = { "word/document.xml": doc(body, sect({ header: "rId2", footer: "rId4" })), [RELS]: rels({ rId1: "header1.xml", rId2: "header2.xml", rId3: "footer1.xml", rId4: "footer2.xml" }),
      "word/header1.xml": h("Tan Wei Ming", "MU-111"), "word/header2.xml": h("Lim Mei Ling", "MU-222"), "word/footer1.xml": f("Tan Wei Ming"), "word/footer2.xml": f("Lim Mei Ling") };
    const pages = await docxToPages(await docxFile(files));
    assert.deepEqual(pages.map((pg) => pg.text.split("\n")), [
      ["Made-Up Life Assurance", "Insured: Tan Wei Ming Policy No: MU-111", "Member 1", "Death benefit\tS$100,000", "Schedule issued to Tan Wei Ming"],
      ["Insured: Lim Mei Ling Policy No: MU-222", "Member 2", "Death benefit\tS$900,000", "Schedule issued to Lim Mei Ling"]]);
    // With no page break recorded between the sections, the second person's header still stands between the two tables.
    const onePage = await docxToPages(await docxFile({ ...files, "word/document.xml": doc(body.replace("<w:lastRenderedPageBreak/>", ""), sect({ header: "rId2", footer: "rId4" })) }));
    const text = onePage.map((pg) => pg.text).join("\n");
    assert.ok(text.indexOf("S$100,000") < text.indexOf("Insured: Lim Mei Ling") && text.indexOf("Insured: Lim Mei Ling") < text.indexOf("S$900,000"), text);
    assert.ok(text.indexOf("Insured: Tan Wei Ming") < text.indexOf("S$100,000"), text);
  });
  await test("H8 a section with no line of its own places nothing: its person's name never stands over the next section's figures (Critic #1360)", async () => {
    const h = (who: string) => `<w:hdr>${p(`Insured: ${who}`)}</w:hdr>`, f = (who: string) => `<w:ftr>${p(`${who} footer`)}</w:ftr>`;
    const body = `<w:p><w:pPr>${sect({ header: "rId1", footer: "rId3" })}</w:pPr></w:p>` + tbl(tr("Death benefit", "S$200,000")) + `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` + p("Bob, page two");
    const pages = await docxToPages(await docxFile({ "word/document.xml": doc(body, sect({ header: "rId2", footer: "rId4" })), [RELS]: rels({ rId1: "header1.xml", rId2: "header2.xml", rId3: "footer1.xml", rId4: "footer2.xml" }),
      "word/header1.xml": h("Alice Tan Policy A-111"), "word/header2.xml": h("Bob Tan Policy B-222"), "word/footer1.xml": f("Alice"), "word/footer2.xml": f("Bob") }));
    assert.deepEqual(pages.map((pg) => pg.text.split("\n")), [["Insured: Bob Tan Policy B-222", "Death benefit\tS$200,000", "Bob footer"], ["Bob, page two"]]);
    // Two sections on one page: each header above its own lines and each footer under them (TE on #1360 N2: both
    // footers at the foot of the page put "issued to Alice" after Bob's figures).
    const two = p("Alice's cover") + `<w:p><w:pPr>${sect({ header: "rId1", footer: "rId3" })}</w:pPr><w:r><w:t>Death benefit S$100,000</w:t></w:r></w:p>` + p("Bob's cover") + p("Death benefit S$200,000");
    const [one] = await docxToPages(await docxFile({ "word/document.xml": doc(two, sect({ header: "rId2", footer: "rId4" })), [RELS]: rels({ rId1: "header1.xml", rId2: "header2.xml", rId3: "footer1.xml", rId4: "footer2.xml" }),
      "word/header1.xml": h("Alice Tan"), "word/header2.xml": h("Bob Tan"), "word/footer1.xml": f("Alice"), "word/footer2.xml": f("Bob") }));
    assert.deepEqual(one.text.split("\n"), ["Insured: Alice Tan", "Alice's cover", "Death benefit S$100,000", "Alice footer", "Insured: Bob Tan", "Bob's cover", "Death benefit S$200,000", "Bob footer"]);
  });
  await test("H9 a section whose header repeats an earlier one still gets it: sections A, B, A (TE on #1360 N1)", async () => {
    const h = (who: string) => `<w:hdr>${p(`Insured: ${who}`)}</w:hdr>`;
    const line = (text: string, s = "") => `<w:p><w:pPr>${s}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
    const body = line("Sum assured S$100,000", sect({ header: "rId1" })) + line("Sum assured S$900,000", sect({ header: "rId2" })) + line("Sum assured S$55,000");
    const [page] = await docxToPages(await docxFile({ "word/document.xml": doc(body, sect({ header: "rId1" })), [RELS]: rels({ rId1: "header1.xml", rId2: "header2.xml" }),
      "word/header1.xml": h("Tan Wei Ming"), "word/header2.xml": h("Lim Mei Ling") }));
    assert.deepEqual(page.text.split("\n"), ["Insured: Tan Wei Ming", "Sum assured S$100,000", "Insured: Lim Mei Ling", "Sum assured S$900,000", "Insured: Tan Wei Ming", "Sum assured S$55,000"]);
    // One header running on over two sections is still read once.
    const run = line("Sum assured S$100,000", sect({ header: "rId1" })) + line("Sum assured S$55,000");
    const [same] = await docxToPages(await docxFile({ "word/document.xml": doc(run, sect({ header: "rId1" })), [RELS]: rels({ rId1: "header1.xml" }), "word/header1.xml": h("Tan Wei Ming") }));
    assert.deepEqual(same.text.split("\n"), ["Insured: Tan Wei Ming", "Sum assured S$100,000", "Sum assured S$55,000"]);
    // A first section whose own lines print the second person's header line: the second section still gets its header.
    const list = line("Members covered") + line("Insured: Lim Mei Ling", sect({ header: "rId1" })) + line("Sum assured S$900,000");
    const [listed] = await docxToPages(await docxFile({ "word/document.xml": doc(list, sect({ header: "rId2" })), [RELS]: rels({ rId1: "header1.xml", rId2: "header2.xml" }),
      "word/header1.xml": h("Tan Wei Ming"), "word/header2.xml": h("Lim Mei Ling") }));
    assert.deepEqual(listed.text.split("\n"), ["Insured: Tan Wei Ming", "Members covered", "Insured: Lim Mei Ling", "Insured: Lim Mei Ling", "Sum assured S$900,000"]);
  });
  await test("H6 a table in a header keeps its empty cells and its numbers (TE on #1360 F4)", () => {
    const table = `<w:hdr>${tbl(tr("Insured", "Spouse", "Child"), tr("Tan Wei Ming", "", "Tan Jun Jie"), tr("S$100,000", "", "S$20,000"))}${tbl(tr("Plan", "Age", "Policy No"), tr("3", "45", "MU-9"))}</w:hdr>`;
    assert.deepEqual(docxMarginLines(table), ["Insured\tSpouse\tChild", "Tan Wei Ming\t\tTan Jun Jie", "S$100,000\t\tS$20,000", "Plan\tAge\tPolicy No", "3\t45\tMU-9"]);
  });
  await test("H7 a row typed with tabs and indented by a tab keeps its columns (TE on #1360 F1)", async () => {
    const typed = (...cells: string[]) => `<w:p><w:r>${cells.map((c) => (c ? `<w:t xml:space="preserve">${c}</w:t>` : "")).join("<w:tab/>")}</w:r></w:p>`;
    const body = doc(typed("Benefit", "Plan A", "Plan B") + typed("", "Death benefit", "S$100,000", "S$200,000") + typed("", "", "Hospital cash", "S$150", "S$300") + `<w:p><w:r><w:t xml:space="preserve">   Indented note</w:t></w:r></w:p>`);
    assert.deepEqual(docxXmlToPageLines(body).flat(), ["Benefit\tPlan A\tPlan B", "Death benefit\tS$100,000\tS$200,000", "Hospital cash\tS$150\tS$300", "Indented note"]);
    const [page] = await docxToPages(await docxFile({ "word/document.xml": body }));
    assert.deepEqual(tiers(page.text), ["Death benefit | S$100,000 | Plan A", "Death benefit | S$200,000 | Plan B", "Hospital cash | S$150 | Plan A", "Hospital cash | S$300 | Plan B"]);
  });

  // ---- 4. Text boxes ----
  const boxLines = `<w:txbxContent>${p("Policy number: TP-88120045")}${p("Medical expenses overseas: US$250,000")}</w:txbxContent>`;
  const box = `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx>${boxLines}</wps:txbx></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox>${boxLines}</v:textbox></w:pict></mc:Fallback></mc:AlternateContent>`;
  await test("B1 a text box is read once, after the words its paragraph printed before it", () => {
    const got = lines(p("Certificate of Insurance") + `<w:p><w:r><w:t>Travel Protect Annual</w:t></w:r><w:r>${box}</w:r><w:r><w:t>Issued in Singapore</w:t></w:r></w:p>` + p("Baggage loss: US$3,000"));
    assert.deepEqual(got, ["Certificate of Insurance", "Travel Protect Annual", "Policy number: TP-88120045", "Medical expenses overseas: US$250,000", "Issued in Singapore", "Baggage loss: US$3,000"]);
  });
  await test("B2 an older file's text box (no second copy) is still read", () => {
    assert.deepEqual(lines(`<w:p><w:r><w:pict><v:textbox>${boxLines}</v:textbox></w:pict></w:r></w:p>`), ["Policy number: TP-88120045", "Medical expenses overseas: US$250,000"]);
  });
  await test("B3 a text box inside a table cell stays in that cell, once", () => {
    const got = lines(tbl(tr("Benefit", "Limit"), `<w:tr><w:tc><w:p><w:r><w:t>Dental</w:t></w:r><w:r>${box.replaceAll(boxLines, `<w:txbxContent>${p("(accident only)")}</w:txbxContent>`)}</w:r></w:p></w:tc>${tc("€900")}</w:tr>`));
    assert.deepEqual(got, ["Benefit\tLimit", "Dental (accident only)\t€900"]);
  });
  await test("B4 a deleted (tracked) amount is not read; the amount that replaced it is", () => {
    assert.deepEqual(lines(`<w:p><w:r><w:t xml:space="preserve">Trip cancellation: </w:t></w:r><w:del><w:r><w:delText>US$5,000</w:delText></w:r></w:del><w:ins><w:r><w:t>US$10,000</w:t></w:r></w:ins></w:p>`), ["Trip cancellation: US$10,000"]);
  });

  console.log(`docx table cells: ${passed} passed, ${failures.length} failed`);
  if (failures.length) { for (const f of failures) console.error("FAIL " + f); process.exit(1); }
}
main();
