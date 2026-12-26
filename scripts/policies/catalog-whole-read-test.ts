/** A catalogue reading cut at its output bound (catalog_building replies stopped at 700 and 900 tokens, and the JSON repair
 * kept only the benefits before the cut) is read again with more room; a reading still cut is used for what it holds, the
 * page is treated as not fully read (earlier rows kept), and it is never cached. The cache key names the whole-reading
 * rule, so a cut reply cached before is not reused. The condition reading (condition_catalog_extraction) follows the same
 * rule. Pure logic: no database, network or model.
 *   npm run -s policies:catalog-whole-read-test */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI|GROQ|GEMINI|_MODEL|MODEL_/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;

let passed = 0; const failures: string[] = [];
async function test(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main() {
  const { readWhole, CutReading, CATALOG_BUDGETS, boundedCall, quoteKey } = await import("@/lib/policies/catalog-builder");
  const { TruncatedModelOutput } = await import("@/lib/ai/llm");
  await test("W1 a reply not cut is read once, at the first budget", async () => {
    const asked: number[] = [];
    const v = await readWhole(async (b) => { asked.push(b); return { value: "all", cut: false }; });
    assert.equal(v, "all"); assert.deepEqual(asked, [CATALOG_BUDGETS[0]]);
  });
  await test("W2 a reply cut at the first budget is read again with more room", async () => {
    const asked: number[] = [];
    const v = await readWhole(async (b) => { asked.push(b); return { value: b === CATALOG_BUDGETS[0] ? "half" : "all", cut: b === CATALOG_BUDGETS[0] }; });
    assert.equal(v, "all"); assert.deepEqual(asked, CATALOG_BUDGETS);
  });
  await test("W3 a reply cut at every budget is thrown as CutReading holding the last reading", async () => {
    await assert.rejects(readWhole(async (b) => ({ value: `part@${b}`, cut: true })), (e: unknown) => e instanceof CutReading && (e as InstanceType<typeof CutReading>).partial === `part@${CATALOG_BUDGETS.at(-1)}`);
  });
  await test("W4 the budgets give more room than the old bounds (700 page, 900 categorise), and grow", () => {
    assert.ok(CATALOG_BUDGETS[0] > 900); assert.ok(CATALOG_BUDGETS.every((b, i) => i === 0 || b > CATALOG_BUDGETS[i - 1]));
  });
  await test("W5 an error from the model is not swallowed", async () => {
    await assert.rejects(readWhole(async () => { throw new Error("provider 500"); }), /provider 500/);
  });
  // G1: the cut comes from the reply itself, never from provenance being stored; a reply never reported counts as cut.
  await test("B1 a reply reported whole is not cut", async () => {
    assert.deepEqual(await boundedCall(async (onReply) => { onReply({ truncated: false, finishReason: "end_turn" }); return "v"; }, "e"), { value: "v", cut: false });
  });
  await test("B2 a reply reported cut (flag or finish reason) is cut", async () => {
    assert.equal((await boundedCall(async (onReply) => { onReply({ truncated: true, finishReason: null }); return "v"; }, "e")).cut, true);
    for (const r of ["max_tokens", "length", "MAX_TOKENS"]) assert.equal((await boundedCall(async (onReply) => { onReply({ truncated: false, finishReason: r }); return "v"; }, "e")).cut, true, r);
  });
  await test("B3 a reply never reported (no provenance, no callback) is taken as cut (Critic #419 G1)", async () => {
    assert.deepEqual(await boundedCall(async () => "v", "e"), { value: "v", cut: true });
  });
  await test("B4 a cut reply that could not be repaired is an empty cut reading, so the larger bound is tried (G2)", async () => {
    assert.deepEqual(await boundedCall(async () => { throw new TruncatedModelOutput("cut", "{\"benefits\":[{\"na", true); }, "e"), { value: "e", cut: true });
    const asked: number[] = [];
    const v = await readWhole((b) => { asked.push(b); return boundedCall(async (onReply) => { if (b === CATALOG_BUDGETS[0]) throw new TruncatedModelOutput("cut", "", true); onReply({ truncated: false, finishReason: "end_turn" }); return "all"; }, "none"); });
    assert.equal(v, "all"); assert.deepEqual(asked, CATALOG_BUDGETS);
  });
  await test("B5 a reply that is not cut but does not match the structure still fails as before", async () => {
    await assert.rejects(boundedCall(async () => { throw new TruncatedModelOutput("shape", "{}", false); }, "e"), TruncatedModelOutput);
    await assert.rejects(boundedCall(async () => { throw new Error("provider 500"); }, "e"), /provider 500/);
  });
  // G3: an earlier row of the same printed quote on the same page is the same benefit under another name.
  await test("Q1 one printed row read under two names shares its quote key; another page or quote does not", () => {
    assert.equal(quoteKey("Outpatient  benefit\tS$1,000", 3), quoteKey("outpatient benefit S$1,000", 3));
    assert.notEqual(quoteKey("Outpatient benefit S$1,000", 3), quoteKey("Outpatient benefit S$1,000", 4));
    assert.equal(quoteKey("", 3), null); assert.equal(quoteKey("x", null), null);
  });
  // The call sites: both catalogue readings go through readWhole with the bound per attempt, report the finish reason, and
  // cache under a key that names the whole-reading rule; a CutReading is used for its partial result.
  const src = readFileSync("lib/policies/catalog-builder.ts", "utf8");
  await test("S1 no catalogue call keeps a fixed 700 or 900 output bound", () => {
    assert.ok(!/maxOutputTokens:\s*(?:700|900)\b/.test(src));
    assert.equal((src.match(/maxOutputTokens:budget/g) ?? []).length, 2);
  });
  await test("S2 both caches name the whole-reading rule", () => {
    assert.match(src, /"catalog_page",\{modelPayload,prompt:SYSTEM,whole:true,most:PAGE_ITEMS\}/);
    assert.match(src, /"catalog_categorise",\{payload,prompt:CATEGORISE_SYSTEM,whole:true\}/);
  });
  await test("S3 a page still cut keeps its partial benefits and is treated as not fully read", () => {
    assert.match(src, /error instanceof CutReading\)\{extraction\.benefits\.push\(\.\.\.\(error\.partial[^}]*failedPages\.add\(page\.page_number\)/);
  });
  await test("S4 the cut is read from the call's own finish reason", () => {
    assert.match(readFileSync("lib/ai/whole-reading.ts", "utf8"), /OUTPUT_CUT=\/\^\(\?:max_tokens\|length\|MAX_TOKENS\)\$\//);
    assert.equal((src.match(/boundedCall\(\(onReply\)=>structuredCompletion\(\{onReply,/g) ?? []).length, 2);
    assert.ok(!/onExecutionRecord/.test(src), "the cut must not depend on provenance");
    assert.match(src, /!quoted\.has\(quoteKey\(b\.quote,b\.sourcePage\)/);
  });

  const cond = readFileSync("lib/policies/condition-catalog.ts", "utf8");
  await test("C1 the condition reading is read whole too: per-attempt bound, reply-reported cut, whole-rule cache key, partial kept when still cut", () => {
    assert.ok(!/maxOutputTokens:\s*900\b/.test(cond));
    assert.match(cond, /readWhole\(\(budget\)=>boundedCall\(\(onReply\)=>structuredCompletion\(\{onReply,/);
    assert.match(cond, /maxOutputTokens:budget/);
    assert.match(cond, /"condition_page",\{payload,prompt:SYSTEM,whole:true,most:PAGE_ITEMS\}/);
    assert.match(cond, /error instanceof CutReading\)extraction=error\.partial/);
  });
  // The whole page is read. The benefit reading was given 3,200 characters of a page and the condition reading 3,600.
  const { pageParts, PAGE_PART_CHARS, PAGE_PART_OVERLAP } = await import("@/lib/ai/whole-reading");
  const clause = (i: number) => `${i}. The Company shall not be bound by any notice of assignment until it has been received at the head office in writing.`;
  const smallPrint = (n: number) => Array.from({ length: n }, (_, i) => clause(i + 1)).join("\n");
  const LAST = "We do not cover any treatment for varicose veins until this policy has run for a full year.";
  await test("P1 a printed page is one part, unchanged", () => {
    for (const t of ["", "Benefit\tS$1,000", smallPrint(60)]) { assert.ok(t.length < PAGE_PART_CHARS); assert.deepEqual(pageParts(t), [t]); }
  });
  await test("P2 a longer page is cut at line ends into bounded parts that together hold every line", () => {
    const t = smallPrint(400) + "\n" + LAST, parts = pageParts(t), lines = new Set(t.split("\n"));
    assert.ok(parts.length > 1); assert.ok(parts.every((x) => x.length <= PAGE_PART_CHARS));
    const held = new Set(parts.flatMap((x) => x.split("\n")));
    for (const l of lines) assert.ok(held.has(l), l);
    for (const l of held) assert.ok(lines.has(l), "cut inside a line: " + l);
  });
  await test("P3 a sentence over a cut is whole in one part, wherever the cut falls", () => {
    const wrapped = "We will pay a cash benefit for each day\nthat the insured person is confined\nin a hospital for treatment of an injury.";
    for (let before = 94; before <= 106; before++) {
      const t = smallPrint(before) + "\n" + wrapped + "\n" + smallPrint(80);
      assert.ok(pageParts(t).some((x) => x.includes(wrapped)), `${before} clauses above`);
    }
  });
  await test("P4 a page with no line ends or no spaces is still read to its end", () => {
    for (const t of [smallPrint(400).replace(/\n/g, " "), Array.from({ length: 6000 }, (_, i) => i).join("-")]) {
      const parts = pageParts(t); assert.ok(parts.every((x) => x.length <= PAGE_PART_CHARS)); assert.ok(t.endsWith(parts.at(-1)!));
      let end = 0; for (const x of parts) { const at = t.indexOf(x, Math.max(0, end - PAGE_PART_OVERLAP - 1)); assert.ok(at >= 0 && at <= end); end = at + x.length; }
      assert.equal(end, t.length);
    }
  });
  await test("P5 a condition at the foot of a full page reaches the reader and is kept, once", async () => {
    const { readPageConditions } = await import("@/lib/policies/condition-catalog");
    const env = { READING_MODEL_PROVIDER: "groq", GROQ_API_KEY: "test-token-NOT-REAL", GROQ_BASE_URL: "http://reader.test" };
    const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]])), noNetwork = globalThis.fetch;
    let asked: string[] = [];
    // A stand-in reader that reports the clause only when the text it was given prints it.
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
      const messages = JSON.parse(String(init?.body)).messages as { role: string; content: string }[];
      const text = (JSON.parse(messages.at(-1)!.content) as { text: string }).text; asked.push(text);
      const conditions = text.includes(LAST) ? [{ kind: "exclusion", quote: LAST, appliesToEvents: ["any"] }] : [];
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ conditions }) }, finish_reason: "stop" }], usage: {} }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    Object.assign(process.env, env);
    try {
      for (const [n, calls] of [[45, 1], [400, 5]] as const) {
        asked = [];
        const found = await readPageConditions({ page_number: 7, text: smallPrint(n) + "\n" + LAST }, "Harbour Care");
        assert.equal(found.filter((c) => c.quote === LAST).length, 1, `${n} clauses above it`);
        assert.ok(asked.length <= calls, `${asked.length} readings`);
      }
    } finally {
      globalThis.fetch = noNetwork;
      for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  await test("P7 every benefit and condition of a reply is kept, not the first 8 or 10", async () => {
    const { coerceExtraction } = await import("@/lib/policies/catalog-builder");
    const { coerceConditions } = await import("@/lib/policies/condition-catalog");
    const benefits = Array.from({ length: 24 }, (_, i) => ({ name: `Benefit ${i}`, quote: `Benefit ${i} pays S$${i + 1}00`, formulaKind: "fixed", formulaValue: (i + 1) * 100, currency: "SGD", factKey: null, offsetDays: null, maximumDays: null, conditions: [] }));
    assert.equal(coerceExtraction({ benefits }).benefits.length, 24);
    const conditions = Array.from({ length: 24 }, (_, i) => ({ kind: "exclusion", quote: `We do not pay for cause ${i}`, appliesToEvents: ["any"] }));
    assert.equal(coerceConditions({ conditions }).conditions.length, 24);
    // A runaway reply that repeats itself counts once, and one reading never gives more than its bound.
    assert.equal(coerceConditions({ conditions: Array(200).fill(conditions[0]) }).conditions.length, 1);
    assert.equal(coerceExtraction({ benefits: Array(200).fill(benefits[0]) }).benefits.length, 1);
    assert.equal(coerceConditions({ conditions: Array.from({ length: 200 }, (_, i) => ({ ...conditions[0], quote: `Cause ${i}` })) }).conditions.length, 60);
  });
  await test("P8 a benefit is not lost for a field left out, a fourth condition or a long one", async () => {
    const { coerceExtraction } = await import("@/lib/policies/catalog-builder");
    const kept = coerceExtraction({ benefits: [{ name: "Cash benefit", quote: "We pay S$100", formulaKind: "fixed", formulaValue: 100, conditions: ["a", "b", "c", "d".repeat(300)] }] }).benefits;
    assert.equal(kept.length, 1); assert.equal(kept[0].conditions.length, 4); assert.equal((kept[0] as { factKey?: unknown }).factKey, null);
    assert.equal(coerceExtraction({ benefits: [{ name: "Cash benefit", formulaKind: "fixed", formulaValue: 100 }] }).benefits.length, 0, "no quote, no benefit");
  });
  const { quotedOnlyInExamples, printedOnlyInExamples } = await import("@/lib/documents/in-example");
  await test("P9 a payout told in an example is not a benefit", () => {
    for (const [page, quote] of [
      ["Disability Benefit\nWe will pay 50% of the sum insured.\nExample: Mr Tan is insured for S$100,000 and we will pay him S$50,000.", "we will pay him S$50,000."],
      ["Example 1\nMdm Lee is insured for S$200,000.\nShe loses one eye.\nWe will pay S$100,000.", "We will pay S$100,000."],
      ["For instance, if you are in hospital for three days\nwe will pay S$600 in total.", "we will pay S$600 in total."],
      ["Worked example:\nWe will pay S$900.", "We will pay S$900."],
    ]) assert.equal(quotedOnlyInExamples(page, quote), true, page);
  });
  await test("P9b a row of its own under an example with no full stop is kept (Test engineer), the example's own line is not", () => {
    for (const row of ["Hospital cash: S$200 a day", "Hospital cash S$200 a day", "Dental care up to USD 900 a year"])
      assert.equal(quotedOnlyInExamples("Example: Mr Tan stays 3 days and is paid S$600\n" + row, row), false, row);
    assert.equal(quotedOnlyInExamples("Example: Mr Tan stays 3 days and\nis paid S$600\nHospital cash: S$200 a day", "Hospital cash: S$200 a day"), false, "after a story of two lines");
    assert.equal(quotedOnlyInExamples("Example: Mr Tan is insured for S$100,000 and\nis paid S$50,000 after an accident.", "is paid S$50,000 after an accident."), true);
  });
  await test("P10 a benefit beside, after or also outside an example is kept", () => {
    const rule = "We will pay S$5,000 for a broken bone.";
    for (const page of [
      rule + "\nExample: Mr Tan breaks his arm.", "Example: Mr Tan breaks his arm.\n" + rule, "Example\n4.2 " + rule, "Example\nMr Tan breaks his arm.\n(b) " + rule,
      "Example\nMr Tan breaks his arm.\nHe is in hospital.\nHe goes home.\n" + rule, rule + "\nExample: " + rule, "We cover accidents, for example a fall.\n" + rule,
    ]) assert.equal(quotedOnlyInExamples(page, rule), false, page);
    assert.match(src, /if\(quotedOnlyInExamples\(page\.text,found\.quote\)\)continue;/);
  });
  await test("P11 a heading or a gap ends the example, its person carries it on (Critic)", () => {
    const cases: [boolean, string, string, string][] = [
      [false, "short story then heading", "Example\nMr Tan is paid S$50,000.\nDeath benefit\nWe pay S$100,000 on death.", "We pay S$100,000 on death."],
      [false, "blank line ends it", "Example\nMr Tan is paid S$50,000.\n\nWe pay S$100,000 on death.", "We pay S$100,000 on death."],
      [false, "next sentence, same paragraph line", "Example: Mr Tan is paid S$50,000.\nWe pay S$100,000 on death.", "We pay S$100,000 on death."],
      [false, "heading then rule", "Example\nTotal and permanent disability\nWe pay S$100,000 if you are disabled.", "We pay S$100,000 if you are disabled."],
      [false, "illustration of benefits", "Illustration\nDeath benefit: S$100,000\nTerminal illness: S$100,000", "Terminal illness: S$100,000"],
      [false, "scenario rule", "Scenario 1: If you die in an accident, we pay S$200,000.", "If you die in an accident, we pay S$200,000."],
      [false, "scenario rows", "Scenario\nAccidental death pays S$200,000", "Accidental death pays S$200,000"],
      [false, "example of treatments", "Therapy, for\nexample: acupuncture up to S$500 a year.", "acupuncture up to S$500 a year"],
      [false, "for example mid line", "We pay S$300 a day, for example S$900 for three days.", "We pay S$300 a day"],
      [false, "wrapped 'example,'", "We pay up to S$500 for aids, for\nexample, crutches and walking frames, once a year.", "crutches and walking frames, once a year"],
      [true, "story", "Example: Mr Tan is insured for S$100,000 and is paid S$50,000.", "is paid S$50,000"],
      [true, "story next sentence", "Example: Mr Tan is insured for S$100,000.\nHe is paid S$50,000 for the loss of one eye.", "He is paid S$50,000 for the loss of one eye."],
      [true, "story 2 para", "Example 2\nMr Tan is insured for S$100,000.\nHe loses one eye in an accident.\nHe is paid S$50,000 for the loss of one eye.", "He is paid S$50,000 for the loss of one eye."],
      [true, "story wife", "Example\nMr Tan is insured for S$100,000.\nMr Tan's wife receives S$100,000 on death.", "Mr Tan's wife receives S$100,000 on death."],
      [true, "story long", "Example\nMr Tan is insured.\nHe is 40.\nHe falls.\nHe breaks a leg.\nHe is paid S$2,000 for the fracture.", "He is paid S$2,000 for the fracture."],
      [true, "we pay him", "Example\nMr Tan is insured for S$100,000.\nHe loses one eye. We pay him S$50,000.", "We pay him S$50,000."],
      [true, "we pay Mr", "Example\nMr Tan loses one eye.\nWe pay Mr Tan S$50,000.", "We pay Mr Tan S$50,000."],
      [true, "excess", "Example: Mdm Lim's bill is S$10,000. The most we pay is S$3,500.", "The most we pay is S$3,500."],
      [false, "a rule with he or she", "Example: Mr Tan breaks his arm.\nIf he or she is disabled, we pay S$5,000.", "If he or she is disabled, we pay S$5,000."],
      [false, "a rule with the insured", "Example: Mr Tan breaks his arm.\nWhen the insured is hurt we pay him S$5,000.", "When the insured is hurt we pay him S$5,000."],
      [false, "a rule between", "Example: Mr Tan breaks his arm.\nWe pay S$300 a day in hospital.\nHe may also claim S$50 a day at home.", "He may also claim S$50 a day at home."],
    ];
    for (const [told, name, page, quote] of cases) assert.equal(quotedOnlyInExamples(page, quote), told, name);
  });
  await test("P11b a story under How it works is a story, a rule there is kept", () => {
    for (const [told, page, quote] of [
      [true, "How it works\nMr Tan stays in hospital for 3 days.\nHe is paid S$600.", "He is paid S$600."],
      [true, "How your hospital cash benefit works\nMdm Lee is in hospital for 3 days and is paid RM600.", "is paid RM600"],
      [true, "See how this plan pays:\nMrs Rao breaks her arm. We pay her US$2,000.", "We pay her US$2,000."],
      [true, "Meet Mr Tan\nHe is 40 and buys the plan.\nHe is paid S$50,000 after a stroke.", "He is paid S$50,000 after a stroke."],
      [false, "How it works\nWe will pay S$200 for each day in hospital.", "We will pay S$200 for each day in hospital."],
      [false, "How the benefit is paid\nHospital cash: S$200 a day", "Hospital cash: S$200 a day"],
      [false, "How it works\nMr Tan is paid S$600.\n\nWe will pay S$200 for each day in hospital.", "We will pay S$200 for each day in hospital."],
      [false, "How it works\nMr Tan is paid S$600.\nHospital cash\nWe will pay S$200 for each day in hospital.", "We will pay S$200 for each day in hospital."],
      [false, "How this benefit works\nWe pay your spouse S$20,000 when she gives birth.", "We pay your spouse S$20,000 when she gives birth."],
      [false, "How the plan pays\nIf your wife stays in hospital she gets S$300 a day.\nWe pay S$200 a day for you.", "We pay S$200 a day for you."],
      [false, "How we pay your claim within 14 days is set out here. We will pay S$200 a day.", "We will pay S$200 a day."],
    ] as [boolean, string, string][]) assert.equal(quotedOnlyInExamples(page, quote), told, page);
    for (const [told, page] of [[false, "How your plan works\nMei Tan is covered for S$100,000."], [false, "How it works\nMei Tan, spouse, Plan A"], [true, "Example\nMei Tan is covered for S$100,000."]] as [boolean, string][])
      assert.equal(printedOnlyInExamples([{ text: page }], (l) => /Mei Tan/.test(l)), told, "a person: " + page);
  });
  await test("P12 a sum or an excuse told in an example is taken off nobody's claim (Critic)", async () => {
    const { conditionsFromExtraction } = await import("@/lib/policies/condition-catalog");
    const read = (text: string, quote: string) => conditionsFromExtraction({ page: { page_number: 1, text }, productName: null, raw: { conditions: [{ kind: "sub_limit", quote, amount: 3500, appliesToEvents: ["any"] }] } }).length;
    assert.equal(read("Example: Mdm Lim's bill is S$10,000. The most we pay is S$3,500.", "The most we pay is S$3,500."), 0);
    assert.equal(read("The most we pay is S$3,500.\nExample: Mdm Lim's bill is S$10,000. The most we pay is S$3,500.", "The most we pay is S$3,500."), 1);
  });
  await test("P6 the benefit reading is given every part of the page, and no page reading keeps a cut of its own", () => {
    assert.match(src, /for\(const part of pageParts\(page\.text\)\)\{/); assert.match(src, /\btext:part\}/);
    for (const s of [src, cond]) assert.ok(!/page\.text\.slice\(0,/.test(s));
  });
  if (failures.length) { console.error(failures.join("\n")); console.error(`${passed} passed, ${failures.length} failed`); process.exit(1); }
  console.log(`catalog-whole-read: ${passed} passed, 0 failed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
