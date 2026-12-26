/** Word files saved by Word on the web and by other programs: the main part under another name, tags under other
 * prefixes, other encodings. All documents are made up. Pure, no database or model.   npm run -s documents:word-parts-test */
import assert from "node:assert/strict";
import JSZip from "jszip";
import { usualPrefixes } from "@/lib/documents/docx-parts";
import { docxPicturePages } from "@/lib/documents/docx-pictures";
import { docxToPages, sniffFileFormat, validateDocumentUpload } from "@/lib/documents/formats";

let failed = 0;
const T = async (name: string, fn: () => Promise<void> | void) => { try { await fn(); console.log("PASS", name); } catch (e) { failed++; console.log("FAIL", name, (e as Error).message.split("\n").slice(0, 6).join(" ")); } };
const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const cell = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const ROWS = [["Accidental death", "S$100,000"], ["Hospital cash per day", "S$150"]];
const BODY = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}" xmlns:r="${R}"><w:body><w:p><w:r><w:t>Policy schedule</w:t></w:r></w:p><w:tbl>${ROWS.map((r) => `<w:tr>${r.map(cell).join("")}</w:tr>`).join("")}</w:tbl><w:sectPr><w:headerReference w:type="default" r:id="rId7"/></w:sectPr></w:body></w:document>`;
const HEADER = `<w:hdr xmlns:w="${W}"><w:p><w:r><w:t>Policy number: HD-7788</w:t></w:r></w:p></w:hdr>`;
const WANT = "Policy number: HD-7788\nPolicy schedule\nAccidental death\tS$100,000\nHospital cash per day\tS$150";
async function file(change: { main?: string; xml?: (xml: string) => string | Buffer; rels?: (xml: string) => string; extra?: Record<string, string | Buffer> } = {}) {
  const zip = new JSZip(), main = change.main ?? "document.xml", xml = change.xml ?? ((x: string) => x), rels = change.rels ?? ((x: string) => x);
  zip.file("[Content_Types].xml", `<Types><Override PartName="/word/${main}" ContentType="${MIME}.main+xml"/></Types>`);
  zip.file("_rels/.rels", rels(`<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/${main}"/></Relationships>`));
  zip.file(`word/${main}`, xml(BODY));
  zip.file(`word/_rels/${main}.rels`, rels(`<Relationships xmlns="${RELS}"><Relationship Id="rId7" Type="${R}/header" Target="header1.xml"/><Relationship Id="rId9" Type="${R}/image" Target="media/scan.png"/></Relationships>`));
  zip.file("word/header1.xml", xml(HEADER));
  for (const [name, content] of Object.entries(change.extra ?? {})) zip.file(name, content);
  return new Uint8Array(await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
const text = async (bytes: Uint8Array) => (await docxToPages(bytes)).map((p) => p.text).join("\n");
const accepted = (bytes: Uint8Array) => validateDocumentUpload({ filename: "policy.docx", mimeType: MIME, byteSize: bytes.length, bytes, maxBytes: 1e8 });
const renamed = (to: string) => (xml: string) => xml.replace(/(<\/?|\s)w:/g, `$1${to}:`).replace(/xmlns:w=/g, `xmlns:${to}=`).replace(/\sr:id/g, " rel:id").replace(/xmlns:r=/g, "xmlns:rel=");

async function main() {
  await T("P1 an ordinary file reads as before", async () => { const b = await file(); assert.equal(accepted(b).valid, true); assert.equal(await text(b), WANT); });
  await T("P2 a main part called document2.xml is a Word file, read with its tables and header", async () => {
    const b = await file({ main: "document2.xml" });
    assert.deepEqual(accepted(b), { valid: true, format: "docx" });
    assert.equal(await text(b), WANT);
  });
  await T("P3 tags under another prefix keep their tables and header", async () => { for (const to of ["ns0", "word"]) assert.equal(await text(await file({ xml: renamed(to) })), WANT, to); });
  await T("P4 tags with no prefix", async () => {
    const none = (xml: string) => xml.replace(/(<\/?)w:/g, "$1").replace(/\sw:type/g, " q:type").replace(/xmlns:w=("[^"]+")/, `xmlns=$1 xmlns:q=$1`);
    assert.equal(await text(await file({ xml: none })), WANT);
  });
  await T("P5 a list of parts written with a prefix, and names in single quotes", async () => {
    assert.equal(await text(await file({ rels: (x) => x.replace(/(<\/?)Rel/g, "$1ns0:Rel").replace("xmlns=", "xmlns:ns0=") })), WANT);
    assert.equal(await text(await file({ xml: (x) => x.replace(/ (w:type|r:id)="([^"]*)"/g, " $1='$2'") })), WANT);
  });
  await T("P6 other encodings", async () => {
    assert.equal(await text(await file({ xml: (x) => Buffer.from(`\ufeff${x}`, "utf16le") })), WANT);
    assert.equal(await text(await file({ xml: (x) => Buffer.from(`\ufeff${x}`, "utf8") })), WANT);
  });
  await T("P7 a comment is not read, and words marked as plain characters are", async () => {
    assert.equal(await text(await file({ xml: (x) => x.replace("<w:body>", "<w:body><!-- <w:p><w:r><w:t>Old amount S$1</w:t></w:r></w:p> -->").replace("Hospital cash per day", "<![CDATA[Hospital cash per day]]>") })), WANT);
    assert.equal(usualPrefixes("<w:t><![CDATA[A & B <C>]]></w:t>"), "<w:t>A &amp; B &lt;C&gt;</w:t>");
  });
  await T("P8 only the tags change: words that look like tags or prefixes stay", () => {
    assert.equal(usualPrefixes(`<x:t xmlns:x="${W}" x:val="a &gt; b">x:t w:val='1' 5 &lt; 6</x:t>`), `<w:t xmlns:x="${W}" w:val="a &gt; b">x:t w:val='1' 5 &lt; 6</w:t>`);
    assert.equal(usualPrefixes(BODY), BODY);
  });
  await T("P9 a scan pasted into a file saved as document2.xml is found", async () => {
    const sharp = (await import("sharp")).default, png = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "white" } }).png().toBuffer();
    const drawing = `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="5400000" cy="7200000"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><a:blip r:embed="rId9"/></pic:pic></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    for (const main of ["document.xml", "document2.xml"]) assert.equal((await docxPicturePages(await file({ main, xml: (x) => x.replace("<w:sectPr>", `${drawing}<w:sectPr>`), extra: { "word/media/scan.png": png } }), 1))?.pages.length, 1, main);
  });
  await T("P10 a zip that is no Word file is still refused", async () => {
    const zip = new JSZip(); zip.file("notes/word/documents.xml", "x"); zip.file("word/document.xml.rels", "x");
    assert.equal(sniffFileFormat(new Uint8Array(await zip.generateAsync({ type: "nodebuffer" }))).ok, false);
  });
  await T("P12 a picture inside a file with no prefixes has its own kind, and the file keeps its tables", async () => {
    const A = "http://schemas.openxmlformats.org/drawingml/2006/main", PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture";
    const none = (xml: string) => xml.replace(/(<\/?)w:/g, "$1").replace(/\sw:type/g, " q:type").replace(/xmlns:w=("[^"]+")/, `xmlns=$1 xmlns:q=$1`)
      .replace("</tbl>", `</tbl><p><r><drawing><graphic xmlns="${A}"><graphicData><pic xmlns="${PIC}"><blip xmlns="${A}" r:embed="rId9"/></pic></graphicData></graphic></drawing></r></p>`);
    assert.equal(await text(await file({ xml: none })), WANT);
    const plain = (xml: string) => usualPrefixes(xml).replace(/\sxmlns="[^"]*"/g, "");
    assert.equal(plain(`<p xmlns="${W}"><graphic xmlns="${A}"><pic xmlns="${PIC}"><blip xmlns="${A}"/></pic></graphic><t>5</t></p>`), "<w:p><a:graphic><pic:pic><a:blip/></pic:pic></a:graphic><w:t>5</w:t></w:p>");
    assert.equal(plain(`<p xmlns="${W}"><formula xmlns="urn:other"><t>5</t></formula></p>`), "<w:p><formula><t>5</t></formula></w:p>");
  });
  await T("P13 comments and plain characters that never close are read quickly, and nothing after them is lost", () => {
    const at = Date.now();
    for (const x of ["<!--".repeat(200000), "<![CDATA[".repeat(200000), "<!--x-->".repeat(100000)]) usualPrefixes(x);
    assert.ok(Date.now() - at < 2000, String(Date.now() - at));
    assert.equal(usualPrefixes("<w:t>a<!-- <![CDATA[ -->b</w:t><![CDATA[c <!-- d]]><!-- e"), "<w:t>ab</w:t>c &lt;!-- d<!-- e");
  });
  await T("P11 a long file is put under its usual prefixes quickly", () => { const at = Date.now(); usualPrefixes(`<x:d xmlns:x="${W}">${"<x:p><x:r><x:t>word </x:t></x:r></x:p>".repeat(60000)}${"<".repeat(20000)}${" a".repeat(20000)}</x:d>`); assert.ok(Date.now() - at < 2000, String(Date.now() - at)); });
  console.log(`word parts: ${failed} failed`);
  if (failed) process.exit(1);
}
void main();
