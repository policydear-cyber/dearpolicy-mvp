import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { premiumHowOften, sharedPolicyPremiums } from "@/lib/benefit-table/policy-premium";

const line = { documentId: "d1", page: 1, excerpt: "Annual Premium: S$240.00" };
const cover = (over: Record<string, unknown> = {}) => ({ premium: 240, currency: "SGD", premiumFrequency: "annual", premiumSource: line, riderOf: null, ...over });

test("one policy premium line on two covers is said once, for both (round 41 #3)", () => {
  const m = sharedPolicyPremiums([cover(), cover()]);
  assert.deepEqual(m.get(0), { kind: "whole", count: 2 });
  assert.deepEqual(m.get(1), { kind: "again", count: 2 });
});

test("said on the plan's card, not a rider's", () => {
  const m = sharedPolicyPremiums([cover({ riderOf: "Plan" }), cover(), cover({ riderOf: "Plan" })]);
  assert.equal(m.get(1)?.kind, "whole");
  assert.equal(m.get(0)?.kind, "again");
  assert.equal(m.get(2)?.count, 3);
});

test("covers that only cost the same are never folded", () => {
  // No premium line of its own: each cover's own row printed it.
  assert.equal(sharedPolicyPremiums([cover({ premiumSource: null }), cover({ premiumSource: null })]).size, 0);
  for (const other of [{ premium: 241 }, { premiumCurrency: "MYR" }, { premiumFrequency: "monthly" },
    { premiumSource: { ...line, page: 2 } }, { premiumSource: { ...line, documentId: "d2" } }, { premiumSource: { ...line, excerpt: "Rider Premium: S$240.00" } }])
    assert.equal(sharedPolicyPremiums([cover(), cover(other)]).size, 0, JSON.stringify(other));
  assert.equal(sharedPolicyPremiums([cover()]).size, 0);
  assert.equal(sharedPolicyPremiums([cover({ premium: null }), cover({ premium: null })]).size, 0);
});

test("the card says it for the whole policy, and the other card says no premium", () => {
  const card = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.ok(card.includes('policyPremium?.kind==="whole"?`, for ${policyPremium.count===2?"both":"all "+policyPremium.count} covers`'));
  assert.ok(card.includes('cover.premium!=null&&policyPremium?.kind!=="again"'));
  assert.ok(card.includes("policyPremium={policyPremiums.get(ci)}"));
});

test("Premiums says how a yearly premium enters the monthly figure once for the page (round 41 #4)", () => {
  const page = readFileSync("app/records/page.tsx", "utf8");
  assert.equal(page.split("are spread over 12 months in the monthly figure").length - 1, 1, "said once in the page source");
  assert.ok(page.includes('data-testid="premiums-spread-note"'));
  assert.ok(!/function PersonTotal[\s\S]*?spread over 12 months[\s\S]*?\n}/.test(page.slice(page.indexOf("function PersonTotal"), page.indexOf("function LeftOutNote"))), "not under each person");
});

test("a bare period noun reads \"a year\"; the document's own word stays (round 42 #3)", () => {
  for (const [printed, shown] of [["year", "a year"], ["Year", "a year"], ["per annum", "a year"], ["month", "a month"], ["per month", "a month"],
    ["half year", "a half-year"], ["quarter", "a quarter"], ["annual", "annual"], ["Monthly", "Monthly"], ["half-yearly", "half-yearly"],
    ["yearly (by GIRO)", "yearly (by GIRO)"], ["single", "single"]] as const)
    assert.equal(premiumHowOften(printed), shown, printed);
  assert.ok(readFileSync("components/benefit-table-coverage.tsx", "utf8").includes("${premiumHowOften(cover.premiumFrequency)}"));
});

test("a member's Home has no \"Whose document is this?\" panel (round 42 #5)", () => {
  assert.ok(readFileSync("app/page.tsx", "utf8").includes('{!!data?.unclaimed?.length&&role!=="member"&&<section className="section unclaimed-panel"'));
});
