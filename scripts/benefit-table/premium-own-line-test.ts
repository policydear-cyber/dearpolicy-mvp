/** A premium the reading did not give is taken from the page's one plain premium line, with how often that same line says it is
 * paid (TE2 round 204 #4: "Premium: £14.20 a month" was said to give no frequency). Made-up plan. No database, no model. */
import assert from "node:assert/strict";
import { checkReading } from "@/lib/benefit-table/check";

let passed = 0;
const id = "00000000-0000-4000-8000-000000000001", quote = "Life cover: £150,000";
const read = (...lines: string[]) => {
  const cover = { person: "Hana Aziz", product: "Merlin Level Term", cover: "Merlin Level Term", plan: null, riderOf: null, policyNumber: null, sumInsured: 150000, asOf: null, premium: null, premiumFrequency: null, startDate: null, endDate: null, page: 1, quote };
  const c = checkReading({ id, name: "Schedule.pdf", readable: true, pages: [{ page: 1, text: ["Policy schedule", "Merlin Level Term", "Insured person: Hana Aziz", quote, ...lines].join("\n") }] } as never,
    { title: "Merlin Level Term", kind: "personal_proof", people: ["Hana Aziz"], covers: [cover], benefits: [], notes: [] } as never).covers[0];
  return [c?.premium ?? null, c?.premiumFrequency ?? null];
};
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); passed += 1; };
eq(read("Premium: £14.20 a month"), [14.2, "monthly"], "a month");
eq(read("Premium: £14.20 per year"), [14.2, "yearly"], "per year");
eq(read("Annual premium: £170.40"), [170.4, null], "a label alone");
eq(read("Premium: £14.20"), [14.2, null], "nothing said");
eq(read("Annual premium: £14.20 a month"), [14.2, null], "the label says another period");
eq(read("Premium: £14.20", "Your claim is paid within a month"), [14.2, null], "another line's month");
console.log(`premium own line: ${passed} passed, 0 failed`);
