import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { failedDocumentAdvice } from "../../lib/documents/failure-advice";
import { DOCUMENT_READING_FAILED_MESSAGE, READING_LIMIT_REACHED_MESSAGE, UNOPENABLE_DOCUMENT_MESSAGE, UNREADABLE_DOCUMENT_MESSAGE, UNREADABLE_PHOTO_MESSAGE } from "../../lib/documents/processing-errors";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

test("member Home: a list of owner-only steps is headed 'Waiting on the household owner' (TE2 round 36 #11)", () => {
  const src = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(src, /const heading = !canManage && items\.every\(\(i\) => i\.key === "locked" \|\| i\.key === "failed"\) \? "Waiting on the household owner" : "Needs your attention";/);
  assert.match(src, /<h2 className="home-attention-title">\{heading\} <span>/);
  assert.match(src, /aria-label=\{heading\}/);
});

test("member Home: a password or unreadable item has no link to Documents, where a member can't act (TE2 round 60 #5)", () => {
  const src = readFileSync("components/home-attention.tsx", "utf8");
  assert.equal((src.match(/href: !canManage \? null : /g) ?? []).length, 2, "locked and failed items have no link for a member");
  assert.match(src, /\{i\.href \? <Link href=\{i\.href\}>[\s\S]{0,300}: <div className="home-attention-row">/);
  assert.doesNotMatch(src.split(': <div className="home-attention-row">')[1].split("</li>")[0], /home-attention-action/, "no Open \u203a without a link");
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.home-attention-list a, \.home-attention-row \{/, "the row looks like the linked rows");
});

test("Home tells a cut-off download to be downloaded again, never 'upload a clearer copy' (TE2 round 61 #6)", () => {
  const src = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(src, /failed\.every\(\(p\) => p\.processing_error === INCOMPLETE_PDF_MESSAGE\)\s*\? `Answers can’t use \$\{[^`]*download \$\{failed\.length === 1 \? "it" : "them"\} again from the insurer and upload the new/);
  assert.match(src, /import \{ INCOMPLETE_PDF_MESSAGE \} from "@\/lib\/documents\/processing-errors";/);
});

test("a folder asking 'Are these all the documents?' offers one way to add, not two (TE2 round 36 #10)", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.match(src, /\{\(folder\.complete \|\| folder\.documents\.length === 0 \|\| !asks\) && <button type="button" className="mini-button" disabled=\{busy\} onClick=\{\(\) => setAdding\(true\)\} data-testid="folder-add">/);
  // The confirm row, with its "No, add more", shows exactly when the add button is hidden.
  assert.match(src, /\{canManage && asks && !folder\.complete && folder\.documents\.length > 0 && !adding && <div className="folder-confirm"/);
});

test("only the first unfinished folder asks 'Are these all the documents?' (TE2 round 51 #2)", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.ok(src.includes("const askingId = folders.find((f) => !f.complete && f.documents.length > 0)?.id ?? null;"));
  assert.ok(src.includes("asks={f.id === askingId}"));
});

test("Home never says try again for a file Documents offers no Read again for (TE2 round 119 #1)", () => {
  const src = readFileSync("components/home-attention.tsx", "utf8");
  assert.match(src, /: failed\.every\(\(p\) => failedDocumentAdvice\(p\.processing_error, \{ hasPages: !!p\.page_count \}\)\.nextStep === "upload_another"\)\s*\? `Answers can’t use [^`]*Reading [^`]* again won’t help: \$\{canManage \? "you can" : "the household owner can"\} upload another copy\.`/);
  assert.ok(src.indexOf("INCOMPLETE_PDF_MESSAGE)") < src.indexOf('nextStep === "upload_another"'), "a cut-off download keeps its own download-again step first");
  // The kinds behind it, as Documents decides them: a damaged file and an unreadable photo take another copy; a file with
  // no text found, a stopped reading and a reached limit are read again.
  for (const m of [UNOPENABLE_DOCUMENT_MESSAGE, UNREADABLE_PHOTO_MESSAGE]) assert.equal(failedDocumentAdvice(m, { hasPages: false }).nextStep, "upload_another", m);
  for (const m of [UNREADABLE_DOCUMENT_MESSAGE, DOCUMENT_READING_FAILED_MESSAGE, READING_LIMIT_REACHED_MESSAGE]) assert.equal(failedDocumentAdvice(m, { hasPages: false }).nextStep, "read_again", m);
});
console.log(`home round 36 lines: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
