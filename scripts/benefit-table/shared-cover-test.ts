/** Coverage's benefit-table view (components/benefit-table-coverage.tsx): a cover on a document that names several people
 * in the household lists the document's lines under each of them, so the card says whom else it covers and this person's
 * own sum, and a figure printed for someone else is never read as theirs. It changes no figure. Made-up names and sums in
 * several markets. Pure: no database, no network, no model.
 *   node --import tsx scripts/benefit-table/shared-cover-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sharedCoverText } from "@/lib/benefit-table/shared-cover";
import type { SummaryRow } from "@/lib/benefit-table/headline";

for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const row = (benefit: string, amount: number, currency: string | null = "SGD"): SummaryRow =>
  ({ benefit, section: null, pays: "amount", figure: { kind: "printed", amount, currency, unit: "lump_sum" }, qualifier: null, fromDay: null, maxDays: null, conditions: [] } as unknown as SummaryRow);
const asCharged = (benefit: string): SummaryRow =>
  ({ benefit, section: null, pays: "as_charged", figure: { kind: "none", why: "paid as charged" }, qualifier: null, fromDay: null, maxDays: null, conditions: [] } as unknown as SummaryRow);
const cover = (key: string, doc: string, sum: number | null, currency: string | null = "SGD") => ({ coverKey: key, sumInsured: sum, currency, source: { documentId: doc } });

const siew = { id: "p1", name: "Ng Siew Lan", covers: [cover("group life", "d3", 250000), cover("shield", "d1", 500000)] };
const rahul = { id: "p2", name: "Rahul Menon", covers: [cover("group life", "d3", 150000), cover("term", "d2", 600000)] };
const people = [siew, rahul];

test("a line printed for another person on the shared certificate gets the note, with this person's own sum", () => {
  assert.equal(sharedCoverText(people, rahul, rahul.covers[0], [row("Death benefit", 250000)]),
    "Ng Siew Lan is also on this policy. Rahul Menon's own sum insured on it is S$150,000. An amount listed below may be for Ng Siew Lan rather than Rahul Menon.");
});
test("a limit printed for each insured person is theirs too: no doubt beside it and their own named sum, and the doubt stays with another row", () => {
  const each = { ...row("Accident medical expenses", 2000), eachPerson: true as const }, own = row("Accidental death, Rahul Menon", 150000);
  assert.equal(sharedCoverText(people, rahul, rahul.covers[0], [own, each]), null);
  assert.match(sharedCoverText(people, rahul, rahul.covers[0], [own, each, row("Funeral expenses", 5000)]) ?? "", /may be for Ng Siew Lan/);
});
test("nothing extra when every amount listed is this person's own sum", () => {
  assert.equal(sharedCoverText(people, siew, siew.covers[0], [row("Death benefit", 250000)]), null);
});
test("a cover only this person holds, or a cover with no rows, says nothing extra", () => {
  assert.equal(sharedCoverText(people, rahul, rahul.covers[1], [row("Death benefit", 600000), row("Terminal illness", 50000)]), null);
  assert.equal(sharedCoverText(people, rahul, rahul.covers[0], []), null);
});
test("an own sum with no currency is never said with a bare $ (Critic M1)", () => {
  const a = { id: "a", name: "Alex Tan", covers: [cover("group life", "dX", 100000, null)] };
  const b = { id: "b", name: "Bea Tan", covers: [cover("group life", "dX", 200000, null)] };
  const t = sharedCoverText([a, b], a, a.covers[0], [row("Death benefit", 200000, null)]) ?? "";
  assert.equal(t, "Bea Tan is also on this policy. Alex Tan's own sum insured on it is 100,000 (currency not stated). An amount listed below may be for Bea Tan rather than Alex Tan.");
  assert.doesNotMatch(t, /\$/);
  assert.equal(sharedCoverText([a, b], a, a.covers[0], [row("Death benefit", 100000, null)]), null, "a line equal to the own sum still hides the note");
});
test("another person's cover read under a different name on the same document still counts (Critic L2, TE)", () => {
  const emp = { id: "e", name: "Priya Nair", covers: [cover("group term life", "dG", 300000)] };
  const sp = { id: "s", name: "Arjun Nair", covers: [cover("spouse group term life", "dG", 100000)] };
  assert.equal(sharedCoverText([emp, sp], sp, sp.covers[0], [row("Death benefit", 300000)]),
    "Priya Nair is also on this policy. Arjun Nair's own sum insured on it is S$100,000. An amount listed below may be for Priya Nair rather than Arjun Nair.");
});
test("the same product on two different documents is not shared", () => {
  const a = { id: "a", name: "Ama Owusu", covers: [cover("family health", "dA", 9000, "GHS")] };
  const b = { id: "b", name: "Kofi Owusu", covers: [cover("family health", "dB", 9000, "GHS")] };
  assert.equal(sharedCoverText([a, b], a, a.covers[0], [row("Hospital stay", 2000, "GHS")]), null);
});
test("no sum of its own: the note still names the others, without a sum", () => {
  const ada = { id: "x", name: "Ada Okafor", covers: [cover("family plan", "dF", null, "NGN")] };
  const chidi = { id: "y", name: "Chidi Okafor", covers: [cover("family plan", "dF", null, "NGN")] };
  const ruth = { id: "z", name: "Ruth Okafor", covers: [cover("family plan", "dF", null, "NGN")] };
  assert.equal(sharedCoverText([ada, chidi, ruth], ada, ada.covers[0], [asCharged("Outpatient care")]),
    "Chidi Okafor and Ruth Okafor are also on this policy. An amount listed below may be for Ada Okafor or for Chidi Okafor and Ruth Okafor.");
});
test("a row paid as charged under a shared cover still gets the note (it is not the person's own sum)", () => {
  assert.match(sharedCoverText(people, siew, siew.covers[0], [row("Death benefit", 250000), asCharged("Funeral costs")]) ?? "", /^Rahul Menon is also on this policy\./);
});
test("two people with the same name: the other one is still named", () => {
  const r2 = { id: "p9", name: "Rahul Menon", covers: [cover("group life", "d3", 80000)] };
  assert.match(sharedCoverText([rahul, r2], rahul, rahul.covers[0], [row("Death benefit", 250000)]) ?? "", /^Another household member named Rahul Menon is also on this policy\. Rahul Menon's own sum insured on it is S\$150,000\./);
});
test("the Coverage page shows it on each cover card", () => {
  const page = readFileSync("components/benefit-table-coverage.tsx", "utf8");
  assert.match(page, /shared=\{sharedCoverText\(data\.people,person,c,shown\.rows\)\}/);
  assert.match(page, /\{shared\?<p className="muted cov-reading" data-testid="table-shared">\{shared\}<\/p>:null\}/);
});
test("every row names the one person it is for: no doubt added; a row naming no one, or both, keeps the note (TE2 round 36 #3)", () => {
  const daniel = { id: "d", name: "Daniel Tan", covers: [cover("group hospital", "g1", null)] };
  const maya = { id: "m", name: "Maya Tan", covers: [cover("group hospital", "g1", null)] };
  const q = (benefit: string, qualifier: string | null) => ({ ...row(benefit, 300), qualifier } as SummaryRow);
  const both = [daniel, maya];
  assert.equal(sharedCoverText(both, daniel, daniel.covers[0], [q("Room and board", "for employee Daniel Tan"), q("Surgical", "for employee Daniel Tan")]), null);
  // A row printed for someone else under this card is the case the note exists for (Critic #955 MED 1).
  // Its own printed line opens with this person's name (TE2 round 197).
  const led = (excerpt: string) => ({ ...q("Room and board", null), source: { excerpt } }) as never;
  assert.equal(sharedCoverText(both, daniel, daniel.covers[0], [led("Daniel Tan - room and board: up to S$300 a day")]), null);
  assert.match(sharedCoverText(both, daniel, daniel.covers[0], [led("Maya Tan - room and board: up to S$300 a day")]) ?? "", /Maya Tan is also on this policy/);
  assert.match(sharedCoverText(both, daniel, daniel.covers[0], [q("Death", "for dependant child Maya Tan")]) ?? "", /Maya Tan is also on this policy/);
  assert.match(sharedCoverText(both, daniel, daniel.covers[0], [q("Room and board", "for employee Daniel Tan"), q("Room and board", "for dependant child Maya Tan")]) ?? "", /Maya Tan is also on this policy/);
  assert.equal(sharedCoverText(both, maya, maya.covers[0], [q("Room and board", "for dependant child Maya Tan")]), null);
  assert.equal(sharedCoverText(both, daniel, daniel.covers[0], [q("Room and board for DANIEL TAN", null)]), null);
  assert.match(sharedCoverText(both, daniel, daniel.covers[0], [q("Room and board", "for employee Daniel Tan"), q("Surgical", null)]) ?? "", /Maya Tan is also on this policy/);
  assert.match(sharedCoverText(both, daniel, daniel.covers[0], [q("Room and board", "for Daniel Tan and Maya Tan")]) ?? "", /Maya Tan is also on this policy/);
  // A part of a name is not the name: "Dan" or "Tan" alone names no one.
  assert.match(sharedCoverText(both, daniel, daniel.covers[0], [q("Room and board", "for employee Tan")]) ?? "", /Maya Tan is also on this policy/);
});
test("a row with no figure (See the page) does not keep the doubt beside rows printed for this person (TE2 round 38 #5)", () => {
  const wei = { id: "w", name: "Wei Lim", covers: [cover("family shield", "f1", null)] };
  const kofi = { id: "k", name: "Kofi Lim", covers: [cover("family shield", "f1", null)] };
  const fam = [wei, kofi];
  const q = (benefit: string, qualifier: string | null) => ({ ...row(benefit, 1000000), qualifier } as SummaryRow);
  const seePage = { benefit: "Annual premium for all insured persons", section: null, pays: "amount", figure: { kind: "none", why: "no figure printed" }, qualifier: null, fromDay: null, maxDays: null, conditions: [] } as unknown as SummaryRow;
  assert.equal(sharedCoverText(fam, wei, wei.covers[0], [q("Hospital and Surgical: policy year limit", "for Wei Lim"), seePage]), null);
  assert.equal(sharedCoverText(fam, kofi, kofi.covers[0], [q("Hospital and Surgical: policy year limit", "for Kofi Lim"), seePage]), null);
  // A figure printed for the other person, or naming no one, still keeps it.
  assert.match(sharedCoverText(fam, wei, wei.covers[0], [q("Hospital and Surgical: policy year limit", "for Kofi Lim"), seePage]) ?? "", /Kofi Lim is also on this policy/);
  assert.match(sharedCoverText(fam, wei, wei.covers[0], [q("Hospital and Surgical: policy year limit", null), seePage]) ?? "", /Kofi Lim is also on this policy/);
  // "As charged" or "Not covered" with no name still decides: it says what is paid.
  assert.match(sharedCoverText(fam, wei, wei.covers[0], [q("Hospital and Surgical: policy year limit", "for Wei Lim"), asCharged("Outpatient care")]) ?? "", /Kofi Lim is also on this policy/);
});
test("everyone on the document holds the same sum and no row names anyone: said once, no doubt (TE2 round 45 #5)", () => {
  const ngozi = { id: "n", name: "Ngozi Okoro", covers: [cover("home contents", "h1", 80000)] };
  const erik = { id: "e", name: "Erik Lindqvist", covers: [cover("home contents", "h1", 80000)] };
  const home = [ngozi, erik];
  const rows = [row("Contents", 80000), row("Personal liability", 500000), row("Excess", 600)];
  assert.equal(sharedCoverText(home, ngozi, ngozi.covers[0], rows), "Shared with Erik Lindqvist. The S$80,000 sum insured is printed for both.");
  assert.equal(sharedCoverText(home, erik, erik.covers[0], rows), "Shared with Ngozi Okoro. The S$80,000 sum insured is printed for both.");
  const ola = { id: "o", name: "Ola Okoro", covers: [cover("home contents", "h1", 80000)] };
  assert.equal(sharedCoverText([...home, ola], ngozi, ngozi.covers[0], rows), "Shared with Erik Lindqvist and Ola Okoro. The S$80,000 sum insured is printed for each of them.");
  // A row naming a person or a role still keeps the doubt: that figure may be someone else's.
  const named = { ...row("Personal accident", 50000), qualifier: "for Erik Lindqvist" } as SummaryRow;
  assert.match(sharedCoverText(home, ngozi, ngozi.covers[0], [...rows, named]) ?? "", /may be for Erik Lindqvist rather than Ngozi Okoro/);
  assert.match(sharedCoverText(home, ngozi, ngozi.covers[0], [...rows, row("Death benefit, spouse", 50000)]) ?? "", /may be for Erik Lindqvist rather than Ngozi Okoro/);
  // Different sums, a second cover on the document, a missing sum or another currency keep the old sentence.
  const erik2 = { ...erik, covers: [cover("home contents", "h1", 60000)] };
  assert.match(sharedCoverText([ngozi, erik2], ngozi, ngozi.covers[0], rows) ?? "", /may be for Erik Lindqvist rather than Ngozi Okoro/);
  const erik3 = { ...erik, covers: [cover("home contents", "h1", 80000), cover("home buildings", "h1", 400000)] };
  assert.match(sharedCoverText([ngozi, erik3], ngozi, ngozi.covers[0], rows) ?? "", /may be for Erik Lindqvist rather than Ngozi Okoro/);
  const erik4 = { ...erik, covers: [cover("home contents", "h1", 80000, "MYR")] };
  assert.match(sharedCoverText([ngozi, erik4], ngozi, ngozi.covers[0], rows) ?? "", /may be for Erik Lindqvist rather than Ngozi Okoro/);
});
if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
console.log(`shared-cover: ${passed} passed, fetches 0`);
