/** Scripted tests for the page-image figure check (lib/benefit-table/image-check.ts, page-source.ts, and its use in
 * service.ts): a figure on a page read by OCR is used only when a checker shown the page copies the same figure, blind;
 * otherwise the household is asked, and the figure is used nowhere until then. Made-up documents and names only, fake
 * checkers, no network, no paid call.
 *   npm run benefit-table:image-check-test */
import assert from "node:assert/strict";
import { checkReading, type CheckedReading, type SourceDoc } from "@/lib/benefit-table/check";
import { applyGuards, claimsOf, type GuardRecord } from "@/lib/benefit-table/guards";
import { IMAGE_BATCH, IMAGE_CHECK_PROMPT, IMAGE_CHECK_VERSION, blindWhere, copyConfirms, imageQuestions, periodsIn, readCopies, runImageCheck, type ImageChecker, type PageSource } from "@/lib/benefit-table/image-check";
import { figureCheckMode, figureChecksOn, imageCheckEnabled, imageCheckModels } from "@/lib/benefit-table/guard-flag";
import { userContent, type Attachment, type TableCall, type TableModel } from "@/lib/benefit-table/model";
import { assembleTable, coverKeyOf, figureText, sectionKeyOf } from "@/lib/benefit-table/assemble";
import { shortFigure } from "@/lib/benefit-table/headline";
import { guardStoredReading, readDocument, setFigureConfirmation, tableFor, type Db, type GuardSetup } from "@/lib/benefit-table/service";
import { nativePagesOf, pageSourceFor } from "@/lib/benefit-table/page-source";

let passed = 0;
const failures: string[] = [];
async function test(name: string, fn: () => Promise<void> | void) {
  try { await fn(); passed++; } catch (error) { failures.push(`${name}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`); }
}

// ---- A made-up travel policy whose page 2 was read by OCR, with one OCR misread: "S$1,000" read as "$51,000". ----
const PAGES = [
  { page: 1, text: "POLICY SCHEDULE\nInsured: Lim Ah Kow\nPlan: Business\nCover\tSum Insured\tPremium\nTravel Basic Plan\tS$100,000\tS$120.50 (monthly)" },
  { page: 2, text: "Section 2 Travel inconvenience\nBenefit\tClassic\tBusiness\nTrip postponement\tS$500\t$51,000\nDaily hospital cash\tS$100 per day\tS$200 per day" },
];
const DOC: SourceDoc = { id: "doc-1", name: "Example Travel Policy", readable: true, people: ["Lim Ah Kow"], pages: PAGES };
const row = (column: string, benefit: string, pays: string, value: number, quote: string) => ({ section: "Section 2 Travel inconvenience", column, benefit, pays, value, period: null, basis: null,
  percentOf: null, baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 2, quote });
const reading = () => ({
  document: { kind: "personal_proof", product: "Example Travel Policy", namedPeople: ["Lim Ah Kow"], plan: "Business" },
  covers: [{ person: "Lim Ah Kow", product: "Example Travel Policy", cover: "Travel Basic Plan", plan: "Business", policyNumber: null, sumInsured: 100000, premium: 120.5,
    premiumFrequency: "monthly", asOf: null, page: 1, quote: "Travel Basic Plan\tS$100,000\tS$120.50 (monthly)" }],
  benefits: [
    row("Classic", "Trip postponement", "up_to", 500, "Trip postponement\tS$500\t$51,000"),
    row("Business", "Trip postponement", "up_to", 51000, "Trip postponement\tS$500\t$51,000"),
    row("Business", "Daily hospital cash", "per_day", 200, "Daily hospital cash\tS$100 per day\tS$200 per day"),
  ],
});
const checked = (): CheckedReading => checkReading(DOC, reading());

/** What the page image truly prints in each cell, found from the question's own words. */
const PRINTED: [RegExp, string][] = [
  [/sum insured/, "S$100,000"], [/premium/, "S$120.50 (monthly)"],
  [/"Trip postponement".*"Classic"/, "S$500"], [/"Trip postponement".*"Business"/, "S$1,000"],
  [/"Daily hospital cash".*"Business"/, "S$200 per day"],
];
const truth = (q: string) => PRINTED.find(([re]) => re.test(q))?.[1] ?? null;
/** A fake checker: copies each cell from PRINTED, or what `copy` returns for it. */
function checker(name: string, copy?: (q: string) => string | null | undefined, opts: { throws?: boolean; timeout?: boolean } = {}) {
  const calls: TableCall[] = [];
  const model: TableModel = { choice: { provider: "anthropic", model: name }, async call(c) {
    calls.push(c);
    if (opts.throws) throw Object.assign(new Error("overloaded"), { status: 529 });
    if (opts.timeout) return { json: null, stopReason: "timeout", model: name, input: 500, output: 10, ms: 1 };
    const answers = [...c.user.matchAll(/<q id="(q\d+)">([\s\S]*?)<\/q>/g)].map(([, id, q]) => ({ id, printed: copy?.(q) !== undefined ? copy!(q) : truth(q) }));
    return { json: { answers }, stopReason: "end_turn", model: name, input: 2000, output: 100, ms: 1 };
  } };
  return { model, calls, checker: { model } as ImageChecker };
}
const PAGE: Attachment = { kind: "pdf", mediaType: "application/pdf", data: "JVBERi0=" };
/** ocrPages: the pages read by OCR; the document's other pages (of 1 and 2) are known to have their own text layer. */
const source = (ocrPages: number[], page: (n: number) => Promise<Attachment | null> = async () => PAGE): PageSource => ({ nativePages: [1, 2].filter((n) => !ocrPages.includes(n)), page });
const run = (r: CheckedReading, src: PageSource, a: ReturnType<typeof checker>, b: ReturnType<typeof checker>, o: Partial<Parameters<typeof runImageCheck>[4]> = {}) =>
  runImageCheck(r, src, a.checker, b.checker, { capUsd: 1, now: () => new Date("2026-11-14T00:00:00Z"), ...o });
const keyOf = (r: CheckedReading, where: RegExp, field = "value") => claimsOf(r).find((c) => c.field === field && where.test(c.where))!.key;
const businessKey = (r: CheckedReading) => keyOf(r, /"Trip postponement".*"Business"/);

