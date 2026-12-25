/** Scripted tests: what the Documents page shows for policy folders (lib/policies/folder-view.ts). A folder's name comes
 * from the household, else its own schedule's product as read, else who it is for; a shared printed policy number only
 * suggests a grouping, for the people every document is linked to, and never across two people, two insurers, a short
 * number or documents already together. Made-up documents; no database.
 *   npm run -s policies:folder-view-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardFolderNames, folderShown, folderSuggestions, folderTitle, folderTitles, policyStarters, sameNumberSchedules, slotForRole, type FolderDoc, type FolderView } from "@/lib/policies/folder-view";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const d = (id: string, over: Partial<FolderDoc> = {}): FolderDoc => ({ id, product_name: null, insurer: null, policy_number: null, linked_people: [{ id: "jane" }], ...over });
const f = (over: Partial<FolderView> = {}): FolderView => ({ id: "f1", name: null, complete: false, people: [{ id: "jane", name: "Jane Doe" }], documents: [], ...over });
const map = (docs: FolderDoc[]) => new Map(docs.map((x) => [x.id, x]));

test("T1 the household's own name wins", () => assert.equal(folderTitle(f({ name: "Jane's CI" }), map([])), "Jane's CI"));
test("T2 else the schedule's product with its insurer, even when the wording was added first", () => {
  const docs = [d("w", { product_name: "General Wording", insurer: "Example Life" }), d("s", { product_name: "Shield Plan", insurer: "Example Life" })];
  assert.equal(folderTitle(f({ documents: [{ policyId: "w", slot: "wording" }, { policyId: "s", slot: "schedule" }] }), map(docs)), "Example Life Shield Plan");
});
test("T3 the insurer is not repeated when the product already names it", () => {
  assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: null }] }), map([d("s", { product_name: "Example Life Shield", insurer: "Example Life" })])), "Example Life Shield");
});
test("T4 nothing read yet (new uploads, or an unreadable photo): who it is for", () => {
  assert.equal(folderTitle(f({ documents: [{ policyId: "x", slot: "schedule" }], people: [{ id: "a", name: "Jane" }, { id: "b", name: "John" }] }), map([d("x")])), "Policy for Jane and John");
  assert.equal(folderTitle(f({ people: [] }), map([])), "Policy");
});

test("T5 a schedule whose product is a system code: the plain product name from another document in the folder", () => {
  const docs = [d("s", { product_name: "XXGRP_COI_APP", insurer: "Example Assurance Ltd" }), d("p", { product_name: "Harbour Group Insurance", insurer: "Example Assurance Ltd" })];
  assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }, { policyId: "p", slot: "other" }] }), map(docs)), "Example Assurance Harbour Group Insurance");
});
test("T6 only codes or file names as products: never shown; who it is for instead", () => {
  const docs = [d("s", { product_name: "POL_SCHED_V2" }), d("w", { product_name: "wording_final.pdf" }), d("x", { product_name: "Terms.pdf" }), d("y", { product_name: "scan.TIFF" })];
  assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }, { policyId: "w", slot: "wording" }, { policyId: "x", slot: null }, { policyId: "y", slot: null }] }), map(docs)), "Policy for Jane Doe");
});
test("T8 one-word codes without underscores are never a name; one-word plain names are", () => {
  for (const code of ["SGGRP-COI-APP", "PW9", "ABC123", "COI2026", "POL.SCHED.V2", "817d6e8b-874f-4527-9a3c-1f2e3d4c5b6a"])
    assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }] }), map([d("s", { product_name: code, insurer: "Example Life Ltd" })])), "Example Life policy for Jane Doe", code);
  for (const name of ["Eldershield", "MINDEF", "Kestrel-Care", "CareShield"])
    assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }] }), map([d("s", { product_name: name })])), name, name);
});
test("T7 the insurer's legal suffix is dropped, and not repeated when the product names it", () => {
  assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }] }), map([d("s", { product_name: "Shield Plan", insurer: "Example Life Pte. Ltd." })])), "Example Life Shield Plan");
  assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }] }), map([d("s", { product_name: "Example Life Shield", insurer: "Example Life Ltd" })])), "Example Life Shield");
});

test("T9 no plain product name: the insurer read from the folder's documents tells two policies apart", () => {
  const docs = [d("a", { product_name: "PW9", insurer: "Osprey Life Pte. Ltd." }), d("b", { product_name: "COI2026", insurer: "Plover Insurance" })];
  assert.equal(folderTitle(f({ documents: [{ policyId: "a", slot: "schedule" }] }), map(docs)), "Osprey Life policy for Jane Doe");
  assert.equal(folderTitle(f({ documents: [{ policyId: "b", slot: null }] }), map(docs)), "Plover Insurance policy for Jane Doe");
  assert.equal(folderTitle(f({ people: [], documents: [{ policyId: "b", slot: null }] }), map(docs)), "Plover Insurance policy");
});
test("T10 an insurer that is a code, a file name or only a legal suffix is never shown, beside a product or alone", () => {
  for (const insurer of ["EXA_INS_01", "insurer.pdf", "Ltd", "Pte. Ltd."]) {
    assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }] }), map([d("s", { product_name: "Harbour Shield", insurer })])), "Harbour Shield", insurer);
    assert.equal(folderTitle(f({ documents: [{ policyId: "s", slot: "schedule" }] }), map([d("s", { product_name: "PW9", insurer })])), "Policy for Jane Doe", insurer);
  }
});
test("S1 two documents with the same number (spaces and dashes aside), both Jane's: suggested for Jane", () => {
  const s = folderSuggestions([d("a", { policy_number: "AB-123 456" }), d("b", { policy_number: "ab123456" }), d("c")], []);
  assert.deepEqual(s, [{ policyNumber: "AB-123 456", policyIds: ["a", "b"], personIds: ["jane"] }]);
});
test("S2 the same number on Jane's and John's documents: nothing suggested (never across people)", () => {
  assert.deepEqual(folderSuggestions([d("a", { policy_number: "AB123456" }), d("b", { policy_number: "AB123456", linked_people: [{ id: "john" }] })], []), []);
});
test("S3 a link only by plan match does not count as the person's", () => {
  assert.deepEqual(folderSuggestions([d("a", { policy_number: "AB123456" }), d("b", { policy_number: "AB123456", linked_people: [{ id: "jane", source: "scheme_reference_match" }] })], []), []);
});
test("S4 two insurers print the same number: nothing suggested", () => {
  assert.deepEqual(folderSuggestions([d("a", { policy_number: "AB123456", insurer: "One" }), d("b", { policy_number: "AB123456", insurer: "Two" })], []), []);
});
test("S4b one insurer printed two ways (Pte Ltd / Pte. Ltd.): still suggested", () => {
  const s = folderSuggestions([d("a", { policy_number: "AB123456", insurer: "Example Singapore Pte Ltd" }), d("b", { policy_number: "AB123456", insurer: "Example Singapore Pte. Ltd." })], []);
  assert.equal(s.length, 1);
});
test("S5 a short number (under 5 letters and digits): nothing suggested", () => {
  assert.deepEqual(folderSuggestions([d("a", { policy_number: "12-3" }), d("b", { policy_number: "123" })], []), []);
});
test("S6 already together in one folder: not suggested again; in two folders: still suggested", () => {
  const docs = [d("a", { policy_number: "AB123456" }), d("b", { policy_number: "AB123456" })];
  assert.deepEqual(folderSuggestions(docs, [f({ documents: [{ policyId: "a", slot: null }, { policyId: "b", slot: null }] })]), []);
  assert.equal(folderSuggestions(docs, [f({ documents: [{ policyId: "a", slot: null }] }), f({ id: "f2", documents: [{ policyId: "b", slot: null }] })]).length, 1);
});
test("S6b a receipt or statement of a policy that already has its folder: no 'Make them one policy?' (TE2 round 148 #3)", () => {
  const schedule = d("s", { policy_number: "CL-IS-70033418", insurer: "Curlew Life", document_role: "personal_schedule" });
  const folder = f({ documents: [{ policyId: "s", slot: "schedule" }] });
  // A letter, claim paper or bill about the policy is the same (TE2 round 151 #3).
  for (const role of ["premium_receipt", "annual_statement", "claim_receipt", "insurer_letter", "welcome_letter", "claim_decision", "claim_form", "medical_bill"]) {
    const paper = d("r", { policy_number: "CL IS 70033418", insurer: "Curlew Life", document_role: role });
    assert.deepEqual(folderSuggestions([schedule, paper], [folder]), [], role);
    assert.deepEqual(sameNumberSchedules(folder, [schedule, paper], [folder]), [], role + ": nor offered into the folder (one a year would be)");
  }
  // CONTROL: with no folder yet, the two are still offered as one policy.
  assert.equal(folderSuggestions([schedule, d("r", { policy_number: "CL IS 70033418", insurer: "Curlew Life", document_role: "premium_receipt" })], []).length, 1);
  // CONTROL: a rider or a wording of that number outside the folder is still suggested, alone or beside a receipt.
  for (const role of ["rider", "policy_wording", null]) {
    const other = d("o", { policy_number: "CL-IS-70033418", insurer: "Curlew Life", document_role: role });
    assert.equal(folderSuggestions([schedule, other], [folder]).length, 1, String(role));
    assert.equal(folderSuggestions([schedule, other, d("r", { policy_number: "CL-IS-70033418", insurer: "Curlew Life", document_role: "premium_receipt" })], [folder]).length, 1, String(role) + " beside a receipt");
  }
});
test("S7 a document linked to nobody: nothing suggested", () => {
  assert.deepEqual(folderSuggestions([d("a", { policy_number: "AB123456", linked_people: [] }), d("b", { policy_number: "AB123456" })], []), []);
});

const sch = (id: string, over: Partial<FolderDoc> = {}) => d(id, { document_role: "personal_schedule", ...over });
test("P1 every schedule or certificate in no folder starts its own policy, for its own people", () => {
  const s = policyStarters([sch("a"), d("c", { document_role: "certificate", linked_people: [{ id: "jane" }, { id: "john" }] }), d("w", { document_role: "policy_wording" })], []);
  assert.deepEqual(s, [
    { scheduleId: "a", personIds: ["jane"], documents: [{ policyId: "a", slot: "schedule" }] },
    { scheduleId: "c", personIds: ["jane", "john"], documents: [{ policyId: "c", slot: "schedule" }] },
  ]);
});
test("P2 a same-number receipt from the same insurer (printed Pte Ltd / Pte. Ltd.) for the same person joins its schedule", () => {
  const s = policyStarters([sch("a", { policy_number: "26-0001 877", insurer: "Example Singapore Pte Ltd" }), d("r", { document_role: "premium_receipt", policy_number: "260001877", insurer: "Example Singapore Pte. Ltd." })], []);
  assert.deepEqual(s, [{ scheduleId: "a", personIds: ["jane"], documents: [{ policyId: "a", slot: "schedule" }, { policyId: "r", slot: "other" }] }]);
});
test("P3 never across people, insurers or a plan match; a short number joins nothing", () => {
  const docs = [sch("a", { policy_number: "AB123456", insurer: "One" }),
    d("john", { policy_number: "AB123456", insurer: "One", linked_people: [{ id: "john" }] }),
    d("other", { policy_number: "AB123456", insurer: "Two" }),
    d("plan", { policy_number: "AB123456", insurer: "One", linked_people: [{ id: "jane", source: "scheme_reference_match" }] }),
    sch("s", { policy_number: "12-3" }), d("t", { policy_number: "123" })];
  const s = policyStarters(docs, []);
  assert.deepEqual(s.map((x) => x.documents.map((y) => y.policyId)), [["a"], ["s"]]);
});
test("P4 a schedule already in a folder, linked to nobody, linked only by plan match, or not read yet starts nothing", () => {
  const docs = [sch("filed"), sch("nobody", { linked_people: [] }), sch("plan", { linked_people: [{ id: "jane", source: "scheme_reference_match" }] }), d("reading", { document_role: null })];
  assert.deepEqual(policyStarters(docs, [f({ documents: [{ policyId: "filed", slot: null }] })]), []);
});
test("P5 a joint schedule keeps both people; a same-number document of only one of them stays out", () => {
  const docs = [sch("a", { policy_number: "AB123456", linked_people: [{ id: "jane" }, { id: "john" }] }),
    d("j", { policy_number: "AB123456", linked_people: [{ id: "jane" }] }), d("both", { policy_number: "AB123456", linked_people: [{ id: "john" }, { id: "jane" }] })];
  assert.deepEqual(policyStarters(docs, []), [{ scheduleId: "a", personIds: ["jane", "john"], documents: [{ policyId: "a", slot: "schedule" }, { policyId: "both", slot: "other" }] }]);
});
test("P5b a document already made into a folder, or taken out of one, neither starts nor joins one", () => {
  const docs = [sch("a", { policy_number: "AB123456" }), d("r", { policy_number: "AB123456" }), sch("gone")];
  assert.deepEqual(policyStarters(docs, [], new Set(["r", "gone"])), [{ scheduleId: "a", personIds: ["jane"], documents: [{ policyId: "a", slot: "schedule" }] }]);
});
test("P5c a newer copy of a schedule in a folder starts no second folder (the folder offers it as Add it)", () => {
  assert.deepEqual(policyStarters([sch("new")], [f({ documents: [], replacements: [{ policyId: "old", slot: "schedule", by: "new" }] })]), []);
});
test("P6 two schedules with one number (a renewal) make one policy, not two", () => {
  const s = policyStarters([sch("a", { policy_number: "AB123456" }), sch("b", { policy_number: "AB123456" })], []);
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].documents.map((x) => x.policyId), ["a", "b"]);
});
test("P7 slots from what was read: schedule, wording, rider, else other", () => {
  assert.deepEqual(["certificate", "policy_wording", "endorsement", "premium_receipt", null].map(slotForRole), ["schedule", "wording", "rider", "other", "other"]);
});

test("F1 a folder never shows a document's file name (DC: no file names in what a household reads)", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  const uses = src.split("\n").filter((l) => l.includes("original_filename") && !/^\s*original_filename: string;/.test(l));
  assert.deepEqual(uses, []);
});
test("F2 a household with no document and no folder is not shown the section: it appears with the first document", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.ok(src.includes("if (!documents.length && !folders.length && !creating && !notice) return null;"));
  // After every hook and after the loading guard, so the list still loads and an existing folder still shows.
  assert.ok(src.indexOf("if (!ready) return null;") < src.indexOf("if (!documents.length && !folders.length"));
  assert.ok(src.indexOf("if (!documents.length && !folders.length") < src.indexOf('data-testid="policy-folders"'));
});
test("C1 a card names its folders, but not an unnamed folder of that document alone (it would repeat the card's title)", () => {
  const t = (x: FolderView) => x.name ?? `auto-${x.id}`;
  const alone = f({ id: "a", documents: [{ policyId: "s1", slot: "schedule" }] });
  const pair = f({ id: "b", documents: [{ policyId: "s2", slot: "schedule" }, { policyId: "w2", slot: "wording" }] });
  const namedAlone = f({ id: "c", name: "Mum's hospital plan", documents: [{ policyId: "s3", slot: "schedule" }] });
  const empty = f({ id: "d", documents: [] });
  assert.deepEqual(cardFolderNames([alone, pair, namedAlone, empty], t), { s2: ["auto-b"], w2: ["auto-b"], s3: ["Mum's hospital plan"] });
  // A document in two folders: the unnamed folder of it alone is dropped, the other kept.
  assert.deepEqual(cardFolderNames([f({ id: "x", documents: [{ policyId: "w", slot: "wording" }] }), f({ id: "y", documents: [{ policyId: "w", slot: "wording" }, { policyId: "s", slot: "schedule" }] })], t), { w: ["auto-y"], s: ["auto-y"] });
});
test("C3 a folder name of only spaces is no name: titled from its documents, and left off a lone document's card", () => {
  const t = (x: FolderView) => x.name?.trim() || `auto-${x.id}`;
  assert.deepEqual(cardFolderNames([f({ id: "a", name: "   ", documents: [{ policyId: "s1", slot: "schedule" }] })], t), {});
  assert.deepEqual(cardFolderNames([f({ id: "b", name: " Mum's plan ", documents: [{ policyId: "s2", slot: "schedule" }] })], t), { s2: ["Mum's plan"] });
  const docs = new Map<string, FolderDoc>([["s3", { id: "s3", product_name: "Shield Plan", insurer: "Osprey Life" } as FolderDoc]]);
  assert.equal(folderTitle(f({ name: "  ", documents: [{ policyId: "s3", slot: "schedule" }] }), docs), folderTitle(f({ name: null, documents: [{ policyId: "s3", slot: "schedule" }] }), docs));
  assert.equal(folderTitle(f({ name: "  Mum's plan ", documents: [] }), docs), "Mum's plan");
});
test("C2 the Documents page takes its card folder line from cardFolderNames", () => {
  const src = readFileSync("app/policies/page.tsx", "utf8");
  assert.ok(src.includes("setFolderNames(cardFolderNames(folders, title));"));
});
test("F3 folders are read again when a document joins or leaves the library, not on every status poll", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.match(src, /const docIds = useMemo\(\(\) => documents\.map\(\(d\) => d\.id\)\.sort\(\)\.join\(","\), \[documents\]\);/);
  assert.match(src, /useEffect\(\(\) => \{ void load\(\); \}, \[load, docIds\]\);/);
});
test("R1 a renewal of a policy already in a folder: offered on that folder, starts no second folder, no 'Make them one' prompt (TE2 round 34)", () => {
  const old = d("old", { policy_number: "SYN-SG-28001", insurer: "Harbourline Assurance", document_role: "personal_schedule" });
  const renewal = d("new", { policy_number: "SYN SG 28001", insurer: "Harbourline Assurance Pte. Ltd.", document_role: "personal_schedule" });
  const folder = f({ documents: [{ policyId: "old", slot: "schedule" }] });
  assert.deepEqual(sameNumberSchedules(folder, [old, renewal], [folder]).map((x) => x.id), ["new"]);
  assert.deepEqual(policyStarters([old, renewal], [folder]), []);
  assert.deepEqual(folderSuggestions([old, renewal], [folder]), []);
});
test("R2 never offered: another insurer, another person, a short or different number, not a schedule, filed, or taken out", () => {
  const old = d("old", { policy_number: "SYN-SG-28001", insurer: "Harbourline Assurance", document_role: "personal_schedule" });
  const folder = f({ documents: [{ policyId: "old", slot: "schedule" }] });
  const offer = (x: FolderDoc, folders: FolderView[] = [folder], handled = new Set<string>()) => sameNumberSchedules(folder, [old, x], folders, handled).map((y) => y.id);
  assert.deepEqual(offer(d("a", { policy_number: "SYN-SG-28001", insurer: "Osprey Life", document_role: "personal_schedule" })), []);
  assert.deepEqual(offer(d("b", { policy_number: "SYN-SG-28001", document_role: "personal_schedule", linked_people: [{ id: "john" }] })), []);
  assert.deepEqual(offer(d("c", { policy_number: "SYN-SG-28002", document_role: "personal_schedule" })), []);
  assert.deepEqual(offer(d("e", { policy_number: "SYN-SG-28001", document_role: "policy_wording" })), []);
  assert.deepEqual(offer(d("g", { policy_number: "SYN-SG-28001", document_role: "personal_schedule", linked_people: [{ id: "jane", source: "scheme_reference_match" }] })), []);
  const h = d("h", { policy_number: "SYN-SG-28001", document_role: "personal_schedule" });
  assert.deepEqual(offer(h, [folder, f({ id: "f2", documents: [{ policyId: "h", slot: "schedule" }] })]), []);
  assert.deepEqual(offer(h, [folder], new Set(["h"])), []);
  const shortOld = d("so", { policy_number: "1234", document_role: "personal_schedule" });
  assert.deepEqual(sameNumberSchedules(f({ documents: [{ policyId: "so", slot: "schedule" }] }), [shortOld, d("sn", { policy_number: "1234", document_role: "personal_schedule" })], []), []);
  // A schedule the household took out of a folder is never offered, nor started again.
  assert.equal(policyStarters([old, h], [folder], new Set(["h"])).length, 0);
});
test("R3 a joint folder: offered only when the renewal is linked to everyone the folder is for", () => {
  const old = d("old", { policy_number: "JOINT-0001", document_role: "certificate", linked_people: [{ id: "jane" }, { id: "john" }] });
  const folder = f({ people: [{ id: "jane", name: "Jane" }, { id: "john", name: "John" }], documents: [{ policyId: "old", slot: "schedule" }] });
  assert.deepEqual(sameNumberSchedules(folder, [old, d("one", { policy_number: "JOINT-0001", document_role: "certificate" })], [folder]), []);
  assert.deepEqual(sameNumberSchedules(folder, [old, d("both", { policy_number: "JOINT-0001", document_role: "certificate", linked_people: [{ id: "jane" }, { id: "john" }] })], [folder]).map((x) => x.id), ["both"]);
});
test("R5 a renewal notice or an endorsement uploaded after the folder was made is offered on it; a receipt is not (TE2 round 57 #1)", () => {
  const old = d("old", { policy_number: "NHA-7781203", insurer: "Garuda Assurance", document_role: "personal_schedule" });
  const folder = f({ documents: [{ policyId: "old", slot: "schedule" }] });
  const offer = (x: FolderDoc) => sameNumberSchedules(folder, [old, x], [folder]).map((y) => y.id);
  assert.deepEqual(offer(d("n", { policy_number: "NHA 7781203", insurer: "Garuda Assurance", document_role: "renewal_statement" })), ["n"]);
  assert.deepEqual(offer(d("n2", { policy_number: "NHA-7781203", document_role: "renewal_notice" })), ["n2"]);
  assert.deepEqual(offer(d("e", { policy_number: "NHA-7781203", document_role: "endorsement" })), ["e"]);
  assert.equal(slotForRole("renewal_statement"), "other"); assert.equal(slotForRole("endorsement"), "rider");
  // Never: a receipt or statement of account (one a year), another insurer's or person's notice, another number.
  assert.deepEqual(offer(d("r", { policy_number: "NHA-7781203", document_role: "premium_receipt" })), []);
  assert.deepEqual(offer(d("a", { policy_number: "NHA-7781203", document_role: "annual_statement" })), []);
  assert.deepEqual(offer(d("o", { policy_number: "NHA-7781203", insurer: "Osprey Life", document_role: "renewal_statement" })), []);
  assert.deepEqual(offer(d("p", { policy_number: "NHA-7781203", document_role: "renewal_statement", linked_people: [{ id: "john" }] })), []);
  assert.deepEqual(offer(d("x", { policy_number: "NHA-7781299", document_role: "renewal_statement" })), []);
  // It starts no folder of its own and no "Make them one" prompt.
  const notice = d("n", { policy_number: "NHA-7781203", document_role: "renewal_statement" });
  assert.deepEqual(policyStarters([old, notice], [folder]), []);
  assert.deepEqual(folderSuggestions([old, notice], [folder]), []);
});
test("R6 an endorsement adding a newborn names only the newborn: offered on number and insurer (TE2 round 134 #1)", () => {
  const old = d("old", { policy_number: "MCM-4400128", insurer: "Example Life Ltd", document_role: "personal_schedule" });
  const folder = f({ documents: [{ policyId: "old", slot: "schedule" }] });
  const offer = (x: FolderDoc) => sameNumberSchedules(folder, [old, x], [folder]).map((y) => y.id);
  assert.deepEqual(offer(d("nb", { policy_number: "MCM 4400128", insurer: "Example Life Ltd", document_role: "endorsement", linked_people: [{ id: "baby" }] })), ["nb"]);
  assert.deepEqual(offer(d("nb0", { policy_number: "MCM-4400128", insurer: "Example Life", document_role: "endorsement", linked_people: [] })), ["nb0"]);
  // Never: an endorsement with no insurer printed, another insurer's, another number, or a renewal notice for someone else.
  assert.deepEqual(offer(d("ni", { policy_number: "MCM-4400128", document_role: "endorsement", linked_people: [{ id: "baby" }] })), []);
  assert.deepEqual(offer(d("oi", { policy_number: "MCM-4400128", insurer: "Osprey Life", document_role: "endorsement", linked_people: [{ id: "baby" }] })), []);
  assert.deepEqual(offer(d("on", { policy_number: "MCM-4400199", insurer: "Example Life Ltd", document_role: "endorsement", linked_people: [{ id: "baby" }] })), []);
  assert.deepEqual(offer(d("rn", { policy_number: "MCM-4400128", insurer: "Example Life Ltd", document_role: "renewal_notice", linked_people: [{ id: "baby" }] })), []);
  // A folder whose documents print no insurer offers it only by the people rule, as before.
  const bare = d("bare", { policy_number: "MCM-4400128", document_role: "personal_schedule" });
  const bareFolder = f({ documents: [{ policyId: "bare", slot: "schedule" }] });
  assert.deepEqual(sameNumberSchedules(bareFolder, [bare, d("nb2", { policy_number: "MCM-4400128", insurer: "Example Life Ltd", document_role: "endorsement", linked_people: [{ id: "baby" }] })], [bareFolder]), []);
});
test("R4 the folder card offers it with Add it, into the slot for its kind; the suggestion row knows what was taken out", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.ok(src.includes('sameNumberSchedules(folder, documents, allFolders, handled).map((d) => <div className="folder-suggestion" key={d.id} data-testid="folder-same-number">'));
  assert.ok(src.includes('patch({ add: [{ policyId: d.id, slot: slotForRole(d.document_role) }] }'));
  assert.ok(src.includes("folderSuggestions(documents, folders, auto.handled)"));
});
test("R5 the earlier schedule in a folder says it was replaced, and the offer names the later one as later (TE2 round 35)", () => {
  const src = readFileSync("components/policy-folders.tsx", "utf8");
  assert.ok(src.includes('{read.tone === "ready" && doc.replaced_by_later && <small className="folder-doc-state" data-testid="folder-doc-replaced">'));
  assert.ok(src.includes("Replaced by a later schedule</small>"));
  assert.ok(src.includes("!d.replaced_by_later && folder.documents.some((x) => docs.get(x.policyId)?.replaced_by_later) ? <>A later schedule of this policy, {name(d)}, is on file. Add it here?</>"));
  // The page's documents carry the flag the server sets (lib/policies/replaced-schedules.ts).
  assert.ok(readFileSync("app/api/policies/route.ts", "utf8").includes("replaced_by_later: true"));
});
test("T-gone a folder emptied by deletions or a later schedule, never named, offering nothing, is not listed (TE2 round 103 #1)", () => {
  assert.equal(folderShown(f({ gone: 1 })), false, "its only schedule was replaced");
  assert.equal(folderShown(f({ people: [], gone: 1 })), false, "its policy and its person were deleted");
  assert.equal(folderShown(f({ people: [], gone: 0 })), false, "nothing left at all");
  assert.equal(folderShown(f({ gone: 0 })), true, "a new folder with its person chosen and no documents yet");
  assert.equal(folderShown(f({ gone: 1, name: "Jane's CI" })), true, "the household named it");
  assert.equal(folderShown(f({ gone: 1, replacements: [{ policyId: "old", slot: "schedule", by: "new" }] })), true, "it offers the newer copy to add");
  assert.equal(folderShown(f({ gone: 3, documents: [{ policyId: "s", slot: "schedule" }] })), true, "it still holds a document");
  assert.match(readFileSync("components/policy-folders.tsx", "utf8"), /setFolders\(\(r\?\.folders \?\? \[\]\)\.filter\(folderShown\)\)/);
});
test("two of one person's folders with the same title carry their own policy numbers; a named one and another person's do not (TE2 round 153 #3)", () => {
  const docs = map([d("a", { product_name: "Osprey Accident Plan", policy_number: "OA-1001" }), d("b", { product_name: "Osprey Accident Plan", policy_number: "OA-2002" }), d("c", { product_name: "Osprey Accident Plan", policy_number: "OA-3003" }), d("e", { product_name: "Osprey Accident Plan" })]);
  const one = (id: string, doc: string, over: Partial<FolderView> = {}) => f({ id, documents: [{ policyId: doc, slot: "schedule" }], ...over });
  const titles = (fs: FolderView[]) => [...folderTitles(fs, docs).values()];
  assert.deepEqual(titles([one("1", "a"), one("2", "b")]), ["Osprey Accident Plan, policy OA-1001", "Osprey Accident Plan, policy OA-2002"]);
  assert.deepEqual(titles([one("1", "a"), one("2", "b", { people: [{ id: "tom", name: "Tom Doe" }] })]), ["Osprey Accident Plan", "Osprey Accident Plan"], "the cards already say who each is for");
  assert.deepEqual(titles([one("1", "a"), one("2", "b", { name: "Osprey Accident Plan" })]), ["Osprey Accident Plan", "Osprey Accident Plan"], "the household's own name is kept");
  assert.deepEqual(titles([one("1", "a"), one("2", "e")]), ["Osprey Accident Plan", "Osprey Accident Plan"], "no number on one: not told apart by a guess");
  assert.deepEqual(titles([one("1", "a")]), ["Osprey Accident Plan"]);
});
if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
console.log(`folder-view: ${passed} passed, 0 failed`);
