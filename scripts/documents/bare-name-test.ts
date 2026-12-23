/** A locked or unreadable document with no known name is not listed as "Document." in a sentence (TE2 round 76 #4):
 * namedList gives the names only when every one says something. Pure; no database, network or model.
 *   npm run -s documents:bare-name-test */
import assert from "node:assert/strict";
import { test } from "node:test";
import { isBareDocumentName, namedList } from "@/lib/documents/bare-name";
import { distinctDocumentNames, documentName } from "@/lib/policies/document-name";

const bare = { product_name: null, original_filename: "817d6e8b-874f-4527-9a1c-1f0e3b2c4d5e.pdf", insurer: null, document_role: null, policy_number: null };

test("the last-resort name is bare, alone or told apart from another", () => {
  assert.equal(documentName(bare), "Document");
  assert.equal(isBareDocumentName(documentName(bare)), true);
  const two = distinctDocumentNames([{ id: "a", file: bare }, { id: "b", file: { ...bare, original_filename: "2a1b3c4d-1111-2222-3333-444455556666.pdf" } }]);
  for (const n of two.values()) assert.equal(isBareDocumentName(n), true, n);
});
test("a name that says something is not bare", () => {
  for (const n of ["Locked Schedule", "Porto Seguro document", "Document (ending 4471)", "Policy document", "Documento de apólice", "Health Document"])
    assert.equal(isBareDocumentName(n), false, n);
});
test("namedList names every document, or none when one is bare", () => {
  assert.equal(namedList(["Locked Schedule"]), "Locked Schedule");
  assert.equal(namedList(["Locked Schedule", "Travel Plan"]), "Locked Schedule, Travel Plan");
  assert.equal(namedList(["Document"]), null);
  assert.equal(namedList(["Locked Schedule", "Document"]), null);
  assert.equal(namedList([]), null);
});
