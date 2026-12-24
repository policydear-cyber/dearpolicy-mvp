/** A stored product that only names the kind of paper ("Certificate of Insurance") is no name: the document is named as if
 * it had none, and its policy takes the one scheme name its related papers print (live check 24 Dec).
 *   npx tsx scripts/policies/paper-type-name-test.ts */
import assert from "node:assert/strict";
import { documentName, isPaperTypeName } from "@/lib/policies/document-name";
import { buildContracts, type InventoryDocument } from "@/lib/policies/inventory";

let passed = 0;
const t = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { console.error("FAIL " + name); throw e; } };

t("paper-type names", () => {
  for (const n of ["Certificate of Insurance", "CERTIFICATE OF INSURANCE", "Certificate", "Policy Schedule", "Schedule", "Policy Document", "Insurance Certificate", "Cover Note", "Your Certificate of Insurance", "Schedule of Benefits", "Policy"]) assert.equal(isPaperTypeName(n), true, n);
  for (const n of ["Harbour Civil Service Group Insurance", "Travel Certificate Plus", "Shield Plan Certificate", "PRUShield", "Certificate of Insurance Part 2", "Group Term Life", null, ""]) assert.equal(isPaperTypeName(n), false, String(n));
});

t("documentName drops a paper-type product", () => {
  const n = documentName({ product_name: "Certificate of Insurance", original_filename: "cert.pdf", insurer: "Example Life Ltd", document_role: "certificate", policy_number: "G123456" });
  assert.notEqual(n, "Certificate of Insurance");
  assert.ok(!/^cert$/i.test(n) && n.startsWith("Example Life"), "insurer and kind, never the file name (TE2 on #1318): " + n);
  assert.equal(documentName({ product_name: "Harbour Civil Service Group Insurance", original_filename: "scan_0001.pdf", insurer: "Example Life Ltd", document_role: "certificate", policy_number: null }), "Harbour Civil Service Group Insurance");
});

t("a paper titled Cover Note is named a cover note whatever role it was filed under", () => {
  const named = (role: string | null, product = "Cover Note") => documentName({ product_name: product, original_filename: "scan_0002.pdf", insurer: "Osprey General Insurance Ltd", document_role: role, policy_number: "CN-118204" });
  for (const role of ["personal_schedule", "certificate", "policy_schedule", null]) assert.match(named(role), /^Osprey General Insurance cover note \(ending 8204\)$/, String(role));
  assert.match(named("personal_schedule", "COVER  NOTE"), /cover note/, "any case and spacing");
  // Other paper-type names keep the stored role's word, as before.
  assert.match(named("personal_schedule", "Certificate of Insurance"), /policy schedule/);
  assert.match(named("certificate", "Policy Schedule"), /certificate/);
  // A product that merely contains the words is a product name and is shown as it is.
  assert.equal(named("personal_schedule", "Motor Cover Note Plus"), "Motor Cover Note Plus");
});

const doc = (o: Partial<InventoryDocument>): InventoryDocument => ({ id: "d", insurer: "Example Life Ltd", product_name: null, policy_number: null, group_policy_number: "G123456", policy_type: null,
  document_role: "certificate", personal_coverage_confirmed: true, document_authority: 80, needs_review: false, processing_status: "ready", original_filename: "scan_0001.pdf",
  updated_at: "2026-01-01", effective_date: null, renewal_or_expiry_date: null, member_ids: ["p1"], products: [], header: "", page_total: 1, chunk_total: 1, ...o });
const people = [{ id: "p1", display_name: "Ava Reed" }] as Parameters<typeof buildContracts>[1];
const cert = doc({ id: "c1", product_name: "Certificate of Insurance" });
const summary = doc({ id: "s1", product_name: "Harbour Civil Service Group Insurance", document_role: "product_summary", personal_coverage_confirmed: false, document_authority: 20, member_ids: [] });

t("the policy takes the scheme name of its product summary (same group number)", () => {
  const [c] = buildContracts([cert, summary], people, []);
  assert.equal(c.name, "Harbour Civil Service Group Insurance");
});
t("two different scheme names among its papers: no guess", () => {
  const other = doc({ id: "s2", product_name: "Another Scheme", document_role: "product_summary", personal_coverage_confirmed: false, document_authority: 20, member_ids: [] });
  const [c] = buildContracts([cert, summary, other], people, []);
  assert.notEqual(c.name, "Harbour Civil Service Group Insurance");
  assert.notEqual(c.name, "Another Scheme");
  assert.notEqual(c.name, "Certificate of Insurance");
  assert.ok(c.name.startsWith("Example Life"), "insurer and kind, never the file name: " + c.name);
});
t("a policy with one paper of its own name and one paper-type paper keeps its own name (Critic on #1318)", () => {
  const cs = buildContracts([doc({ id: "c4", product_name: "Certificate of Insurance", policy_number: "P-778899", document_authority: 90 }), doc({ id: "c5", product_name: "Group Hospital Plan", policy_number: "P-778899" }), summary], people, []);
  assert.equal(cs.length, 1, "one policy");
  assert.notEqual(cs[0].name, "Harbour Civil Service Group Insurance");
});
t("a certificate with its own product name keeps it", () => {
  const [c] = buildContracts([doc({ id: "c3", product_name: "Group Hospital Plan" }), summary], people, []);
  assert.equal(c.name, "Group Hospital Plan");
});
t("a paper-type product with no role stored keeps the kind of paper it names, never 'document'", () => {
  const f = (product_name: string, document_role: string | null = null) => documentName({ product_name, original_filename: "scan.pdf", insurer: "Example Life Pte Ltd", document_role });
  assert.equal(f("Certificate"), "Example Life certificate");
  assert.equal(f("Certificate of Insurance"), "Example Life certificate");
  assert.equal(f("Policy Schedule"), "Example Life policy schedule");
  assert.equal(f("Cover Note"), "Example Life cover note");
  assert.equal(f("Policy Document"), "Example Life policy");
  assert.equal(f("Certificate of Insurance", "renewal_notice"), "Example Life renewal notice", "a stored role still names the kind");
  assert.equal(documentName({ product_name: "Certificate", original_filename: "scan.pdf", insurer: null, document_role: null }), "Certificate");
});
console.log(`paper-type name: ${passed} passed`);
