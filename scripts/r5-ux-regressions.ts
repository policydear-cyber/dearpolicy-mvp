/**
 * Round 5 (post-launch exploratory findings) -- customer-experience
 * regressions that run without a browser:
 *   node --import tsx scripts/r5-ux-regressions.ts
 * The browser journey for the same findings is e2e/tests/v11-ux-r5.spec.ts.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ok  ${name}`); }
  catch (error) { console.error(`  FAIL ${name}\n${error instanceof Error ? error.stack : error}`); process.exitCode = 1; }
}
const read = (f: string) => readFileSync(path.resolve(f), "utf8");

async function main() {
  // ---- 1. uploads: large documents go straight to storage -----------------
  const { signUploadIntent, verifyUploadIntent } = await import("../app/api/policies/upload/intent-token");
  const intent = {
    v: 1 as const, householdId: "11111111-1111-4111-8111-111111111111", userId: "22222222-2222-4222-8222-222222222222",
    familyMemberId: "33333333-3333-4333-8333-333333333333", explicitFamilyMember: true, policyId: "44444444-4444-4444-8444-444444444444",
    storageKey: "h/m/p/scan.pdf", filename: "scan.pdf", mimeType: "application/pdf", byteSize: 34_000_000,
    supersedesPolicyId: null, driver: "local" as const, expiresAt: Date.now() + 60_000,
  };
  await test("upload intent: a server-signed intent verifies; any change to it, its signature or its expiry is refused", () => {
    const token = signUploadIntent(intent);
    assert.deepEqual(verifyUploadIntent(token), intent);
    const [body, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...intent, householdId: "99999999-9999-4999-8999-999999999999" })).toString("base64url");
    assert.equal(verifyUploadIntent(`${forged}.${mac}`), null, "another household");
    // Change the signature's bytes, not its text: two base64url tails can
    // decode to the same bytes (the last character's low bits are unused),
    // so a text edit was occasionally no forgery at all.
    const macBytes = Buffer.from(mac, "base64url");
    for (const at of [0, macBytes.length - 1]) {
      const bad = Buffer.from(macBytes); bad[at] ^= 0x01;
      assert.equal(verifyUploadIntent(`${body}.${bad.toString("base64url")}`), null, `bad signature (byte ${at})`);
    }
    assert.equal(verifyUploadIntent(`${body}.${macBytes.subarray(0, -1).toString("base64url")}`), null, "short signature");
    assert.equal(verifyUploadIntent(signUploadIntent({ ...intent, expiresAt: Date.now() - 1 })), null, "expired");
    for (const junk of [null, "", "abc", "a.b.c", 42, "x".repeat(9000)]) assert.equal(verifyUploadIntent(junk), null);
  });

  const dir = mkdtempSync(path.join(tmpdir(), "r5-ux-"));
  process.env.LOCAL_STORAGE_DIR = dir;
  await test("local direct upload: parts are written strictly in order, never outside storage, and read back whole", async () => {
    const local = await import("../lib/storage/local");
    const key = local.policyObjectKey({ accountId: "acc", familyMemberId: "fm", policyId: "pol", filename: "big scan.pdf" });
    assert.equal(key, "acc/fm/pol/big_scan.pdf");
    const a = new Uint8Array(4 * 1024 * 1024).fill(1), b = new Uint8Array(1000).fill(2);
    assert.equal(await local.appendPolicyUploadPart(key, 0, a), a.length);
    await assert.rejects(local.appendPolicyUploadPart(key, a.length + 5, b), /out of order/);
    await assert.rejects(local.appendPolicyUploadPart(key, 10, b), /out of order/);
    assert.equal(await local.appendPolicyUploadPart(key, a.length, b), a.length + b.length);
    const whole = await local.readPolicyFile(key);
    assert.equal(whole.length, a.length + b.length);
    assert.equal(whole[0], 1); assert.equal(whole[whole.length - 1], 2);
    // A retried first part starts the file again rather than appending.
    assert.equal(await local.appendPolicyUploadPart(key, 0, b), b.length);
    assert.equal((await local.readPolicyFile(key)).length, b.length);
    await assert.rejects(local.appendPolicyUploadPart("../../etc/evil", 0, b), /Invalid storage path/);
  });
  rmSync(dir, { recursive: true, force: true });

  await test("the pages upload through the direct flow; the multipart route refuses bodies a function cannot carry", () => {
    const docs = read("app/policies/page.tsx");
    assert.match(docs, /uploadPolicyDocument\(/, "Documents uses the direct upload");
    assert.ok(!/fetch\("\/api\/policies\/upload"/.test(docs), "Documents no longer posts the file through a function");
    // One place to upload: Payments lists what was found and sends a new receipt to Documents.
    const payments = read("app/records/page.tsx");
    assert.ok(!/uploadPolicyDocument\(|type="file"|\/api\/policies\/upload/.test(payments), "Payments has no upload of its own");
    assert.match(payments, /href="\/policies"/, "Payments links to the upload on Documents");
    const helper = read("components/upload-document.ts");
    assert.match(helper, /\/api\/policies\/upload\/start/);
    assert.match(helper, /\/api\/policies\/upload\/finalize/);
    assert.match(helper, /MAX_UPLOAD_BYTES = 50 \* 1024 \* 1024/);
    const route = read("app/api/policies/upload/route.ts");
    assert.match(route, /MULTIPART_MAX_BYTES/);
    assert.match(route, /status: 413/);
    const accept = read("app/api/policies/upload/accept.ts");
    for (const check of ["validateDocumentUpload(", "probeImageDecodes(", "DuplicateDocument", "createUserSupabaseClient(", "enqueuePolicyProcessing(", "activePredicate()"]) assert.ok(accept.includes(check), `accept.ts keeps ${check}`);
    assert.match(accept, /MULTIPART_MAX_BYTES = 4 \* 1024 \* 1024/, "under Vercel's ~4.5 MB request body limit");
    // A repeated upload names the document by its card title, never its file name (TE walk-through 14 Dec).
    assert.match(accept, /throw new DuplicateDocument\(documentCardTitle\(duplicate\.rows\[0\]\)\)/);
    assert.match(accept, /SELECT id,original_filename,product_name,insurer,document_role,policy_number FROM policies WHERE account_id=\$1 AND file_hash=\$2/);
    assert.ok(!/DuplicateDocument\([^)]*original_filename/.test(accept), "the duplicate message never carries the file name");
    const finalize = read("app/api/policies/upload/finalize/route.ts");
    assert.match(finalize, /readPolicyFile\(intent\.storageKey\)/, "finalize validates the STORED bytes");
    assert.match(finalize, /intent\.householdId !== ctx\.householdId \|\| intent\.userId !== ctx\.userId/);
    const part = read("app/api/policies/upload/part/route.ts");
    assert.match(part, /intent\.driver !== "local"/);
    assert.match(part, /MAX_PART_BYTES = 4 \* 1024 \* 1024/);
  });

  // ---- 3. one document, several people, cover tiers -------------------------
  const tiers = await import("../lib/policies/member-tier");
  await test("cover tiers come from the document's own relationship hints, and only offered tiers are stored", () => {
    assert.deepEqual(tiers.tierOptionsFromHints(["employee", "spouse", "child", null]), ["Employee", "Spouse", "Child"]);
    assert.deepEqual(tiers.tierOptionsFromHints(["self", null]), [], "one tier is not a choice");
    assert.equal(tiers.normalizePlanTier("spouse", ["Employee", "Spouse"]), "Spouse");
    assert.equal(tiers.normalizePlanTier("Platinum", ["Employee", "Spouse"]), null, "a tier the document does not offer is refused");
    assert.equal(tiers.normalizePlanTier("", ["Employee"]), null);
    const route = read("app/api/policies/link-person/route.ts");
    assert.match(route, /assignments: z\.array/);
    // Expectation change (Test engineer, PR #67): was
    //   assert.match(route, /source IN \('user_declared','upload_hint'\)/, "only household-made links are ever removed");
    // which required the bug PR #67 fixes (unticking a person the reading had linked said "Saved" but kept the link).
    // Now everyone the picker shows as covered can be removed; only matching-wording links are left alone.
    assert.doesNotMatch(route, /source IN \('user_declared','upload_hint'\)/, "links the reading made can be removed too");
    assert.match(route, /saveDocumentCoverage/, "the picker's save goes through the shared coverage save");
    assert.match(read("lib/policies/coverage-assignments.ts"), /NOT_SHOWN_AS_COVERED = \["scheme_reference_match"\]/, "matching-wording links, which the picker does not show, are left alone");
    // One tier column (policy_members.benefit_tier), shared with the reading
    // pipeline and claims; the table's own column headings are offered first.
    assert.doesNotMatch(read("sql/schema.sql"), /plan_tier/);
    assert.match(read("sql/v11-ingestion-evidence.sql"), /ALTER TABLE IF EXISTS policy_members ADD COLUMN IF NOT EXISTS benefit_tier text;/);
    // PR #67 moved the picker's save to lib/policies/coverage-assignments.ts (was: assert.match(route, ...)).
    assert.match(read("lib/policies/coverage-assignments.ts"), /SET benefit_tier=EXCLUDED\.benefit_tier/);
    assert.deepEqual(tiers.tierOptionsForDocument({ hints: ["employee", "child"], tableTiers: ["Adult", "Child", "Child"] }), ["Adult", "Child"], "a benefit table's own columns are the vocabulary");
    assert.equal(tiers.namedTierFor("daughter", ["Adult", "Child"], ["Adult", "Child"]), "Child");
    const page = read("app/policies/page.tsx");
    assert.match(page, /function CoversPicker/);
    assert.match(page, /aria-pressed=\{on\}/);
  });

  // ---- 2 and 4: flows and small defects ----------------------------------------
  await test("deleting a household lands on a confirmation with real next steps", () => {
    assert.match(read("app/household/page.tsx"), /window\.location\.href = "\/household\/deleted"/);
    // The delete confirmation names what to type and its field says what it is for; it is never a second "Household
    // name" field under the one at the top (Live tester everyday score, 15 Dec).
    const settings = read("app/household/page.tsx");
    assert.match(settings, /<label htmlFor="hh-delete-confirm">Type the household name to confirm<\/label>/);
    assert.match(settings, /type your household&apos;s name below exactly as it is saved: <strong>\{householdName\}<\/strong>/);
    // The no-currency choice says what it does and stays short enough to read in a closed select on a phone.
    const none = read("lib/documents/household-currency-options.ts").match(/NONE: "([^"]+)"/)?.[1] ?? "";
    assert.equal(none, "None (leave “$” as is)");
    assert.ok(none.length <= 24, "fits a closed select at 390px");
    const deleted = read("app/household/deleted/page.tsx");
    assert.match(deleted, /<StartHousehold /);
    const next = read("components/start-household.tsx");
    assert.match(next, /Start a new household/);
    assert.match(next, /Sign out/);
    assert.match(read("app/api/household/start/route.ts"), /ROUTE_AUTH = "authenticated"/);
  });
  await test("chat: 2,000-character limit with a counter, a conflict says what happened and offers a reload, the open chat survives a reload", () => {
    const chat = read("app/chat/page.tsx");
    assert.match(chat, /maxLength=\{MAX_QUESTION_LENGTH\}/);
    assert.match(chat, /MAX_QUESTION_LENGTH=2000/);
    assert.match(read("app/api/chat/route.ts"), /max\(2000\)/, "the page's limit matches the server's");
    assert.match(chat, /Reload this chat/);
    assert.ok(!/Reopen it before sending[^"]*Send it again/.test(chat));
    assert.match(chat, /rememberConversation\(data\.conversationId/);
    assert.ok(!/Josephine|endowment/.test(chat), "no other family's names or products in the starter prompts");
    // The footer is read by members too, who upload nothing (TE2 round 84 #5).
    assert.match(chat, /answers only from household documents\. Your insurer decides any claim\./);
    assert.ok(!/answers only from your uploaded documents/.test(chat));
    // With nothing uploaded and no chat open, no composer or footer under the welcome (TE2 round 88 #1).
    assert.match(chat, /\{library\?\.total===0&&!messages\.length&&!busy\?null:<>\n    <form className="chat-composer"/);
  });
  await test("household roster: names, no sole-owner Leave; dates in Singapore format", async () => {
    // The roster moved from the Household page to People (Account settings), as this shared component.
    const page = read("components/household-access.tsx");
    assert.ok(!/Member \$\{member\.userId/.test(page));
    assert.match(page, /soleOwner/);
    const { sgDate } = await import("../components/format-date");
    assert.equal(sgDate("2026-09-29"), "29 Sep 2026");
    assert.equal(sgDate(""), "");
    // Claim documents are named by their Singapore upload day on every device (TE #559 L2): midnight in Singapore is 16:00Z.
    const { singaporeDay } = await import("../components/format-date");
    assert.equal(singaporeDay("2026-11-18T15:59:00.000+00:00"), "18 Nov 2026");
    assert.equal(singaporeDay("2026-11-18T16:01:00.000+00:00"), "19 Nov 2026");
    assert.equal(singaporeDay("2026-11-18T16:30:00Z"), "19 Nov 2026");
    assert.equal(singaporeDay("2026-11-19 04:45:56+00"), "");
    assert.equal(singaporeDay(null), "");
  });
  await test("a future date of birth is refused on the page and by the API", () => {
    assert.match(read("app/family/page.tsx"), /A date of birth can't be in the future\./);
    for (const r of ["app/api/family/route.ts", "app/api/family/[id]/route.ts"]) assert.match(read(r), /can't be in the future/);
  });
  await test("Family page says why date of birth and sex are asked, and that Prefer not to say is fine", () => {
    const page = read("app/family/page.tsx");
    // The reasons sit under the fields they explain, in the add form and the edit form, not in a long paragraph above the people.
    assert.equal((page.match(/<small id=[^>]*dob-note[^>]*className="field-note">Used to work out which age limits apply\.<\/small>/g) ?? []).length, 2, "date of birth note on both forms");
    const sexNote = /className="field-note">Helps DearPolicy read &ldquo;she&rdquo; or &ldquo;he&rdquo; in your questions\. &ldquo;Prefer not to say&rdquo; is fine\.<\/small>/g;
    assert.equal((page.match(sexNote) ?? []).length, 2, "sex note on both forms");
    // The sex note shows only where the Sex field does (sexField), so it never explains a field that is not on screen.
    for (const line of page.split("\n").filter((l) => l.includes("Helps DearPolicy read"))) assert.match(line, /^\s*\{sexField \? <div className="field">.*<\/div> : null\}$/);
    // Each note is tied to its field for screen readers.
    assert.match(page, /aria-describedby=\{newShows\("sex"\) \? "fm-new-sex-error fm-new-sex-note" : "fm-new-sex-note"\}/);
    assert.match(page, /fm-\$\{member\.id\}-sex-error fm-\$\{member\.id\}-sex-note/);
    // The line above the people stays short: one reason for the full name, nothing about the other fields.
    const intro = page.match(/<p data-testid="family-intro">(.*?)<\/p>/)?.[1] ?? "";
    assert.match(intro, /full name as their documents print it, so DearPolicy can match each document to them\.<\/>:null\}$/);
    // How to add someone is said only to the owner, who can (TE2 round 88 #2).
    assert.match(intro, /^The people your policies cover\.\{canManage===true\?<> Use each person/);
    assert.ok(intro.replace(/\{canManage===true\?<>|<\/>:null\}/g, "").split(/\s+/).length <= 30, "intro is at most 30 words");
    assert.match(page, /const SEXES[^\n]*"Prefer not to say"/);
  });
  await test("locked PDFs: password entered on the card; a wrong password is named as such", () => {
    const page = read("app/policies/page.tsx");
    assert.match(page, /function LockedPdf/);
    assert.match(page, /The password didn’t work/);
    assert.match(page, /\/api\/policies\/reprocess/);
    assert.ok(!/It is password-protected\./.test(page));
  });
  await test("a ready document can be read again in place, after a confirming click", () => {
    const page = read("app/policies/page.tsx");
    // Offered on ready documents, beside Details; the first click only arms it; the second calls the same
    // in-place re-read as "Try reading it again" (/api/policies/reprocess), so nothing is deleted or re-uploaded.
    // Since DC 15 Dec ("cluttered"), it shows once the document's Details are open (or while it waits for its confirming press).
    // And beside Details without opening them when the card's own words ask for a re-read (round 17, lib/documents/asks-reread.ts).
    assert.match(page, /policy\.processing_status === "ready" && \(manageOpen\(policy\) \|\| cardAsksReread\(policy\)\) && <button type="button" className="mini-button"[^>]*onClick=\{\(\) => pressRead\(policy\)\}>/);
    assert.match(page, /const manageOpen = \(p: \{ id: string \}\) => detailsId === p\.id \|\| confirmRereadId === p\.id;/);
    assert.match(page, /\{canManage && <button className=\{`mini-button danger/, "Delete stays in every row");
    assert.match(page, /pressReadAgain\(confirmRereadId, policy\.id, \{ arm: setConfirmRereadId, send: \(\) => void retryReading\(policy\) \}\)/);
    assert.match(page, /CONFIRM_READ_AGAIN : "Read again"/);
    assert.match(page, /async function retryReading[\s\S]{0,400}\/api\/policies\/reprocess/);
  });
  await test("upload form labels are tied to their inputs", () => {
    const page = read("app/policies/page.tsx");
    for (const id of ["up-profile", "up-file", "up-password"]) { assert.match(page, new RegExp(`htmlFor="${id}"`)); assert.match(page, new RegExp(`id="${id}"`)); }
  });
  await test("claim detail links back to its conversation and orders document types by what the claim asks for", () => {
    const page = read("app/claims/[id]/page.tsx");
    assert.match(page, /Back to the conversation/);
    assert.match(page, /Asked for on this claim/);
    assert.match(read("app/api/claims/[id]/route.ts"), /claim_category,conversation_id,updated_at/);
    assert.match(read("app/claims/page.tsx"), /\/chat\?conversation=\$\{c\.conversation_id\}/);
  });
  await test("empty portfolio: a next step, not 'everything looks current' or S$0.00", () => {
    const home = read("app/page.tsx");
    assert.match(home, /function EmptyPortfolio/);
    assert.match(home, /emptyPortfolio\?<>[^]{0,1200}<EmptyPortfolio hasFamily/);
  });
  await test("no verdict before the data is in: cover detail and Payments say nothing found only once loaded", () => {
    const cover = read("app/coverage/page.tsx");
    assert.match(cover, /const current=loaded\?\.scope===scope\?loaded:null;/, "the retained page only admits its current member and category");
    assert.match(cover, /const ready=Boolean\(data&&!data\.error&&current\?\.dashboardSettled&&data\.member\?\.id===member&&data\.category===category\)/, "the cover page knows when its current answer is in");
    assert.match(cover, /\{ready\?<>\s*(?:\{covered&&summary[^\n]*?:null\}\s*)?<section className="section evidence-section">[^]*?Not found in your documents/, "the ANSWER section renders only once ready");
    assert.match(cover, /!ready\?"This cover could not be loaded\."/, "a failed load is not read as not found");
    const payments = read("app/records/page.tsx");
    assert.match(payments, /useState<RecordRow\[\]\|null>\(null\)/, "payments start unknown, not empty");
    assert.match(payments, /records && !records\.length && <div className="empty-card">No payment records/, "'No payment records' only after loading");
    assert.match(payments, /useState<Person\[\]\|null>\(null\)/, "the premiums Home counts start unknown, not empty");
    assert.match(payments, /!people && !peopleFailed && <div className="empty-card" role="status">Loading/, "the counted premiums say loading first");
  });
  await test("Payments shows every premium Home counts, from the same computation, with its source", () => {
    // Home's cost and Payments' list both come from countedPremiums, so a premium read off a policy schedule (no payment
    // record) is on both, and the figures reconcile for any household.
    const dashboard = read("app/api/dashboard/route.ts"), summary = read("app/api/premiums/summary/route.ts"), payments = read("app/records/page.tsx");
    assert.match(dashboard, /const premiums=await countedPremiums\(accountId,/, "Home counts through the shared helper");
    assert.ok(!/summarisePremiums\(/.test(dashboard), "Home has no premium count of its own");
    assert.match(summary, /countedPremiums\(accountId,/, "the Payments summary counts through the same helper");
    assert.ok(!/runAfterResponse|readPendingDocuments|seedLedger/.test(summary), "the Payments summary reads only, starting no background work");
    assert.match(payments, /askTwice\("\/api\/premiums\/summary"\)/, "Payments loads the counted premiums");
    const source = read("lib/format/premium-source.ts");
    assert.match(payments, /<span>\{premiumRowDetail\(item\)\}<\/span>/, "each premium names where it was read");
    // DC 16 Nov: Home shows no premiums (its cards come first, decluttered); Payments is where every premium is listed.
    assert.doesNotMatch(read("app/page.tsx"), /premiums\.(?:items|totals)/, "Home lists no premium of its own");
    assert.match(source, /policy_schedule: "From the policy schedule", certificate: "From the certificate", endorsement: "From the endorsement", renewal_notice: "From the renewal notice", payment_record: "From a payment record"/, "the words for each source");
    assert.match(source, /: "From your documents";/, "an unknown source says the neutral words");
    assert.match(payments, /p\.oneOff\.map/, "a premium paid once is listed, not hidden");
    // Said in full, one item per sentence (lib/format/premium-note.ts noteParts keeps every word: format:premium-note-test).
    // (Only an employer-paid premium already said in the person's own line is not said again, folded: TE2 round 40 #5.)
    assert.match(payments, /const noteShown=!!note&&!\(p\.employerPaidLine&&!p\.totals\.length\);/, "what the total leaves out is said, as on Home");
    assert.match(payments, /\{noteShown&&<LeftOutNote note=\{note\} total=\{p\.totals\.length>0\} elsewhere=\{p\.elsewhereNote\}\/>\}/);
    assert.match(payments, /:p\.employerPaidLine\?p\.employerPaidLine:applicationOnly\?applicationPremiumLine\(person\.display_name,person\.applications!\):person\.read&&asksToUpload\(p\)&&!p\.reading\?noPremiumInDocumentsLine\(person\.display_name,person\.read\):"No premium found yet\."/, "the employer-paid line stands in the person's own line");
    assert.match(payments, /\{\(total\?noteParts\(note,elsewhere\):partsWithoutTotal\(noteParts\(note,elsewhere\)\)\)\.map\(\(x, i\) => <li key=\{i\}>\{x\.lead\}\{x\.names \? <strong>\{x\.names\}<\/strong> : null\}\{x\.rest\}<\/li>\)\}/, "every part of the note is drawn");
    // Tester feedback 19 Nov: each person's total stands out under their name, per month and per year, one line per
    // stated currency; "so far" while a premium is missing; no "Home shows the same cost" (Home lists none) or "Newest first".
    assert.match(payments, /\{p\.totals\.length>0&&<PersonTotal p=\{p\} money=\{money\}\/>\}/, "the total sits under the person's name");
    assert.match(payments, /p\.complete\?"Total":"Total so far"/, "an incomplete total says so far");
    assert.match(payments, /p\.totals\.map\(t=><Figure key=\{t\.currency\}>\{money\(t\.currency\)\(t\.monthly\)\}/, "monthly, one line per currency");
    assert.match(payments, /p\.totals\.map\(t=><Figure key=\{t\.currency\}>\{money\(t\.currency\)\(t\.annual\)\}/, "yearly, one line per currency");
    assert.match(payments, /const Figure=\(\{children\}:\{children:string\}\)=><strong style=\{\{"--figure-length":children\.length\} as CSSProperties\}>\{children\}<\/strong>;/, "a figure is shown exactly as given");
    assert.doesNotMatch(payments, /Home shows the same cost|Newest first/, "no filler lines");
    // TE #560 N4: a person whose only premium is paid once, or whose premiums are all left out with a reason, is never told none was found.
    assert.match(payments, /p\.oneOff\.length\?"No monthly or yearly total: "/, "a one-off premium is not 'no premium found'");
    // TE2 round 44 #4: and it gets no line that only points at "Not counted in the total" right below.
    assert.match(payments, /const leftOutOnly=!sharedHeadline&&!!p\.note&&!p\.items\.length&&!\(p\.countedElsewhere\?\.length&&!p\.missing\.length\)&&!p\.oneOff\.length&&!p\.employerPaidLine;/);
    assert.match(payments, /\{!p\.totals\.length&&!leftOutOnly&&<p className="note premium-cost-line">/, "a premium left out with a reason is not 'no premium found'");
    assert.doesNotMatch(payments, /below says why/);
  });
  await test("signed-out pages carry no app navigation", () => {
    const shell = read("components/AppShell.tsx");
    assert.match(shell, /const noNav = signedOutPage \|\| NO_NAV_PATHS\.has\(pathname\)/);
    assert.match(shell, /noNav \? \[\]/);
  });
  await test("a menu tab whose full label is hidden on a phone still has a name for screen readers (24 Dec accessibility check)", () => {
    const shell = read("components/AppShell.tsx");
    // On a phone only the short label shows, and it is aria-hidden so the name is not read twice on a wide screen.
    assert.match(shell, /<span className="nav-label-short" aria-hidden="true">\{item\.short\}<\/span>/);
    // So the link itself must carry the full label, which also contains the visible short one.
    assert.match(shell, /aria-current=\{active \? "page" : undefined\} aria-label=\{item\.short \? item\.label : undefined\}>/);
    for (const m of shell.matchAll(/label: "([^"]+)", icon: "[a-z]+", tab: \d+, short: "([^"]+)"/g)) assert.ok(m[1].includes(m[2]), `${m[2]} is part of ${m[1]}`);
    assert.match(shell, /label: "Ask DearPolicy", icon: "ask", tab: 3, short: "Ask"/);
  });

  console.log(`Round 5 customer-experience regressions: ${passed} passed${process.exitCode ? ", some FAILED" : ""}.`);
}
main();
