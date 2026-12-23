/** Coverage's document lists name each document once (TE2 r52):
 *  #3 two documents of one list that share a title (a schedule and its endorsement) are told apart by what each is;
 *  #4 a paper that holds no cover (a renewal statement, a receipt, a letter) is never said to be "not shown on this page".
 * Made-up documents; no database, no network, no model. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { distinctDocumentNames, documentName } from "@/lib/policies/document-name";

const doc = (id: string, product: string | null, role: string | null, file = "scan.pdf") =>
  ({ id, file: { product_name: product, original_filename: file, insurer: "Example Mutual", document_role: role, policy_number: null } });

test("a title shared by two documents of one list says what each is; a unique title is left as it is", () => {
  const list = [doc("a", "Larkmere VHIS Flexi", "personal_schedule"), doc("b", "Kestrelgate Term 20", "personal_schedule"),
    doc("c", "Kestrelgate Term 20", "endorsement"), doc("d", "Senior Accident Care", "certificate")];
  const n = distinctDocumentNames(list);
  assert.deepEqual(list.map((d) => n.get(d.id)), ["Larkmere VHIS Flexi", "Kestrelgate Term 20 (policy schedule)", "Kestrelgate Term 20 (endorsement)", "Senior Accident Care"]);
  assert.equal(new Set(n.values()).size, list.length, "no name twice");
  // Unique names are exactly documentName's.
  assert.equal(n.get("a"), documentName(list[0].file));
});

test("two of one kind under one title are numbered within that kind; a third of another kind is named by its kind", () => {
  const list = [doc("a", "Harbour Shield", "certificate"), doc("b", "Harbour Shield", "certificate"), doc("c", "Harbour Shield", "renewal_statement"), doc("d", "Harbour Shield", null)];
  const n = distinctDocumentNames(list);
  assert.deepEqual(list.map((d) => n.get(d.id)), ["Harbour Shield (certificate 1 of 2)", "Harbour Shield (certificate 2 of 2)", "Harbour Shield (renewal statement)", "Harbour Shield (document)"]);
});

test("two of one kind under one title that print different policy numbers are told by their numbers (TE2 round 102)", () => {
  const num = (id: string, n: string | null) => ({ id, file: { product_name: "Larkspur Shield", original_filename: "scan.pdf", insurer: "Example Mutual", document_role: "personal_schedule", policy_number: n } });
  const n = distinctDocumentNames([num("a", "LA-SH-1100452"), num("b", "LA-SH-T8821")]);
  assert.deepEqual([n.get("a"), n.get("b")], ["Larkspur Shield (policy schedule, ending 0452)", "Larkspur Shield (policy schedule, ending 8821)"]);
  // One number missing, the same number, or endings that read the same: numbered by place, as before.
  const m = distinctDocumentNames([num("a", "LA-SH-1100452"), num("b", null)]);
  assert.deepEqual([m.get("a"), m.get("b")], ["Larkspur Shield (policy schedule 1 of 2)", "Larkspur Shield (policy schedule 2 of 2)"]);
  const same = distinctDocumentNames([num("a", "LA-SH-1100452"), num("b", "LA SH 1100452")]);
  assert.deepEqual([same.get("a"), same.get("b")], ["Larkspur Shield (policy schedule 1 of 2)", "Larkspur Shield (policy schedule 2 of 2)"]);
  const ends = distinctDocumentNames([num("a", "AA-0452"), num("b", "BB-0452")]);
  assert.deepEqual([ends.get("a"), ends.get("b")], ["Larkspur Shield (policy schedule 1 of 2)", "Larkspur Shield (policy schedule 2 of 2)"]);
});

test("an empty list and a one-document list are unchanged", () => {
  assert.equal(distinctDocumentNames([]).size, 0);
  assert.equal(distinctDocumentNames([doc("x", "Orion Saver", "policy_wording")]).get("x"), "Orion Saver");
});

test("the Coverage route names every listed document with the distinct names, and marks papers that hold no cover", () => {
  const route = readFileSync("app/api/benefit-table/route.ts", "utf8");
  // Only listed documents are compared (never a read one, nor a no-cover paper left off the "not shown" line) (TE2 #1066 LOW).
  assert.match(route, /const listed=documents\.filter\(d=>d\.state!=="read"&&!\(d\.state==="no_table"&&noCoverPaper\(d\.file\)\)\);/);
  assert.match(route, /const names=distinctDocumentNames\(listed\),nameOf=\(d:[^)]*\)=>names\.get\(d\.id\)\?\?documentName\(d\.file\);/);
  assert.equal((route.match(/documentName\(d\.file\)/g) ?? []).length, 1, "documentName only as the fallback for a document no list shows");
  assert.equal((route.match(/name:nameOf\(d\)/g) ?? []).length, 2, "the documents list and each person's reading list");
  assert.match(route, /const NO_COVER_PAPER=new Set\(\[\.\.\.NO_COVER_READING_ROLES,"claim_receipt","claim_form"\]\);/);
  assert.match(route, /\.\.\.\(noCoverPaper\(d\.file\)\?\{noCover:true as const\}:\{\}\)/);
  const page = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(page, /noTable=data\.documents\.filter\(d=>d\.state==="no_table"&&!d\.noCover\)/);
});

test("the papers that hold no cover include the renewal statement and receipts, never a schedule, certificate, wording or endorsement", async () => {
  const { NO_COVER_READING_ROLES } = await import("@/lib/documents/messy");
  for (const r of ["renewal_statement", "premium_receipt", "annual_statement", "insurer_letter"]) assert.ok(NO_COVER_READING_ROLES.includes(r), r);
  for (const r of ["personal_schedule", "certificate", "policy_wording", "product_summary", "endorsement", "rider"]) assert.ok(!NO_COVER_READING_ROLES.includes(r), r);
});
