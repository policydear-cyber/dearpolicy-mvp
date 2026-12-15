/**
 * TE round 16 (15 Dec): a household member (not the owner) asking "Am I covered for critical illness?" was answered about
 * the OWNER, with the owner's chip: "I", "me", "my" and kinship words were read through the owner's family details, where
 * "self" is the owner and "spouse" is the owner's spouse. For a member they are never read that way (lib/chat/asker.ts).
 * Scripted only: the word resolver, the no-policies sentence and the simple chat's library as sent to a scripted model.
 *   node --import tsx scripts/chat/asker-test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { familyAsSeenBy, HOUSEHOLD_OWNER } from "@/lib/chat/asker";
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
    assert.match(hook, /const family = familyAsSeenBy\(\(await query<ClaimPerson>[^\n]*, request\.askerIsMember\);/);
  });

  console.log(`asker: ${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log("  FAIL " + f);
  if (failures.length) process.exit(1);
}
void main();
