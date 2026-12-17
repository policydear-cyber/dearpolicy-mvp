/** One payment document listing several policies, each with its own person's name, and no insured people of its own
 * (TE2 round 40 #1: an "Annual Policy Statement" for Mei's LUM-1001 and Daniel's LUM-1002/LUM-1003 wrote no premium
 * record). Each payment whose printed name is exactly one household member is that member's. Pure; no database or model.
 *   npm run -s premiums:statement-payments-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { namePrinted, statementPaymentMembers } from "../../lib/policies/statement-payments";

const family = [
  { id: "m-mei", display_name: "Mei Tan", preferred_name: "Mei" },
  { id: "m-daniel", display_name: "Daniel Okafor", preferred_name: null },
  { id: "m-ngozi", display_name: "Ngozi Okafor", preferred_name: null },
];
const PAGE = "Lumina Life (fictitious)\nANNUAL POLICY STATEMENT\nLUM-1001 Term Protect  Life assured: Mei Tan  S$45.00 monthly\n"
  + "LUM-1002 CI Guard  Life assured: Daniel Okafor  S$1,020.00 yearly\nLUM-1003 Wealth Saver  Life assured: Daniel Okafor  S$3,000.00 yearly";
const pay = (name: string | null, amount: number | null, policyNumber: string) => ({ insuredPersonName: name, amount, policyNumber });
const payments = [pay("Mei Tan", 45, "LUM-1001"), pay("Daniel Okafor", 1020, "LUM-1002"), pay("Daniel Okafor", 3000, "LUM-1003")];
let checks = 0;
const ids = (r: { payment: { policyNumber: string }; member: { id: string } }[]) => r.map((x) => `${x.payment.policyNumber}:${x.member.id}`);

// Each named payment goes to its own member.
assert.deepEqual(ids(statementPaymentMembers({ payments, insuredNames: [], family, printedText: PAGE })),
  ["LUM-1001:m-mei", "LUM-1002:m-daniel", "LUM-1003:m-daniel"]); checks++;
// A payment naming one of the document's own insured people is linked with that person elsewhere: not twice.
assert.deepEqual(ids(statementPaymentMembers({ payments, insuredNames: ["Mei Tan"], family, printedText: PAGE })), ["LUM-1002:m-daniel", "LUM-1003:m-daniel"]); checks++;
// A name the page does not print (a reader's invention) is never linked.
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Ngozi Okafor", 500, "LUM-9")], insuredNames: [], family, printedText: PAGE })), []); checks++;
// A name that is nobody in the household, or no amount, or no name: nothing.
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Grace Lim", 90, "LUM-1001"), pay("Daniel Okafor", null, "LUM-1002"), pay(null, 45, "LUM-1001")], insuredNames: [], family, printedText: PAGE + "\nGrace Lim" })), []); checks++;
// A name that could be two members ("Okafor") is never guessed.
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Okafor", 1020, "LUM-1002")], insuredNames: [], family, printedText: PAGE })), []); checks++;
// A name the household dismissed on this document is not linked.
assert.deepEqual(ids(statementPaymentMembers({ payments, insuredNames: [], family, printedText: PAGE, dismissed: new Set(["daniel okafor"]) })), ["LUM-1001:m-mei"]); checks++;
// A partial name stands only when no other payment's name lands on the same member by a different name.
const famLong = [{ id: "m-dan", display_name: "Daniel", preferred_name: null }, { id: "m-mei", display_name: "Mei Tan", preferred_name: null }];
const pageLong = "Daniel Okafor S$1,020\nDaniel O. Okafor S$3,000";
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Daniel Okafor", 1020, "A")], insuredNames: [], family: famLong, printedText: pageLong })), ["A:m-dan"]); checks++;
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Daniel Okafor", 1020, "A"), pay("Daniel O. Okafor", 3000, "B")], insuredNames: [], family: famLong, printedText: pageLong })), []); checks++;
// TE2 on PR 987: the reading paired Ngozi with the next row's S$1,500: an amount not on the name's own row is never linked.
const SWAP = "Pelican Assurance (fictitious)\nANNUAL STATEMENT\nPEL-21 Care Plan  Ngozi Okafor  S$70.00 monthly\nPEL-22 Care Plan  Pat Wong  S$1,500.00 yearly";
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Ngozi Okafor", 1500, "PEL-21")], insuredNames: [], family, printedText: SWAP })), [], "swapped amount"); checks++;
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Ngozi Okafor", 70, "PEL-21")], insuredNames: [], family, printedText: SWAP })), ["PEL-21:m-ngozi"]); checks++;
// A row wrapped over two lines, each printing the policy number, still counts; a wrong number does not.
const WRAP = "LUM-1002 CI Guard\tLife assured: Daniel Okafor\nLUM-1002 premium\tS$1,020.00 yearly\nLUM-1003 premium\tS$3,000.00 yearly";
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Daniel Okafor", 1020, "LUM-1002")], insuredNames: [], family, printedText: WRAP })), ["LUM-1002:m-daniel"]); checks++;
assert.deepEqual(ids(statementPaymentMembers({ payments: [pay("Daniel Okafor", 3000, "LUM-1002")], insuredNames: [], family, printedText: WRAP })), [], "another row's amount"); checks++;
// namePrinted: every word, any case, any punctuation.
assert.equal(namePrinted("DANIEL OKAFOR", "Life assured: Daniel Okafor"), true); checks++;
assert.equal(namePrinted("Daniel Okafor", "Life assured: Daniel O."), false); checks++;
assert.equal(namePrinted("", "anything"), false); checks++;
// Wired into ingest for payment documents only, with the printed-premium check.
const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
assert.match(ingest, /if \(isPaymentDocument\) \{\s*const \{ statementPaymentMembers \}/); checks++;
assert.match(ingest, /statementPaymentMembers\(\{ payments: extraction\.paymentRecords\.filter\(\(p\) => premiumPrinted\(/); checks++;
// A member the household removed from the document: no premium either (the check precedes both inserts).
const block = ingest.slice(ingest.indexOf("for (const [index, { payment, member }] of named.entries())"));
assert.ok(block.indexOf("if (await isExcluded(args.accountId, args.policyId, member.id)) continue;") >= 0
  && block.indexOf("if (await isExcluded(") < block.indexOf("INSERT INTO policy_members") && block.indexOf("if (await isExcluded(") < block.indexOf("INSERT INTO premium_records")); checks++;
console.log(`statement-payments-test: ${checks} checks passed`);
