/**
 * TE round 16 (15 Dec): a household member (not the owner) asking "Am I covered for critical illness?" was answered about
 * the OWNER, with the owner's chip: "I", "me", "my" and kinship words were read through the owner's family details, where
 * "self" is the owner and "spouse" is the owner's spouse. For a member they are never read that way (lib/chat/asker.ts).
 * Scripted only: the word resolver, the no-policies sentence and the simple chat's library as sent to a scripted model.
 *   node --import tsx scripts/chat/asker-test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerForMember, familyAsSeenBy, HOUSEHOLD_OWNER, uploadStepForMember } from "@/lib/chat/asker";
import { householdPersonFromWords } from "@/lib/chat/person-words";
import { noPoliciesSentence } from "@/lib/chat/household-status";
import type { ClaimPerson } from "@/lib/claims/person";
import type { Household } from "@/lib/simple-chat/library";
import { runSimpleChat } from "@/lib/simple-chat/hook";
import type { SimpleModel } from "@/lib/simple-chat/model";
import type { ChatContext } from "@/lib/chat/workflow";

let passed = 0; const failures: string[] = [];
async function t(name: string, fn: () => Promise<void> | void) { try { await fn(); passed++; console.log(`ok - ${name}`); } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`FAIL - ${name}`); } }

const FAMILY: ClaimPerson[] = [
  { id: "p-owner", display_name: "Lee Wei Ming", preferred_name: null, relationship: "self" },
  { id: "p-wife", display_name: "Tan Bee Lian", preferred_name: null, relationship: "spouse" },
  { id: "p-son", display_name: "Lee Jun Hao", preferred_name: null, relationship: "son" },
];

async function main() {
  await t("for a member, the owner is the household owner and nobody else carries the owner's relationship; for the owner nothing changes", () => {
    const seen = familyAsSeenBy(FAMILY, true);
    assert.deepEqual(seen.map((p) => p.relationship), [HOUSEHOLD_OWNER, "", ""]);
    assert.deepEqual(seen.map((p) => p.id), FAMILY.map((p) => p.id));
    assert.equal(familyAsSeenBy(FAMILY, false), FAMILY);
    assert.equal(familyAsSeenBy(FAMILY, undefined), FAMILY);
    assert.equal(FAMILY[0].relationship, "self", "the loaded rows are not changed");
  });

  await t("a member's 'I', 'me', 'my' and kinship words never resolve to the owner or the owner's relatives", () => {
    const seen = familyAsSeenBy(FAMILY, true);
    for (const q of ["Am I covered for critical illness?", "What about me?", "Do I have hospital cover?", "What's my deductible?", "Is my wife covered?", "What does my son's plan pay?", "and me?", "Check my policies"]) {
      const owner = householdPersonFromWords(q, FAMILY);
      const member = householdPersonFromWords(q, seen);
      assert.ok(!(member?.status === "resolved"), `${q}: member resolved to ${member?.status === "resolved" ? member.person.display_name : ""}`);
      // Control: the owner's own words still resolve as before.
      if (/\b(?:i|me|my)\b/i.test(q) && !/wife|son/.test(q)) assert.equal(owner?.status === "resolved" ? owner.person.id : null, "p-owner", q);
    }
    // A name still picks the person, member or owner.
    const named = householdPersonFromWords("Is Tan Bee Lian covered for critical illness?", seen);
    assert.equal(named?.status === "resolved" ? named.person.id : null, "p-wife");
  });

  await t("for a member, the owner is named in the no-policies sentence, never 'you'", () => {
    const [owner] = familyAsSeenBy(FAMILY, true);
    const said = noPoliciesSentence(owner, []);
    assert.match(said, /Lee Wei Ming/);
    assert.doesNotMatch(said, /\byou\b|yourself/i);
    assert.match(noPoliciesSentence(FAMILY[0], []), /\byou\b/, "the owner still reads 'you'");
  });

  await t("in the simple chat, a member's turn sends the library with the owner as 'household owner' and no owner-relative relationships", async () => {
    const H = { accountId: "55555555-5555-5555-5555-555555555555", members: [{ name: "Lee Wei Ming", relationship: "self" }, { name: "Tan Bee Lian", relationship: "spouse" }], documents: [
      { policyId: "aaaaaaaa-0000-0000-0000-000000000001", name: "CI.pdf", insurer: "Harbourline Assurance plc", productName: "Harbourline CI", policyNumber: null, documentType: null, documentRole: null,
        effectiveDate: null, expiryDate: null, uploadedAt: "2026-09-01", uploadedFor: null, linkedPeople: ["Lee Wei Ming"], supersededAt: null, processingStatus: "ready",
        pages: [{ page: 1, text: "CRITICAL ILLNESS SCHEDULE\nInsured: Lee Wei Ming\nSum assured S$100,000" }] },
    ] } as unknown as Household;
    const libraries: string[] = [];
    const model: SimpleModel = { choice: { provider: "anthropic", model: "test" }, async call(ask) {
      libraries.push(String((ask as { library: string }).library));
      return { json: { bottomLine: "Whose cover do you mean?", question: null, nextSteps: [], statements: [] }, stopReason: "end_turn", model: "test", usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 } };
    } };
    const run = async (askerIsMember: boolean) => {
      const context = { request: { accountId: H.accountId, familyMemberId: null, question: "Am I covered for critical illness?", submittedQuestion: "Am I covered for critical illness?", askerIsMember },
        family: familyAsSeenBy([{ id: "p1", display_name: "Lee Wei Ming", preferred_name: null, relationship: "self" }, { id: "p2", display_name: "Tan Bee Lian", preferred_name: null, relationship: "spouse" }], askerIsMember), people: [],
        conversation: { id: "c1", account_id: H.accountId, family_member_id: null, title: "t", revision: 1, state: {} }, token: {}, holdings: [] } as unknown as ChatContext;
      await runSimpleChat(context, {}, { model, household: async () => H, history: async () => [], save: (async () => {}) as never, ledger: false, table: async () => null, today: () => new Date("2026-12-15T04:00:00Z") });
      return libraries.at(-1)!;
    };
    const member = await run(true);
    assert.match(member, /Lee Wei Ming \(household owner\)/);
    assert.doesNotMatch(member, /\(self\)|\(spouse\)/);
    assert.match(member, /Tan Bee Lian(?! \()/);
    const owner = await run(false);
    assert.match(owner, /Lee Wei Ming \(self\)/);
    assert.equal(H.members[0].relationship, "self", "the loaded household is not changed");
  });

  await t("for a member, every upload step is the household owner's; other mentions of uploads, and amount cards, are left alone (TE round 16, item 3)", () => {
    const cases: [string, string][] = [
      ["There are no policies on file for Jun Hao yet. Upload a policy schedule or certificate for Jun Hao on the Documents page and ask again.",
        "There are no policies on file for Jun Hao yet. Ask the household owner to upload a policy schedule or certificate for Jun Hao and ask again."],
      ["A renewal notice or premium receipt shows the premium; upload one and ask again.", "A renewal notice or premium receipt shows the premium; ask the household owner to upload one and ask again."],
      ["When you can, upload an unlocked copy of “x.pdf” on the Documents page.", "When you can, ask the household owner to upload an unlocked copy of “x.pdf”."],
      ["If you have the policy wording, uploading it lets DearPolicy check the rules in it.", "If you have the policy wording, the household owner uploading it lets DearPolicy check the rules in it."],
      ["Upload a policy, schedule or certificate on the Documents page, then ask again.", "Ask the household owner to upload a policy, schedule or certificate, then ask again."],
    ];
    for (const [given, want] of cases) { assert.equal(uploadStepForMember(given), want); assert.equal(uploadStepForMember(want), want, "said once, however often it runs"); }
    assert.equal(uploadStepForMember("Uploading it lets DearPolicy check the rules in it."), "The household owner uploading it lets DearPolicy check the rules in it.");
    // Uploads to the insurer, a portal, an app or a claims page are the household's own claim steps (TE2 #897 D1), and a
    // sentence that already gives the owner the upload is left alone (D2).
    for (const keep of ["Log in to the insurer's portal and upload your hospital bills.", "Please upload your receipts to the insurer's app.", "To claim, upload the documents on the insurer's claims page.",
      "Upload the discharge summary to the claims portal, then ask again.", "The household owner can upload documents on the Documents page.", "Upload your bills.",
      "Answers come from the documents you uploaded.", "That is based on the documents uploaded; the insurer decides any claim.", "The newer upload replaces the older one.", "Open the Documents page to see what was read.", "Call the insurer's re-upload hotline."])
      assert.equal(uploadStepForMember(keep), keep, keep);
    const a = { summary: "Upload a schedule and ask again.", nextSteps: ["Upload a schedule on the Documents page."], statements: [{ text: "Upload the schedule to see more.", amount: { text: "S$1" } }, { text: "Or upload a premium receipt." }], questions: [{ text: "Can you upload the wording?" }] };
    answerForMember(a);
    assert.equal(a.summary, "Ask the household owner to upload a schedule and ask again.");
    assert.deepEqual(a.nextSteps, ["Ask the household owner to upload a schedule."]);
    assert.equal(a.statements[0].text, "Upload the schedule to see more.", "an amount card keeps every word");
    assert.equal(a.statements[1].text, "Or ask the household owner to upload a premium receipt.");
    assert.equal(a.questions[0].text, "Can you ask the household owner to upload the wording?");
  });

  await t("for a member, a locked PDF's password and the page's read-again button are the household owner's steps (TE2 #904 D1)", () => {
    const cases: [string, string][] = [
      ["“Life schedule” couldn’t be read because it is password-protected. Enter its password on the Documents page and DearPolicy will read it automatically.",
        "“Life schedule” couldn’t be read because it is password-protected. Ask the household owner to enter its password on the Documents page and DearPolicy will read it automatically."],
      ["The only document on file for Ilse, “Life schedule”, couldn’t be read yet because it is password-protected. Enter its password on the Documents page and ask again.",
        "The only document on file for Ilse, “Life schedule”, couldn’t be read yet because it is password-protected. Ask the household owner to enter its password on the Documents page and ask again."],
      ["“Travel plan” couldn’t be read because DearPolicy couldn’t finish reading it. Press “Try reading it again” on the Documents page in a little while.",
        "“Travel plan” couldn’t be read because DearPolicy couldn’t finish reading it. Ask the household owner to press “Try reading it again” on the Documents page in a little while."],
      // Not a step on DearPolicy's Documents page: left as it is.
      ["Enter its password in the insurer’s app to open it there.", "Enter its password in the insurer’s app to open it there."],
    ];
    for (const [given, want] of cases) { assert.equal(uploadStepForMember(given), want); assert.equal(uploadStepForMember(want), want, "said once, however often it runs"); }
  });

  await t("in the simple chat, a member's saved answer tells them the owner uploads; the owner's is unchanged", async () => {
    const H = { accountId: "66666666-6666-6666-6666-666666666666", members: [{ name: "Lee Wei Ming", relationship: "self" }], documents: [] } as unknown as Household;
    const model: SimpleModel = { choice: { provider: "anthropic", model: "test" }, async call() { throw new Error("no model call with no documents"); } };
    const run = async (askerIsMember: boolean) => {
      const saved: { answer: { nextSteps: string[]; summary: string } }[] = [];
      const context = { request: { accountId: H.accountId, familyMemberId: null, question: "Am I covered?", submittedQuestion: "Am I covered?", askerIsMember },
        family: [], people: [], conversation: { id: "c2", account_id: H.accountId, family_member_id: null, title: "t", revision: 1, state: {} }, token: {}, holdings: [] } as unknown as ChatContext;
      const out = await runSimpleChat(context, {}, { model, household: async () => H, history: async () => [], save: (async (x: unknown) => { saved.push(x as never); }) as never, ledger: false, table: async () => null, today: () => new Date("2026-12-15T04:00:00Z") });
      return { saved: JSON.stringify(saved[0].answer), shown: JSON.stringify(out.answer) };
    };
    const member = await run(true);
    assert.match(member.saved, /household owner to upload/);
    assert.doesNotMatch(member.saved, /(?<!to )\bUpload\b|on the Documents page/);
    assert.equal(member.saved, member.shown, "saved and shown are the same");
    const owner = await run(false);
    assert.match(owner.saved, /Upload a policy/);
    assert.doesNotMatch(owner.saved, /household owner/);
  });

  await t("wiring (source-pinned): the route sets the asker's role from the household membership, both chat paths read the family through it", () => {
    const route = readFileSync("app/api/chat/route.ts", "utf8");
    assert.match(route, /askerIsMember:ctx\.role!=="owner"/);
    const auth = readFileSync("lib/auth/request-context.ts", "utf8");
    assert.match(auth, /return \{ userId: user\.id, householdId, user, role: membership!\.role \};/);
    assert.doesNotMatch(route, /askerIsMember:z\./, "never taken from the request body");
    const workflow = readFileSync("lib/chat/workflow.ts", "utf8");
    assert.match(workflow, /const family=familyAsSeenBy\(\(await query<ClaimPerson>[^\n]*,request\.askerIsMember\);/);
    // A person chip never ends in a bare separator when the relationship is blank (TE2 #894 D1).
    assert.match(workflow, /label:p\.relationship\?p\.display_name\+" · "\+p\.relationship:p\.display_name/);
    const hook = readFileSync("lib/simple-chat/hook.ts", "utf8");
    assert.match(workflow, /const saveTurn=async\(args:Parameters<typeof storeTurn>\[0\]\)=>\{\n  if\(ASKER\.getStore\(\)\?\.member\)answerForMember\(args\.answer\);/);
    assert.match(workflow, /return ASKER\.run\(\{member:!!context\.request\.askerIsMember\},\(\)=>runChatWorkflowTurn\(context,options\)\);/);
    assert.match(hook, /const family = familyAsSeenBy\(\(await query<ClaimPerson>[^\n]*, request\.askerIsMember\);/);
  });

  console.log(`asker: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  if (failures.length) process.exit(1);
}
void main();
