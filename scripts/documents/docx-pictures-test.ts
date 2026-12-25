/** A page scanned or photographed and pasted into a Word file is read, after the text, by the scanned-page reader. It was
 * dropped without a word, and the file counted as fully read. And a Word file locked with a password is said to be locked,
 * not "an older format". Made-up files; the reader itself is not called.
 *   node --import tsx scripts/documents/docx-pictures-test.ts */
import assert from "node:assert/strict";
import JSZip from "jszip";
import sharp from "sharp";
import { readDocx, docxPicturePages, docxShownPictures } from "@/lib/documents/docx-pictures";
import { extractPdfPages } from "@/lib/documents/pdf";
import { mergeOcrPages, pagesNeedingOcr } from "@/lib/documents/ocr";
import { SCAN_TOO_LONG_MESSAGE } from "@/lib/documents/processing-errors";
import { OTHER_KIND_MESSAGES } from "@/lib/documents/other-kind";
import { sniffFileFormat } from "@/lib/documents/formats";
import { realPageFileTools } from "@/lib/benefit-table/page-source";

let passed = 0; const failures: string[] = [];
const test = async (name: string, run: () => Promise<void> | void) => { try { await run(); passed++; console.log("  ok  " + name); } catch (e) { failures.push(name); console.log(`  FAIL ${name}: ${(e as Error).message.slice(0, 300)}`); } };
const IN = 914_400;
const p = (inner: string) => `<w:p><w:r>${inner}</w:r></w:p>`, t = (text: string) => p(`<w:t>${text}</w:t>`);
const pic = (id: string, cx: number, cy: number, crop = "") => `<pic:pic><pic:blipFill><a:blip r:embed="${id}"/>${crop}</pic:blipFill><pic:spPr><a:xfrm><a:ext cx="${cx}" cy="${cy}"/></a:xfrm></pic:spPr></pic:pic>`;
const drawing = (id: string, w = 6, h = 8, crop = "", docPr = "") => `<w:drawing><wp:inline><wp:extent cx="${w * IN}" cy="${h * IN}"/><wp:docPr id="1"${docPr}/>${pic(id, w * IN, h * IN, crop)}</wp:inline></w:drawing>`;
const rel = (id: string, target: string, external = false) => `<Relationship Id="${id}" Type="image" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`;
async function docx(body: string, media: Record<string, Buffer>, rels: string) {
  const zip = new JSZip();
  zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="urn:wp" xmlns:pic="urn:pic" xmlns:a="urn:a" xmlns:r="urn:r"><w:body>${body}</w:body></w:document>`);
  zip.file("word/_rels/document.xml.rels", `<Relationships>${rels}</Relationships>`);
  for (const [name, data] of Object.entries(media)) zip.file("word/media/" + name, data);
  return new Uint8Array(await zip.generateAsync({ type: "nodebuffer" }));
}
const image = (width: number, height: number, background = "#ffffff") => sharp({ create: { width, height, channels: 3, background } });
const SAID = "Policy Schedule for Ada Cole, policy P-1234.";

async function main() {
  const scan = await image(900, 1200).png().toBuffer(), second = await image(1000, 700, "#fafafa").jpeg().toBuffer(), photo = await image(900, 600, "#2060c0").png().toBuffer();
  const base = rel("r1", "media/a.png") + rel("r2", "media/b.jpg"), media = { "a.png": scan, "b.jpg": second };

  await test("W1 pasted pages follow the text, and the scanned-page reader is given them", async () => {
    const got = await readDocx(await docx(t(SAID) + p(drawing("r1")) + t("Thank you.") + p(drawing("r2", 6, 4)), media, base));
    assert.deepEqual(got.pages.map((x) => [x.pageNumber, x.text]), [[1, SAID + "\nThank you."], [2, ""], [3, ""]]);
    assert.deepEqual(pagesNeedingOcr(got.pages), [2, 3]);
    const pdf = await extractPdfPages(got.ocrBytes!);
    assert.deepEqual(pdf.map((x) => [x.pageNumber, (x.imageCount ?? 0) > 0]), [[1, false], [2, true], [3, true]], "each number points at its own picture");
    assert.match(got.note ?? "", /2 pictures .* as pages 2 to 3\.$/);
    assert.match(got.settle(mergeOcrPages(got.pages, [{ pageNumber: 2, text: "Death benefit\tS$100,000" }] as never))[1].text, /S\$100,000/);
  });
  await test("W2 a file that is only a pasted scan is read, not called empty", async () => {
    const got = await readDocx(await docx(p(drawing("r1")), media, base));
    assert.deepEqual([got.pages.length, pagesNeedingOcr(got.pages)], [1, [1]]);
    assert.equal(got.note, null, "its pages are the pictures: nothing to explain");
  });
  await test("W3 a file with no picture, or only logos and signatures, is read as before", async () => {
    for (const body of [t(SAID), t(SAID) + p(drawing("r2", 2, 1)), t(SAID) + p(drawing("r1", 0.9, 0.9)), t(SAID) + p(drawing("r1", 6, 0.2)), t(SAID) + p(drawing("missing"))]) {
      const got = await readDocx(await docx(body, media, base));
      assert.deepEqual([got.pages.length, got.ocrBytes, got.note], [1, null, null], body.slice(-120));
    }
    const tiny = await readDocx(await docx(t(SAID) + p(drawing("r1")), { "a.png": await image(120, 60).png().toBuffer() }, base));
    assert.equal(tiny.ocrBytes, null, "a few pixels stretched over the page hold no words");
  });
  await test("W4 what the document does not show is not read", async () => {
    const hidden = [`<w:del w:id="1">${drawing("r1")}</w:del>`, `<w:moveFrom w:id="1">${drawing("r1")}</w:moveFrom>`, drawing("r1", 6, 8, "", ' hidden="1"'),
      '<w:pict><v:shape style="width:450pt;height:600pt;visibility:hidden"><v:imagedata r:id="r1"/></v:shape></w:pict>'];
    for (const h of hidden) assert.deepEqual(docxShownPictures(h, base), [], h.slice(0, 60));
    assert.equal(docxShownPictures(`<w:rPr><w:del w:id="1"/></w:rPr>${drawing("r1")}<w:del w:id="2"><w:t>x</w:t></w:del>`, base).length, 1, "a deleted paragraph mark hides nothing after it");
    const cropped = await readDocx(await docx(p(drawing("r1", 6, 4, '<a:srcRect t="50000"/>')), media, base));
    const { PDFDocument } = await import("pdf-lib");
    assert.deepEqual((await PDFDocument.load(cropped.ocrBytes!)).getPage(0).getSize(), { width: 900, height: 600 }, "only the part shown");
  });
  await test("W5 each picture once, in every way Word places one", () => {
    const both = `<mc:AlternateContent><mc:Choice>${drawing("r1")}</mc:Choice><mc:Fallback><w:pict><v:shape style="width:450pt;height:600pt"><v:imagedata r:id="r1"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent>`;
    assert.equal(docxShownPictures(both + drawing("r1"), base).length, 1);
    assert.equal(docxShownPictures('<w:pict><v:shape id="x" style="width:450pt;height:600pt"><v:imagedata r:id="r2" o:title=""/></v:shape></w:pict>', base)[0]?.target, "word/media/b.jpg", "older files");
    const group = `<w:drawing><wp:extent cx="${6 * IN}" cy="${8 * IN}"/>${pic("r1", 5 * IN, 4 * IN)}${pic("r2", IN, IN)}</w:drawing>`;
    assert.deepEqual(docxShownPictures(group, base).map((x) => x.target), ["word/media/a.png"], "a group: the page, not the logo beside it");
  });
  await test("W6 a picture that cannot be opened is named as not read, never dropped", async () => {
    const got = await readDocx(await docx(t(SAID) + p(drawing("r1")) + p(drawing("r2")) + p(drawing("r3")) + p(drawing("r4")), { ...media, "a.png": Buffer.from("\x01\0\0\0 EMF drawing"), "c.png": scan.subarray(0, 60) },
      base + rel("r3", "https://insurer.example/page.png", true) + rel("r4", "media/c.png")));
    assert.deepEqual(got.settle(got.pages).map((x) => [x.pageNumber, !!x.unreadable]), [[1, false], [2, true], [3, false], [4, true], [5, true]]);
    assert.deepEqual(pagesNeedingOcr(got.pages), [3]);
  });
  await test("W7 a cover photo with no words does not make the file unread; an unread sheet of paper does", async () => {
    const got = await readDocx(await docx(t(SAID) + p(drawing("r1")) + p(drawing("r2")), { "a.png": photo, "b.jpg": second }, base));
    assert.deepEqual(pagesNeedingOcr(got.pages), [2, 3], "the photo is still looked at");
    const unread = got.pages.map((x) => (x.pageNumber > 1 ? { ...x, unreadable: true } : x));
    assert.deepEqual(got.settle(unread).map((x) => !!x.unreadable), [false, false, true]);
    assert.equal(got.settle(unread.map((x) => ({ ...x, notRead: true })))[1].unreadable, true, "nobody looked at it: that is still said");
  });
  await test("W8 the same file gives the same bytes, so a reading that waits is picked up again", async () => {
    const file = await docx(t(SAID) + p(drawing("r1")), media, base);
    const one = await readDocx(file); await new Promise((r) => setTimeout(r, 1100)); const two = await readDocx(file);
    assert.ok(Buffer.from(one.ocrBytes!).equals(Buffer.from(two.ocrBytes!)));
  });
  await test("W9 the check of an amount against its page is given the picture it was read from; a file of text alone gives none", async () => {
    const pdf = await realPageFileTools.asPdf(await docx(t(SAID) + p(drawing("r1")) + p(drawing("r2")), media, base));
    const one = await extractPdfPages(await realPageFileTools.onePage(pdf!, 3));
    assert.deepEqual(one.map((x) => (x.imageCount ?? 0) > 0), [true]);
    assert.equal(await realPageFileTools.asPdf(await docx(t(SAID), {}, "")), null);
  });
  await test("W10 many heavy pictures are refused with the reason, as a long scan is; twenty or fewer are always read; a file with text keeps its text", async () => {
    const many = async (n: number, text = "") => docx(text + Array.from({ length: n }, (_, i) => p(drawing("r1", 6, 8, `<a:srcRect b="${i * 1000}"/>`))).join(""), media, base);
    await assert.rejects(docxPicturePages(await many(21), 0, 2000), (e: Error) => e.message === SCAN_TOO_LONG_MESSAGE);
    assert.equal((await docxPicturePages(await many(20), 0, 2000))?.pages.length, 20);
    const heavy = (await docxPicturePages(await many(21, t(SAID)), 1, 20_000))!.pages;
    assert.equal(heavy.length, 21);
    assert.ok(!heavy[0].unreadable && heavy[20].unreadable, "the pictures past the limit are named as not read");
    const long = await readDocx(await docx(t(SAID) + Array.from({ length: 101 }, (_, i) => p(drawing("r1", 6, 8, `<a:srcRect b="${i * 100}"/>`))).join(""), { "a.png": await image(320, 100).png().toBuffer() }, base));
    assert.deepEqual([long.pages[0].text, long.pages.length, pagesNeedingOcr(long.pages).length, !!long.pages[101].unreadable], [SAID, 102, 100, true]);
  });
  await test("W11 a thumbnail with a page's pixels and a table pasted in strips are read; nothing found in one is not missed", async () => {
    const page = await image(1200, 1600).png().toBuffer(), strip = await image(1000, 90).png().toBuffer();
    const got = await readDocx(await docx(t(SAID) + p(drawing("r1", 2, 2.6)) + p(drawing("r2", 6, 0.6)), { "a.png": page, "b.jpg": strip }, base));
    assert.deepEqual(pagesNeedingOcr(got.pages), [2, 3]);
    assert.deepEqual(got.settle(got.pages.map((x) => (x.pageNumber > 1 ? { ...x, unreadable: true } : x))).map((x) => !!x.unreadable), [false, false, false]);
    const logo = await readDocx(await docx(t(SAID) + p(drawing("r1", 2, 1.5)) + p(drawing("r3", 2, 1.5)), { "a.png": await image(800, 600).png().toBuffer(), "c.png": Buffer.from("\x01\0\0\0 EMF drawing") }, base + rel("r3", "media/c.png")));
    assert.equal(logo.pages.length, 1, "a logo is not");
  });
  await test("W12 a picture inside an old text box is read, and one in hidden text is not", () => {
    const box = `<w:pict><v:shape style="width:460pt;height:620pt"><v:textbox><w:txbxContent><w:p><w:r>${drawing("r1")}</w:r></w:p></w:txbxContent></v:textbox></v:shape></w:pict>`;
    assert.deepEqual(docxShownPictures(box, base).map((x) => x.target), ["word/media/a.png"]);
    for (const on of ["<w:vanish/>", '<w:b/><w:vanish w:val="true"/><w:sz w:val="20"/>']) assert.deepEqual(docxShownPictures(`<w:r><w:rPr>${on}</w:rPr>${drawing("r1")}</w:r>`, base), [], on);
    for (const off of ["<w:b/>", '<w:vanish w:val="0"/>']) assert.equal(docxShownPictures(`<w:r><w:rPr>${off}</w:rPr>${drawing("r1")}</w:r>`, base).length, 1, off);
    assert.equal(docxShownPictures(`<w:r><w:rPr><w:vanish/></w:rPr><w:t>x</w:t></w:r><w:r><w:rPr><w:b/></w:rPr>${drawing("r1")}</w:r>`, base).length, 1, "hidden words beside it hide nothing else");
  });
  await test("W13 a full-page scan placed in a page header is read; a letterhead and a header no page prints are not", async () => {
    const withHeader = async (type: string, picture: string, extra = "") => {
      const zip = await JSZip.loadAsync(Buffer.from(await docx(t(SAID) + `<w:sectPr>${extra}<w:headerReference w:type="${type}" r:id="h1"/></w:sectPr>`, media, base + rel("h1", "header1.xml"))));
      zip.file("word/header1.xml", `<w:hdr>${p(picture)}</w:hdr>`); zip.file("word/_rels/header1.xml.rels", `<Relationships>${rel("r9", "media/a.png")}</Relationships>`);
      return (await readDocx(new Uint8Array(await zip.generateAsync({ type: "nodebuffer" })))).pages.length - 1;
    };
    assert.equal(await withHeader("default", drawing("r9", 7, 9)), 1);
    assert.equal(await withHeader("default", drawing("r9", 7, 1.2)), 0, "a letterhead");
    assert.equal(await withHeader("first", drawing("r9", 7, 9)), 0, "a leftover first-page header");
    assert.equal(await withHeader("first", drawing("r9", 7, 9), "<w:titlePg/>"), 1);
    assert.equal(await withHeader("even", drawing("r9", 7, 9)), 0);
    const zip = await JSZip.loadAsync(Buffer.from(await docx(t(SAID) + `<w:sectPr><w:headerReference w:type="default" r:id="h1"/></w:sectPr>`, media, base + rel("h1", "header1.xml"))));
    zip.file("word/header1.xml", `<w:hdr>${p(drawing("r9", 7, 9))}</w:hdr>`); zip.file("word/_rels/header1.xml.rels", `<Relationships>${rel("r9", "media/a.png")}</Relationships>`);
    const border = await readDocx(new Uint8Array(await zip.generateAsync({ type: "nodebuffer" })));
    assert.deepEqual(border.settle(border.pages.map((x) => (x.pageNumber > 1 ? { ...x, unreadable: true } : x))).map((x) => !!x.unreadable), [false, false], "a border or watermark behind the text is no page missed");
  });
  await test("L1 a locked Office file is said to be locked; an older one keeps its own words", () => {
    const ole = (name: string) => new Uint8Array(Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(600), Buffer.from(name, "utf16le"), Buffer.alloc(400)]));
    const said = (name: string) => { const s = sniffFileFormat(ole(name)); return s.ok ? "" : s.message; };
    assert.equal(said("EncryptedPackage"), OTHER_KIND_MESSAGES.lockedOffice);
    assert.equal(said("WordDocument"), OTHER_KIND_MESSAGES.oldOffice);
  });
  console.log(`docx pictures: ${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}
main();
