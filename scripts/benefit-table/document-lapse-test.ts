/** TE2 round 37 #3: a document that prints "This policy lapsed on 1 March 2026 due to non-payment of premium" showed its
 * cover on Coverage like current cover; only the lapse sentence, under one benefit row, said otherwise. Every cover of
 * such a document now carries the "Lapsed" status (the card says it may no longer be in force), by the same rule Premiums
 * uses to leave its premium out (lib/policies/printed-lapse.ts). A rider lapsing, a policy said to remain in force and a
 * later reinstatement do not.
 * Made-up schedule; no model key, database or network.
 *   npm run -s benefit-table:document-lapse-test */
import assert from "node:assert/strict";
import { assembleTable, type FamilyMember } from "@/lib/benefit-table/assemble";
import { checkReading, type SourceDoc } from "@/lib/benefit-table/check";
import { printedPolicyLapse } from "@/lib/policies/printed-lapse";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const A = "Jordan Lake", DOC = "dddddddd-0000-4000-8000-000000000037";
const family: FamilyMember[] = [{ id: "p1", display_name: A }];
const HEAD = ["EXAMPLE CAREPLAN - POLICY SCHEDULE", "Policy no. EX-1001", `Insured: ${A}`, "Inpatient Hospital Benefit\tUSD 250,000", "Monthly premium: USD 120.00"];
function covers(extra: string[]) {
  const text = [...HEAD, ...extra].join("\n");
  const reading = { document: { kind: "personal_proof", product: "Example CarePlan", insurer: "Example Health", namedPeople: [A], plan: null, periodFrom: null, periodTo: null }, benefits: [],
    covers: [{ person: A, product: "Example CarePlan", cover: "Inpatient Hospital Benefit", plan: null, riderOf: null, policyNumber: null, sumInsured: 250000, asOf: null, premium: null,
      premiumFrequency: null, startDate: null, endDate: null, page: 1, quote: "Inpatient Hospital Benefit\tUSD 250,000" }] };
  const table = assembleTable([checkReading({ id: DOC, name: "Example CarePlan.pdf", readable: true, pages: [{ page: 1, text }], people: [A] } as SourceDoc, reading as never)], family, [], []);
  return table.people.flatMap((p) => p.covers);
}

