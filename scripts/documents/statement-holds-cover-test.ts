/** A yearly statement that prints a person's own cover holds it (TE2 round 59 #2): a super fund's "Annual Member Statement"
 * printing Death and TPD cover lost its kind, and as a payment paper was never read for cover, so insurance held in super
 * was missing from Home. Made-up fund and household. Pure; no database, no network.
 *   node --import tsx scripts/documents/statement-holds-cover-test.ts */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plausibleRole } from "@/lib/documents/fact-check";
import { HOLDS_COVER_KEY, noCoverReadingSql, readsNoCover, statementHoldsCover } from "@/lib/documents/messy";
import { documentState } from "@/lib/benefit-table/service";

let passed = 0; const failures: string[] = [];
const test = (name: string, fn: () => void) => { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${(e as Error).message}`); } };

const SUPER = "Coastline Super\nAnnual Member Statement\n1 July 2025 to 30 June 2026\nMember name: Daniel Nguyen\nMember number: 55102938\n"
  + "Your insurance cover\nDeath cover A$450,000\nTotal and Permanent Disability cover A$450,000\nInsurance premiums deducted from your account: A$38.20 a month";

test("an annual member or benefit statement keeps its kind (it was nulled)", () => {
  assert.equal(plausibleRole("annual_statement", SUPER, undefined, [], ["Daniel Nguyen"]), "annual_statement");
  assert.equal(plausibleRole("annual_statement", SUPER.replace("Annual Member Statement", "Yearly Benefit Statement"), undefined, [], ["Daniel Nguyen"]), "annual_statement");
  // A member guide is still no statement.
  assert.equal(plausibleRole("annual_statement", "Coastline Super\nMember Guide\nHow insurance in super works\nPremiums are deducted from your account."), null);
});

const person = (amount: number | null) => ({ coverages: [{ amount }] });
test("only an annual statement confirming one person's own cover with an amount holds cover", () => {
  assert.equal(statementHoldsCover({ documentRole: "annual_statement", personalCoverageConfirmed: true, insuredPeople: [person(450000)] }), true);
  assert.equal(statementHoldsCover({ documentRole: "annual_statement", personalCoverageConfirmed: false, insuredPeople: [person(450000)] }), false, "not confirmed");
  assert.equal(statementHoldsCover({ documentRole: "annual_statement", personalCoverageConfirmed: true, insuredPeople: [person(null)] }), false, "no amount");
  assert.equal(statementHoldsCover({ documentRole: "annual_statement", personalCoverageConfirmed: true, insuredPeople: [] }), false, "nobody");
  for (const role of ["premium_receipt", "renewal_statement", "insurer_letter"]) assert.equal(statementHoldsCover({ documentRole: role, personalCoverageConfirmed: true, insuredPeople: [person(450000)] }), false, role);
});

test("a statement printing only values, a balance or bonuses holds no cover (Critic #1093 LOW)", () => {
  const holds = (category: string) => statementHoldsCover({ documentRole: "annual_statement", personalCoverageConfirmed: true, insuredPeople: [{ coverages: [{ amount: 12000, category }] }] });
  for (const c of ["Policy value", "Cash value", "Surrender Value", "Account balance", "Reversionary bonuses", "Maturity", "Fund value", "Savings", "Investment", "Investments"]) assert.equal(holds(c), false, c);
  for (const c of ["Death", "Total and Permanent Disability", "Income Protection", "Critical Illness"]) assert.equal(holds(c), true, c);
  // One cover beside values is enough.
  assert.equal(statementHoldsCover({ documentRole: "annual_statement", personalCoverageConfirmed: true, insuredPeople: [{ coverages: [{ amount: 12000, category: "Cash value" }, { amount: 450000, category: "Death" }] }] }), true);
});
test("such a statement is read for cover; every other payment paper or letter is not", () => {
  assert.equal(readsNoCover("annual_statement", true), false);
  assert.equal(readsNoCover("annual_statement", false), true);
  assert.equal(readsNoCover("premium_receipt", false), true);
  assert.equal(readsNoCover("insurer_letter", false), true);
  assert.equal(readsNoCover("personal_schedule", false), false);
  assert.equal(noCoverReadingSql("p", "$2"), `(coalesce(p.document_role,'')=ANY($2::text[]) AND coalesce(p.extracted_json->>'${HOLDS_COVER_KEY}','')<>'true')`);
});

test("the benefit table reads it like a schedule, and an ordinary statement still is no table", () => {
  const doc = (holds: boolean) => ({ status: "ready", pages: 2, live: false, file: { document_role: "annual_statement", quarantine: "scan_clean", ...(holds ? { holds_cover: true as const } : {}) } });
  assert.equal(documentState(doc(true), false), "table_unread");
  assert.equal(documentState(doc(true), true), "read");
  assert.equal(documentState(doc(false), false), "no_table");
});

test("intake stores the mark and reads cover through one switch; every list of what intake reads uses it", () => {
  const ingest = readFileSync("lib/rag/ingest.ts", "utf8");
  assert.match(ingest, /const holdsCover = statementHoldsCover\(extraction\);/);
  assert.match(ingest, /JSON\.stringify\(holdsCover \? \{ \.\.\.extraction, \[HOLDS_COVER_KEY\]: true \} : extraction\)/);
  assert.match(ingest, /const skipCover = \(isPaymentDocument && !holdsCover\) \|\| noCover;/);
  assert.equal((ingest.match(/if \(!skipCover\) await/g) ?? []).length, 2);
  assert.doesNotMatch(ingest, /isPaymentDocument \|\| noCover\) \{/);
  for (const f of ["app/api/benefits/index/route.ts", "app/api/dashboard/route.ts", "lib/benefit-table/app.ts", "lib/policies/condition-catalog.ts", "lib/policies/not-fully-read.ts"]) {
    const src = readFileSync(f, "utf8");
    assert.match(src, /noCoverReadingSql\(/, f);
    assert.doesNotMatch(src, /document_role,''\)=ANY\(\$\d::text\[\]\)\)|document_role,''\) <> ALL/, f);
  }
  const route = readFileSync("app/api/benefit-table/route.ts", "utf8");
  assert.match(route, /const noCoverPaper=\(f:\{document_role:string\|null;holds_cover\?:true\}\)=>NO_COVER_PAPER\.has\(f\.document_role\?\?""\)&&!f\.holds_cover;/);
  // The list, the "holds no cover" mark, and the pages that could not be read (#1523).
  assert.equal((route.match(/noCoverPaper\(d\.file\)/g) ?? []).length, 3);
});

console.log(`statement holds cover: ${passed} passed${failures.length ? `, ${failures.length} failed\n${failures.join("\n")}` : ""}`);
if (failures.length) process.exit(1);
