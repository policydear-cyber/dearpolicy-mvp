/** Dates printed side by side under their headings ("Start Date | End Date") all took the last heading's meaning, so a right
 * start date was thrown away. Made-up papers; pure, no database or model.
 *   node --import tsx scripts/documents/dates-under-headings-test.ts */
import assert from "node:assert/strict";
import { dateFitsRole, factCheckExtraction, labelledDate, printedDateKinds } from "@/lib/documents/fact-check";

let pass = 0, fail = 0;
const check = (label: string, fn: () => void) => { try { fn(); pass++; console.log(`PASS ${label}`); } catch (e) { fail++; console.log(`FAIL ${label}: ${(e as Error).message}`); } };
const page = (text: string) => [{ pageNumber: 1, text }] as never;
const START = "2026-01-01", END = "2026-12-31";
const read = (table: string, startDate = START, renewalOrExpiryDate = END) => {
  const text = "Certificate of Insurance\nPolicy number: HL-20418\nInsured person: Ada Lim\n" + table;
  const raw = { insurer: null, productName: null, policyNumber: "HL-20418", groupPolicyNumber: null, policyType: "Life", policyholder: null, documentRole: "certificate", personalCoverageConfirmed: true, startDate, renewalOrExpiryDate,
    insuredPeople: [{ name: "Ada Lim", relationshipHint: null, coverages: [] }], premium: { amount: null, currency: null, frequency: null }, paymentRecords: [], productsMentioned: [], referenceCoverages: [], documentNotes: [], keyExclusions: [], waitingPeriods: [], deductiblesAndCoinsurance: [], riders: [] };
  const { extraction } = factCheckExtraction(raw as never, page(text), { roleFromReader: true });
  return [extraction.startDate, extraction.renewalOrExpiryDate];
};
const TABLES = ["Start Date\tEnd Date\n1 Jan 2026\t31 Dec 2026", "Start Date    End Date\n01/01/2026    31/12/2026", "Effective | Expiry\n1 Jan 2026 | 31 Dec 2026", "Start Date End Date\n1 Jan 2026 31 Dec 2026", "Period of insurance\nFrom\tTo\n1 Jan 2026\t31 Dec 2026",
  "Issue Date\tCommencement Date\tExpiry Date\n15 Dec 2025\t1 Jan 2026\t31 Dec 2026", "Expiry Date\tStart Date\n31 Dec 2026\t1 Jan 2026", "Name\tDate of birth\tCover starts\tCover ends\nAda Lim\t3 Mar 1988\t1 Jan 2026\t31 Dec 2026",
  "Name\tCover starts\tCover ends\nBen Lim\t1 Feb 2026\t30 Nov 2026\nAda Lim\t1 Jan 2026\t31 Dec 2026"];

check("H1 the start and the end are both kept", () => { for (const t of TABLES) assert.deepEqual(read(t), [START, END], t); });
check("H2 a start and an end read the wrong way round are not kept", () => {
  for (const t of TABLES.slice(0, 5)) { const pages = page(t); assert.equal(dateFitsRole(pages, END, "start"), false, t); assert.equal(dateFitsRole(pages, START, "end"), false, t); }
});
check("H3 a birth, issue or payment date in a row is not the start or the end", () => {
  const t = page("Name\tDate of birth\tPayment date\nAda Lim\t3 Mar 1988\t5 Jan 2026");
  for (const iso of ["1988-03-03", "2026-01-05"]) for (const role of ["start", "end"] as const) assert.equal(dateFitsRole(t, iso, role), false, `${iso} ${role}`);
  assert.deepEqual(printedDateKinds(page(TABLES[5]), "2025-12-15"), ["issue"]);
  assert.equal(labelledDate(page(TABLES[5]), "start"), START);
});
check("H4 a date with its own label, a period and a list are read as before", () => {
  for (const t of ["Start date: 1 Jan 2026\tEnd date: 31 Dec 2026", "Period of insurance\t1 Jan 2026 to 31 Dec 2026", "Start date\t1 Jan 2026\nEnd date\t31 Dec 2026", "Start date\n1 Jan 2026\nEnd date\n31 Dec 2026"]) assert.deepEqual(read(t), [START, END], t);
  assert.deepEqual(printedDateKinds(page("End Date\tStart Date\nnote\n1 Jan 2026 to 31 Dec 2026"), START), ["start"], "a period says itself what it is");
});
check("H5 a heading row that does not line up is not used", () => {
  assert.equal(dateFitsRole(page("Name\tStart Date\tEnd Date\n\n1 Jan 2026\t31 Dec 2026"), END, "end"), true);
  assert.deepEqual(printedDateKinds(page("Policy\tHolder\n1 Jan 2026\t31 Dec 2026"), START), ["unlabelled"], "headings that name no date");
});
check("H6 a label beside the date, a lost cell or rows that disagree: the row above is not its heading (Critic)", () => {
  for (const t of ["Payment term\tUntil expiry date\nStart date\t1 Jan 2026\nEnd date\t31 Dec 2026", "Status\tStarted\tType\tEnds at 99\nEnd date\t31 Dec 2026\tStart date\t1 Jan 2026"]) assert.deepEqual(read(t), [START, END], t);
  const lost = page("Name\tDate of birth\tStart Date\tEnd Date\nAda Lim\t1 Jan 2026\t31 Dec 2026\tActive");
  assert.equal(dateFitsRole(lost, START, "start"), true); assert.equal(dateFitsRole(lost, END, "end"), true);
  assert.equal(dateFitsRole(page("Name\tStart Date\tEnd Date\nBen Lim\tEnded\tEnded\nAda Lim\t1 Jan 2026\t31 Dec 2026"), START, "start"), true);
  assert.deepEqual(read("Period\tPeriod\nStart Date\tEnd Date\n1 Jan 2026\t31 Dec 2026"), [START, END], "two heading rows");
  assert.deepEqual(printedDateKinds(page("Date of Issue Start Date End Date\n1 Jan 2026 31 Dec 2026"), START), printedDateKinds(page("Date of Issue / Start Date / End Date\n1 Jan 2026 31 Dec 2026"), START), "three headings over two dates");
});
console.log(`dates under headings: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