async function main() {
  await test("the made-up reading passes the existing checks, with 5 figures; the misread one is in it as 51000", () => {
    const r = checked();
    assert.equal(claimsOf(r).length, 5);
    assert.equal(r.benefits[1].value, 51000);
  });

  await test("figures on pages with their own text layer are confirmed by the reading's checks: no call, no spend", async () => {
    const a = checker("first"), b = checker("second");
    const g = await run(checked(), source([]), a, b);
    assert.equal(a.calls.length + b.calls.length, 0);
    assert.ok(Object.values(g.verdicts).every((v) => v.status === "agreed" && v.rounds === 0));
    assert.equal(g.version, IMAGE_CHECK_VERSION);
    assert.equal(g.spentUsd, 0);
  });

  await test("the checker is shown the page and is blind: one call per page, the page attached, and no figure in the questions", async () => {
    const a = checker("first"), b = checker("second");
    await run(checked(), source([1, 2]), a, b);
    assert.equal(a.calls.length, 2, "one call for each page with figures");
    for (const c of a.calls) {
      assert.deepEqual(c.attachments, [PAGE]);
      assert.equal(c.system, IMAGE_CHECK_PROMPT);
      for (const n of ["51000", "51,000", "500", "100,000", "120.5", "200"]) assert.ok(!c.user.includes(n), `question carries ${n}`);
    }
  });

  await test("an OCR misread ($5 for S$) is caught: the figure is not used, the second checker is asked about it alone, and the household is offered the copied figure", async () => {
    const r = checked(), a = checker("first"), b = checker("second");
    const g = await run(r, source([1, 2]), a, b);
    assert.equal(b.calls.length, 1);
    assert.equal([...b.calls[0].user.matchAll(/<q id=/g)].length, 1, "only the doubted figure goes to the second checker");
    const v = g.verdicts[businessKey(r)];
    assert.equal(v.status, "confirm");
    assert.deepEqual(v.candidates, [1000], "the figure the page prints, never the OCR's 51000");
    const others = Object.entries(g.verdicts).filter(([k]) => k !== businessKey(r));
    assert.ok(others.every(([, x]) => x.status === "agreed" && x.rounds === 1));
    const shown = applyGuards(r, g);
    assert.equal(shown.benefits[1].value, null, "never shown with an amount");
    assert.equal(shown.benefits[0].value, 500);
  });

  await test("the second checker's copy confirms a figure the first misread: it is used (2 rounds)", async () => {
    const r = checked(), a = checker("first", (q) => /"Classic"/.test(q) && /Trip/.test(q) ? "S$600" : undefined), b = checker("second");
    const g = await run(r, source([2]), a, b);
    assert.equal(g.verdicts[keyOf(r, /"Trip postponement".*"Classic"/)].status, "agreed");
    assert.equal(g.verdicts[keyOf(r, /"Trip postponement".*"Classic"/)].rounds, 2);
  });

  await test("a copy that prints the same number in another currency does not confirm it", async () => {
    const r = checked(), other = (q: string) => /"Trip postponement".*"Classic"/.test(q) ? "US$500" : undefined;
    const g = await run(r, source([2]), checker("first", other), checker("second", other));
    assert.equal(g.verdicts[keyOf(r, /"Trip postponement".*"Classic"/)].status, "confirm");
  });

  await test("copyConfirms: the copy's own amount, the same kind and period, and no other currency", () => {
    const money = (currency: string | null, per: "once" | "day" | "year" | "month" | null = "once") => ({ currency, per });
    const pct = { currency: null, per: "percent" as const };
    assert.equal(copyConfirms("S$20,000", 20000, money("SGD")), true);
    assert.equal(copyConfirms("S$20,000", 520000, money(null)), false, "the $5 misread");
    assert.equal(copyConfirms("S$1,372,820", 1372.82, money("SGD")), false, "dot thousands read as decimals");
    assert.equal(copyConfirms("RM20,000", 20000, money("SGD")), false);
    assert.equal(copyConfirms("S$20,000", 20000, money(null)), true, "a currency the reading lost confirms the number only");
    assert.equal(copyConfirms("20,000", 20000, money("SGD")), true);
    assert.equal(copyConfirms(null, 200, money("SGD")), false);
    // Critic 2, R485 H1.
    assert.equal(copyConfirms("25%", 25, pct), true);
    assert.equal(copyConfirms("25%", 25, money("SGD")), false, "a percentage never confirms money");
    assert.equal(copyConfirms("S$25", 25, pct), false, "money never confirms a percentage");
    assert.equal(copyConfirms("80% up to S$500", 80, pct), true);
    assert.equal(copyConfirms("80% up to S$500", 500, money("SGD", null)), false, "money is never confirmed by a copy with a percentage (R2-1)");
    assert.equal(copyConfirms("S$200 per day", 200, money("SGD", "day")), true);
    assert.equal(copyConfirms("S$200 per day", 200, money("SGD", "year")), false, "per day is not per year");
    assert.equal(copyConfirms("S$200 per day", 200, money("SGD", "once")), false, "per day is not a lump sum");
    assert.equal(copyConfirms("S$1,000 per year", 1000, money("SGD", "year")), true);
    assert.equal(copyConfirms("S$1,000 half-yearly", 1000, money("SGD", "year")), false, "half-yearly is not yearly");
    assert.equal(copyConfirms("S$150 x 30 days", 30, money("SGD", "once")), false, "another number in the cell is not its amount");
    assert.equal(copyConfirms("S$150 x 30 days", 150, money("SGD", "once")), false, "a multiplier: money is not confirmed");
    // Critic 2, R485 R2-1: every basis the copy prints must be the figure's own period.
    assert.equal(copyConfirms("S$500 per visit", 500, money("SGD", "day")), false);
    assert.equal(copyConfirms("S$5,000 per trip", 5000, money("SGD", "year")), false);
    assert.equal(copyConfirms("S$1,000 per claim", 1000, money("SGD", "year")), false);
    assert.equal(copyConfirms("S$1,000 per disability", 1000, money("SGD", "once")), false);
    assert.equal(copyConfirms("S$3,000 each confinement", 3000, money("SGD", "day")), false);
    assert.equal(copyConfirms("S$2,000,000 lifetime", 2000000, money("SGD", "year")), false);
    assert.equal(copyConfirms("S$50,000 per policy year", 50000, money("SGD", "year")), true);
    assert.equal(copyConfirms("S$3,000 per year", 3000, money("SGD", null)), false, "a cap next to a basis");
    assert.equal(copyConfirms("2 x Sum Insured", 2, money(null)), false);
    assert.equal(copyConfirms("200% of S$50,000", 50000, money("SGD")), false);
    assert.equal(copyConfirms("200% of S$50,000", 200, pct), true);
    assert.equal(copyConfirms("One hundred thousand dollars (S$100,000)", 100000, money("SGD")), true);
    assert.equal(copyConfirms("S$100 per day (S$50 for children)", 50, money("SGD", "day")), false, "TE2 F1: a second figure in the cell is not its own");
    assert.equal(copyConfirms("S$100 per day (S$50 for children)", 100, money("SGD", "day")), true);
    assert.equal(copyConfirms("$520,000", 520000, money("SGD")), false, "a bare $ never establishes a currency");
    assert.equal(copyConfirms("$520,000", 520000, money(null)), true);
    assert.deepEqual(periodsIn("S$120.50 (monthly)"), ["month"]);
    assert.deepEqual(periodsIn("S$100 a day, up to S$3,000 per year"), ["day", "year"]);
    assert.deepEqual(periodsIn("S$500 per trip"), []);
    assert.deepEqual(periodsIn("S$50 p.a."), ["year"]);
    assert.deepEqual(periodsIn("payable daily up to 30 days"), ["day"]);
  });

  await test("the question never prints the figure, even when the OCR'd row, column or plan name carries it (Critic 2, R485 H2)", () => {
    assert.equal(blindWhere('Page 3: the row "Hospital cash S$520 per day", in the column "Plan B (S$520,000)"', [520000]), 'Page 3: the row "Hospital cash S$520 per day", in the column "Plan B (S$…)"');
    assert.equal(blindWhere('Page 3: the row "Hospital cash S$520 per day", in the column "Plan 2"', [520]), 'Page 3: the row "Hospital cash S$… per day", in the column "Plan 2"');
    assert.equal(blindWhere('Page 3: in the column "Plan 1"', [520]), 'Page 3: in the column "Plan 1"', "other numbers stay");
    assert.equal(blindWhere('Page 3: the row "Plan 520K", "S$0.52m", "1.5 million"', [520000, 1500000]), 'Page 3: the row "Plan …", "S$…", "…"', "scale words (R2-2)");
    const r = checked();
    const q = imageQuestions([{ ...claimsOf(r)[0], where: 'Page 2: the row "Trip postponement", in the column "Plan S$500"' }]);
    assert.ok(!/500/.test(q));
    // R2-2: another question in the same call never shows a figure asked in it.
    const two = imageQuestions([{ ...claimsOf(r)[0], value: 520000, where: 'Page 3: Ann\'s cover "Life", plan "Plan B (S$520,000)"' }, { ...claimsOf(r)[1], value: 100000, where: 'Page 3: the row "Death", in the column "Plan B (S$520,000)"' }]);
    assert.ok(!/520/.test(two), two);
  });

  await test("a figure on a page with no record of its own text layer is checked, never agreed unchecked (Critic 2, R485 N1)", async () => {
    const a = checker("first");
    const g = await run(checked(), { nativePages: [], page: async () => PAGE }, a, checker("second"));
    assert.equal(a.calls.length, 2);
    assert.ok(Object.values(g.verdicts).every((v) => v.rounds >= 1));
  });

  await test("readCopies: a malformed, missing or doubled answer is no copy", () => {
    const c = claimsOf(checked()).slice(0, 3);
    assert.deepEqual(readCopies(null, c), [null, null, null]);
    assert.deepEqual(readCopies({ answers: [{ id: "q1", printed: " S$5 " }, { id: "q1", printed: "S$9" }, { id: "q3", printed: "" }, { id: 2, printed: "x" }] }, c), ["S$5", null, null]);
  });

  await test("a page the stored file cannot give: its figures are not confirmed, and no call is made", async () => {
    const r = checked(), a = checker("first"), b = checker("second");
    const g = await run(r, source([2], async () => null), a, b);
    assert.equal(a.calls.length, 0);
    assert.ok(claimsOf(r).filter((c) => c.page === 2).every((c) => g.verdicts[c.key].status === "confirm"));
    assert.ok(claimsOf(r).filter((c) => c.page === 1).every((c) => g.verdicts[c.key].status === "agreed"));
  });

  await test("spend limit: a call whose worst case would pass it is not made, and those figures go to the household", async () => {
    const r = checked(), a = checker("first"), b = checker("second");
    const g = await run(r, source([1, 2]), a, b, { capUsd: 0.0001 });
    assert.equal(a.calls.length, 0);
    assert.equal(g.stopped, "spend");
    assert.ok(Object.values(g.verdicts).every((v) => v.status === "confirm"));
  });

  await test("time limit and a failed call: the figures stay 'checking' for the continuation job, never used", async () => {
    for (const [a, o] of [[checker("first"), { callTime: () => 1000 }], [checker("first", undefined, { timeout: true }), {}], [checker("first", undefined, { throws: true }), {}]] as const) {
      const r = checked();
      const g = await run(r, source([1, 2]), a, checker("second"), o);
      assert.ok(g.stopped === "time" || g.stopped === "error");
      assert.ok(Object.values(g.verdicts).every((v) => v.status === "checking"));
      assert.ok(applyGuards(r, g).benefits.every((x) => x.value == null));
    }
  });

  await test("a resumed check keeps what was settled and asks only what was left", async () => {
    const r = checked(), first = await run(r, source([1, 2]), checker("first"), checker("second"));
    const previous: GuardRecord = { ...first, verdicts: { ...first.verdicts } };
    for (const c of claimsOf(r).filter((x) => x.page === 1)) previous.verdicts[c.key] = { ...previous.verdicts[c.key], status: "checking", value: null };
    const a = checker("first");
    const g = await run(r, source([1, 2]), a, checker("second"), { previous });
    assert.equal(a.calls.length, 1, "page 1 only");
    assert.equal(g.at, first.at);
    assert.equal(g.calls, first.calls + 1);
    assert.equal(g.verdicts[businessKey(r)].status, "confirm");
  });

  await test("a page with more figures than one call takes is asked in batches", async () => {
    // Figures that no label prints (a label number equal to a figure asked in the same call is masked: R2-2).
    const lines = Array.from({ length: IMAGE_BATCH + 5 }, (_, i) => `Item ${i + 1}\tS$${(i + 1) * 1000}`);
    const doc: SourceDoc = { id: "d2", name: "Long schedule", readable: true, pages: [{ page: 1, text: "Schedule of benefits\n" + lines.join("\n") }] };
    const r = checkReading(doc, { document: { kind: "scheme_terms", product: "Example Group Plan", namedPeople: [], plan: null }, covers: [],
      benefits: lines.map((l, i) => ({ section: "Schedule of benefits", column: null, benefit: `Item ${i + 1}`, pays: "amount", value: (i + 1) * 1000, period: null, basis: null, percentOf: null,
        baseAmount: null, baseQuote: null, cap: null, capQuote: null, conditions: [], page: 1, quote: l })) });
    const a = checker("first", (q) => `S$${Number(/"Item (\d+)"/.exec(q)?.[1]) * 1000}`);
    const g = await run(r, source([1]), a, checker("second"));
    assert.deepEqual(a.calls.map((c) => [...c.user.matchAll(/<q id=/g)].length), [IMAGE_BATCH, 5]);
    assert.ok(Object.values(g.verdicts).every((v) => v.status === "agreed"));
  });

  await test("the model call sends the attached page before the questions; with none, the plain prompt as before", () => {
    const base = { system: "s", user: "u", schema: {}, maxTokens: 1 };
    assert.equal(userContent(base), "u");
    assert.deepEqual(userContent({ ...base, attachments: [PAGE, { kind: "image", mediaType: "image/png", data: "iVBO" }] }), [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" } },
      { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBO" } },
      { type: "text", text: "u" },
    ]);
  });

  await test("switch: off by default, same production and account gates as the guards; it replaces the guards when both are on", () => {
    const env = (e: Record<string, string>) => ({ NODE_ENV: "test", ...e }) as NodeJS.ProcessEnv;
    assert.equal(imageCheckEnabled(env({}), "a"), false);
    assert.equal(imageCheckEnabled(env({ DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: "b" }), "a"), false);
    assert.equal(imageCheckEnabled(env({ DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: "a" }), "a"), true);
    assert.equal(imageCheckEnabled(env({ DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: "a" })), false);
    assert.equal(imageCheckEnabled(env({ DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: "a", VERCEL: "1" }), "a"), false);
    assert.equal(imageCheckEnabled(env({ DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: "a", VERCEL: "1", DEARPOLICY_FIGURE_GUARDS_ALLOW_PRODUCTION: "1" }), "a"), true);
    assert.equal(imageCheckEnabled(env({ DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_FIGURE_GUARDS_ALL_ACCOUNTS: "1" }), "z"), true);
    assert.equal(figureCheckMode(env({ DEARPOLICY_FIGURE_GUARDS: "1", DEARPOLICY_ALPHA_ACCOUNTS: "a" }), "a"), "guards");
    assert.equal(figureCheckMode(env({ DEARPOLICY_FIGURE_GUARDS: "1", DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: "a" }), "a"), "image");
    assert.equal(figureChecksOn(env({}), "a"), false);
    assert.deepEqual(imageCheckModels(env({})).map((m) => m.model), ["claude-sonnet-5-5", "claude-opus-5-5"]);
    assert.deepEqual(imageCheckModels(env({ DEARPOLICY_IMAGE_CHECK_MODELS: "claude-x, claude-y" })).map((m) => m.model), ["claude-x", "claude-y"]);
    assert.throws(() => imageCheckModels(env({ DEARPOLICY_IMAGE_CHECK_MODELS: "claude-x" })));
    assert.throws(() => imageCheckModels(env({ DEARPOLICY_IMAGE_CHECK_MODELS: "gpt-4,claude-y" })));
  });

  await test("page source: only pages without their own text layer are checked; the file is read once; a file with no pages to show gives none", async () => {
    const rows = [{ page_number: 1, m: "native" }, { page_number: 2, m: "ocr" }, { page_number: 3, m: "part_checked" }, { page_number: 4, m: "" }];
    let reads = 0;
    const db: Db = async (sql) => sql.includes("FROM policy_pages") ? (sql.includes("= 'native'") ? rows.filter((r) => r.m === "native") : rows) : sql.includes("FROM policies") ? [{ storage_key: "k" }] : [];
    assert.deepEqual(await nativePagesOf(db, "a", "p"), [1]);
    const tools = { readFile: async () => { reads++; return new Uint8Array([1]); }, asPdf: async (b: Uint8Array) => b, onePage: async (_pdf: Uint8Array, n: number) => new Uint8Array([n]) };
    const s = await pageSourceFor(db, "a", "p", tools);
    assert.deepEqual(s.nativePages, [1]);
    assert.deepEqual(await s.page(2), { kind: "pdf", mediaType: "application/pdf", data: Buffer.from([2]).toString("base64") });
    await s.page(3);
    assert.equal(reads, 1);
    const none = await pageSourceFor(db, "a", "p", { ...tools, asPdf: async () => null });
    assert.equal(await none.page(2), null);
    const broken = await pageSourceFor(db, "a", "p", { ...tools, onePage: async () => { throw new Error("bad page"); } });
    assert.equal(await broken.page(2), null);
    const gone = await pageSourceFor(db, "a", "p", { ...tools, readFile: async () => { throw new Error("gone"); } });
    assert.equal(await gone.page(2), null);
  });

  // ---- End to end through readDocument and the Coverage table, with a fake database. ----
  const A = "acct-1";
  let stamp = 0;
  function fakeDb() {
    const s = { readings: new Map<string, { account_id: string; reading: string; read_at?: string }>(), figures: new Map<string, { account_id: string; policy_id: string; claim_key: string; value: number }>() };
    const db: Db = async (sql, p) => {
      const q = sql.replace(/\s+/g, " ").trim();
      if (q.includes("to_regclass('public.benefit_figure_confirmations')")) return [{ ok: true }];
      if (q.startsWith("SELECT to_regclass")) return [{ ok: true }];
      if (q.startsWith("SELECT id, display_name, preferred_name FROM family_members")) return p[0] === A ? [{ id: "p1", display_name: "Lim Ah Kow", preferred_name: null }] : [];
      if (q.startsWith("SELECT id, original_filename, processing_status"))
        return p[0] === A && (p.length < 2 || p[1] === DOC.id) ? [{ id: DOC.id, account_id: A, original_filename: "Example Travel Policy.pdf", processing_status: "ready", lifecycle_state: "active", superseded_at: null, reading_live: true }] : [];
      if (q.startsWith("SELECT policy_id, page_number, text FROM policy_pages")) return p[0] === A ? PAGES.map((x) => ({ policy_id: DOC.id, page_number: x.page, text: x.text })) : [];
      if (q.startsWith("INSERT INTO benefit_readings")) { s.readings.set(p[0] as string, { account_id: p[1] as string, reading: p[2] as string, read_at: `t${++stamp}` }); return []; }
      if (q.startsWith("SELECT reading, read_at::text AS read_at FROM benefit_readings WHERE policy_id=$1")) { const r = s.readings.get(p[0] as string); return r && r.account_id === p[1] ? [{ reading: r.reading, read_at: r.read_at }] : []; }
      if (q.startsWith("SELECT reading FROM benefit_readings WHERE policy_id=$1")) { const r = s.readings.get(p[0] as string); return r && r.account_id === p[1] ? [{ reading: r.reading }] : []; }
      if (q.startsWith("UPDATE benefit_readings SET reading=jsonb_set(reading, '{guards}'")) {
        const r = s.readings.get(p[0] as string);
        if (!r || r.account_id !== p[1] || r.read_at !== p[3]) return [];
        r.reading = JSON.stringify({ ...JSON.parse(r.reading), guards: JSON.parse(p[2] as string) });
        return [{ ok: 1 }];
      }
      if (q.startsWith("SELECT policy_id, reading FROM benefit_readings")) return [...s.readings].filter(([, r]) => r.account_id === p[0]).map(([policy_id, r]) => ({ policy_id, reading: r.reading }));
      if (q.startsWith("SELECT section_key, cover_key, why, chosen_by FROM benefit_links"))
        return [{ section_key: sectionKeyOf(DOC.id, { section: "Section 2 Travel inconvenience", column: "Business" }), cover_key: coverKeyOf({ product: "Example Travel Policy", cover: "Travel Basic Plan", plan: "Business" }), why: "test", chosen_by: "household" }];
      if (q.startsWith("SELECT family_member_id, cover_key, status, sum_insured, updated_at FROM benefit_confirmations")) return [];
      if (q.startsWith("SELECT policy_id, claim_key, value FROM benefit_figure_confirmations")) return [...s.figures.values()].filter((f) => f.account_id === p[0]);
      if (q.startsWith("INSERT INTO benefit_figure_confirmations")) { s.figures.set(`${p[0]}|${p[1]}|${p[2]}`, { account_id: p[0] as string, policy_id: p[1] as string, claim_key: p[2] as string, value: p[3] as number }); return []; }
      if (q.startsWith("UPDATE policies") || q.startsWith("DELETE FROM benefit_links") || q.startsWith("INSERT INTO benefit_links")) return [];
      throw new Error("fake db: unexpected statement " + q.slice(0, 90));
    };
    return { db, s };
  }
  const readerModel = () => { const calls: TableCall[] = []; const model: TableModel = { choice: { provider: "anthropic", model: "reader-1" },
    async call(c) { calls.push(c); return { json: reading(), stopReason: "end_turn", model: "reader-1", input: 100, output: 50, ms: 1 }; } }; return { model, calls }; };
  const setup = (a: ReturnType<typeof checker>, b: ReturnType<typeof checker>, pages = [2]): GuardSetup => ({ kind: "image", first: a.checker, second: b.checker, capUsd: 1, source: async () => source(pages) });
  const envOn = () => { process.env.DEARPOLICY_IMAGE_FIGURE_CHECK = "1"; process.env.DEARPOLICY_ALPHA_ACCOUNTS = A; };
  const envOff = () => { delete process.env.DEARPOLICY_IMAGE_FIGURE_CHECK; delete process.env.DEARPOLICY_ALPHA_ACCOUNTS; };
  const tripFigure = (t: Awaited<ReturnType<typeof tableFor>>) => t.table.people[0]?.rows.find((x) => x.benefit === "Trip postponement" && x.column === "Business")?.figure;

  await test("switch on, end to end: the OCR misread is never shown; the household is asked with the page's figure, and their answer is used", async () => {
    envOn();
    try {
      const f = fakeDb(), r1 = readerModel(), a = checker("first"), b = checker("second");
      const res = await readDocument(f.db, r1.model, A, DOC.id, undefined, {}, setup(a, b));
      assert.equal(res.read, true);
      assert.equal(res.figuresChecking, 0);
      assert.equal(a.calls.length, 1, "page 2 only: page 1 has its own text layer");
      const t = await tableFor(f.db, A);
      assert.equal(tripFigure(t)?.kind, "none", "51000 is never shown");
      assert.equal(t.figureChecks?.length, 1);
      assert.deepEqual(t.figureChecks![0].candidates, [1000]);
      await setFigureConfirmation(f.db, A, "u1", DOC.id, t.figureChecks![0].claimKey, 1000);
      const after = await tableFor(f.db, A);
      assert.deepEqual(after.figureChecks, []);
      assert.equal((tripFigure(after) as { amount: number }).amount, 1000);
    } finally { envOff(); }
  });

  await test("a check call that fails never loses the paid reading; the continuation finishes it on the same reading", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    const res = await readDocument(f.db, r1.model, A, DOC.id, undefined, {}, setup(checker("first", undefined, { throws: true }), checker("second")));
    assert.equal(res.read, true);
    assert.equal(res.figuresChecking, 3);
    const g = JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord;
    assert.equal(g.stopped, "error");
    const a = checker("first");
    const done = await guardStoredReading(f.db, A, DOC.id, setup(a, checker("second")), {}, g.at);
    assert.equal(done.checked, true);
    assert.equal(a.calls.length, 1);
    const after = JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord;
    assert.equal(Object.values(after.verdicts).filter((v) => v.status === "checking").length, 0);
  });

  await test("the last continuation run sends whatever it could not check to the household, never left 'checking' for ever (Critic 2, R485 N2)", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    await readDocument(f.db, r1.model, A, DOC.id, undefined, {}, setup(checker("first", undefined, { throws: true }), checker("second")));
    const at = (JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord).at;
    await guardStoredReading(f.db, A, DOC.id, setup(checker("first", undefined, { throws: true }), checker("second")), {}, at, true);
    const after = JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord;
    assert.equal(Object.values(after.verdicts).filter((v) => v.status === "checking").length, 0);
    assert.ok(Object.values(after.verdicts).filter((v) => v.page === 2).every((v) => v.status === "confirm" && v.value == null));
  });

  await test("a source that cannot be opened (a database error) stores the reading, with its figures left to the continuation", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    const res = await readDocument(f.db, r1.model, A, DOC.id, undefined, {}, { ...setup(checker("first"), checker("second")), source: async () => { throw new Error("db down"); } } as GuardSetup);
    assert.equal(res.read, true);
    assert.ok((res.figuresChecking ?? 0) > 0);
    assert.equal((JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord).version, IMAGE_CHECK_VERSION);
  });

  await test("switch off: a stored image check changes nothing on any page", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    await readDocument(f.db, r1.model, A, DOC.id, undefined, {}, setup(checker("first"), checker("second")));
    const t = await tableFor(f.db, A);
    assert.equal(t.figureChecks, undefined);
    assert.equal((tripFigure(t) as { amount: number }).amount, 51000, "with the switch off the table is exactly as before");
  });

  await test("the continuation job does nothing while the check is off", async () => {
    envOff();
    const { processFigureCheckJob } = await import("@/lib/benefit-table/app");
    await processFigureCheckJob({ account_id: A, payload: { policyId: DOC.id, at: "t", run: 1 } });
  });

  // ---- Switch-on readiness: documents read before the switch was turned on. ----
  await test("switch on: a reading stored before the switch (no image check) uses none of its figures until checked", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    await readDocument(f.db, r1.model, A, DOC.id);
    assert.equal(JSON.parse(f.s.readings.get(DOC.id)!.reading).guards, undefined);
    assert.equal((tripFigure(await tableFor(f.db, A)) as { amount: number }).amount, 51000, "off: exactly as before");
    envOn();
    try {
      const t = await tableFor(f.db, A);
      assert.equal(tripFigure(t)?.kind, "none", "the unchecked misread is never shown");
      assert.ok((t.figureChecks ?? []).length >= 1);
      assert.ok(t.figureChecks!.every((c) => c.status === "checking"), "still being checked, not asked yet");
      const rows = t.table.people[0].rows.filter((x) => x.figure.kind === "none");
      assert.ok(rows.length >= 2);
      assert.ok(rows.every((x) => /still being checked/.test((x.figure as { why: string }).why)), "each withheld row says it is still being checked, never how the row pays (Live site tester, 19 Nov)");
    } finally { envOff(); }
  });

  await test("a share of a sum insured, or a maximum, that is still being checked says so, never 'not printed' or 'not captured' (test engineer on #555, F1, F2)", () => {
    const pages = [
      { page: 1, text: "POLICY SCHEDULE\nInsured: Lim Ah Kow\nCover\tSum Insured\nTravel Basic Plan\tS$100,000" },
      { page: 2, text: "Section 1 Accident\nBenefit\tBusiness\nAccidental death\t100% of Sum Insured\nMedical expenses\t50% of Sum Insured, up to S$20,000" },
    ];
    const doc: SourceDoc = { id: "doc-2", name: "Example Accident Policy", readable: true, people: ["Lim Ah Kow"], pages };
    const pct = (benefit: string, value: number, quote: string, cap: number | null = null) => ({ section: "Section 1 Accident", column: "Business", benefit, pays: "percent", value, period: null, basis: null,
      percentOf: "sum_insured", baseAmount: null, baseQuote: null, cap, capQuote: cap ? "up to S$20,000" : null, conditions: [], page: 2, quote });
    const r = checkReading(doc, {
      document: { kind: "personal_proof", product: "Example Accident Policy", namedPeople: ["Lim Ah Kow"], plan: "Business" },
      covers: [{ person: "Lim Ah Kow", product: "Example Accident Policy", cover: "Travel Basic Plan", plan: "Business", policyNumber: null, sumInsured: 100000, premium: null,
        premiumFrequency: null, asOf: null, page: 1, quote: "Travel Basic Plan\tS$100,000" }],
      benefits: [pct("Accidental death", 100, "Accidental death\t100% of Sum Insured"), pct("Medical expenses", 50, "Medical expenses\t50% of Sum Insured, up to S$20,000", 20000)],
    });
    const keys = claimsOf(r).map((c) => [c.field, c.key] as const);
    assert.deepEqual(keys.map((k) => k[0]).sort(), ["cap", "sum_insured", "value", "value"].sort());
    const fam = [{ id: "p1", display_name: "Lim Ah Kow" }];
    const lk = [{ section: sectionKeyOf(doc.id, { section: "Section 1 Accident", column: "Business" }), cover: coverKeyOf({ product: "Example Accident Policy", cover: "Travel Basic Plan", plan: "Business" }), why: "test" }];
    const tableAt = (verdicts: Record<string, unknown>) => assembleTable([applyGuards(r, { version: IMAGE_CHECK_VERSION, at: "t", verdicts: verdicts as GuardRecord["verdicts"], spentUsd: 0, calls: 0 })], fam, lk).people[0].rows;
    const agreed = (field: string) => Object.fromEntries(keys.filter((k) => k[0] === field).map((k) => [k[1], { status: "agreed", value: claimsOf(r).find((c) => c.key === k[1])!.value, candidates: [] }]));
    // F1: the row's own share is agreed, the sum insured is still being checked.
    const sumHeld = tableAt({ ...agreed("value"), ...agreed("cap") });
    const death = sumHeld.find((x) => x.benefit === "Accidental death")!;
    assert.equal(death.figure.kind, "none");
    assert.match((death.figure as { why: string }).why, /sum insured of Travel Basic Plan, which is still being checked against the document's page/);
    assert.doesNotMatch((death.figure as { why: string }).why, /no sum insured is printed/);
    assert.match(shortFigure(death).note ?? "", /the sum insured is still being checked against the document's page/);
    // A maximum the check confirmed is still shown while only the sum is held back (test engineer on #558, N1).
    const medSum = sumHeld.find((x) => x.benefit === "Medical expenses")!;
    assert.match(shortFigure(medSum).note ?? "", /the sum insured is still being checked against the document's page; up to S\$20,000 \(printed with it on p2\)/);
    assert.match(figureText(medSum.figure), /still being checked against the document's page; up to S\$20,000, printed with it on p2/);
    // Asked, not confirmed.
    const sumAsked = tableAt({ ...agreed("value"), ...agreed("cap"), ...Object.fromEntries(keys.filter((k) => k[0] === "sum_insured").map((k) => [k[1], { status: "confirm", value: null, candidates: [] }])) });
    assert.match(shortFigure(sumAsked.find((x) => x.benefit === "Accidental death")!).note ?? "", /the sum insured is not confirmed against the document's page/);
    // F2: the share and the sum are agreed, the maximum is still being checked.
    const capHeld = tableAt({ ...agreed("value"), ...agreed("sum_insured") });
    const medical = capHeld.find((x) => x.benefit === "Medical expenses")!;
    assert.equal(medical.figure.kind, "none", "no amount without its maximum");
    assert.match((medical.figure as { why: string }).why, /maximum printed with it on p2 that is still being checked against the document's page/);
    assert.doesNotMatch((medical.figure as { why: string }).why, /not captured/);
    assert.match(shortFigure(medical).note ?? "", /its maximum is still being checked against the document's page/);
    assert.equal((capHeld.find((x) => x.benefit === "Accidental death")!.figure as { amount: number }).amount, 100000, "a row with every figure agreed is worked out");
    // Everything agreed: both rows are worked out, as before.
    const all = tableAt({ ...agreed("value"), ...agreed("sum_insured"), ...agreed("cap") });
    assert.deepEqual(all.map((x) => [x.benefit, (x.figure as { amount?: number }).amount]), [["Accidental death", 100000], ["Medical expenses", 20000]]);
  });

  await test("switch on: the first check of a stored reading runs without a re-read; the misread goes to the household, the rest is used", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    await readDocument(f.db, r1.model, A, DOC.id);
    const readAt = f.s.readings.get(DOC.id)!.read_at!;
    envOn();
    try {
      const a = checker("first"), b = checker("second");
      const done = await guardStoredReading(f.db, A, DOC.id, setup(a, b), {}, undefined, false, readAt);
      assert.equal(done.checked, true);
      assert.equal(r1.calls.length, 1, "the document is not read again");
      assert.equal(a.calls.length, 1, "page 2 only: page 1 has its own text layer");
      const t = await tableFor(f.db, A);
      assert.equal(tripFigure(t)?.kind, "none");
      assert.deepEqual(t.figureChecks!.map((c) => [c.status, c.candidates]), [["confirm", [1000]]]);
      assert.match((tripFigure(t) as { why: string }).why, /not confirmed against the document's page/);
      const hospital = t.table.people[0].rows.find((x) => x.benefit === "Daily hospital cash" && x.column === "Business")?.figure as { amount: number };
      assert.equal(hospital.amount, 200, "a confirmed figure is used");
      // Queued again (a second job, a later day): nothing is paid twice.
      const again = checker("first");
      assert.equal((await guardStoredReading(f.db, A, DOC.id, setup(again, checker("second")), {}, undefined, false, readAt)).checked, false);
      assert.equal(again.calls.length, 0);
    } finally { envOff(); }
  });

  await test("the first check of a stored reading does nothing, and pays nothing, once the document was read again", async () => {
    envOff();
    const f = fakeDb(), r1 = readerModel();
    await readDocument(f.db, r1.model, A, DOC.id);
    const a = checker("first");
    const r = await guardStoredReading(f.db, A, DOC.id, setup(a, checker("second")), {}, undefined, false, "an-older-read-time");
    assert.equal(r.checked, false);
    assert.equal(a.calls.length, 0);
    assert.equal(JSON.parse(f.s.readings.get(DOC.id)!.reading).guards, undefined);
  });

  await test("a check of an earlier version (or the text guards) is replaced with a fresh one, with a start time of its own", async () => {
    const r = checked();
    const old: GuardRecord = { version: "2026-11-06.1", at: "2026-11-06T00:00:00.000Z", verdicts: Object.fromEntries(claimsOf(r).map((c) => [c.key, { status: "agreed" as const, value: c.value, per: c.per, page: c.page, line: c.excerpt, candidates: [], rounds: 1 }])), spentUsd: 0, calls: 5, stopped: null };
    const a = checker("first");
    const g = await run(r, source([2]), a, checker("second"), { previous: old });
    assert.equal(g.version, IMAGE_CHECK_VERSION);
    assert.equal(g.at, "2026-11-14T00:00:00.000Z");
    assert.equal(a.calls.length, 1, "the old agreement settles nothing");
    assert.equal(g.verdicts[businessKey(r)].status, "confirm");
  });

  await test("a figure with no verdict in a reading whose check already ran (a figure a later version recognises) is checked without a re-read, never left 'checking' (fresh review, 12 Dec)", async () => {
    envOn();
    try {
      const f = fakeDb(), r1 = readerModel(), a = checker("first"), b = checker("second");
      await readDocument(f.db, r1.model, A, DOC.id, undefined, {}, setup(a, b));
      // The stored check has no verdict for one figure: what a reading checked by an earlier version of the app looks like
      // once the app recognises one more figure in it.
      const row = f.s.readings.get(DOC.id)!, stored = JSON.parse(row.reading) as { guards: GuardRecord };
      const before = structuredClone(stored.guards);
      const hospitalKey = Object.entries(before.verdicts).find(([, v]) => v.page === 2 && v.status === "agreed")![0];
      delete stored.guards.verdicts[hospitalKey];
      row.reading = JSON.stringify(stored);
      const t = await tableFor(f.db, A);
      const waiting = t.figureChecks!.filter((c) => c.status === "checking");
      assert.deepEqual(waiting.map((c) => [c.claimKey, c.documentId]), [[hospitalKey, DOC.id]], "shown as still being checked, and named for the queue");
      // The queued job is the check's last run on that same check (figure-check-job.ts): only the unfinished figure is asked.
      const again = checker("first");
      const done = await guardStoredReading(f.db, A, DOC.id, setup(again, checker("second")), {}, before.at, true);
      assert.equal(done.checked, true);
      assert.equal(r1.calls.length, 1, "the document is not read again");
      assert.equal(again.calls.length, 1);
      assert.equal((again.calls[0].user.match(/<q id=/g) ?? []).length, 1, "only the unfinished figure is asked; a settled one is not asked again");
      const after = JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord;
      assert.equal(after.at, before.at);
      assert.equal(after.verdicts[hospitalKey].status, "agreed");
      for (const [k, v] of Object.entries(before.verdicts)) if (k !== hospitalKey) assert.deepEqual(after.verdicts[k], v, "what was settled stays");
      assert.deepEqual((await tableFor(f.db, A)).figureChecks!.filter((c) => c.status === "checking"), []);
      // The check cannot run (its call fails): the figure goes to the household, never left "checking" for ever.
      delete stored.guards.verdicts[hospitalKey];
      row.reading = JSON.stringify(stored);
      await guardStoredReading(f.db, A, DOC.id, setup(checker("first", undefined, { throws: true }), checker("second")), {}, before.at, true);
      assert.equal((JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord).verdicts[hospitalKey].status, "confirm");
    } finally { envOff(); }
  });

  await test("queueing unfinished checks: only with the image check on, only readings that have their check and nothing queued, once a day, as the check's last run", async () => {
    const { queueUnfinishedFigureChecks } = await import("@/lib/benefit-table/app");
    const { enqueueUnfinishedFigureCheck, figureCheckPayload, MAX_FIGURE_CHECK_RUNS } = await import("@/lib/benefit-table/figure-check-job");
    const on = { NODE_ENV: "test", DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: A } as NodeJS.ProcessEnv;
    const seen: { sql: string; p: unknown[] }[] = [];
    const db: Db = async (sql, p) => { seen.push({ sql, p }); return [{ policy_id: "d1", at: "2026-11-01T00:00:00.000Z" }]; };
    const queued: string[] = [];
    const enqueue = async (id: string, at: string, day: string) => { queued.push(`${id}@${at}@${day}`); };
    const day = () => new Date("2026-12-12T05:00:00Z");
    assert.equal(await queueUnfinishedFigureChecks(A, ["d1", "d1", "d2"], db, on, enqueue, day), 1);
    assert.deepEqual(queued, ["d1@2026-11-01T00:00:00.000Z@2026-12-12"]);
    assert.deepEqual(seen[0].p, [A, ["d1", "d2"], IMAGE_CHECK_VERSION, "2026-12-12"]);
    const sql = seen[0].sql.replace(/\s+/g, " ");
    assert.ok(/br\.account_id=\$1/.test(sql) && /lifecycle_state='active'/.test(sql) && /superseded_at IS NULL/.test(sql), "the household's own current documents only");
    assert.ok(/COALESCE\(br\.reading->'guards'->>'version',''\) = \$3/.test(sql), "only a reading that has its image check (one with none is queueStoredImageChecks')");
    assert.ok(/fc\.idempotency_key LIKE policies\.id::text \|\| ':figure-check%' AND fc\.status IN \('queued','processing','failed_retryable'\)/.test(sql), "never beside a check that is queued or running");
    assert.ok(/':unfinished:' \|\| \$4/.test(sql), "at most one a day for a reading");
    assert.ok(/ff\.status <> 'succeeded' AND ff\.idempotency_key LIKE policies\.id::text \|\| ':figure-check:' \|\| \(br\.reading->'guards'->>'at'\) \|\| ':unfinished:%'\) < 3/.test(sql), "no more once three such runs did not finish (Critic on #697)");
    seen.length = 0; queued.length = 0;
    assert.equal(await queueUnfinishedFigureChecks(A, [], db, on, enqueue, day), 0);
    assert.equal(await queueUnfinishedFigureChecks(A, ["d1"], db, { NODE_ENV: "test" } as NodeJS.ProcessEnv, enqueue, day), 0);
    assert.equal(await queueUnfinishedFigureChecks(A, ["d1"], db, { ...on, DEARPOLICY_ALPHA_ACCOUNTS: "someone-else" }, enqueue, day), 0);
    assert.equal(await queueUnfinishedFigureChecks(A, ["d1"], db, { NODE_ENV: "test", DEARPOLICY_FIGURE_GUARDS: "1", DEARPOLICY_ALPHA_ACCOUNTS: A } as NodeJS.ProcessEnv, enqueue, day), 0, "the text guards alone queue nothing");
    assert.deepEqual([seen.length, queued.length], [0, 0], "off, or with no document, no database call");
    // The job: the same check's last run, one attempt, a key of its own for the day.
    const inserts: unknown[][] = [];
    const jobs = { query: async (_sql: string, p: unknown[]) => { inserts.push(p); return { rows: [{ id: "j1" }], rowCount: 1 }; } } as unknown as Parameters<typeof enqueueUnfinishedFigureCheck>[0];
    await enqueueUnfinishedFigureCheck(jobs, A, "d1", "2026-11-01T00:00:00.000Z", "2026-12-12");
    assert.equal(inserts[0][2], "d1:figure-check:2026-11-01T00:00:00.000Z:unfinished:2026-12-12");
    const payload = figureCheckPayload(JSON.parse(inserts[0][4] as string));
    assert.deepEqual(payload, { policyId: "d1", at: "2026-11-01T00:00:00.000Z", run: MAX_FIGURE_CHECK_RUNS });
    assert.equal(inserts[0][5], 1, "one attempt: a failed paid run is never retried by the queue");
    const route = (await import("node:fs")).readFileSync("app/api/benefit-table/route.ts", "utf8");
    assert.match(route, /queueUnfinishedFigureChecks\(accountId,\(figureChecks\?\?\[\]\)\.filter\(f=>f\.status==="checking"\)\.map\(f=>f\.documentId\)\)/);
  });

  await test("queueing: with the image check on, each stored reading with no current check is queued once a day; off, no database call", async () => {
    const { queueStoredImageChecks, queueStoredImageChecksEverywhere } = await import("@/lib/benefit-table/app");
    const seen: { sql: string; p: unknown[] }[] = [];
    const db: Db = async (sql, p) => { seen.push({ sql, p }); if (/AS tries/.test(sql)) { assert.deepEqual(p, [IMAGE_CHECK_VERSION, "2026-12-01", A]); return [{ policy_id: "d1", read_at: "t1", tries: 0 }, { policy_id: "d2", read_at: "t2", tries: 2 }]; } return [{ account_id: A }]; };
    const queued: string[] = [];
    const enqueue = async (id: string, at: string, day: string) => { queued.push(`${id}@${at}@${day}`); };
    const noGiveUp = async () => { throw new Error("nothing is given up on before MAX_START_TRIES"); };
    const on = { NODE_ENV: "test", DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: A } as NodeJS.ProcessEnv;
    const day = () => new Date("2026-12-01T05:00:00Z");
    assert.equal(await queueStoredImageChecks(A, db, on, enqueue, day, noGiveUp), 2);
    assert.deepEqual(queued, ["d1@t1@2026-12-01", "d2@t2@2026-12-01"]);
    const sql = seen.find((q) => /AS tries/.test(q.sql))!.sql;
    assert.ok(/lifecycle_state='active'/.test(sql) && /superseded_at IS NULL/.test(sql) && /benefit_figure_check/.test(sql), "only current documents nothing is checking");
    assert.ok(/ORDER BY tries, br\.policy_id/.test(sql), "readings tried on the fewest days first (R504 F1)");
    seen.length = 0; queued.length = 0;
    const off = { NODE_ENV: "test" } as NodeJS.ProcessEnv;
    assert.equal(await queueStoredImageChecks(A, db, off, enqueue), 0);
    assert.equal(await queueStoredImageChecks(A, db, { ...on, DEARPOLICY_ALPHA_ACCOUNTS: "someone-else" }, enqueue), 0);
    assert.equal(await queueStoredImageChecksEverywhere(db, off, async () => true, async () => 1), 0);
    assert.equal(await queueStoredImageChecksEverywhere(db, { ...on, DEARPOLICY_FIGURE_GUARDS: "1", DEARPOLICY_IMAGE_FIGURE_CHECK: "" }, async () => true, async () => 1), 0, "the text guards alone never queue an image check");
    assert.deepEqual(seen, [], "off: no database call");
    assert.equal(await queueStoredImageChecksEverywhere(db, on, async () => true, async (id) => (id === A ? 3 : 0)), 3);
    assert.ok(/AND NOT \(COALESCE\(policies\.extracted_json/.test((seen as { sql: string }[])[0].sql), "the household list uses the same rules as the readings (R504 F1)");
    assert.equal(await queueStoredImageChecksEverywhere(db, on, async () => false, async () => 3), 0, "a household whose table is off is skipped");
    assert.equal(await queueStoredImageChecksEverywhere(async () => { throw new Error("db down"); }, on, async () => true, async () => 1), 0, "never throws");
  });

  await test("a household with nothing to queue does not use up the sweep's households (R504 F1)", async () => {
    const { queueStoredImageChecksEverywhere, IMAGE_CHECK_QUEUE_MAX } = await import("@/lib/benefit-table/app");
    const on = { NODE_ENV: "test", DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_FIGURE_GUARDS_ALL_ACCOUNTS: "1" } as NodeJS.ProcessEnv;
    const ids = Array.from({ length: IMAGE_CHECK_QUEUE_MAX + 5 }, (_, i) => `acct-${String(i).padStart(2, "0")}`);
    const db: Db = async () => ids.map((account_id) => ({ account_id }));
    const asked: string[] = [];
    const n = await queueStoredImageChecksEverywhere(db, on, async () => true, async (id) => { asked.push(id); return id === ids[ids.length - 1] ? 1 : 0; });
    assert.equal(n, 1, "the last household is still reached");
    assert.equal(asked.length, ids.length);
  });

  await test("a reading whose first check was tried on MAX_START_TRIES days is given up on: its figures go to the household, no model call (R504 F2)", async () => {
    const { queueStoredImageChecks, MAX_START_TRIES } = await import("@/lib/benefit-table/app");
    const db: Db = async () => [{ policy_id: "d1", read_at: "t1", tries: MAX_START_TRIES - 1 }, { policy_id: "d2", read_at: "t2", tries: MAX_START_TRIES }];
    const queued: string[] = [], given: string[] = [];
    const on = { NODE_ENV: "test", DEARPOLICY_IMAGE_FIGURE_CHECK: "1", DEARPOLICY_ALPHA_ACCOUNTS: A } as NodeJS.ProcessEnv;
    const n = await queueStoredImageChecks(A, db, on, async (id) => { queued.push(id); }, () => new Date("2026-12-01T00:00:00Z"), async (id) => { given.push(id); return { saved: true }; });
    assert.equal(n, 2);
    assert.deepEqual(queued, ["d1"]);
    assert.deepEqual(given, ["d2"]);
  });

  await test("giving up: text-layer figures stay confirmed, every OCR figure is asked with none offered, and only on that reading (R504 F2)", async () => {
    const { giveUpImageCheck } = await import("@/lib/benefit-table/service");
    envOff();
    const f = fakeDb(), r1 = readerModel();
    await readDocument(f.db, r1.model, A, DOC.id);
    const readAt = f.s.readings.get(DOC.id)!.read_at!;
    assert.equal((await giveUpImageCheck(f.db, A, DOC.id, "an-older-read-time", [1])).saved, false);
    assert.equal(JSON.parse(f.s.readings.get(DOC.id)!.reading).guards, undefined);
    assert.equal((await giveUpImageCheck(f.db, A, DOC.id, readAt, [1])).saved, true);
    const g = JSON.parse(f.s.readings.get(DOC.id)!.reading).guards as GuardRecord;
    assert.equal(g.version, IMAGE_CHECK_VERSION);
    const r = checked();
    for (const c of claimsOf(r)) {
      const v = g.verdicts[c.key];
      if (c.page === 1) assert.equal(v.status, "agreed");
      else { assert.equal(v.status, "confirm"); assert.deepEqual(v.candidates, [], "the OCR text's own figure is never offered"); }
    }
    assert.equal((await giveUpImageCheck(f.db, A, DOC.id, readAt, [1])).saved, false, "never over an image check of this version");
    envOn();
    try {
      const t = await tableFor(f.db, A);
      assert.equal(tripFigure(t)?.kind, "none");
      assert.ok(t.figureChecks!.length > 0 && t.figureChecks!.every((c) => c.status === "confirm"), "asked, not 'still being checked' for ever");
    } finally { envOff(); }
  });

  await test("the first-check job's payload is read back with its start mark; the job does nothing while the check is off", async () => {
    const { figureCheckPayload } = await import("@/lib/benefit-table/figure-check-job");
    assert.deepEqual(figureCheckPayload({ policyId: "d", at: "t", run: 1, start: true }), { policyId: "d", at: "t", run: 1, start: true });
    assert.deepEqual(figureCheckPayload({ policyId: "d", at: "t", run: 2, start: "yes" }), { policyId: "d", at: "t", run: 2 });
    envOff();
    const { processFigureCheckJob } = await import("@/lib/benefit-table/app");
    await processFigureCheckJob({ account_id: A, payload: { policyId: DOC.id, at: "t", run: 1, start: true } });
  });

  if (failures.length) { console.error(`${failures.length} failed, ${passed} passed:\n- ${failures.join("\n- ")}`); process.exit(1); }
  console.log(`image figure check: ${passed} passed`);
}
void main();
