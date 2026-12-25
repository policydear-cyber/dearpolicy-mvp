/** One person's cover ends by the insurer's letter while the policy goes on for others (TE2 round 156 #1, #2): Home's policy
 * dates and Life stages say so for that person only. Invented people and policies. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { applyPersonEnds, personEndLine, personEndNotShown } from "@/lib/policies/person-end-dates";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { endedDocumentKinds } from "@/lib/policies/ended-card-line";
import { lifeStages } from "@/lib/policies/life-stages";
import { DateLine } from "@/components/home-policy-dates";

const TODAY = dayOf("2026-12-25")!;
const person = { id: "k", name: "Kofi" };
const base: PolicyDate = { key: "a", name: "Fennel Group Care", insurer: "Fennel Assurance", state: "until", documentIds: ["cert"], endsOn: "2027-03-31", endsText: "31 Mar 2027",
  source: { documentId: "cert", page: 1 }, daysLeft: 96, startedOn: "2026-04-01", sooner: [], renewal: null, periodTerm: true };
const end = (on: string, passed: boolean, o: Partial<{ memberId: string; convertBy: string | null }> = {}) => ({ memberId: "k", on, passed, convertBy: null, ...o });
const run = (p: PolicyDate, list: ReturnType<typeof end>[], today = TODAY) => applyPersonEnds([p], new Map([["cert", list]]), person, today)[0];
let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

test("a passed end takes the policy off this person's current cover, and the policy itself has not ended", () => {
  const p = run(base, [end("2026-11-30", true)]);
  assert.equal(p.state, "ended");
  assert.equal(p.endedPrinted, undefined);
  assert.equal(p.endsOn, "2027-03-31", "the certificate's own date is not rewritten");
  assert.equal(endedDocumentKinds([p]).size, 0, "Documents never says the policy ended");
  assert.equal(personEndLine(p.personEnd!, p.endsOn), "The insurer’s letter says Kofi’s cover on this policy ended on 30 Nov 2026, so it isn’t shown as current cover.");
  assert.equal(renderToStaticMarkup(createElement(DateLine, { p, owner: true, role: "owner" })), "", "no other line says the policy ended");
});
test("another person on the same policy keeps their dates", () => {
  assert.deepEqual(applyPersonEnds([base], new Map([["cert", [end("2026-11-30", true)]]]), { id: "t", name: "Ama" }, TODAY)[0], base);
  assert.deepEqual(run({ ...base, documentIds: ["other"] }, [end("2026-11-30", true)]), { ...base, documentIds: ["other"] });
});
test("an end to come on the policy's own last day", () => {
  const p = run(base, [end("2027-03-31", false, { convertBy: "2027-04-30" })]);
  assert.deepEqual([p.state, p.endsOn, p.daysLeft], ["until", "2027-03-31", 96]);
  assert.equal(personEndLine(p.personEnd!, p.endsOn), "The insurer’s letter says Kofi’s cover on this policy ends then. The last day to change to a personal plan is 30 Apr 2027.");
});
test("an end to come before the policy's own: this person's cover runs only to it", () => {
  const p = run({ ...base, nextTerm: { from: "2027-04-01", fromText: "1 Apr 2027", until: "2028-03-31", untilText: "31 Mar 2028", documentId: "r" },
    sooner: [{ name: "Dental", endsOn: "2027-01-10", endsText: "10 Jan 2027", ended: false }, { name: "Optical", endsOn: "2027-02-28", endsText: "28 Feb 2027", ended: false }] }, [end("2027-01-31", false)]);
  assert.deepEqual([p.state, p.endsOn, p.endsText, p.daysLeft, p.nextTerm], ["ends_soon", "2027-01-31", "31 Jan 2027", 37, undefined]);
  assert.deepEqual(p.sooner.map((s) => s.name), ["Dental"]);
});
test("an end to come after the policy's own printed end: the dates stay, the letter is named with its day", () => {
  const p = run(base, [end("2027-06-30", false)]);
  assert.equal(p.endsOn, "2027-03-31");
  assert.equal(personEndLine(p.personEnd!, p.endsOn), "The insurer’s letter says Kofi’s cover on this policy ends on 30 Jun 2027.");
});
test("a policy that prints no end takes the letter's day", () => {
  const p = run({ ...base, state: "no_date", endsOn: null, endsText: null, daysLeft: null, lifeTerm: "Whole life" }, [end("2027-06-30", false)]);
  assert.deepEqual([p.state, p.endsOn, p.lifeTerm], ["until", "2027-06-30", undefined]);
});
test("the letter's day itself is still cover; the next day it has passed", () => {
  assert.equal(run(base, [end("2026-12-25", false)]).state, "ends_soon");
  assert.equal(run(base, [end("2026-12-25", true)]).state, "ends_soon", "never ended on its last day");
  assert.equal(run(base, [end("2026-12-24", true)]).state, "ended");
});
test("a deadline that has passed is not said", () => {
  assert.equal(run(base, [end("2026-10-31", true, { convertBy: "2026-11-30" })]).personEnd!.convertByText, undefined);
  assert.equal(run(base, [end("2026-11-30", true, { convertBy: "2026-12-30" })]).personEnd!.convertByText, "30 Dec 2026");
});
test("nothing changes when it is not sure", () => {
  const several = { ...base, severalPolicies: true };
  assert.deepEqual(run(several, [end("2026-11-30", true)]), several);
  assert.deepEqual(run(base, [end("2026-11-30", true), end("2027-03-31", false)]), base, "two letters, two days");
  assert.equal(run(base, [end("2026-11-30", true), end("2026-11-30", true)]).state, "ended", "one day said twice is one day");
  const over = { ...base, state: "ended" as const, endedPrinted: { sentences: ["Your policy has ended."], matured: false, documentId: "x" } };
  assert.deepEqual(run(over, [end("2026-11-30", true)]), over);
  assert.deepEqual(run(base, [end("not a date", true)]), base);
});
test("Life stages: left out with the person's own line, or the line on its card", () => {
  const stages = (p: PolicyDate) => lifeStages({ dates: [p], covers: [], values: [], dateOfBirth: "2002-01-14", today: TODAY });
  const gone = stages(run(base, [end("2026-11-30", true)]));
  assert.equal(gone.policies.length, 0);
  assert.equal(personEndNotShown(gone.ended![0].name, gone.ended![0].personEnd!), "Not shown: Fennel Group Care. The insurer’s letter says Kofi’s cover on it ended on 30 Nov 2026.");
  const coming = stages(run(base, [end("2027-03-31", false)]));
  assert.equal(coming.policies[0].personEnd!.onText, "31 Mar 2027");
  const page = readFileSync("app/life-stages/page.tsx", "utf8");
  assert.match(page, /e\.personEnd \? personEndNotShown\(e\.name, e\.personEnd\)/);
  assert.match(page, /p\.personEnd && <p data-testid="life-person-end">\{personEndLine\(p\.personEnd, p\.endsOn\)\}/);
});
test("Premiums and the Documents card never take it for the policy's own end", () =>
  assert.match(readFileSync("lib/policies/policy-dates-load.ts", "utf8"), /p\.state === "ended"\) && !p\.personEnd\)/));

console.log(`one person's cover ends: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
