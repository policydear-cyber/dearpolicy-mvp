// What the first reading is shown of a document: whole pages, bounded, and a shorter sample when the reply is cut short.
// Made-up papers. No model is called.
import assert from "node:assert/strict";
import { onlyPrintedAsGroupNumber } from "../../lib/documents/fact-check";
import { withoutExamplePeople } from "../../lib/documents/example-person";
import { POLICY_EXTRACTION_MAX_OUTPUT_TOKENS, READING_SAMPLE, SHORT_READING_SAMPLE, compactSample, smallerSample } from "../../lib/ai/extract-policy";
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
const reading = (role: string, ...names: string[]) => ({ documentRole: role, insuredPeople: names.map((name) => ({ name, relationshipHint: null, coverages: [] })) }) as never;
const left = (role: string, names: string[], ...texts: string[]) => withoutExamplePeople(reading(role, ...names), texts.map((text) => ({ text }))).insuredPeople.map((p) => p.name);
const SCHEDULE = "Policy schedule\nLife assured: Lim Mei Hua\nSum assured: S$100,000";
T("R7 a person of the wording's example is not an insured person", () => {
  for (const story of ["Example: Tan Ah Kow is insured for S$250,000 and dies in year 3.", "Case study\nMr Tan Ah Kow, age 35\nDeath benefit S$250,000", "Illustration 1\nTan Ah Kow buys this plan.\nTan Ah Kow pays S$900 a year.", "For example, Tan Ah Kow has a sum assured of S$250,000."])
    assert.deepEqual(left("personal_schedule", ["Lim Mei Hua", "Tan Ah Kow"], SCHEDULE, "General provisions\n" + story), ["Lim Mei Hua"], story);
});
T("R8 a person printed anywhere else, or beside a label, or alone, is kept", () => {
  const story = "Example: Tan Ah Kow is insured for S$250,000.";
  assert.deepEqual(left("personal_schedule", ["Lim Mei Hua", "Tan Ah Kow"], SCHEDULE + "\nSecond life assured\nTan Ah Kow", story), ["Lim Mei Hua", "Tan Ah Kow"]);
  assert.deepEqual(left("certificate", ["Lim Mei Hua", "Tan Ah Kow"], SCHEDULE, "Example\nInsured person: Tan Ah Kow"), ["Lim Mei Hua", "Tan Ah Kow"]);
  assert.deepEqual(left("certificate", ["Tan Ah Kow"], story), ["Tan Ah Kow"]);
  assert.deepEqual(left("policy_illustration", ["Lim Mei Hua", "Tan Ah Kow"], SCHEDULE, story), ["Lim Mei Hua", "Tan Ah Kow"]);
  assert.deepEqual(left("certificate", ["Lim Mei Hua", "Tan Ah Kow"], SCHEDULE + "\nTan Ah Kow, for example a spouse, is also covered."), ["Lim Mei Hua", "Tan Ah Kow"]);
});
T("R9 the reply has room for thirty people, each with a cover and a payment", () => {
  assert.ok(POLICY_EXTRACTION_MAX_OUTPUT_TOKENS >= 10_000);
});
T("R10 a master policy's number is the group's, not the household's own policy number", () => {
  const group = (text: string) => onlyPrintedAsGroupNumber([{ pageNumber: 1, text }], "GHS-2026-004");
  for (const text of ["This booklet is not a contract. The master policy GHS-2026-004 prevails.", "Master Policy No: GHS-2026-004", "Group Master Policy Number GHS-2026-004", "Master Contract GHS-2026-004", "Group policy no. GHS-2026-004"]) assert.equal(group(text), true, text);
  for (const text of ["Policy No: GHS-2026-004", "Master policy GHS-2026-004\nYour policy number: GHS-2026-004", "Master plan\tPolicy GHS-2026-004", "Headmaster policy GHS-2026-004"]) assert.equal(group(text), false, text);
});
T("R11 real people printed after an example, in a list, a row or beside a label, are kept (Test engineer)", () => {
  const top = "Policy Schedule\nLife assured: Mei Tan\n", keep = (names: string[], text: string) => assert.deepEqual(left("personal_schedule", names, top + text), names, text);
  keep(["Mei Tan", "Jon Tan", "Ada Tan"], "Example: a child over 25 is not covered.\nPeople covered\nJon Tan\nAda Tan");
  keep(["Mei Tan", "Jon Tan", "Ada Tan"], "Example: a child over 25 is not covered.\nJon Tan\nAda Tan");
  keep(["Mei Tan", "Jon Tan"], "For example, a newborn is covered from day 15.\nJon Tan\t01/02/1990\tPlan A");
  keep(["Mei Tan", "Jon Tan"], "Example: we pay S$200 for one night.\n\u2022 Jon Tan, Plan A");
  keep(["Mei Tan", "Jon Tan"], "Example: we pay S$200 for one night.\n1. Jon Tan, Plan A");
  keep(["Mei Tan", "Jon Tan"], "Example: Jon Tan breaks an arm.\nInsured person: Jon Tan");
  for (const row of ["Jon Tan", "Jon Tan, spouse, Plan A", "Insured Jon Tan"]) keep(["Mei Tan", "Jon Tan"], "Example: a child over 25 is not covered\n" + row);
  for (const story of ["Example: the life assured,\nJon Tan, aged 40", "Example: a life assured aged 40\nJon Tan dies in year 3"]) assert.deepEqual(left("personal_schedule", ["Mei Tan", "Jon Tan"], top + story), ["Mei Tan"], story);
  assert.deepEqual(left("personal_schedule", ["Mei Tan", "Tan Ah Kow"], top + "Example: the life assured, Tan Ah Kow: S$250,000"), ["Mei Tan"]);
});
console.log(`first reading size: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
