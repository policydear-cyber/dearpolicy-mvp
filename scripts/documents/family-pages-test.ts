// A long list of people: the first reading is shown the pages that name the household's own people, wherever they are printed.
// Made-up papers; a stand-in reader, no model and no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LONG_LIST_NOTE, coverReadingPending, longListAdvice } from "../../lib/documents/failure-advice";
import { readyNote } from "../../lib/rag/ingest";
import { READING_SAMPLE, SHORT_READING_SAMPLE, buildCodeOnlyExtraction, compactSample, extractPolicyStructure, replyCutShort, withFamilyPages } from "../../lib/ai/extract-policy";
import { DOCUMENT_READ_IN_PART_FINAL_MESSAGE, withPageNotes } from "../../lib/documents/processing-errors";
import { FAMILY_PAGES_MOST, SHORT_FAMILY_CHARS, familyPages } from "../../lib/documents/family-pages";
import { personNamed } from "../../lib/documents/fact-check";
// The stand-in reader answers in one provider's shape, so no model setting of the machine (CI presets one) may choose another.
for (const k of Object.keys(process.env)) if (/API_KEY|ANTHROPIC|OPENAI|GROQ|GEMINI|MODEL/i.test(k)) delete process.env[k];
let pass = 0, fail = 0;
const T = async (name: string, fn: () => void | Promise<void>) => { try { await fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, (e as Error).message); } };
const doc = (...texts: string[]) => texts.map((text, i) => ({ pageNumber: i + 1, text })) as never as Parameters<typeof compactSample>[0];
const sample = (pages: ReturnType<typeof doc>) => compactSample(pages, READING_SAMPLE.maxChars, READING_SAMPLE.perPageChars);
const read = (pages: ReturnType<typeof doc>, ...names: string[]) => withFamilyPages(sample(pages), pages, names, READING_SAMPLE.perPageChars);
const FIRST = ["Aldous", "Berta", "Cedric", "Dorcas", "Edmund", "Freya", "Gilbert", "Hester", "Ivor", "Juno"], LAST = ["Quill", "Rusk", "Sorrel", "Thistle", "Umber"];
/** A page of a member list: fifty people nobody in the household knows, and whoever is put among them. */
const roster = (n: number, ...own: string[]) => ["Group Member List", "Name\tPlan\tHospital limit", ...FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}${n}\tPlan B\tS$40,000`)), ...own.map((o) => `${o}\tPlan A\tS$90,000`)].join("\n");
const COVER = "Certificate of Insurance\nHarbour Group Cover\nPolicy number HG-55120";

(async () => {
  await T("F1 a family member listed on the seventh of ten pages is shown to the reader", () => {
    const pages = doc(COVER, ...[2, 3, 4, 5, 6].map((n) => roster(n)), roster(7, "Nadia Rahman"), roster(8), roster(9), roster(10));
    assert.ok(!personNamed(sample(pages), "Nadia Rahman"), "the control: five pages do not reach it");
    const shown = read(pages, "Nadia Rahman");
    assert.ok(shown.includes("--- PAGE 7 ---") && shown.includes("Nadia Rahman\tPlan A\tS$90,000"));
  });
  await T("F2 two family members on two far pages are both shown, in page order", () => {
    const pages = doc(COVER, ...[2, 3, 4, 5].map((n) => roster(n)), roster(6, "Omar Rahman"), roster(7), roster(8, "Nadia Rahman"), roster(9), roster(10));
    const shown = read(pages, "Nadia Rahman", "Omar Rahman");
    assert.ok(shown.includes("Omar Rahman") && shown.includes("Nadia Rahman"));
    assert.ok(shown.lastIndexOf("--- PAGE 6 ---") < shown.lastIndexOf("--- PAGE 8 ---"));
  });
  await T("F3 a name printed below one page's share is shown with its row", () => {
    const page = roster(1) + "\n" + "Notes on how the plan works for members and what each plan pays.\n".repeat(120) + "Nadia Rahman\tPlan A\tS$90,000\nEnd of list";
    const pages = doc(COVER, page);
    assert.ok(page.indexOf("Nadia") > READING_SAMPLE.perPageChars && !sample(pages).includes("Nadia Rahman"));
    const shown = read(pages, "Nadia Rahman");
    assert.ok(shown.includes("Nadia Rahman\tPlan A\tS$90,000\nEnd of list"));
  });
  await T("F7 a covering letter to the member does not hide the page with their row of cover", () => {
    const pages = doc("Harbour Group Cover\nDear Nadia Rahman,\nYour cover is set out in the list below.", ...[2, 3, 4, 5, 6].map((n) => roster(n)), roster(7, "Nadia Rahman"), roster(8), roster(9));
    assert.ok(sample(pages).includes("Nadia Rahman") && !sample(pages).includes("S$90,000"));
    assert.ok(read(pages, "Nadia Rahman").includes("Nadia Rahman\tPlan A\tS$90,000"));
  });
  await T("F8 a name in the heading of every page adds no page", () => {
    const pages = doc(...Array.from({ length: 12 }, (_, i) => `Policy of Nadia Rahman\tHG-55120\tPage ${i + 1}\nGeneral terms of the plan. We pay up to S$5,000 for an injury.`));
    assert.equal(read(pages, "Nadia Rahman"), sample(pages));
  });
  await T("F4 nothing is added when the names are already shown, are printed nowhere, or cannot tell people apart", () => {
    const pages = doc(COVER + "\nInsured: Nadia Rahman", ...[2, 3, 4, 5, 6, 7, 8].map((n) => roster(n, "Nadia Rahman", "Mum")));
    assert.equal(read(pages, "Nadia Rahman", "Someone Else", "Mum", "", "Freya"), sample(pages));
    assert.equal(read(pages), sample(pages));
  });
  await T("F5 one page is added once for several people on it, and never more than the bound", () => {
    const together = doc(COVER, ...[2, 3, 4, 5, 6].map((n) => roster(n)), roster(7, "Nadia Rahman", "Omar Rahman"), roster(8), roster(9));
    assert.equal(familyPages(sample(together), together, ["Nadia Rahman", "Omar Rahman"], READING_SAMPLE.perPageChars).match(/--- PAGE/g)?.length, 1);
    const names = ["Nadia Rahman", "Omar Rahman", "Sara Rahman", "Yusuf Rahman", "Laila Rahman", "Idris Rahman"];
    const apart = doc(COVER, ...[2, 3, 4, 5].map((n) => roster(n)), ...names.map((x, i) => roster(6 + i, x)), roster(12), roster(13));
    const more = familyPages(sample(apart), apart, names, READING_SAMPLE.perPageChars);
    assert.ok(more.match(/--- PAGE/g)!.length <= FAMILY_PAGES_MOST);
    assert.ok(more.length <= FAMILY_PAGES_MOST * (READING_SAMPLE.perPageChars + 40));
  });
  await T("F9 a birth date or a member number beside the name is not their row of cover", () => {
    for (const first of ["Nadia Rahman\t01 JAN 1990", "Nadia Rahman\tHRB 55120"]) {
      const pages = doc(COVER + "\n" + first, ...[2, 3, 4, 5, 6].map((n) => roster(n)), roster(7, "Nadia Rahman"), roster(8), roster(9));
      assert.ok(read(pages, "Nadia Rahman").includes("Nadia Rahman\tPlan A\tS$90,000"), first);
    }
  });
  await T("F10 a second, shorter reading is given the row under its headings, not a page of other people", () => {
    const pages = doc(COVER, ...[2, 3, 4, 5, 6].map((n) => roster(n)), roster(7, "Nadia Rahman"), roster(8), roster(9));
    const short = compactSample(pages, SHORT_READING_SAMPLE.maxChars, SHORT_READING_SAMPLE.perPageChars);
    const more = familyPages(short, pages, ["Nadia Rahman"], SHORT_FAMILY_CHARS);
    assert.ok(more.includes("Name\tPlan\tHospital limit") && more.includes("Nadia Rahman\tPlan A\tS$90,000"));
    assert.ok(more.length <= SHORT_FAMILY_CHARS + 40 && (more.match(/S\$40,000/g) ?? []).length < 25, String(more.length));
  });
  await T("F11 the row is whole wherever it falls on the page", () => {
    for (const share of [SHORT_FAMILY_CHARS, READING_SAMPLE.perPageChars]) for (let before = 0; before < share + 400; before += 37) {
      const page = "Name\tPlan\tLimit\n" + "A stranger\tB\n".repeat(Math.floor(before / 13)) + "x".repeat(before % 13) + "\nNadia Rahman\tPlan A\tS$90,000\nEnd";
      assert.ok(familyPages("", doc(page), ["Nadia Rahman"], share).split("\n").includes("Nadia Rahman\tPlan A\tS$90,000"), `${share} ${before}`);
    }
  });
  await T("F6 the reading call is sent the page, and never a household name the paper does not print", async () => {
    const env = { READING_MODEL_PROVIDER: "groq", GROQ_API_KEY: "test-token-NOT-REAL", GROQ_BASE_URL: "http://reader.test" };
    const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]])), realFetch = globalThis.fetch;
    const sent: string[] = [];
    globalThis.fetch = (async (_: unknown, init?: RequestInit) => { sent.push(String(init?.body)); throw new Error("(401) stand-in reader stops here"); }) as typeof fetch;
    Object.assign(process.env, env);
    try {
      const pages = doc(COVER, ...[2, 3, 4, 5, 6].map((n) => roster(n)), roster(7, "Nadia Rahman"), roster(8), roster(9));
      await assert.rejects(extractPolicyStructure(pages, undefined, ["Nadia Rahman", "Zebedee Outsider"]));
    } finally {
      globalThis.fetch = realFetch;
      for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    assert.ok(sent.length >= 1 && sent[0].includes("Nadia Rahman"), `${sent.length} calls`);
    assert.ok(!sent.some((s) => s.includes("Zebedee")));
  });
  await T("F14 a reply too long even for the shorter part still tells the household what helps", async () => {
    const env = { READING_MODEL_PROVIDER: "groq", GROQ_API_KEY: "test-token-NOT-REAL", GROQ_BASE_URL: "http://reader.test" };
    const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]])), realFetch = globalThis.fetch;
    const cut = JSON.stringify(buildCodeOnlyExtraction(doc(COVER))).slice(0, 60);
    globalThis.fetch = (async () => new Response(JSON.stringify({ model: "stand-in", id: "x", choices: [{ message: { content: cut }, finish_reason: "length" }], usage: {} }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
    Object.assign(process.env, env);
    try {
      const pages = doc(COVER, ...[2, 3, 4, 5].map((n) => roster(n) + "\n" + roster(n + 10)));
      await assert.rejects(extractPolicyStructure(pages, undefined, []), (e) => replyCutShort(e));
    } finally {
      globalThis.fetch = realFetch;
      for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    assert.equal(replyCutShort(new Error("fetch failed")), false);
    assert.match(readFileSync("lib/rag/ingest.ts", "utf8"), /if \(replyCutShort\(error\)\) messyNotes\.push\(LONG_LIST_NOTE\);\s*const previous = await previousReading/);
    const card = withPageNotes(DOCUMENT_READ_IN_PART_FINAL_MESSAGE, [readyNote(buildCodeOnlyExtraction(doc(COVER)), doc(COVER), [LONG_LIST_NOTE])]);
    assert.match(coverReadingPending(card)!.next, /Read again/); assert.match(longListAdvice(card)!.next, /separate PDF/);
  });
  await T("F12 a reply too long to finish is read again on less, and the document's card says so", async () => {
    const env = { READING_MODEL_PROVIDER: "groq", GROQ_API_KEY: "test-token-NOT-REAL", GROQ_BASE_URL: "http://reader.test" };
    const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]])), realFetch = globalThis.fetch;
    const whole = JSON.stringify(buildCodeOnlyExtraction(doc(COVER)));
    let told = 0, calls = 0, cutFirst = true;
    globalThis.fetch = (async () => {
      const cut = cutFirst && calls++ === 0;
      return new Response(JSON.stringify({ model: "stand-in", id: "x", choices: [{ message: { content: cut ? whole.slice(0, 60) : whole }, finish_reason: cut ? "length" : "stop" }], usage: {} }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    Object.assign(process.env, env);
    try {
      const pages = doc(COVER, ...[2, 3, 4, 5].map((n) => roster(n) + "\n" + roster(n + 10)));
      await extractPolicyStructure(pages, undefined, [], () => { told++; });
      assert.equal(told, 1); assert.equal(calls, 2);
      cutFirst = false;
      await extractPolicyStructure(pages, undefined, [], () => { told++; });
      assert.equal(told, 1, "a reading that finished says nothing");
    } finally {
      globalThis.fetch = realFetch;
      for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    const note = readyNote(buildCodeOnlyExtraction(doc(COVER)), doc(COVER), [LONG_LIST_NOTE]);
    assert.equal(longListAdvice("Ready. " + note)?.what, LONG_LIST_NOTE);
    assert.equal(longListAdvice("Ready."), null); assert.equal(longListAdvice(null), null);
    assert.equal(readyNote(buildCodeOnlyExtraction(doc(COVER)), doc(COVER), []), null);
    assert.ok(readFileSync("app/policies/page.tsx", "utf8").includes('data-testid="long-list"'));
  });
  await T("F13 a longer name in the household that holds a shorter one does not stand in for it (Test engineer)", () => {
    const pages = doc(COVER, ...[2, 3, 4].map((n) => roster(n)), roster(5), roster(6, "Ryan Teoh"), roster(7), roster(8, "Ryan Teoh Wei Ming"));
    for (const order of [["Ryan Teoh", "Ryan Teoh Wei Ming"], ["Ryan Teoh Wei Ming", "Ryan Teoh"]]) {
      const shown = read(pages, ...order);
      assert.ok(shown.includes("Ryan Teoh\tPlan A") && shown.includes("Ryan Teoh Wei Ming\tPlan A"), order.join());
    }
    const alone = doc(COVER, ...[2, 3, 4, 5, 6, 7].map((n) => roster(n)), roster(8, "Ryan Teoh Wei Ming"), roster(9), roster(10));
    assert.ok(read(alone, "Ryan Teoh").includes("Ryan Teoh Wei Ming\tPlan A"), "a household that wrote the name short still gets the page");
  });
  console.log(`family pages: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