test("a document that prints the policy lapsed gives its cover the Lapsed status", () => {
  const c = covers(["This policy lapsed on 1 March 2026 due to non-payment of premium."]);
  assert.equal(c.length, 1);
  assert.equal(c[0].notInForce, "lapsed on 1 March 2026", "the card quotes the words the document prints");
  assert.equal(c[0].sumInsured, 250000, "nothing is hidden: the sum stays as printed");
});
test("a schedule's \"Policy status: Lapsed on ...\" field marks its cover too (TE2 round 46)", () => {
  const c = covers(["Policy status: Lapsed on 1 March 2026 for non-payment of premium."]);
  assert.equal(c[0].notInForce, "lapsed on 1 March 2026");
  assert.ok(!covers(["Rider status: Lapsed on 1 March 2026."])[0].notInForce, "a rider's status is not the policy's");
});
test("a file of two policies: only the cover whose number the lapse's page prints is marked (TE2 #965)", () => {
  const p1 = ["DUO CARE - POLICY SCHEDULE", "Policy no. EX-1301", `Insured: ${A}`, "Duo Care Hospital Benefit\tUSD 100,000", "This policy lapsed on 1 March 2026 due to non-payment of premium."].join("\n");
  const p2 = ["DUO TERM - POLICY SCHEDULE", "Policy no. EX-1302", `Insured: ${A}`, "Duo Term Death Benefit\tUSD 200,000"].join("\n");
  const cov = (cover: string, sum: number, page: number, policyNumber: string, quote: string) => ({ person: A, product: cover.split(" ").slice(0, 2).join(" "), cover, plan: null, riderOf: null, policyNumber, sumInsured: sum, asOf: null, premium: null,
    premiumFrequency: null, startDate: null, endDate: null, page, quote });
  const reading = { document: { kind: "personal_proof", product: "Duo", insurer: "Example Health", namedPeople: [A], plan: null, periodFrom: null, periodTo: null }, benefits: [],
    covers: [cov("Duo Care Hospital Benefit", 100000, 1, "EX-1301", "Duo Care Hospital Benefit\tUSD 100,000"), cov("Duo Term Death Benefit", 200000, 2, "EX-1302", "Duo Term Death Benefit\tUSD 200,000")] };
  const table = assembleTable([checkReading({ id: DOC, name: "Duo.pdf", readable: true, pages: [{ page: 1, text: p1 }, { page: 2, text: p2 }], people: [A] } as SourceDoc, reading as never)], family, [], []);
  const by = new Map(table.people.flatMap((p) => p.covers).map((c) => [c.cover, c.notInForce ?? null]));
  assert.equal(by.get("Duo Care Hospital Benefit"), "lapsed on 1 March 2026");
  assert.equal(by.get("Duo Term Death Benefit"), null);
});
test("a file of two policies whose label is unknown (Ref): only the lapsed one's cover is marked (TE2 #969)", () => {
  const p1 = ["DUO CARE", "Certificate No. EX-1301", `Insured: ${A}`, "Duo Care Hospital Benefit\tUSD 100,000", "This policy lapsed on 1 March 2026 due to non-payment of premium."].join("\n");
  const p2 = ["DUO TERM", "Certificate No. EX-1302", `Insured: ${A}`, "Duo Term Death Benefit\tUSD 200,000"].join("\n");
  const cov = (cover: string, sum: number, page: number, policyNumber: string, quote: string) => ({ person: A, product: cover.split(" ").slice(0, 2).join(" "), cover, plan: null, riderOf: null, policyNumber, sumInsured: sum, asOf: null, premium: null,
    premiumFrequency: null, startDate: null, endDate: null, page, quote });
  const reading = { document: { kind: "personal_proof", product: "Duo", insurer: "Example Health", namedPeople: [A], plan: null, periodFrom: null, periodTo: null }, benefits: [],
    covers: [cov("Duo Care Hospital Benefit", 100000, 1, "EX-1301", "Duo Care Hospital Benefit\tUSD 100,000"), cov("Duo Term Death Benefit", 200000, 2, "EX-1302", "Duo Term Death Benefit\tUSD 200,000")] };
  const table = assembleTable([checkReading({ id: DOC, name: "Duo.pdf", readable: true, pages: [{ page: 1, text: p1.replace("Certificate No.", "Ref") }, { page: 2, text: p2.replace("Certificate No.", "Ref") }], people: [A] } as SourceDoc, reading as never)], family, [], []);
  const by = new Map(table.people.flatMap((p) => p.covers).map((c) => [c.cover, c.notInForce ?? null]));
  assert.equal(by.get("Duo Care Hospital Benefit"), "lapsed on 1 March 2026");
  assert.equal(by.get("Duo Term Death Benefit"), null);
  // The same file with no numbers on the covers: the page each cover was read from decides (TE2 #969).
  const bare = { ...reading, covers: reading.covers.map((c) => ({ ...c, policyNumber: null })) };
  const t2 = assembleTable([checkReading({ id: DOC, name: "Duo.pdf", readable: true, pages: [{ page: 1, text: p1.replace("Certificate No. EX-1301", "") }, { page: 2, text: p2.replace("Certificate No. EX-1302", "") }], people: [A] } as SourceDoc, bare as never)], family, [], []);
  const by2 = new Map(t2.people.flatMap((p) => p.covers).map((c) => [c.cover, c.notInForce ?? null]));
  assert.equal(by2.get("Duo Care Hospital Benefit"), "lapsed on 1 March 2026");
  assert.equal(by2.get("Duo Term Death Benefit"), null);
});
test("a document with no lapse keeps its cover in force", () => {
  assert.equal(covers([])[0].notInForce ?? null, null);
});
test("a rider lapsing, with the basic plan in force, is not the policy lapsing", () => {
  assert.equal(covers(["Rider lapsed on 1 May 2026. The basic plan remains in force."])[0].notInForce ?? null, null);
});
test("a later reinstatement keeps the cover in force", () => {
  assert.equal(covers(["This policy lapsed on 1 January 2026.", "Your policy has been reinstated with effect from 15 February 2026."])[0].notInForce ?? null, null);
});
test("printedPolicyLapse: one rule, each guard on its own", () => {
  const one = (t: string) => printedPolicyLapse([{ page: 1, text: t }]);
  assert.equal(one("This policy lapsed on 1 March 2026 due to non-payment.")?.date, "2026-03-01", "the sentence at the very start of a page is read whole");
  assert.equal(one("The premium holiday lapsed on 1 May 2026."), null);
  assert.equal(one("The policy lapsed on 1 May 2026 in respect of the supplementary benefit."), null);
  assert.equal(one("The policy lapsed on 1 March 2026 owing to late payment. The policy remains in force."), null);
  assert.equal(one("Rider lapsed on 1 May 2026.\nIf the policy lapsed for more than 6 months you must reapply."), null, "a rider's lapse beside a terms sentence");
  assert.equal(one("If the policy lapsed on 1 March 2026 you must reapply."), null, "a condition");
  assert.equal(one("Inpatient Hospital Benefit\nThis policy\nlapsed on 1 March 2026 due to non-payment.")?.date, "2026-03-01", "a wrapped sentence, under a benefit row");
  assert.equal(one("We can confirm that your policy lapsed on 1 March 2026.")?.date, "2026-03-01", "a letter's polite lead");
  assert.equal(one("This policy lapsed on 1 March 2026 for non-payment and all benefits ceased.")?.date, "2026-03-01", "an effect clause after the date");
  assert.equal(one(""), null);
});

console.log(`document lapse: ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.error(" - " + f); process.exit(1); }
