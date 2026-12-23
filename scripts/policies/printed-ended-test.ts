/** Pure cases for printedPolicyEnd (lib/policies/printed-ended.ts): an insurer's page stating, as a fact, that the policy
 * itself has ended or matured (TE2 round 107 #2), and the wordings that must never be read so.
 *   npm run -s policies:printed-ended-test */
import assert from "node:assert/strict";
import { printedPolicyEnd } from "@/lib/policies/printed-ended";

const one = (text: string) => printedPolicyEnd([{ page: 1, text }]);
let passed = 0;
const failures: string[] = [];
const check = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } };

check("maturity letter: payout paid and policy ended", () => {
  const r = one("Maturity Letter\nPolicy Number: OLA-GE-0412207\nDear Lim Boon Huat,\nThe maturity payout of S$38,450.00 was paid to you on 01/03/2016. The policy has now ended.\nNo further premiums are due and no cover continues.");
  assert.deepEqual(r, { sentences: ["The maturity payout of S$38,450.00 was paid to you on 01/03/2016.", "The policy has now ended."], matured: true });
});
check("plan matured on a date", () => assert.equal(one("We are pleased to confirm that your plan matured on 1 July 2024.")?.matured, true));
check("payout credited, any currency", () => assert.ok(one("Your maturity benefit of RM 12,000.00 has been credited to your account.")));
check("terminated wording without ended/matured is left to the lapse notice", () => assert.equal(one("Your policy was terminated on 1 May 2026."), null));
for (const [name, text] of [
  ["future", "The policy will end on 1 March 2036."],
  ["conditional", "If the policy has matured, the maturity value will be paid to you."],
  ["upon maturity", "Upon maturity the maturity benefit has been paid in full to the policyholder."],
  ["projection", "The maturity value may be paid at the end of the term."],
  ["rider", "The Critical Illness Rider has ended. Your basic plan is unaffected."],
  ["rider in sentence", "The plan's rider has matured."],
  ["rider heading", "Supplementary Benefit Notice\nThe policy has now ended."],
  ["someone else's", "Your son's plan under this policy has ended."],
  ["still in force", "The policy has now ended its premium term. The policy remains in force until 2040."],
  ["reinstated", "The policy has ended. It was reinstated with effect from 1 June 2026."],
  ["schedule term", "Maturity date: 29/02/2016\nSum assured: S$30,000"],
  ["question", "Has the policy matured? Call us to find out"],
] as const) check(`not an end: ${name}`, () => assert.equal(one(text), null, text));

if (failures.length) { console.error(failures.join("\n")); console.error(`${failures.length} failed, ${passed} passed`); process.exit(1); }
console.log(`printed-ended: ${passed} passed`);
