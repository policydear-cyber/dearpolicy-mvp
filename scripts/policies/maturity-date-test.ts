/** TE2 round 98 #2: an endowment printing "Maturity Date: 1 July 2034" showed "Cover until 1 Jul 2034" on Home, and Life
 * stages had no "Matures" row. A last printed date the page labels as the maturity date is said as the day the plan
 * matures. Invented insurers and people. Pure; no database, no network.
 *   npm run -s policies:maturity-date-test */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coverMaturesOn, printedMaturityOn } from "@/lib/policies/maturity-date";
import { lifeStages } from "@/lib/policies/life-stages";
import { dayOf, type PolicyDate } from "@/lib/policies/policy-dates";
import { planNotCover } from "@/lib/coverage/plan-not-cover";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }
const on = (text: string, iso = "2034-07-01") => printedMaturityOn([text], iso);

test("a maturity label before the date, in any common wording", () => {
  for (const t of ["Maturity Date: 1 July 2034", "Maturity Benefit: S$60,000 on 1 July 2034", "Date of Maturity\n01/07/2034", "This plan matures on 1 July 2034.", "MATURITY DATE  01-07-2034"]) assert.equal(on(t), true, t);
});
test("an expiry or end date, a different date, or a sentence about maturity in general is not the maturity", () => {
  for (const t of ["Policy expiry date: 1 July 2034", "Cover ends on 1 July 2034", "Maturity Date: 1 July 2038", "If you surrender before the maturity date of 1 July 2034, you may get back less.", "Maturity Date: 1 July 2034",
    // Critic on PR 1243: a term plan that says it has no maturity value is no maturity.
    "Term life. No maturity value. Cover ends 1 July 2034", "Maturity value is not guaranteed. Policy end date 1 July 2034", "No maturity benefit is payable on 1 July 2034",
    "Maturity value: nil. Expiry date: 1 July 2034", "Maturity benefit S$0 on 1 July 2034"]) {
    const iso = t.includes("2038") ? "2034-07-01" : t.startsWith("Maturity Date: 1 July 2034") ? "2034-07-02" : "2034-07-01";
    assert.equal(on(t, iso), false, t);
  }
  assert.equal(printedMaturityOn(["Maturity Date: 1 July 2034"], null), false);
});
test("Life stages: a plan whose end is its printed maturity gets a Matures row; a plain end does not", () => {
  const TODAY = Date.parse("2026-12-23T00:00:00Z") / 86_400_000;
  const base = (key: string, extra: Partial<PolicyDate> = {}): PolicyDate => ({ key, name: key, insurer: "Harbourline Life", state: "until", documentIds: [key + "-doc"],
    endsOn: "2034-07-01", endsText: "1 Jul 2034", source: null, daysLeft: null, startedOn: null, sooner: [], renewal: null, ...extra });
  const r = lifeStages({ dates: [base("EduSaver 18", { maturesOnEnd: true }), base("Term Cover")], covers: [], values: [], dateOfBirth: "2016-07-01", today: TODAY });
  const edu = r.policies.find((p) => p.name === "EduSaver 18")!, term = r.policies.find((p) => p.name === "Term Cover")!;
  assert.equal(edu.matures?.on, "2034-07-01"); assert.equal(edu.matures?.age, 18);
  assert.equal(term.matures, null);
});
test("Home says the plan matures then, as printed; the page query reads only pages naming maturity", () => {
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.ok(home.includes("if (p.maturesOnEnd) return <p>Matures on <b>{p.endsText}</b>, as printed"));
  const load = readFileSync("lib/policies/policy-dates-load.ts", "utf8");
  assert.ok(load.includes("text ~* 'matur'") && load.includes("p.maturesOnEnd = true"));
});
// TE2 round 107 #3: an endowment past its printed maturity date was asked "Renewed?" / "I didn't renew it". It is asked
// whether it matured (Home) and listed with the one-off covers on Life stages ("Ended?"); it stays shown as cover until the
// household answers (DC 31 Oct), and no "Upload proof of renewal" is offered.
test("a plan past its printed maturity date is asked whether it matured, never whether it was renewed", () => {
  const TODAY = Date.parse("2026-12-23T00:00:00Z") / 86_400_000;
  const base = (key: string, extra: Partial<PolicyDate> = {}): PolicyDate => ({ key, name: key, insurer: "Harbourline Life", state: "renewal_due", documentIds: [key + "-doc"],
    endsOn: "2016-02-29", endsText: "29 Feb 2016", source: null, daysLeft: -3950, startedOn: null, sooner: [], renewal: null, ...extra });
  const r = lifeStages({ dates: [base("Endowment 20", { maturesOnEnd: true }), base("Hospital Plan"), base("Old Saver", { state: "not_renewed", maturesOnEnd: true })],
    covers: [], values: [], dateOfBirth: "1952-03-01", today: TODAY });
  assert.deepEqual(r.renewalDue, ["Endowment 20", "Hospital Plan"]);
  assert.deepEqual(r.oneOff, ["Endowment 20", "Old Saver"]);
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.ok(home.includes('{p.maturesOnEnd ? "Matured?" : p.shortTerm ? "Ended?" : "Renewed?"}'));
  assert.ok(home.includes('{p.maturesOnEnd ? "Matured" : p.shortTerm ? "Ended" : "Not renewed"}'));
  assert.ok(home.includes("{p.maturesOnEnd ? <>It has matured</> : p.shortTerm ? <>It has ended</> : <>I didn&rsquo;t renew it</>}"));
  assert.ok(home.includes("{canUpload && !p.maturesOnEnd && <Link"));
  assert.ok(home.includes('if (p.state === "renewal_due" && p.maturesOnEnd) return <p>Its maturity date, <b>{p.endsText}</b>, has passed, as printed.</p>;'));
  const load = readFileSync("lib/policies/policy-dates-load.ts", "utf8");
  assert.ok(load.includes('p.state === "until" || p.state === "ends_soon" || p.state === "renewal_due" || p.state === "not_renewed"'));
  assert.ok(load.includes("if (!maturable(p)) continue;") && load.includes("if (p.maturesOnEnd || !maturable(p)) continue;"));
});
// Live recheck 23 Dec of #1243: a plan Life stages showed maturing (its cover's checked maturity date) still said "Cover
// until" on Home, beside another plan saying "Matures on". A cover's maturity date on the policy's last day says it matures.
test("a cover's checked maturity date on the policy's last day says it matures; another day or another document never", () => {
  const covers = [{ documentId: "rb-doc", maturityDate: "27 JUN 2112" }, { documentId: "other-doc", maturityDate: "01/07/2034" }];
  assert.equal(coverMaturesOn(covers, ["rb-doc"], "2112-06-27", dayOf), true);
  assert.equal(coverMaturesOn(covers, ["rb-doc"], "2112-06-26", dayOf), false, "maturity on another day");
  assert.equal(coverMaturesOn(covers, ["term-doc"], "2034-07-01", dayOf), false, "another policy's cover");
  assert.equal(coverMaturesOn([{ documentId: "rb-doc", maturityDate: null }], ["rb-doc"], "2112-06-27", dayOf), false, "no maturity date read");
  assert.equal(coverMaturesOn(covers, ["rb-doc"], null, dayOf), false, "no end");
  const load = readFileSync("lib/policies/policy-dates-load.ts", "utf8");
  assert.ok(load.includes("if (coverMaturesOn(maturing, p.documentIds, p.endsOn, dayOf)) p.maturesOnEnd = true;"));
});
// TE2 round 98 #1 and round 95 #4: an endowment or an income annuity (kind Savings or Investment) is no cover against an
// event: Home and Coverage say it is on file, never "Covered". Every cover kind keeps "Covered".
test("savings and investment plans are on file, never Covered; cover kinds stay Covered", () => {
  assert.equal(planNotCover("Savings"), true); assert.equal(planNotCover("Investment"), true);
  for (const k of ["Hospitalisation", "Death", "Critical Illness", "Travel", "Accident", null]) assert.equal(planNotCover(k), false, String(k));
  const home = readFileSync("app/page.tsx", "utf8");
  assert.ok(home.includes('planNotCover(c.category)?<strong className="coverage-status" data-testid="home-plan-on-file"><Icon name="documents"/>On file</strong>:<strong className="coverage-status"><Icon name="documents"/>Cover found</strong>'));
  const coverage = readFileSync("app/coverage/page.tsx", "utf8");
  assert.ok(coverage.includes('<h2>{covered&&planNotCover(category)?"On file":covered&&summary?.starts?`Starts ${summary.starts}`:covered&&summary?.ended?`Ended ${summary.ended}`:covered&&dates==="waiting"?"Checking its dates…":covered&&dates==="failed"?"On file":covered?"Covered":'));
});
console.log(`maturity date: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
