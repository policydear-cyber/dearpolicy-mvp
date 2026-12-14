/** Documents: a file dragged from the computer onto the upload box is taken, held to the same kinds the file picker
 * offers, one at a time; a file let go off the box never replaces the page. Made-up file names; no database, no network.
 *   node --import tsx scripts/format/upload-drop-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { UPLOAD_ACCEPT, acceptedUpload } from "@/lib/documents/upload-accept";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const page = readFileSync("app/policies/page.tsx", "utf8");

test("the kinds the picker offers are taken, by name ending or declared type", () => {
  for (const name of ["Schedule.pdf", "SCHEDULE.PDF", "photo.jpg", "photo.JPEG", "scan.png", "scan.webp", "scan.tif", "scan.tiff", "letter.docx"]) assert.equal(acceptedUpload({ name, type: "" }), true, name);
  assert.equal(acceptedUpload({ name: "no-ending", type: "application/pdf" }), true);
  assert.equal(acceptedUpload({ name: "no-ending", type: "image/jpeg" }), true);
});

test("other kinds are refused, as the picker would", () => {
  for (const [name, type] of [["notes.txt", "text/plain"], ["old.doc", "application/msword"], ["sheet.xlsx", ""], ["policy.pdf.exe", ""], ["pdf", ""], ["image.heic", "image/heic"]]) assert.equal(acceptedUpload({ name, type }), false, name);
});

test("the picker and the drop share one list", () => {
  assert.match(page, /accept=\{UPLOAD_ACCEPT\}/);
  assert.doesNotMatch(page, /accept="application\/pdf/);
  assert.ok(UPLOAD_ACCEPT.includes(".docx"));
});

test("the box takes a drop and says where to let go; a miss never opens the file in place of the page", () => {
  assert.match(page, /onDrop=\{\(e\) => \{ e\.preventDefault\(\); setDragging\(false\); dropFiles\(e\.dataTransfer\.files\); \}\}/);
  assert.match(page, /window\.addEventListener\("drop", keep\)/);
  assert.match(page, /window\.addEventListener\("dragover", keep\)/);
  assert.match(page, /One file at a time: \$\{next\.name\} is ready/);
  assert.match(page, /dropped\.find\(acceptedUpload\)/);
  // The box's lit state ends only when the drag really leaves it (not on moving over its own children), and the
  // window guard acts on file drags only (dragged text and links behave as before).
  assert.match(page, /onDragLeave=\{\(e\) => \{ if \(!e\.currentTarget\.contains\(e\.relatedTarget as Node \| null\)\) setDragging\(false\); \}\}/);
  assert.match(page, /const keep = \(e: DragEvent\) => \{ if \(e\.dataTransfer\?\.types\.includes\("Files"\) &&/);
  assert.match(page, /setStatus\(dropped\.length > 1 \? `One file at a time/);
  // Other file pickers on the page (folder slots) still take a dropped file.
  assert.match(page, /closest\?\.\("\.upload-drop, input\[type=file\]"\)/);
  // A drop during an upload never replaces the file being sent.
  assert.match(page, /if \(busy\) \{ setStatusIsError\(false\); setStatus\("Wait for this upload to finish/);
});

console.log(`${passed} passed, ${failures.length} failed`);
for (const f of failures) console.log("FAIL " + f);
if (failures.length) process.exit(1);
