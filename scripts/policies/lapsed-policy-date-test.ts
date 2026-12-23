/** TE2 round 86 #1: a term schedule printing "Status: Lapsed on 3 September 2026 (premium not paid)" and no end date showed
 * "End date not printed · Why no date?" on Home and "No end, premium or maturity date was found" on Life stages, while
 * Premiums said it lapsed. A policy printing no end date whose own document prints its lapse now says "Lapsed on
 * 3 Sep 2026, as printed" on both. Never from a rider's lapse, a conditional sentence, or a file of several policies.
 * Made-up text; pure, plus source pins for the loader and both pages (they need a database).
 *   node --import tsx scripts/policies/lapsed-policy-date-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";
import { lifeStages } from "@/lib/policies/life-stages";
import type { PolicyDate } from "@/lib/policies/policy-dates";

let n = 0;
const page = (text: string) => [{ page: 1, text: "Harbourline Assurance (fictitious)\nTermSure 20 - Policy Schedule\nPolicy No: TS-40021\nLife Assured: Rachel Lee\n" + text }];
assert.equal(printedPolicyLapse(page("Sum assured: S$500,000\nStatus: Lapsed on 3 September 2026 (premium not paid)"))?.date, "2026-09-03"); n++;
assert.equal(printedPolicyLapse(page("Sum assured: S$500,000\nRider: Critical Cover\nStatus: Lapsed on 3 September 2026")), null, "a rider's status"); n++;
assert.equal(printedPolicyLapse(page("If the policy lapsed on 3 September 2026 you must reapply.")), null, "a condition"); n++;
assert.equal(printedPolicyLapse(page("Status: Lapsed on 3 September 2026\nReinstated on 1 October 2026")), null, "reinstated"); n++;

const date = (extra: Partial<PolicyDate>): PolicyDate => ({ key: "t", name: "TermSure 20", insurer: "Harbourline Assurance", state: "no_date", documentIds: ["d1"],
  endsOn: null, endsText: null, source: null, daysLeft: null, startedOn: null, sooner: [], renewal: null, ...extra });
const today = Math.floor(Date.parse("2026-12-23") / 86_400_000);
const lapsed = lifeStages({ dates: [date({ lapsed: "Lapsed on 3 Sep 2026" })], covers: [], values: [], dateOfBirth: null, today });
assert.equal(lapsed.policies[0]?.lapsed, "Lapsed on 3 Sep 2026"); assert.deepEqual(lapsed.noDates, []); n++;
const plain = lifeStages({ dates: [date({})], covers: [], values: [], dateOfBirth: null, today });
assert.deepEqual(plain.noDates, ["TermSure 20"], "control: no lapse printed"); n++;

const loader = readFileSync("lib/policies/policy-dates-load.ts", "utf8");
assert.match(loader, /if \(!p\.severalPolicies\) \{/); n++;
assert.match(loader, /printedPolicyLapse\(lapsePages\.filter\(\(r\) => r\.policy_id === id\)/); n++;
assert.match(loader, /if \(lapses\.some\(Boolean\) && days\.length === 1\) \{ p\.lapsed = `Lapsed on \$\{dayText\(/); n++;
const home = readFileSync("components/home-policy-dates.tsx", "utf8");
assert.ok(home.includes('const noDate = (p: PolicyDate) => p.state === "no_date" && !p.lifeTerm && !p.renewsYearly && !p.lapsed;')); n++;
assert.ok(home.includes('data-testid="home-date-lapsed">{p.lapsed}, as printed</span>')); n++;
assert.ok(readFileSync("app/life-stages/page.tsx", "utf8").includes("if (!p.endsOn && p.lapsed) return `${p.lapsed}, as printed`;")); n++;
console.log(`lapsed-policy-date-test: ${n} passed`);
