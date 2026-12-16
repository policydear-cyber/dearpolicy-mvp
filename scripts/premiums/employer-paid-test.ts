/**
 * Payments: a policy whose document says the employer pays its premium is named as paid by the employer, with no upload
 * asked for (TE2 round 36, item 2). Pure: no database, no model, no network.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { employerPaysPremium } from "@/lib/policies/employer-paid";
import { paidByEmployerOnly, tableLeftOutNote, unreadPremiumCovers, type TablePremiumCover, type TablePremiumDocument } from "@/lib/policies/premium-summary";
import { uploadCanHelp } from "@/lib/policies/left-out-upload";
import { printedDay } from "@/lib/benefit-table/dates";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|GEMINI|_API_KEY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network in this test"); }) as typeof fetch;

test("a plain statement that the employer pays the premium is read", () => {
  for (const page of ["Group Hospital and Surgical\nPremium is paid by the employer.", "The premium is borne in full by your employer.",
    "Premiums are fully paid by the Company.", "This is an employer-paid group plan. Premiums are not shown on this certificate as they are employer paid.",
    "Contribution: paid by the employer", "This is a non-contributory scheme; premiums are met by the employer."].slice(0, 6)) {
    // The fourth page has "not" in its second sentence, but its first sentence ("employer-paid ... plan") has no premium word: it must not count alone.
    if (page.startsWith("This is an employer-paid")) { assert.equal(employerPaysPremium([page]), false, page); continue; }
    assert.equal(employerPaysPremium([page]), true, page);
  }
  assert.equal(employerPaysPremium(["Certificate of insurance", "Premium is paid by the employer."]), true, "on any page");
});

test("anything less than plain is not read as employer-paid", () => {
  for (const page of [
    "Premium is not paid by the employer.",
    "If the premium is paid by the employer, no receipt is issued.",
    "Premium is partly paid by the employer.",
    "The employer pays a share of the premium.",
    "Premium for dependants is paid by the employer.",
    "Premium for your spouse and children is paid by the employer.",
    "Premium is paid by the employer unless you add optional cover.",
    "Premium for the employee is paid by the employer. Premium for dependants is paid by the employee.",
    "Premium is paid by the employer. Any top-up premium is deducted from your salary.",
    "Premium is paid by the employer. Employee contribution: S$20 a month.",
    "Premium is paid by the employer. You pay the premium for optional riders.",
    "The employer pays for the plan.",
    "Paid by the employer: hospital bills up to S$5,000.",
    "Premium: S$1,240 a year, paid by the policyholder.",
    "",
  ]) assert.equal(employerPaysPremium([page]), false, page);
});

const src = (documentId: string) => ({ documentId, document: documentId + ".pdf", page: 1, excerpt: "Group Hospital and Surgical" });
const cover = (doc: string, product: string): TablePremiumCover => ({ product, cover: "Room and board", plan: null, policyNumber: null, premium: null, premiumFrequency: null, currency: "SGD",
  premiumCurrency: null, premiumNote: null, firstYearPremium: null, firstYearFrom: null, startDate: null, endDate: null, documentPeriodFrom: "01/01/2026", documentPeriodTo: "31/12/2026", documentKind: "personal_proof",
  source: src(doc) as never, premiumSource: null, ended: null } as TablePremiumCover);
const TODAY = printedDay("16/12/2026")!;

test("an employer-paid certificate is named as paid by the employer, not as unread", () => {
  const docs = new Map<string, TablePremiumDocument>([["g", { insurer: "Harbour Life", lapsedOrEnded: false, employerPaid: true }], ["h", { insurer: "Harbour Life", lapsedOrEnded: false }]]);
  assert.deepEqual(unreadPremiumCovers([cover("g", "Group Hospital and Surgical")], [], docs, new Set(), TODAY), [{ name: "Group Hospital and Surgical", why: "employer_paid" }]);
  // Without the statement, as before.
  assert.deepEqual(unreadPremiumCovers([cover("h", "Harbour Shield")], [], docs, new Set(), TODAY), [{ name: "Harbour Shield", why: "unread" }]);
  // Two documents of one policy, only one saying the employer pays: unread, never guessed.
  const both = [{ ...cover("g", "Group Hospital and Surgical"), policyNumber: "GHS-100" }, { ...cover("h", "Group Hospital and Surgical"), policyNumber: "GHS-100" }];
  assert.deepEqual(unreadPremiumCovers(both, [], docs, new Set(), TODAY).map((x) => x.why).includes("employer_paid"), false);
});

test("the note says the employer pays; no upload is asked for", () => {
  assert.equal(tableLeftOutNote([{ name: "Group Hospital and Surgical", why: "employer_paid" }], new Map(), false),
    "The total leaves out Group Hospital and Surgical: its document says the employer pays the premium.");
  assert.equal(tableLeftOutNote([{ name: "A", why: "employer_paid" }, { name: "B", why: "employer_paid" }], new Map(), false),
    "The total leaves out A, B: their documents say the employer pays the premiums.");
  assert.equal(uploadCanHelp(0, 0, [{ why: "employer_paid" }]), false);
  assert.equal(uploadCanHelp(0, 0, [{ why: "employer_paid" }, { why: "unread" }]), true, "another unread premium still asks");
  assert.equal(paidByEmployerOnly(0, 0, [{ why: "employer_paid" }]), true);
  assert.equal(paidByEmployerOnly(1, 0, [{ why: "employer_paid" }]), false, "a policy with no premium printed still asks");
  assert.equal(paidByEmployerOnly(0, 1, [{ why: "employer_paid" }]), false);
  assert.equal(paidByEmployerOnly(0, 0, [{ why: "employer_paid" }, { why: "unread" }]), false);
  assert.equal(paidByEmployerOnly(0, 0, []), false, "nothing on file still asks for an upload");
});
