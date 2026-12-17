/**
 * The Benefits page heads each document's benefits, and names each source, by the name Documents gives that document
 * ("Example General endorsement"), never by a made-up file name ("output_202609281146157.pdf"), and two documents that
 * share a name keep their own groups. Source checks plus the shared namer; no database, no network, no model.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

test("/api/benefits names documents with documentName, for benefits and for conditions", () => {
  const src = readFileSync("app/api/benefits/route.ts", "utf8");
  assert.doesNotMatch(src, /documentName:row\.original_filename/, "a raw file name is never a document's name");
  assert.doesNotMatch(src, /row\.document_product\?\?row\.original_filename/);
  assert.equal((src.match(/documentName\(\{product_name:row\.document_product,original_filename:row\.original_filename,insurer:row\.insurer,document_role:row\.document_role,policy_number:row\.document_policy_number\}\)/g) ?? []).length, 2);
});

test("the Benefits page keeps one group per document when documents share a name", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  for (const p of [page, readFileSync("app/operator/benefits/page.tsx", "utf8")]) assert.match(p, /const key=benefitGroupKey\(benefit\);/);
  for (const p of [page, readFileSync("app/operator/benefits/page.tsx", "utf8")]) assert.match(p, /<h2>\{groupHeading\(groups,product\)\}<\/h2>/);
});

test("two documents with the same name are headed 1 of 2 and 2 of 2; a unique name carries no number", async () => {
  const { groupHeading } = await import("@/lib/policies/group-heading");
  type Named = { productName: string | null; documentName: string };
  const wording: Named[] = [{ productName: null, documentName: "Example Life policy wording" }];
  const groups: [string, Named[]][] = [["doc:a", wording], ["doc:b", wording], ["Example Shield", [{ productName: "Example Shield", documentName: "x" }]]];
  assert.equal(groupHeading(groups, "doc:a"), "Example Life policy wording (1 of 2)");
  assert.equal(groupHeading(groups, "doc:b"), "Example Life policy wording (2 of 2)");
  assert.equal(groupHeading(groups, "Example Shield"), "Example Shield");
});

test("the names it gives", async () => {
  const { documentName } = await import("@/lib/policies/document-name");
  assert.equal(documentName({ product_name: null, original_filename: "output_202609281146157.pdf", insurer: "Example General Pte. Ltd.", document_role: "endorsement" }), "Example General endorsement");
  assert.equal(documentName({ product_name: null, original_filename: "817d6e8b-874f-4527-a45d-05e03adaf14c.pdf", insurer: "Example Life", document_role: "policy_wording" }), "Example Life policy wording");
  assert.equal(documentName({ product_name: "Example Shield", original_filename: "x.pdf" }), "Example Shield");
});

test("two insurers' rows under one plan name keep their own groups, each unnumbered; one insurer's plan keeps one group", async () => {
  const { benefitGroupKey, groupHeading } = await import("@/lib/policies/group-heading");
  const rows = [
    { productName: "Hospitalisation", insurer: "Example Travel", policyId: "t1", documentName: "Example Travel endorsement" },
    { productName: "Hospitalisation", insurer: "Example Group Life", policyId: "g1", documentName: "Example scheme summary" },
    { productName: "Example Scheme", insurer: "Example Group Life", policyId: "g1", documentName: "Example scheme summary" },
    { productName: "Example Scheme", insurer: "Example Group Life", policyId: "g2", documentName: "Example certificate" },
    { productName: null, insurer: "Example Travel", policyId: "t2", documentName: "Example Travel policy wording" },
  ];
  const map = new Map<string, typeof rows>();
  for (const r of rows) map.set(benefitGroupKey(r), [...(map.get(benefitGroupKey(r)) ?? []), r]);
  const groups = [...map.entries()];
  assert.equal(groups.length, 4);
  assert.deepEqual(groups.map(([, g]) => g.map((r) => r.policyId)), [["t1"], ["g1"], ["g1", "g2"], ["t2"]]);
  assert.deepEqual(groups.map(([k]) => groupHeading(groups, k)), ["Hospitalisation", "Hospitalisation", "Example Scheme", "Example Travel policy wording"]);
  // Same name and same insurer from two documents with no plan name are still numbered.
  const w = [{ productName: null, insurer: "Example Life", policyId: "a", documentName: "Example Life policy wording" }, { productName: null, insurer: "Example Life", policyId: "b", documentName: "Example Life policy wording" }];
  const g2 = w.map((r) => [benefitGroupKey(r), [r]] as [string, typeof w]);
  assert.deepEqual(g2.map(([k]) => groupHeading(g2, k)), ["Example Life policy wording (1 of 2)", "Example Life policy wording (2 of 2)"]);
  // With no insurer read (null or blank), two documents' "Hospitalisation" rows never share a group; one document's rows still do.
  const n = [
    { productName: "Hospitalisation", insurer: null, policyId: "x", documentName: "Example travel endorsement" },
    { productName: "Hospitalisation", insurer: "", policyId: "y", documentName: "Example scheme summary" },
    { productName: "Hospitalisation", insurer: "  ", policyId: "y", documentName: "Example scheme summary" },
  ];
  const m3 = new Map<string, typeof n>();
  for (const r of n) m3.set(benefitGroupKey(r), [...(m3.get(benefitGroupKey(r)) ?? []), r]);
  const g3 = [...m3.entries()];
  assert.deepEqual(g3.map(([, g]) => g.map((r) => r.policyId)), [["x"], ["y", "y"]]);
  assert.deepEqual(g3.map(([k]) => groupHeading(g3, k)), ["Hospitalisation (1 of 2)", "Hospitalisation (2 of 2)"]);
});

// Live tester 12 Dec: Schedule headed a group "1105 CD-594 COI_SAF", a filing code stored as the plan name.
test("a group whose plan name is a filing or system code is headed by its document's name", async () => {
  const { groupHeading } = await import("@/lib/policies/group-heading");
  type Named = { productName: string | null; documentName: string; insurer?: string | null };
  const row = (productName: string | null, documentName: string, insurer = "Example Life"): Named => ({ productName, documentName, insurer });
  const groups: [string, Named[]][] = [
    ["a", [row("1105 CD-594 COI_SAF", "Example Life certificate")]],
    ["b", [row("SGGRP_COI_APP", "Example Life policy schedule")]],
    ["c", [row("Example Shield Plan 3", "Example Life policy wording")]],
    ["d", [row("TX3 Protector 2025", "Example Life policy wording")]],
    ["e", [row("  ", "Example Life welcome letter")]],
  ];
  assert.deepEqual(groups.map(([k]) => groupHeading(groups, k)),
    ["Example Life certificate", "Example Life policy schedule", "Example Shield Plan 3", "TX3 Protector 2025", "Example Life welcome letter"]);
  // Two code-named groups whose documents share a name are still told apart.
  const twins: [string, Named[]][] = [["a", [row("1105 CD-594 COI_SAF", "Example Life certificate")]], ["b", [row("2207 CD-611 COI_SAF", "Example Life certificate")]]];
  assert.deepEqual(twins.map(([k]) => groupHeading(twins, k)), ["Example Life certificate (1 of 2)", "Example Life certificate (2 of 2)"]);
});

test("a document linked to no one asks the owner whose it is; a member, who cannot link it, is told plainly (TE2 #1062)", () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  // Every "Whose policy is this?" link sits behind canManageList, and members get words, not a link they cannot use.
  const links = page.match(/[^\n]{0,40}<Link className="text-link" href="\/">Whose policy is this\?/g) ?? [];
  assert.equal(links.length, 2);
  for (const l of links) assert.match(l, /canManageList\?<Link className="text-link" href="\/">Whose policy is this\?$/);
  assert.match(page, /Whose policy is this\? →<\/Link>:"Not linked to anyone yet"\}/);
  assert.match(page, /Whose policy is this\?<\/Link>:"not linked to anyone yet"\}/);
});

test("a condition's cover stored as a filing code is labelled by its document's name, as the group headings are (Live 17 Dec)", async () => {
  const page = readFileSync("app/schedule/page.tsx", "utf8");
  assert.match(page, /<small>\{condition\.cover\?\.trim\(\)&&!isCodeName\(condition\.cover\)\?condition\.cover:condition\.documentName\}/);
  const { isCodeName } = await import("@/lib/policies/document-name");
  assert.ok(isCodeName("1105 CD-594 COI_SAF") && !isCodeName("Harbour Critical Cover"));
});
