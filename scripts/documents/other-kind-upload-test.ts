/** A document of a kind DearPolicy does not read is named for what it is, with the step that gets it in. A spreadsheet
 * was refused as "Archives are not accepted -- upload the documents inside it", an older Word file as "That file format
 * is not supported". Made-up file bytes; nothing is uploaded. [scripted] */
import assert from "node:assert/strict";
import { DAMAGED_DOCX_MESSAGE, NOT_A_REAL_PDF_MESSAGE, OTHER_KIND_MESSAGES, validateDocumentUpload } from "../../lib/documents/formats";
import { otherKindByName } from "../../lib/documents/other-kind";
import { acceptedUpload } from "../../lib/documents/upload-accept";

let passed = 0, failed = 0;
function test(name: string, run: () => void) {
  try { run(); passed++; console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${(error as Error).message}`); }
}
const bytesOf = (...parts: (string | number[])[]) => new Uint8Array(Buffer.concat(parts.map((p) => typeof p === "string" ? Buffer.from(p, "latin1") : Buffer.from(p))));
/** A zip as it is stored: each file's local header with its name, then its bytes; `inside` is bytes kept uncompressed. */
const zip = (...names: string[]) => zipOf(names.map((name) => ({ name })));
const zipOf = (files: { name: string; inside?: Uint8Array }[]) => bytesOf(...files.flatMap(({ name, inside }) => [
  "PK\x03\x04", [0x14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, name.length & 255, name.length >> 8, 0, 0], name, [...(inside ?? [1, 2, 3])],
]), "PK\x05\x06", new Array(18).fill(0));
const check = (filename: string, bytes: Uint8Array, mimeType = "application/octet-stream") => validateDocumentUpload({ filename, mimeType, byteSize: bytes.length, bytes, maxBytes: 50 << 20 });
const refused = (filename: string, bytes: Uint8Array, mimeType?: string) => { const v = check(filename, bytes, mimeType); assert.equal(v.valid, false, filename); return v as { reasonCode: string; message: string }; };

const XLSX = zip("[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml");
const PPTX = zip("[Content_Types].xml", "ppt/presentation.xml", "ppt/slides/slide1.xml");
const ODT = zipOf([{ name: "mimetype", inside: new TextEncoder().encode("application/vnd.oasis.opendocument.text") }, { name: "content.xml" }]);
const OLD = bytesOf([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], new Array(64).fill(0));
const RTF = bytesOf("{\\rtf1\\ansi Policy Schedule\\par Sum assured: 100,000}");
const HTML = bytesOf("<!DOCTYPE html><html><head><title>My policies</title></head><body>Sum assured</body></html>");

test("K1 each kind is named, with what to do, and never called an archive", () => {
  const cases: [string, Uint8Array, string, RegExp][] = [
    ["Premium statement 2027.xlsx", XLSX, OTHER_KIND_MESSAGES.excel, /Excel spreadsheet/],
    ["Benefit summary.pptx", PPTX, OTHER_KIND_MESSAGES.powerpoint, /PowerPoint/],
    ["Policy schedule.odt", ODT, OTHER_KIND_MESSAGES.opendocument, /OpenDocument/],
    ["Policy schedule.doc", OLD, OTHER_KIND_MESSAGES.oldOffice, /older Word, Excel or PowerPoint/],
    ["Renewal.xls", OLD, OTHER_KIND_MESSAGES.oldOffice, /older/],
    ["Endorsement.rtf", RTF, OTHER_KIND_MESSAGES.rtf, /rich text/],
    ["My policies.html", HTML, OTHER_KIND_MESSAGES.webPage, /saved web page/],
  ];
  for (const [name, bytes, message, says] of cases) {
    const v = refused(name, bytes);
    assert.equal(v.message, message, name);
    assert.equal(v.reasonCode, "UNSUPPORTED_FORMAT", name);
    assert.match(v.message, says);
    assert.match(v.message, /PDF/, "the way forward is named");
    assert.match(v.message, /then upload that\.$/);
    assert.doesNotMatch(v.message, /[Aa]rchive|not supported|inside it/);
  }
});
test("K2 a web page that starts with a byte-order mark or blank lines is still named", () => {
  assert.equal(refused("portal.htm", bytesOf([0xef, 0xbb, 0xbf], "\r\n  <html lang=\"en\"><body>Policy</body></html>")).message, OTHER_KIND_MESSAGES.webPage);
});
test("K3 a real archive is still an archive, and a real Word file is still accepted", () => {
  assert.match(refused("documents.zip", zip("Schedule.pdf", "Certificate.pdf"), "application/zip").message, /Archives are not accepted/);
  assert.match(refused("documents.7z", bytesOf("7z\xbc\xaf\x27\x1c", new Array(32).fill(0))).message, /Archives are not accepted/);
  const docx = check("Policy.docx", zip("[Content_Types].xml", "word/document.xml"), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  assert.equal(docx.valid, true);
});
test("K4 messages already given for a wrongly named file are unchanged", () => {
  assert.equal(refused("Schedule.pdf", zip("Schedule/")).message, NOT_A_REAL_PDF_MESSAGE);
  assert.equal(refused("Policy.docx", zip("nothing.txt")).message, DAMAGED_DOCX_MESSAGE);
  assert.match(refused("setup.doc", bytesOf("MZ", new Array(64).fill(0))).message, /Executable/);
});
test("K5 a spreadsheet, slides or an older Office file named as a Word file or a PDF is told what it is (Test engineer)", () => {
  assert.equal(refused("Statement.docx", XLSX).message, OTHER_KIND_MESSAGES.excel);
  assert.equal(refused("Statement.pdf", XLSX, "application/pdf").message, OTHER_KIND_MESSAGES.excel);
  assert.equal(refused("Summary.pdf", PPTX, "application/pdf").message, OTHER_KIND_MESSAGES.powerpoint);
  assert.equal(refused("Schedule.pdf", OLD, "application/pdf").message, OTHER_KIND_MESSAGES.oldOffice);
  // A web page saved as .pdf keeps the message that already fits it.
  assert.equal(refused("My policies.pdf", HTML, "application/pdf").message, NOT_A_REAL_PDF_MESSAGE);
});
test("K6 plain text and unknown bytes keep the general message", () => {
  assert.match(refused("notes.txt", bytesOf("Sum assured 100,000 for the policy year 2027")).message, /That file format is not supported/);
});
test("K7 no message names a supplier, a code or a field", () => {
  for (const message of Object.values(OTHER_KIND_MESSAGES)) assert.doesNotMatch(message, /[A-Z_]{6,}|error|code|\bOCR\b|extraction/);
});
test("K8 an archive that holds a spreadsheet, slides or an OpenDocument file among other files is still an archive (Critic 2)", () => {
  for (const inner of [XLSX, PPTX, ODT]) {
    const v = refused("All documents.zip", zipOf([{ name: "policy.pdf" }, { name: "inner-file", inside: inner }]), "application/zip");
    assert.equal(v.reasonCode, "ARCHIVE_FILE");
    assert.match(v.message, /Archives are not accepted/);
  }
});
test("K9 a spreadsheet whose first stored part is not the content list is still named (saved by another program)", () => {
  for (const first of ["xl/_rels/workbook.xml.rels", "_rels/.rels", "docProps/app.xml"])
    assert.equal(refused("Statement.xlsx", zip(first, "xl/workbook.xml", "[Content_Types].xml")).message, OTHER_KIND_MESSAGES.excel, first);
});
test("K10 the upload page, which decides by the file's name before sending, gives the same messages (Test engineer)", () => {
  const byName: [string, string, string][] = [
    ["Premium statement 2027.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", OTHER_KIND_MESSAGES.excel],
    ["Renewal.XLS", "application/vnd.ms-excel", OTHER_KIND_MESSAGES.oldOffice], ["Schedule.doc", "application/msword", OTHER_KIND_MESSAGES.oldOffice],
    ["Summary.pptx", "", OTHER_KIND_MESSAGES.powerpoint], ["Summary.ppt", "", OTHER_KIND_MESSAGES.oldOffice],
    ["Schedule.odt", "", OTHER_KIND_MESSAGES.opendocument], ["Sheet.ods", "", OTHER_KIND_MESSAGES.opendocument], ["Deck.odp", "", OTHER_KIND_MESSAGES.opendocument],
    ["Endorsement.rtf", "application/rtf", OTHER_KIND_MESSAGES.rtf], ["My policies.html", "text/html", OTHER_KIND_MESSAGES.webPage], ["portal.mhtml", "", OTHER_KIND_MESSAGES.webPage],
    ["download", "application/vnd.oasis.opendocument.text", OTHER_KIND_MESSAGES.opendocument],
  ];
  for (const [name, type, message] of byName) {
    assert.equal(acceptedUpload({ name, type }), false, `${name} is refused by the page`);
    assert.equal(otherKindByName({ name, type }), message, name);
  }
  for (const [name, type] of [["notes.txt", "text/plain"], ["data.csv", "text/csv"], ["documents.zip", "application/zip"], ["IMG_0413.HEIC", "image/heic"]]) assert.equal(otherKindByName({ name, type }), null, name);
  // A file the page accepts is never given one of these.
  for (const [name, type] of [["Schedule.pdf", "application/pdf"], ["Policy.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], ["scan.jpg", "image/jpeg"], ["scan.tiff", "image/tiff"], ["my.doc.pdf", "application/pdf"]]) {
    assert.equal(acceptedUpload({ name, type }), true, name);
    assert.equal(otherKindByName({ name, type }), null, name);
  }
});

console.log(`other-kind upload: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
