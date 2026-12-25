// What the first reading is shown of a document: whole pages, bounded, and a shorter sample when the reply is cut short.
// Made-up papers. No model is called.
import assert from "node:assert/strict";
import { READING_SAMPLE, SHORT_READING_SAMPLE, compactSample, smallerSample } from "../../lib/ai/extract-policy";
import { TruncatedModelOutput } from "../../lib/ai/llm";
let pass = 0, fail = 0;
const T = (name: string, fn: () => void) => { try { fn(); pass++; console.log("PASS", name); } catch (e) { fail++; console.log("FAIL", name, (e as Error).message); } };
const doc = (...texts: string[]) => texts.map((text, i) => ({ pageNumber: i + 1, text })) as never;
const shown = (pages: never) => compactSample(pages, READING_SAMPLE.maxChars, READING_SAMPLE.perPageChars);
const short = (pages: never) => compactSample(pages, SHORT_READING_SAMPLE.maxChars, SHORT_READING_SAMPLE.perPageChars);
const filler = (n: number) => Array.from({ length: n }, (_, i) => `General line ${i + 1} about how to use this certificate and whom to call.`).join("\n");
const people = Array.from({ length: 30 }, (_, i) => `Person ${String(i + 1).padStart(2, "0")} Tan`);

T("R1 everyone listed on a full page is shown, with the premium and the dates at its foot", () => {
  const page = "Certificate of Insurance\nHarbour Group Cover\n" + filler(12) + "\n" + people.map((p) => `Insured person: ${p}, hospital cover up to S$40,000 each policy year`).join("\n") + "\nTotal premium: S$9,360.00 a year\nPeriod of insurance: 1 March 2026 to 28 February 2027";
  const text = shown(doc(page));
  assert.equal(people.filter((p) => text.includes(p)).length, 30);
  assert.ok(text.includes("S$9,360.00") && text.includes("28 February 2027"));
});
T("R2 five full pages are all shown", () => {
  const pages = doc(...Array.from({ length: 5 }, (_, i) => `Page heading ${i + 1}\n` + "x".repeat(5_900) + `\nFOOT${i + 1}`));
  for (let i = 1; i <= 5; i++) assert.ok(shown(pages).includes(`FOOT${i}`), `page ${i}`);
});
T("R3 what is shown stays bounded for a long pack", () => {
  assert.ok(shown(doc(...Array.from({ length: 60 }, () => "Policy wording. ".repeat(1_000)))).length <= READING_SAMPLE.maxChars);
});
T("R4 a document that fitted before is shown exactly as before", () => {
  for (const pages of [doc("Policy schedule\nInsured person: Ada Lim"), doc("a".repeat(2_200), "b".repeat(2_000), "c".repeat(2_100))]) assert.equal(shown(pages), short(pages));
});
T("R5 a reply cut short is read again on the shorter sample, once", () => {
  const pages = doc("Certificate\n" + filler(60)), cut = new TruncatedModelOutput("stopped part-way", "{", true);
  assert.equal(smallerSample(pages, shown(pages), cut), short(pages));
  assert.ok(short(pages).length < shown(pages).length);
  assert.equal(smallerSample(doc("Short page"), shown(doc("Short page")), cut), null, "nothing shorter to try");
});
T("R6 a dropped connection still reads a minimal sample, and any other failure stands", () => {
  const pages = doc("Certificate\n" + filler(60));
  assert.equal(smallerSample(pages, shown(pages), new Error("fetch failed")), compactSample(pages, 4_200, 1_350));
  assert.equal(smallerSample(pages, shown(pages), new Error("(401) authentication")), null);
  assert.equal(smallerSample(pages, shown(pages), new TruncatedModelOutput("did not match", "{}", false)), null);
});
console.log(`first reading size: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
