/**
 * What may be kept to learn from reading mistakes: masked layouts (lib/reading-quality/masked-layout.ts) and problem codes
 * (lib/reading-quality/problems.ts). Every name and figure is made up. Pure: no database, no network.
 *   npm run reading:masked-layout-test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { LAYOUT_LIMITS, maskedLayout, maskText } from "@/lib/reading-quality/masked-layout";
import { benefitProblems, problemsOf, detailProblems, failureProblems, isReadingProblem } from "@/lib/reading-quality/problems";
import { failedCard, readCard } from "@/lib/reading-quality/report-card";
import { layoutSharingOffered } from "@/lib/reading-quality/sharing";

test("names, numbers, addresses and wording go; the table's shape, its labels and its currency stay", () => {
  const page = "Example Insurance Pte Ltd\nPolicy Schedule\nName of insured:\tTan Mei Ling\tS1234567D\nAddress: 12 Orchid Road #03-04\nBenefit\tSum insured\nDeath\tS$100,000.00\nHospital cash\tUS$250 per day\nTotal premium\tSGD1,234.50";
  assert.equal(maskText(page), [
    "Xxx Xxx Xxx Xxx", "Policy Schedule", "Name of insured:\tXxx Xxx Xxx\tx9999999x",
    "Xxx: 99 Xxx Xxx #99-99", "Benefit\tSum insured", "Death\tS$999,999.99", "Hospital cash\tUS$999 per day", "Total premium\tSGD9,999.99",
  ].join("\n"));
});

test("a name's length, accents and script are not kept", () => {
  assert.equal(maskText("Li Christopherson José Müller-Ōtani O'Brien"), "Xxx Xxx Xxx Xxx-Xxx x'Xxx");
  assert.equal(maskText("José"), "Xxx", "a combining accent is part of the word");
  assert.equal(maskText("陳美玲 محمد โสม 田中"), "xxx xxx xxx xxx");
  assert.equal(maskText("٣٤ ३४ ４２"), "99 99 99", "digits of any script");
});

test("a policy or identity number leaves nothing but its shape, even when it holds a listed word", () => {
  assert.equal(maskText("LIFE-0098-PLAN7 AGE45 SGD12X"), "LIFE-9999-XXXX9 XXXX99 SGD99x");
  assert.equal(maskText("mei.ling@example.com +65 9123 4567"), "xxx.xxx@xxx.xxx +99 9999 9999");
});

test("a person called by an ordinary word is hidden when the household or the document names them", () => {
  assert.equal(maskText("Name of insured: Grace Policy, page 3"), "Name of insured: Xxx Policy, page 9");
  assert.equal(maskText("Name of insured: Ward Page, page 3", ["Ward Page"]), "Name of insured: Xxx Xxx, xxx 9");
  assert.equal(maskText("Name: Ward", ["Dr. Ward-Lim"]), "Name: Xxx", "each part of the name");
});

test("an illness, a test and a device that share a currency's code are hidden; the currency beside its amount stays (Critic)", () => {
  assert.equal(maskText("Diagnosis: CAD, INR 2.5 on warfarin. AED fitted 2024. Table: AED 3"), "Xxx: XXXX, XXXX 9.9 xxx xxx. XXXX xxx 9999. Table: XXXX 9");
  assert.equal(maskText("Limit CAD 5,000.00\tINR 1,00,000\tAED2,500\tINR 450.00"), "Limit CAD 9,999.99\tINR 9,99,999\tAED9,999\tINR 999.99");
  assert.equal(maskText("\u24d9\u24de\u24d7\u24dd \u{1f159}"), "xxxx x", "letters drawn as symbols");
});

test("a person the household never named is hidden by the label beside them, even when every part of the name is a listed word (TE2)", () => {
  const gone = (text: string) => assert.doesNotMatch(maskText(text), /Page|Day|Ward|Holder|Basic Page/, text);
  for (const label of ["Agent", "Adviser", "Beneficiary", "Beneficiaries", "Witness", "Nominee", "Attending doctor", "Prepared by", "Signed", "Trustee", "Contact"]) {
    gone(`${label}: Page Day`);
    gone(`${label}\tDaisy Ward`);
    gone(`${label}\nPage Day\nDaisy Ward`);
    gone(`${label}:\n\nPage Day`);
  }
  gone("Name of agent: Page Day");
  gone("Agent's name\tPage Day");
  gone("Agent code\t123\tPage Day");
  gone("Dear Mr Ward,");
  gone("Seen by Dr Holder on 3 May");
  gone("Page Day\nWitness");
  gone("Beneficiary\tRelationship\tShare\nPage Day\tSpouse\t50%\nDaisy Ward\tChild\t50%");
  gone("Benefit\tBeneficiary\nDeath\tPage Day");
  assert.equal(maskText("\u2820\u2801 \u{1f1f8}\u{1f1ec}"), "xx xx", "braille and flag letters");
});

test("a listed word that is also a name is kept only in a phrase of insurance, whatever stands beside it (Critic)", () => {
  for (const label of ["Name", "Owner", "Proposer", "Life assured 2", "Spouse", "Child", "Next of kin", "Employee", "Approved by", "Sold by", "Yours sincerely,", "Insured", "Remarks"])
    for (const by of [": ", "\t", "\n", " ", "\n\n"]) for (const name of ["Page Day", "Daisy Ward", "Sum Cash", "WARD PAGE", "Child Holder", "Per Home"])
      assert.doesNotMatch(maskText(`${label}${by}${name}`).slice(label.length), /page|day|ward|cash|holder|home|sum|per/i, `${label}${by}${name}`);
  const kept = "Policy Holder\tSum Insured\tLife Assured\nPage 9\tCash Value\tHospital Cash\nRoom and Board\tDay Surgery\tPer Day\tBASIC PLAN\tInsured Person";
  assert.equal(maskText(kept), kept);
  assert.equal(maskText("Or Mei Ling, The Siauw Giap, Tom Weeks, Is By"), "Xxx Xxx Xxx, Xxx Xxx Xxx, Xxx Xxx, Xxx Xxx");
  assert.equal(maskText("52 WEEKS\t4 weeks or the limit"), "99 WEEKS\t9 weeks or the limit");
  assert.equal(maskText("limit per day, on page 3"), "limit per day, xx page 9".replace("xx", "xxx"));
});

test("a person's label does not take the rest of the page with it", () => {
  assert.equal(maskText("Agent: Page Day\nBenefit\tSum insured\nDeath\tS$100,000"), "Xxx: Xxx Xxx\nBenefit\tSum insured\nDeath\tS$999,999");
  assert.equal(maskText("Agent\tDaisy Ward\nPolicy number\t123\nPlan\tBasic"), "Xxx\tXxx Xxx\nPolicy number\t999\nPlan\tBasic");
  assert.equal(maskText("Beneficiary\tPlan\nPage Day\tBasic\n\nBenefit\tLimit"), "Xxx\tXxx\nXxx Xxx\tBasic\n\nBenefit\tLimit");
});

// The property that matters: whatever the text, no word outside the fixed list and no digit but 9 comes out.
test("nothing outside the fixed list survives, on every readable document in the test library", () => {
  const src = readFileSync("lib/reading-quality/masked-layout.ts", "utf8");
  const list = src.slice(src.indexOf("KEPT_WORDS = new Set(("), src.indexOf(").split(/\\s+/)")).replace(/\/\/.*$/gm, "").match(/"([^"]*)"/g)!.join(" ").replace(/"/g, "").split(/\s+/).filter(Boolean);
  assert.ok(list.length > 100);
  const common = ["may", "june", "grace", "will", "bill", "hope", "joy", "to", "an", "no", "in", "on", "mark", "rose", "dawn", "cancer", "diabetes", "singapore"];
  for (const w of common) assert.ok(!list.includes(w), `${w} is a name, a place or an illness and must not be on the list`);
  const allowed = new Set([...list, "xxx", "xxxx", "x", "s", "us", "a", "hk", "nz", "c", "nt", ..."sgd usd myr rm gbp eur aud nzd hkd cad php inr idr thb jpy cny twd krw vnd zar aed".split(" ")]);
  const texts = [readFileSync("docs/copy.md", "utf8"), readFileSync("docs/migration-runbook.md", "utf8"), src, "Ms Grace May d/o Mr Bill No, 7 June 1988, breast cancer (stage II), Orchid Assurance"];
  for (const text of texts) {
    const out = maskText(text);
    for (const w of out.match(/[\p{L}\p{M}]+/gu) ?? []) assert.ok(allowed.has(w.toLowerCase()), `"${w}" came through`);
    assert.doesNotMatch(out, /[0-8]/);
    assert.equal(out.split("\n").length, text.split("\n").length, "every line stays a line");
  }
});

test("only the first pages are kept, cut to a length, and blank pages are left out", () => {
  const pages = Array.from({ length: 30 }, (_, i) => ({ pageNumber: i + 1, text: i === 1 ? "  \n" : "Benefit 1 ".repeat(2_000) }));
  const kept = maskedLayout(pages, []);
  assert.equal(kept.length, LAYOUT_LIMITS.pages);
  assert.ok(!kept.some((p) => p.page === 2));
  assert.ok(kept.every((p) => p.layout.length <= LAYOUT_LIMITS.charsPerPage));
});

test("every sentence the fact check can give has a code, and a sentence nobody listed keeps no word of itself", () => {
  const src = readFileSync("lib/documents/fact-check.ts", "utf8");
  const said = [...src.matchAll(/\bdrop(?:ped\.push)?\(\s*(?:[^"'`)]*\?\s*)?"([^"]+)"(?:\s*:\s*"([^"]+)")?/g)].flatMap((m) => [m[1], m[2]]).filter((x): x is string => !!x);
  assert.ok(said.length >= 15, `found ${said.length}`);
  for (const s of said) assert.ok(!detailProblems([s]).includes("other_detail"), `no code for "${s}"`);
  assert.deepEqual(detailProblems(["something new about Tan Mei Ling"]), ["other_detail"]);
  assert.deepEqual(benefitProblems(["figure 250000 is Tan Mei Ling's own"]), ["benefit_amount"]);
  assert.deepEqual(benefitProblems(["quite new: S$5,000 for Tan Mei Ling"]), ["other_benefit"]);
  for (const c of [...detailProblems(said), ...benefitProblems(["quote not found on page 3", "x"])]) assert.ok(isReadingProblem(c));
});

test("a report card says what went wrong in codes only", () => {
  const page = { extractionMethod: "native" };
  const facts = { format: "pdf" as const, pages: [page, page], dropped: [], documentRole: "personal_schedule", readInPart: false, amountsNotConfirmed: 0, peopleNotMatched: 0, namedNobodyPrinted: false };
  assert.deepEqual(readCard(facts), { outcome: "read", fileKind: "pdf", pageCount: 2, scannedPages: 0, problems: [] });
  assert.deepEqual(readCard({ ...facts, pages: [{ extractionMethod: "ocr", unchecked: true }, { ...page, unreadable: true }], dropped: ["an insurer name that is not printed in this document"], documentRole: null, amountsNotConfirmed: 2, peopleNotMatched: 1 }),
    { outcome: "read_in_part", fileKind: "scan", pageCount: 2, scannedPages: 1, problems: ["read_in_part", "pages_not_checked", "type_unknown", "insurer", "person_not_matched", "amount_not_confirmed"] });
  assert.deepEqual(readCard({ ...facts, listShortened: true }).problems, ["list_shortened"]);
  assert.equal(readCard({ ...facts, format: "jpeg", pages: [{ extractionMethod: "ocr" }] }).fileKind, "photo");
  assert.deepEqual(failedCard(null, "anything else"), { outcome: "not_read", fileKind: "unknown", pageCount: 0, scannedPages: 0, problems: ["not_read"] });
});

test("a locked file or a reading service that is down is not counted as an unreadable document", async () => {
  const m = await import("@/lib/documents/processing-errors");
  assert.deepEqual(failureProblems(m.PDF_PASSWORD_REQUIRED_MESSAGE), ["password"]);
  assert.deepEqual(failureProblems(m.DOCUMENT_READING_SERVICE_MESSAGE), ["service_down"]);
  assert.deepEqual(failureProblems(m.UNREADABLE_DOCUMENT_MESSAGE), ["not_read"]);
});

test("sharing is offered only with the notice published and the switch on", () => {
  assert.equal(layoutSharingOffered({}, true), false);
  assert.equal(layoutSharingOffered({ DEARPOLICY_LAYOUT_SHARING: "on" }, false), false);
  assert.equal(layoutSharingOffered({ DEARPOLICY_LAYOUT_SHARING: "off" }, true), false);
  assert.equal(layoutSharingOffered({ DEARPOLICY_LAYOUT_SHARING: "on" }, true), true);
});

test("a check that fails for the report card fails nothing else (Critic)", () => {
  assert.deepEqual(problemsOf(() => { throw new Error("x"); }), []);
  assert.deepEqual(problemsOf(() => ({ dropped: [{ why: "quote not found" }] })), ["benefit_row_not_found"]);
});
