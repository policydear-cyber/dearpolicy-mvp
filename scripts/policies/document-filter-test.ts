/** Documents page filters (app/policies/page.tsx): "Personal policies" holds every document about the household's own cover
 * or account, "Product info" only general product documents nobody in the household is linked to. Any insurer, any
 * market: the rule reads the stored role, the reading's personal-cover flag and the people linked, never names.
 * Made-up rows only. Pure: no database, no network, no model.
 *   node --import tsx scripts/policies/document-filter-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorityLabel, cardKindLabel, coverageSavedNotice, documentFilter, documentRoleLabel, forMember, isOwnDocument, plainAuthority, readAsPolicyDocument, unclaimedRowDetail } from "@/lib/policies/document-filter";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

type Row = Parameters<typeof isOwnDocument>[0] & { linked_people: { source: string }[] };
const doc = (o: Partial<Row>): Row => ({ personal_coverage_confirmed: false, document_role: "policy_wording", linked_people: [], ...o });
const chosen = [{ source: "user_declared" }], schemeOnly = [{ source: "scheme_reference_match" }];

test("a confirmed schedule or certificate is the household's own", () => {
  assert.ok(isOwnDocument(doc({ personal_coverage_confirmed: true, document_role: "personal_schedule" })));
  assert.ok(isOwnDocument(doc({ personal_coverage_confirmed: true, document_role: "certificate" })));
});
test("a schedule read in part, not confirmed, is their own, linked or not", () => {
  for (const linked_people of [[], chosen]) assert.ok(isOwnDocument(doc({ document_role: "personal_schedule", linked_people })));
});
test("a brochure, wording or illustration linked to someone (chosen, or a name it prints) is still Product info", () => {
  for (const role of ["policy_illustration", "product_summary", "policy_wording", "brochure"]) for (const source of ["user_declared", "upload_hint", "ai_name_match"]) assert.ok(!isOwnDocument(doc({ document_role: role, linked_people: [{ source }] })), `${role}/${source}`);
});
test("receipts, renewals, statements, letters and endorsements are about their own account", () => {
  for (const role of ["premium_receipt", "renewal_statement", "annual_statement", "insurer_letter", "claim_decision", "endorsement", "welcome_letter", "medical_bill"]) assert.ok(isOwnDocument(doc({ document_role: role })), role);
});
test("a clinic's bill is counted only under All, never as one of the household's policies (TE2 round 200 #2)", () => {
  assert.equal(documentFilter({ ...doc({ document_role: "medical_bill", linked_people: chosen }), processing_status: "processed" }), null);
  assert.equal(documentFilter({ ...doc({ document_role: "premium_receipt", linked_people: chosen }), processing_status: "processed" }), "personal");
  assert.equal(documentFilter({ ...doc({ document_role: "claim_decision", linked_people: chosen }), processing_status: "processed" }), "personal");
});
test("a file whose kind is not known stays with their own documents", () => {
  assert.ok(isOwnDocument(doc({ document_role: null })));
  assert.ok(isOwnDocument(doc({ document_role: "unknown" })));
});
test("a card's kind and badge never say the same words twice", () => {
  assert.equal(cardKindLabel("Policy wording", "Product info"), "Policy wording");
  assert.equal(cardKindLabel("Brochure", "Product info"), "Brochure");
  assert.equal(cardKindLabel("Policy wording", "Your document"), "Policy wording");
  assert.equal(cardKindLabel("Product info", "Product info"), null);
});

test("general product documents with nobody linked are Product info", () => {
  for (const role of ["policy_wording", "product_summary", "benefit_guide", "brochure", "policy_illustration", "claim_form"]) assert.ok(!isOwnDocument(doc({ document_role: role })), role);
});
test("a wording whose reading confirmed the household's cover is their own, even with nobody linked yet", () => {
  assert.ok(isOwnDocument(doc({ personal_coverage_confirmed: true, document_role: "policy_wording" })));
  assert.ok(isOwnDocument(doc({ personal_coverage_confirmed: true, document_role: "product_summary", linked_people: schemeOnly })));
});
test("a wording used only as matching wording for someone's plan is still Product info", () => {
  assert.ok(!isOwnDocument(doc({ document_role: "policy_wording", linked_people: schemeOnly })));
});

test("the badge always agrees with the filter the card sits under", () => {
  const card = (o: Partial<Row> & { document_authority_label?: string | null }) => ({ document_authority_label: null, ...doc(o), ...o });
  assert.equal(authorityLabel(card({ document_role: "brochure", document_authority_label: "Reference information" })), "Product info");
  assert.equal(authorityLabel(card({ document_role: "policy_wording", document_authority_label: "Contract wording", linked_people: chosen })), "Product info");
  assert.equal(plainAuthority("Personal proof"), "Personal policy");
  assert.equal(plainAuthority("Personal amendment"), "A change to your policy");
  assert.equal(plainAuthority("Current account record"), "A statement or receipt from your insurer");
  assert.equal(plainAuthority("Contract wording"), "Policy wording");
  assert.equal(plainAuthority("Reference information"), "General information");
  assert.equal(plainAuthority(42), null);
  assert.equal(plainAuthority("Supporting document"), "Supporting document");
  assert.equal(plainAuthority(null), null);
  assert.equal(authorityLabel(card({ document_role: "personal_schedule", document_authority_label: "Supporting document", linked_people: chosen })), "Linked to your cover");
  assert.equal(authorityLabel(card({ document_role: "personal_schedule", personal_coverage_confirmed: true, document_authority_label: "Personal proof" })), "Personal policy");
  assert.equal(authorityLabel(card({ document_role: "premium_receipt", document_authority_label: "Current account record" })), "A statement or receipt from your insurer", "the card says it in the Details panel's plain words");
  assert.equal(authorityLabel(card({ document_role: "endorsement", personal_coverage_confirmed: true, document_authority_label: "Personal amendment" })), "A change to your policy");
  assert.equal(authorityLabel(card({ document_role: null })), "Your document");
  for (const role of ["policy_wording", "brochure", "premium_receipt", "personal_schedule", null]) for (const linked_people of [[], chosen, schemeOnly]) for (const label of [null, "Reference", "Contract wording", "Supporting document"]) {
    const c = card({ document_role: role, linked_people, document_authority_label: label });
    assert.equal(authorityLabel(c) === "Product info", !isOwnDocument(c), `${role}/${label}/${linked_people.map((l) => l.source)}`);
  }
});
test("a pack filed as a letter whose reading found a cover is never called Correspondence; nothing else is renamed", () => {
  const card = (o: Partial<Row> & { document_authority_label?: string | null; reading_policy?: boolean | null }) => ({ document_authority_label: null, ...doc(o), ...o });
  assert.ok(readAsPolicyDocument({ document_role: "insurer_letter", reading_policy: true }));
  for (const linked_people of [[], chosen]) assert.notEqual(authorityLabel(card({ document_role: "insurer_letter", document_authority_label: "Correspondence", reading_policy: true, linked_people })), "Correspondence");
  assert.equal(authorityLabel(card({ document_role: "insurer_letter", document_authority_label: "Correspondence", reading_policy: true, linked_people: chosen })), "Linked to your cover");
  // A letter whose reading does not qualify keeps its label.
  for (const reading_policy of [false, null, undefined]) assert.equal(authorityLabel(card({ document_role: "insurer_letter", document_authority_label: "Correspondence", reading_policy, linked_people: chosen })), "Correspondence");
  // Only a letter can be a pack's cover letter: a claim decision, bill, screenshot or notes is never renamed, nor any other role.
  for (const role of ["claim_decision", "medical_bill", "app_screenshot", "personal_notes", "policy_wording", null]) assert.ok(!readAsPolicyDocument({ document_role: role, reading_policy: true }), String(role));
});
test("'Needs a look' lists the documents the fold never hides, less ones still being read, and is offered only when there are some", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  // One rule for both: a card that cannot fold needs a look, unless it is only still being read.
  assert.match(page, /const needsALook = \(p: Policy\) => !isProcessing\(p\) && !foldable\(p, family, notFamily, planChoice, !!benefitReading\[p\.id\]\) && !onlyBenefitsReading\(p\);/);
  // Its benefits being read is the card's only open item: not counted (round 12). Anything else open still counts.
  assert.match(page, /const onlyBenefitsReading = \(p: Policy\) => benefitsBeingRead\(p\) && foldable\(\{ \.\.\.p, needs_review: !!p\.needs_review && reviewNotes\(p\.review_reason\)\.some\(\(note\) => note\.key !== BENEFITS_NOTE_KEY\) \}, family, notFamily, planChoice, false\);/);
  assert.match(page, /splitAfter\(shown, DOCUMENTS_SHOWN_FIRST, \(p\) => !foldable\(p, family, notFamily, planChoice, !!benefitReading\[p\.id\]\)/);
  assert.match(page, /const attentionCount = forPerson\.filter\(needsALook\)\.length;/);
  // The filter falls back to everything when nothing is left in it: never an empty list under an active pill.
  assert.match(page, /const chosenEmpty = filter !== "all" && counts\[filter\] === 0;\n  const view: Filter = chosenEmpty \? "all" : filter;/);
  assert.match(page, /view === "attention" && needsALook\(p\)/);
  // The stored choice is reset too: the filter never comes back by itself when a document needs a look later.
  assert.match(page, /useEffect\(\(\) => \{ if \(chosenEmpty\) setFilter\("all"\); \}, \[chosenEmpty\]\);/);
  // A filter with nothing in it is not offered: no "Product info 0" (TE2 round 63).
  assert.match(page, /\{counts\.personal > 0 && <button className=\{view === "personal"/);
  assert.match(page, /\{counts\.reference > 0 && <button className=\{view === "reference"/);
  assert.match(page, /\{counts\.attention > 0 && <button/);
  assert.match(page, /\{counts\.attention > 0 && <button className=\{view === "attention" \? "active" : ""\} data-testid="filter-needs-a-look" aria-pressed=\{view === "attention"\} onClick=\{\(\) => setFilter\("attention"\)\}>Needs a look <b>\{counts\.attention\}<\/b><\/button>\}/);
  assert.doesNotMatch(page, /className=\{filter === "/);
});
test("the filter, the badge and Coverage say Product info, never the old jargon General wording", () => {
  const page = readFileSync("app/policies/page.tsx", "utf8");
  const coverage = readFileSync("app/coverage/page.tsx", "utf8");
  assert.match(page, /onClick=\{\(\) => setFilter\("reference"\)\}>\{PRODUCT_INFO\} <b>/);
  for (const src of [page, coverage]) assert.ok(!/General wording/.test(src));
  assert.equal(authorityLabel({ document_role: "brochure", personal_coverage_confirmed: false, document_authority_label: null, linked_people: [] }), "Product info");
});
test("an upload that could not be read is counted under All and Needs a look only, never as one of Personal policies or Product info (new-household score, 15 Dec)", () => {
  const row = (status: string, role: string | null) => ({ processing_status: status, document_role: role, personal_coverage_confirmed: false });
  assert.equal(documentFilter(row("failed", null)), null);
  assert.equal(documentFilter(row("failed", "brochure")), null);
  assert.equal(documentFilter(row("ready", null)), "personal");
  assert.equal(documentFilter(row("ready", "brochure")), "reference");
  // Still being read: counted where its stored role puts it, as before (the reading banner says it is being read).
  assert.equal(documentFilter(row("extracting", null)), "personal");
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.match(page, /view === "personal" && documentFilter\(p\) === "personal" \|\| view === "reference" && documentFilter\(p\) === "reference"/);
  assert.match(page, /personal: forPerson\.filter\(\(p\) => documentFilter\(p\) === "personal"\)\.length,/);
  assert.match(page, /reference: forPerson\.filter\(\(p\) => documentFilter\(p\) === "reference"\)\.length,/);
  assert.doesNotMatch(page, /filter\(isOwnDocument\)/);
});
test("a household member never reads 'your' on a card that is mostly the owner's; the owner's words are unchanged (Test engineer round 9, 15 Dec)", () => {
  const card = (o: Partial<Row> & { document_authority_label?: string | null }) => ({ document_authority_label: null, ...doc(o), ...o });
  const own = card({ document_role: "personal_schedule", personal_coverage_confirmed: true, document_authority_label: "Personal proof" });
  assert.equal(authorityLabel(own), "Personal policy", "the owner too: it may be a spouse's or parent's certificate (round 13)");
  assert.equal(authorityLabel(own, true), "Personal policy");
  assert.equal(authorityLabel(card({ document_role: "endorsement", personal_coverage_confirmed: true, document_authority_label: "Personal amendment" }), true), "A change to a personal policy");
  assert.equal(authorityLabel(card({ document_role: "premium_receipt", document_authority_label: "Current account record" }), true), "A statement or receipt from the insurer");
  assert.equal(authorityLabel(card({ document_role: "personal_schedule", document_authority_label: "Supporting document", linked_people: chosen }), true), "Linked to the household's cover");
  assert.equal(authorityLabel(card({ document_role: null }), true), "Household document");
  assert.equal(authorityLabel(card({ document_role: "brochure", document_authority_label: "Reference information" }), true), "Product info");
  assert.equal(plainAuthority("Personal proof", true), "Personal policy");
  assert.equal(plainAuthority("Contract wording", true), "Policy wording");
  assert.equal(plainAuthority(null, true), null);
  for (const label of ["A change to your policy", "A statement or receipt from your insurer", "Linked to your cover", "Your document"]) assert.doesNotMatch(forMember(label), /\byour\b/i, label);
  const page = readFileSync("app/policies/page.tsx", "utf8");
  assert.doesNotMatch(page, /authorityLabel\(policy\)/, "every card badge passes whether the reader is a member");
  assert.match(page, /setFilter\("personal"\)\}>Policies <b>/, "the filter pill never says whose they are, for the owner and a member alike (round 13), and holds cover through work too (TE2 round 156)");
  assert.match(page, /function PolicyDetailsPanel[\s\S]{0,400}const canManage = useCanManageHousehold\(\);/);
  const access = readFileSync("components/household-access.tsx", "utf8");
  assert.match(access, /member\.role === "owner" \? "Household owner" : "Household member"/, "an owner with a hidden email is never called a household member");
});
test("Home's whose-documents row names the kind in Documents' words, never twice (TE2 round 60 #4)", () => {
  assert.equal(documentRoleLabel("personal_schedule"), "Policy schedule");
  assert.equal(documentRoleLabel("policy_wording"), "Policy wording");
  assert.equal(documentRoleLabel("renewal_statement"), "Renewal notice", "TE2 round 82 #5: a household never calls it a statement");
  assert.equal(documentRoleLabel("renewal_notice"), "Renewal notice");
  assert.equal(documentRoleLabel("other"), "Document", "TE2 round 135 #4: never \"Other\"; the catch-all is no claim of a kind (Critic on #1329)");
  assert.equal(documentRoleLabel("insurer_letter"), "Letter from the insurer");
  assert.equal(unclaimedRowDetail("Premium reminder", "Peak Assurance", "other"), "Peak Assurance", "an unplaced kind is not shown");
  assert.equal(unclaimedRowDetail("Flexi Medical Plan", "Peak Assurance", "personal_schedule"), "Peak Assurance · Policy schedule");
  assert.equal(unclaimedRowDetail("Policy wording", null, "policy_wording"), "", "the title already says it");
  assert.equal(unclaimedRowDetail("Peak Assurance policy wording", "Peak Assurance", "policy_wording"), "Peak Assurance");
  assert.equal(unclaimedRowDetail("Scan", "Peak Assurance", "unknown"), "Peak Assurance", "an unknown kind is not shown as \"Document\"");
  assert.equal(unclaimedRowDetail("Travel Guard", null, "certificate"), "Certificate");
  const home = readFileSync("app/page.tsx", "utf8");
  assert.doesNotMatch(home, /document_role\?\?""\)\.replaceAll\("_"," "\)/, "no raw role words on Home");
  assert.match(home, /unclaimedRowDetail\(documentCardTitle\(doc\),shownInsurer\(doc\.insurer\),doc\.document_role\)/);
});
test("the saved notice says a wording or brochure applies to people, never that it covers them (TE2 PR 1099 LOW)", () => {
  const wording = { personal_coverage_confirmed: false, document_role: "policy_wording" };
  const schedule = { personal_coverage_confirmed: true, document_role: "personal_schedule" };
  assert.equal(coverageSavedNotice("Policy wording", ["Ethan Wong"], wording), "Saved — Policy wording now applies to Ethan Wong. It will be used as product information in answers for that person.");
  assert.doesNotMatch(coverageSavedNotice("Brochure", ["A", "B"], { personal_coverage_confirmed: false, document_role: "brochure" }), /\bcovers\b/);
  assert.equal(coverageSavedNotice("Flexi Medical Plan", ["Ethan Wong", "Kelvin Wong"], schedule), "Saved — Flexi Medical Plan covers Ethan Wong, Kelvin Wong. Its benefits will now be used in answers for each of them.");
  assert.equal(coverageSavedNotice("Policy wording", [], wording), "Saved — Policy wording is not linked to anyone.");
  assert.match(readFileSync("app/policies/page.tsx", "utf8"), /setCoverSaved\(\{ policyId: policy\.id, text: coverageSavedNotice\(label, names as string\[\], policy\) \}\);/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`document-filter: ${passed} passed, fetches 0`);
