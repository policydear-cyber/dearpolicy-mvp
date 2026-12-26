/** Policy dates (DC 19 Nov 2026): each policy's printed end date, a passed date asking for proof of renewal instead of
 * "ended", and a premium record of the same policy after that date showing it renewed. Invented households and insurers,
 * every date style the reader keeps. Pure functions; no database, no network.
 *   node --import tsx scripts/policies/policy-dates-test.ts */
for (const k of Object.keys(process.env)) if (/ANTHROPIC|OPENAI|_KEY$|PROXY/i.test(k)) delete process.env[k];
globalThis.fetch = (async () => { throw new Error("no network"); }) as typeof fetch;
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { undatedNames } from "@/lib/policies/undated-names";
import { buildContracts, type InventoryDocument } from "@/lib/policies/inventory";
import { dayOf, dayText, householdPolicyDates, printedProductName, renewalPapersOf, sharingDocuments, policyDates, renewalAfter, type DatedContract, type DatedCover, type PaymentRecord } from "@/lib/policies/policy-dates";

let passed = 0; const failures: string[] = [];
function test(name: string, fn: () => void) { try { fn(); passed++; } catch (e) { failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); } }

const day = (iso: string) => Date.parse(iso + "T00:00:00Z") / 86_400_000;
const TODAY = day("2026-11-19");
const doc = (id: string, extra: Partial<DatedContract["documents"][number]> = {}) => ({ id, effective_date: null, renewal_or_expiry_date: null, policy_number: null, group_policy_number: null, ...extra });
const contract = (id: string, docs: DatedContract["documents"], extra: Partial<DatedContract> = {}): DatedContract => ({ id, ownerId: "p1", name: "Harbourline Term Protector", insurer: "Harbourline Assurance", documents: docs, ...extra });
const cover = (documentId: string, name: string, endDate: string | null, startDate: string | null = null, page = 2): DatedCover => ({ documentId, name, startDate, endDate, page });
const pay = (extra: Partial<PaymentRecord>): PaymentRecord => ({ policy_id: null, source_document_id: "r1", family_member_id: "p1", insurer: "Harbourline Assurance", policy_number: null, payment_date: null, period_start: null, period_end: null, created_at: null, ...extra });

test("every date style the reader keeps is read; anything else is not", () => {
  for (const [text, iso] of [["17-Nov-2101", "2101-11-17"], ["27 JUN 2112", "2112-06-27"], ["04/10/2026", "2026-10-04"], ["2026-10-04", "2026-10-04"], ["21 Sep 2092", "2092-09-21"], ["17 Nov. 2101", "2101-11-17"], ["5 October 2027", "2027-10-05"]])
    assert.equal(dayOf(text), day(iso), text);
  for (const text of ["", "Lifetime", "age 65", "31/02/2026", "Nov 2101", "17-Foo-2101", null]) assert.equal(dayOf(text), null, String(text));
  assert.equal(dayText(day("2101-11-17")), "17 Nov 2101");
});

test("the policy's last printed cover date; riders ending sooner are listed with their own dates", () => {
  const c = contract("k1", [doc("d1")]);
  const covers = [cover("d1", "Accelerated Terminal Illness", "17-Nov-2101", "17-Nov-2016"), cover("d1", "Accident Assist", "17-Nov-2066"), cover("d1", "Hospital Cash", "17-Nov-2061"), cover("d1", "Crisis Waiver", "17-Nov-2101")];
  const r = policyDates(c, covers, [], TODAY);
  assert.equal(r.state, "until"); assert.equal(r.endsOn, "2101-11-17"); assert.equal(r.endsText, "17 Nov 2101");
  assert.deepEqual(r.source, { documentId: "d1", page: 2 });
  assert.equal(r.startedOn, "2016-11-17");
  assert.deepEqual(r.sooner.map((s) => [s.name, s.endsText, s.ended]), [["Hospital Cash", "17 Nov 2061", false], ["Accident Assist", "17 Nov 2066", false]]);
});

test("a rider whose date has passed is listed as ended, and never ends the policy", () => {
  const r = policyDates(contract("k1", [doc("d1")]), [cover("d1", "Main plan", "27 JUN 2112"), cover("d1", "Waiver rider", "27 JUN 2020")], [], TODAY);
  assert.equal(r.state, "until"); assert.deepEqual(r.sooner.map((s) => [s.name, s.ended]), [["Waiver rider", true]]);
});

test("another document's covers never date this policy (another person's or product's schedule)", () => {
  const r = policyDates(contract("k1", [doc("d1")]), [cover("d2", "Other plan", "01/01/2030"), cover("d1", "Main", null)], [], TODAY);
  assert.equal(r.state, "no_date"); assert.equal(r.endsOn, null); assert.deepEqual(r.sooner, []);
});

test("no cover line dated: the document's own printed expiry date; none at all: 'no_date', never a guess", () => {
  const r = policyDates(contract("k1", [doc("d1", { renewal_or_expiry_date: "2027-03-31", effective_date: "2026-04-01" })]), [], [], TODAY);
  assert.equal(r.state, "until"); assert.equal(r.endsOn, "2027-03-31"); assert.deepEqual(r.source, { documentId: "d1", page: null }); assert.equal(r.startedOn, "2026-04-01");
  const none = policyDates(contract("k2", [doc("d2")]), [cover("d2", "Main", null)], [], TODAY);
  assert.equal(none.state, "no_date"); assert.equal(none.daysLeft, null); assert.equal(none.renewal, null);
});

test("a renewal notice of the same policy dates a policy whose own documents print no end date (TE2 round 39 #4)", () => {
  const own = { ...contract("k1", [doc("d1", { policy_number: "MRD-31570" })]), insurer: "Meridian Assurance" };
  const paper = (id: string, extra: Partial<{ policy_number: string | null; document_role: string | null; insurer: string | null; renewal_or_expiry_date: string | null }> = {}) =>
    ({ id, effective_date: null, renewal_or_expiry_date: "2027-03-01", policy_number: "MRD 31570", document_role: "renewal_statement", insurer: "Meridian Assurance", ...extra });
  const papers = renewalPapersOf(own, [paper("n1"), paper("n2", { document_role: "renewal_notice" }), paper("x1", { policy_number: "MRD-99999" }),
    paper("x2", { insurer: "Another Insurer Ltd" }), paper("x3", { document_role: "premium_receipt" }), paper("x4", { policy_number: null }), paper("d1")]);
  assert.deepEqual(papers.map((p) => p.id), ["n1", "n2"]);
  const r = policyDates({ ...own, renewalPapers: papers.slice(0, 1) }, [cover("d1", "Main", null)], [], TODAY);
  assert.equal(r.state, "until"); assert.equal(r.endsOn, "2027-03-01"); assert.deepEqual(r.source, { documentId: "n1", page: null });
  assert.deepEqual(r.documentIds, ["d1"], "the notice is not one of the policy's own documents");
  // The policy's own printed date always wins over a renewal paper's.
  const printed = policyDates({ ...contract("k1", [doc("d1", { renewal_or_expiry_date: "2026-12-31" })]), renewalPapers: papers }, [], [], TODAY);
  assert.equal(printed.endsOn, "2026-12-31");
  // And no paper with a date: still "no_date".
  assert.equal(policyDates({ ...own, renewalPapers: [paper("n3", { renewal_or_expiry_date: null })] }, [], [], TODAY).state, "no_date");
});

test("a renewal paper's next period that starts after today dates today's cover to the day before it (TE2 round 72 #5)", () => {
  const own = { ...contract("k1", [doc("d1", { policy_number: "TL-88213-07", effective_date: "2024-03-15" })]), insurer: "Totara Life" };
  const paper = { id: "n1", effective_date: "2027-03-15", renewal_or_expiry_date: "2028-03-14" };
  const r = policyDates({ ...own, renewalPapers: [paper] }, [], [], TODAY);
  assert.equal(r.endsOn, "2027-03-14", "never the next period's end as today's");
  assert.deepEqual(r.source, { documentId: "n1", page: null });
  assert.deepEqual(r.nextTerm && [r.nextTerm.from, r.nextTerm.until, r.nextTerm.documentId], ["2027-03-15", "2028-03-14", "n1"]);
  // Once that period has started, its own end dates the cover.
  assert.equal(policyDates({ ...own, renewalPapers: [paper] }, [], [], day("2027-04-01")).endsOn, "2028-03-14");
  // A paper printing only when the policy renews (no start), or a start already past, dates as before.
  assert.equal(policyDates({ ...own, renewalPapers: [{ ...paper, effective_date: null }] }, [], [], TODAY).endsOn, "2028-03-14");
  // The policy's own printed end still wins.
  assert.equal(policyDates({ ...contract("k1", [doc("d1", { renewal_or_expiry_date: "2027-03-14" })]), renewalPapers: [paper] }, [], [], TODAY).endsOn, "2027-03-14");
});

test("a date within 60 days ends soon, with the days left; today itself still counts as cover", () => {
  const soon = policyDates(contract("k1", [doc("d1")]), [cover("d1", "Main", "31/12/2026")], [], TODAY);
  assert.equal(soon.state, "ends_soon"); assert.equal(soon.daysLeft, 42);
  assert.equal(policyDates(contract("k1", [doc("d1")]), [cover("d1", "Main", "19/11/2026")], [], TODAY).state, "ends_soon");
  assert.equal(policyDates(contract("k1", [doc("d1")]), [cover("d1", "Main", "19/01/2027")], [], TODAY).state, "until");
});

test("a passed date with no renewal evidence asks for proof, never 'ended'", () => {
  const r = policyDates(contract("k1", [doc("d1")]), [cover("d1", "Single Trip", "04/10/2026", "29/09/2026")], [], TODAY);
  assert.equal(r.state, "renewal_due"); assert.equal(r.endsText, "4 Oct 2026"); assert.ok(r.daysLeft! < 0); assert.equal(r.renewal, null);
});

test("a newer schedule of the same policy with a later date moves the date on", () => {
  const r = policyDates(contract("k1", [doc("old"), doc("new")]), [cover("old", "Shield", "31/03/2026"), cover("new", "Shield", "31/03/2027")], [], TODAY);
  assert.equal(r.state, "until"); assert.equal(r.endsOn, "2027-03-31"); assert.deepEqual(r.sooner, []);
});

test("a receipt of the same policy after the date: renewed, with the receipt's own period end when printed", () => {
  const c = contract("k1", [doc("d1", { policy_number: "HL-0042-77" })]);
  const covers = [cover("d1", "Family PA", "31/10/2026")];
  const withPeriod = policyDates(c, covers, [pay({ policy_number: "HL 0042 77", payment_date: "2026-10-28", period_start: "2026-11-01", period_end: "2027-10-31" })], TODAY);
  assert.equal(withPeriod.state, "renewed"); assert.equal(withPeriod.renewal?.paidText, "28 Oct 2026"); assert.equal(withPeriod.renewal?.untilText, "31 Oct 2027"); assert.equal(withPeriod.renewal?.documentId, "r1");
  const paidOnly = policyDates(c, covers, [pay({ policy_id: "d1", payment_date: "2026-11-03" })], TODAY);
  assert.equal(paidOnly.state, "renewed"); assert.equal(paidOnly.renewal?.paidText, "3 Nov 2026"); assert.equal(paidOnly.renewal?.until, null, "no period printed: no new end date");
});

test("a payment made before the date proves nothing, even uploaded after it (Critic MED-1, TE F1)", () => {
  const c = contract("k1", [doc("d1")]); const covers = [cover("d1", "Family PA", "31/10/2026")];
  const state = (p: Partial<PaymentRecord>) => policyDates(c, covers, [pay({ policy_id: "d1", ...p })], TODAY).state;
  assert.equal(state({ payment_date: "2026-10-20", created_at: "2026-10-21T02:00:00Z" }), "renewal_due");
  assert.equal(state({ payment_date: "2026-10-20", created_at: "2026-11-05T02:00:00Z" }), "renewal_due", "a monthly payer's last instalment, uploaded when asked");
  assert.equal(state({ payment_date: "2026-06-01", created_at: "2026-11-05T02:00:00Z" }), "renewal_due", "a payment months before is the old term's");
  assert.equal(state({ payment_date: "2026-10-31" }), "renewed", "paid on the renewal date, no period printed");
  assert.equal(state({ period_end: "2026-10-31", created_at: "2026-11-05T02:00:00Z" }), "renewal_due", "a period ending on the date is the old term");
  assert.equal(state({ period_start: "2025-11-01", period_end: "2026-11-01", payment_date: "2026-11-10" }), "renewal_due", "an old term printed one day past the schedule's end (Critic L1), paid late");
  assert.equal(state({ period_start: "2026-10-01", period_end: "2026-10-31", payment_date: "2026-09-28", created_at: "2026-11-19T02:00:00Z" }), "renewal_due", "a trip's own purchase receipt (TE F1)");
  assert.equal(state({ period_start: "2026-11-01", period_end: "2027-10-31", payment_date: "2026-10-20" }), "renewed", "next term paid early");
  assert.equal(state({ period_start: "2026-10-28" }), "renewal_due", "a start alone before the date (a monthly instalment) is not the next term");
  assert.equal(state({ period_start: "2026-10-31" }), "renewed", "a start alone on the date");
});

test("contracts sharing a document are flagged, so one answer never hides another policy on it (Critic MED-6)", () => {
  const shared = sharingDocuments([contract("k1", [doc("stmt"), doc("d1")]), contract("k2", [doc("stmt")]), contract("k3", [doc("d3")])]);
  assert.deepEqual([...shared].sort(), ["k1", "k2"]);
});

test("a policy with no stored name takes its own printed product, never another policy's on the same document (TE F4, Critic MED-10)", () => {
  const cov = (documentId: string, product: string, policyNumber: string | null, riderOf: string | null = null) => ({ documentId, product, policyNumber, riderOf });
  const stmt = [cov("s1", "Kingfisher Whole Life", "KF-100"), cov("s1", "Kingfisher Accident Rider", "KF-100", "Kingfisher Whole Life"), cov("s1", "Heron Term", "HT-200")];
  assert.equal(printedProductName(contract("a", [doc("s1", { policy_number: "KF-100" })]), stmt), "Kingfisher Whole Life");
  assert.equal(printedProductName(contract("b", [doc("s1", { policy_number: "HT-200" })]), stmt), "Heron Term");
  assert.equal(printedProductName(contract("c", [doc("s1")]), stmt), null, "two products and no number of its own: keep the stored name");
  assert.equal(printedProductName(contract("d", [doc("d1")]), [cov("d1", "Kingfisher Whole Life", null)]), "Kingfisher Whole Life");
  assert.equal(printedProductName(contract("e", [doc("s2", { policy_number: "KF-100" })]), [cov("s2", "Heron Term", "HT-200")]), null, "the only read cover is another policy's (Critic MED-10b)");
});

test("a group number counts only for a record naming the person; a short number alone needs both insurers (Critic L2, L3)", () => {
  const c = contract("k1", [doc("d1", { policy_number: "M-1", group_policy_number: "GRP-778812" })]); const covers = [cover("d1", "Group Term", "31/10/2026")];
  const after = { payment_date: "2026-11-02" };
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_number: "GRP-778812", family_member_id: null })], TODAY).state, "renewal_due");
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_number: "GRP-778812", family_member_id: "p1" })], TODAY).state, "renewed");
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_number: "M-1", insurer: null })], TODAY).state, "renewal_due");
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_number: "M-1" })], TODAY).state, "renewed");
});

test("another person's, another number's or another insurer's receipt never renews this policy", () => {
  const c = contract("k1", [doc("d1", { policy_number: "HL-0042-77" })]); const covers = [cover("d1", "Family PA", "31/10/2026")];
  const after = { payment_date: "2026-11-02" };
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_id: "d1", family_member_id: "p2" })], TODAY).state, "renewal_due");
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_number: "HL-0042-78" })], TODAY).state, "renewal_due");
  assert.equal(policyDates(c, covers, [pay({ ...after, policy_number: "HL-0042-77", insurer: "Serimas General" })], TODAY).state, "renewal_due");
  assert.equal(policyDates(c, covers, [pay({ ...after })], TODAY).state, "renewal_due", "a receipt naming no policy");
});

test("'I didn't renew it' counts only for the same policy and the same printed date, and a later receipt wins", () => {
  const c = contract("k1", [doc("d1", { policy_number: "HL-1" })]); const covers = [cover("d1", "Family PA", "31/10/2026")];
  assert.equal(policyDates(c, covers, [], TODAY, new Set(["k1|2026-10-31"])).state, "not_renewed");
  assert.equal(policyDates(c, covers, [], TODAY, new Set(["k1|2026-10-30"])).state, "renewal_due", "another date");
  assert.equal(policyDates(c, covers, [], TODAY, new Set(["k2|2026-10-31"])).state, "renewal_due", "another policy");
  assert.equal(policyDates(c, covers, [pay({ policy_id: "d1", payment_date: "2026-11-02" })], TODAY, new Set(["k1|2026-10-31"])).state, "renewed", "receipt after the date");
  assert.equal(policyDates(c, [cover("d1", "Family PA", "31/10/2027")], [], TODAY, new Set(["k1|2026-10-31"])).state, "until", "a newer schedule's date");
  assert.deepEqual(policyDates(c, covers, [], TODAY).documentIds, ["d1"]);
});

test("renewalAfter picks the record that runs furthest", () => {
  const end = day("2026-10-31");
  const r = renewalAfter([pay({ payment_date: "2026-11-02" }), pay({ source_document_id: "r2", period_end: "2027-10-31" })], end);
  assert.equal(r?.source_document_id, "r2");
});

test("the list: proof of renewal first, then the soonest end, then no date", () => {
  const list = householdPolicyDates([
    contract("none", [doc("n")], { name: "Zeta Plan" }), contract("far", [doc("f")], { name: "Alpha Life" }),
    contract("due", [doc("d")], { name: "Beta PA" }), contract("soon", [doc("s")], { name: "Gamma Shield" })],
    [cover("f", "x", "01/01/2060"), cover("d", "x", "01/10/2026"), cover("s", "x", "01/12/2026")], [], TODAY);
  assert.deepEqual(list.map((p) => p.key), ["due", "soon", "far", "none"]);
  const withAnswer = householdPolicyDates([contract("due", [doc("d")], { name: "Beta PA" }), contract("none", [doc("n")], { name: "Zeta Plan" })], [cover("d", "x", "01/10/2026")], [], TODAY, new Set(["due|2026-10-01"]));
  assert.deepEqual(withAnswer.map((p) => [p.key, p.state]), [["none", "no_date"], ["due", "not_renewed"]]);
});

test("Home shows the list and never the words 'Ended' or 'expired' for a passed date", () => {
  const ui = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(ui, /Upload proof of renewal/);
  // One exception, on a line of its own: a trip that is over, which is never renewed (lib/coverage/trip-ended.ts).
  const trip = '  if (p.tripOver) return <span className="home-date-chip info" data-testid="home-date-trip-over">Ended</span>;';
  assert.equal(ui.split(trip).length - 1, 1);
  assert.doesNotMatch(ui.replace(trip, ""), />\s*Ended\s*</); assert.doesNotMatch(ui, /expired/i);
  assert.match(readFileSync("app/page.tsx", "utf8"), /<HomePolicyDates memberId=/);
});

test("only the household owner is offered the upload: a member is told the owner can upload the proof", () => {
  const ui = readFileSync("components/home-policy-dates.tsx", "utf8");
  // Confirmed roles only: nothing is offered or said about uploading while the role loads or if it can't be read.
  assert.ok(ui.includes('const role = useHouseholdRole(), canUpload = role === "owner";'));
  assert.match(readFileSync("components/household-role.tsx", "utf8"), /export function useHouseholdRole\(\): "owner" \| "member" \| null \{[\s\S]*?return role;\n\}/);
  assert.ok(ui.includes('{canUpload && !p.maturesOnEnd && <Link href="/policies" className="button secondary compact" data-testid="home-dates-upload">{p.shortTerm ? "Upload the new certificate" : "Upload proof of renewal"}</Link>}'));
  assert.equal(ui.split("Upload proof of renewal").length - 1, 1);
  assert.ok(ui.includes('{role === "owner" ? " If you renewed it, upload the receipt, renewal notice or new schedule." : role === "member" ? " If it was renewed, the household owner can upload the receipt, renewal notice or new schedule." : null}'));
  // "I didn't renew it" is offered only where the server says this person may answer.
  assert.ok(ui.includes('{canAnswer && !p.severalPolicies && <button type="button" className="home-date-link"'));
  // No empty action row for a member: the row shows only when it holds the upload or the owner's answer.
  assert.ok(ui.includes('{p.state === "renewal_due" && !p.tripOver && (canUpload || (canAnswer && !p.severalPolicies)) && <div className="home-date-actions">'));
});

test("policies printing no end date fold into one line on Home: each name once, a shared name counted", () => {
  const row = (name: string, state: "no_date" | "until") => ({ name, state });
  assert.deepEqual(undatedNames([row("Dated", "until"), row("Policy wording", "no_date"), row("Scheme", "no_date"), row("Policy wording", "no_date")]), ["Policy wording (2 documents)", "Scheme"]);
  assert.deepEqual(undatedNames([row("Dated", "until")]), []);
  // Only "no_date" folds, whatever else is in the list, and names keep the order they first appear in (not sorted).
  const any = (name: string, state: string) => ({ name, state });
  assert.deepEqual(undatedNames([any("Zeta", "no_date"), any("Due", "renewal_due"), any("Alpha", "no_date"), any("Gone", "not_renewed"), any("Soon", "ends_soon"), any("Renewed", "renewed"), any("Zeta", "no_date")]), ["Zeta (2 documents)", "Alpha"]);
  // A long unbroken name wraps inside the folded line instead of scrolling the page sideways.
  assert.match(readFileSync("app/globals.css", "utf8"), /\.home-date p \{[^}]*overflow-wrap: anywhere;/);
  const ui = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(ui, /data-testid="home-dates-undated"/);
  assert.match(ui, /undatedCount > 1 \? null :/, "a single undated policy keeps its own row");
  assert.match(ui, /\{undatedCount\} policies/);
  assert.match(ui, /<ul className="home-dates-names">\{undated\.map\(\(n\) => <li key=\{n\}>\{n\}<\/li>\)\}<\/ul>/, "one name per line: a name may hold a comma or semicolon");
  assert.doesNotMatch(ui, /undated\.join\(/, "names are never joined into one run-on line");
  // "End date not printed" says what it means and what would change it, for one policy and for several (Live tester 12 Dec);
  // it never says a policy has no end, is in force, or is for life.
  assert.match(ui, /const UNDATED_MEANING_ONE = "A schedule or renewal notice that prints the end date would show it here\.";/);
  assert.match(ui, /const UNDATED_MEANING_MANY = "A schedule or renewal notice that prints their end dates would show them here\.";/);
  assert.match(ui, /<div className="home-date-head"><strong>\{undatedCount\} policies<\/strong><DateChip p=\{p\} \/><\/div>\s*<ul className="home-dates-names">\{undated\.map[^\n]*<\/ul>\s*\{\/\*[^\n]*\*\/\}\s*<details className="home-date-why"><summary>Why no date\?<\/summary><p data-testid="home-dates-undated-meaning">\{UNDATED_MEANING_MANY\}<\/p><\/details>/, "several undated: count, chip and names in view; the meaning on a tap");
  assert.match(ui, /<DateChip p=\{p\} \/><\/div><details className="home-date-why"><summary>Why no date\?<\/summary><p data-testid="home-dates-undated-meaning">\{UNDATED_MEANING_ONE\}<\/p><\/details><\/li>\)/, "a single undated policy's own row: chip in view, meaning on a tap");
  assert.equal((ui.match(/data-testid="home-dates-undated-meaning"/g) ?? []).length, 2);
  // "No end date" here also covers a printed "to age 99" or "lifetime" (no calendar date): the line never says nothing is printed (Test engineer #718).
  assert.doesNotMatch(ui.match(/const UNDATED_MEANING_[\s\S]*?\n\n/)?.[0] ?? "x print no end date", /print no end date|prints? nothing/i);
  assert.doesNotMatch(ui.match(/const UNDATED_MEANING_[\s\S]*?\n\n/)?.[0] ?? "", /for life|whole of life|in force|never ends|no end\b(?! date)/i);
  // The browser component takes only types from policy-dates.ts (it reaches server-only code); the helper imports nothing.
  assert.match(ui, /import type \{ PolicyDate \} from "@\/lib\/policies\/policy-dates"/);
  assert.doesNotMatch(readFileSync("lib/policies/undated-names.ts", "utf8"), /^import /m);
});

test("Life stages' Renewed? link lands on Home's Policy dates, which scrolls into view once loaded (Live tester 14 Dec)", () => {
  assert.match(readFileSync("app/life-stages/page.tsx", "utf8"), /<Link href=\{`\$\{home\}#policy-dates`\}>Answer under Policy dates on Home<\/Link>/);
  const ui = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(ui, /<section className="home-dates" id="policy-dates"/);
  assert.match(ui, /if \(!shown \|\| window\.location\.hash !== "#policy-dates"\) return;\n\s*document\.getElementById\("policy-dates"\)\?\.scrollIntoView\(\{ block: "start" \}\);\n\s*history\.replaceState\(history\.state, "", window\.location\.pathname \+ window\.location\.search\);\n\s*\}, \[shown\]\);/);
  // The scroll waits for the list: hooks run before the early return, so the section exists when it fires.
  assert.ok(ui.indexOf("if (!shown || window.location.hash") < ui.indexOf("if (!list?.length) return null;"));
  // The sticky desktop header never covers the heading it scrolled to.
  assert.match(readFileSync("app/globals.css", "utf8"), /\.home-dates \{ scroll-margin-top: 10px;/);
  assert.match(readFileSync("app/globals.css", "utf8"), /@media \(min-width: 901px\) \{ html:has\(\.app-shell\) \{ scroll-padding-block: 86px 8px; \} \}/, "96px in all");
});
test("no benefit table: a renewal statement starting after today doesn't set Cover until while the schedule has started (TE2 round 52 #1)", () => {
  const c = contract("k1", [doc("sched", { effective_date: "2026-03-01", renewal_or_expiry_date: "2027-02-28" }), doc("renew", { effective_date: "2027-03-01", renewal_or_expiry_date: "2028-02-29" })]);
  const r = policyDates(c, [], [], TODAY);
  assert.equal(r.endsOn, "2027-02-28");
  assert.equal(r.source?.documentId, "sched");
  // Once the renewal has started, it is the cover in force.
  assert.equal(policyDates(c, [], [], day("2027-03-02")).endsOn, "2028-02-29");
  // With no started dated document, the later one still dates the policy (nothing to fall back to).
  const only = contract("k2", [doc("renew", { effective_date: "2027-03-01", renewal_or_expiry_date: "2028-02-29" })]);
  assert.equal(policyDates(only, [], [], TODAY).endsOn, "2028-02-29");
  // A document with no printed start is never set aside.
  const undated = contract("k3", [doc("sched", { effective_date: "2026-03-01", renewal_or_expiry_date: "2027-02-28" }), doc("other", { renewal_or_expiry_date: "2028-02-29" })]);
  assert.equal(policyDates(undated, [], [], TODAY).endsOn, "2028-02-29");
});
test("a renewal on file printing the next period carries the dates on (TE2 round 57 #1)", () => {
  const own = contract("k1", [doc("d1", { policy_number: "NHA-7781203", effective_date: "2026-03-01", renewal_or_expiry_date: "2027-02-28" })]);
  const next = (extra: Partial<{ effective_date: string | null; renewal_or_expiry_date: string | null }> = {}) =>
    ({ id: "n1", effective_date: "2027-03-01", renewal_or_expiry_date: "2028-02-29", ...extra });
  // Before the old end: still that end, and the renewal's period beside it.
  const before = policyDates({ ...own, renewalPapers: [next()] }, [], [], TODAY);
  assert.equal(before.state, "until"); assert.equal(before.endsOn, "2027-02-28");
  assert.deepEqual(before.nextTerm && [before.nextTerm.from, before.nextTerm.until, before.nextTerm.documentId], ["2027-03-01", "2028-02-29", "n1"]);
  // After it, with no payment: a notice is not proof, so the household is still asked, with the renewal named (Critic #1081).
  const after = policyDates({ ...own, renewalPapers: [next()] }, [], [], day("2027-03-10"));
  assert.equal(after.state, "renewal_due"); assert.equal(after.renewal, null); assert.equal(after.nextTerm?.until, "2028-02-29");
  // Their "I didn't renew it" wins and no renewal period is said.
  const said = policyDates({ ...own, renewalPapers: [next()] }, [], [], day("2027-03-10"), new Set(["k1|2027-02-28"]));
  assert.equal(said.state, "not_renewed"); assert.equal(said.nextTerm, undefined);
  // The renewal's own period over too: not named.
  assert.equal(policyDates({ ...own, renewalPapers: [next()] }, [], [], day("2028-03-10")).nextTerm, undefined);
  // A payment for the next term still shows it renewed.
  const paid = policyDates({ ...own, renewalPapers: [next()] }, [], [pay({ policy_number: "NHA-7781203", period_start: "2027-03-01", period_end: "2028-02-29", payment_date: "2027-02-20" })], day("2027-03-10"));
  assert.equal(paid.state, "renewed");
  // A paper whose period is the current one, one starting months later, or one printing no start moves nothing.
  for (const paper of [next({ effective_date: "2026-03-01", renewal_or_expiry_date: "2027-02-28" }), next({ effective_date: "2027-09-01" }), next({ effective_date: null })]) {
    const r = policyDates({ ...own, renewalPapers: [paper] }, [], [], day("2027-03-10"));
    assert.equal(r.nextTerm, undefined, JSON.stringify(paper)); assert.equal(r.state, "renewal_due", JSON.stringify(paper));
  }
  // The notice grouped into the policy by its printed number, as the household inventory does (TE2 #1081: it was one of
  // the policy's own documents, so it was never read as a renewal): the same result, and it never dates the cover itself.
  const inv = (id: string, role: string, from: string, until: string): InventoryDocument => ({ id, insurer: "Garuda Assurance", product_name: "Garuda Sehat Prima",
    policy_number: "NHA-7781203", group_policy_number: null, policy_type: "health", document_role: role, personal_coverage_confirmed: true, document_authority: 90,
    needs_review: false, processing_status: "ready", original_filename: "", updated_at: "2026-12-01", effective_date: from, renewal_or_expiry_date: until,
    member_ids: ["p1"], products: [], header: "", page_total: 1, chunk_total: 1 });
  const grouped = buildContracts([inv("s1", "personal_schedule", "2026-03-01", "2027-02-28"), inv("n1", "renewal_statement", "2027-03-01", "2028-02-29")], [{ id: "p1", display_name: "Budi" } as never], []);
  assert.equal(grouped.length, 1); assert.deepEqual(grouped[0].documents.map((d) => d.id).sort(), ["n1", "s1"]);
  const inForce = policyDates(grouped[0], [], [], TODAY);
  assert.equal(inForce.endsOn, "2027-02-28"); assert.equal(inForce.nextTerm?.until, "2028-02-29"); assert.equal(inForce.nextTerm?.documentId, "n1");
  // Once the notice's period has started it still does not date the cover: with no payment the household is asked.
  const started = policyDates(grouped[0], [], [], day("2027-03-10"));
  assert.equal(started.endsOn, "2027-02-28"); assert.equal(started.state, "renewal_due"); assert.equal(started.nextTerm?.until, "2028-02-29");
  // A policy with only its renewal paper on file is still dated by it. While the paper's coming period has not started,
  // today's cover runs to the day before it and the period is the renewal on file (TE2 round 82 #2: Home said "Cover from
  // 15 Jan 2027 until 14 Jan 2028", as if there were no cover until January); once it has started, its end dates the cover.
  const alone = buildContracts([inv("n2", "renewal_statement", "2027-03-01", "2028-02-29")], [{ id: "p1", display_name: "Budi" } as never], []);
  const aloneNow = policyDates(alone[0], [], [], TODAY);
  assert.equal(aloneNow.endsOn, "2027-02-28"); assert.equal(aloneNow.state, "until"); assert.equal(aloneNow.startsText, undefined);
  assert.deepEqual(aloneNow.nextTerm && [aloneNow.nextTerm.from, aloneNow.nextTerm.until, aloneNow.nextTerm.documentId], ["2027-03-01", "2028-02-29", "n2"]);
  assert.equal(policyDates(alone[0], [], [], day("2027-03-10")).endsOn, "2028-02-29");
  // A renewal notice's cover lines printed with the coming period never date today's cover either.
  assert.equal(policyDates(alone[0], [cover("n2", "Home contents", "29/02/2028", "01/03/2027")], [], TODAY).endsOn, "2027-02-28");
  // Two coming notices: cover runs to the day before the earliest, which is the renewal on file (Critic #1207 LOW).
  const two = buildContracts([inv("n2", "renewal_statement", "2027-03-01", "2028-02-29"), inv("n3", "renewal_notice", "2028-03-01", "2029-02-28")], [{ id: "p1", display_name: "Budi" } as never], []);
  assert.equal(two.length, 1, "both notices group into the policy by its number");
  {
    const both = policyDates(two[0], [], [], TODAY);
    assert.equal(both.endsOn, "2027-02-28"); assert.equal(both.nextTerm?.documentId, "n2");
  }
  // A coming period years away (a misread year) is not a renewal: the old dating stands.
  const far = buildContracts([inv("n4", "renewal_statement", "2036-03-01", "2037-02-28")], [{ id: "p1", display_name: "Budi" } as never], []);
  assert.equal(policyDates(far[0], [], [], TODAY).nextTerm, undefined);
  // A policy's own schedule that starts later is not a renewal: it keeps its printed period.
  const firstSchedule = policyDates(contract("k9", [doc("s9", { effective_date: "2027-03-01", renewal_or_expiry_date: "2028-02-29", document_role: "personal_schedule" })]), [], [], TODAY);
  assert.equal(firstSchedule.endsOn, "2028-02-29"); assert.equal(firstSchedule.startsText, "1 Mar 2027");
  // The Home line names both, and Life stages names the renewal beside the cover's own end; only a payment runs it on (TE2
  // round 86 #2: an unpaid notice is no proof of cover; life-stages-test pins the behaviour).
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(home, /renewal notice for cover to <b>\{p\.nextTerm\.untilText\}<\/b>/);
  assert.match(home, /A renewal for <b>\{p\.nextTerm\.fromText\}<\/b> to <b>\{p\.nextTerm\.untilText\}<\/b> is on file\./);
  assert.match(readFileSync("lib/policies/life-stages.ts", "utf8"), /p\.state === "until" \|\| p\.state === "ends_soon" \? p\.nextTerm \?\? null : null;\n\s*const end = p\.state === "renewed" \? dayOf\(p\.renewal\?\.until \?\? null\) : dayOf\(p\.endsOn\);/);
});

test("a yearly statement's period never dates the cover (TE2 #1090 MED: super cover asked \"Renewed?\")", () => {
  const statement = doc("st", { policy_number: "CS-55102938", effective_date: "2025-07-01", renewal_or_expiry_date: "2026-06-30", document_role: "annual_statement" });
  const alone = policyDates(contract("s1", [statement]), [cover("st", "Death cover", "30/06/2026")], [], TODAY);
  assert.equal(alone.state, "no_date"); assert.equal(alone.endsOn, null);
  // Beside a schedule, the schedule's printed end dates it, never the statement's period.
  const schedule = doc("sc", { policy_number: "CS-55102938", effective_date: "2024-03-01", renewal_or_expiry_date: "2027-02-28", document_role: "personal_schedule" });
  const both = policyDates(contract("s2", [schedule, { ...statement, renewal_or_expiry_date: "2027-06-30" }]), [], [], TODAY);
  assert.equal(both.endsOn, "2027-02-28"); assert.equal(both.source?.documentId, "sc");
  // Any other role still dates as before.
  assert.equal(policyDates(contract("s3", [{ ...statement, document_role: "personal_schedule" }]), [], [], TODAY).endsOn, "2026-06-30");
});

test("a single trip's passed cover asks whether it ended, never whether it was renewed; its state is unchanged (TE2 round 53 #2)", () => {
  const trip = policyDates(contract("t1", [doc("d1")], { name: "Kingfisher Single Trip" }), [cover("d1", "Travel", "15/08/2026", "08/08/2026")], [], TODAY);
  assert.equal(trip.state, "renewal_due"); assert.equal(trip.shortTerm, true); assert.equal(trip.startedText, "8 Aug 2026");
  // A yearly or longer term, or one with no printed start, is asked about renewal as before.
  for (const [start, end] of [["15/08/2025", "14/08/2026"], [null, "15/08/2026"]] as const) {
    const r = policyDates(contract("t2", [doc("d2")]), [cover("d2", "Travel", end, start)], [], TODAY);
    assert.equal(r.shortTerm, undefined, `${start} - ${end}`);
  }
  // Only the start of what runs to the last end counts: a late rider's start or an endorsement's date never makes a yearly
  // policy short (Critic #1060).
  const rider = policyDates(contract("t3", [doc("d3")]), [cover("d3", "Main plan", "31/12/2025"), cover("d3", "Late rider", "31/12/2025", "01/08/2025"), cover("d3", "Trip rider", "15/08/2025", "08/08/2025")], [], TODAY);
  assert.equal(rider.shortTerm, undefined, "the main plan prints no start: the late rider's start is not the policy's");
  const lateRider = policyDates(contract("t4", [doc("d4")]), [cover("d4", "Main plan", "31/12/2025"), cover("d4", "Late rider", "30/11/2025", "01/08/2025")], [], TODAY);
  assert.equal(lateRider.shortTerm, undefined);
  const both = policyDates(contract("t7", [doc("d7")]), [cover("d7", "Travel", "15/08/2026", "08/08/2026"), cover("d7", "Baggage", "15/08/2026", "08/08/2026")], [], TODAY);
  assert.equal(both.shortTerm, true);
  const endorsed = policyDates(contract("t5", [doc("d5", { effective_date: "2025-09-01" })]), [cover("d5", "Main plan", "31/12/2025")], [], TODAY);
  assert.equal(endorsed.shortTerm, undefined);
  const docDated = policyDates(contract("t6", [doc("d6", { effective_date: "2026-08-08", renewal_or_expiry_date: "2026-08-15" })]), [], [], TODAY);
  assert.equal(docDated.shortTerm, true);
  const home = readFileSync("components/home-policy-dates.tsx", "utf8");
  assert.match(home, /p\.shortTerm \? "Ended\?" : "Renewed\?"/);
  assert.match(home, /p\.shortTerm \? <>It has ended<\/> : <>I didn&rsquo;t renew it<\/>/);
  assert.match(home, /Cover was for <b>\{p\.startedText\}<\/b> to <b>\{p\.endsText\}<\/b>, as printed\./);
});
test("a term of a year or less is one period; a longer term or one with no printed start is not (TE2 round 62 #2)", () => {
  const yearly = policyDates(contract("y1", [doc("y1")]), [cover("y1", "VHIS Standard Plan", "30/06/2027", "01/07/2026")], [], TODAY);
  assert.equal(yearly.periodTerm, true); assert.equal(yearly.shortTerm, undefined);
  const leap = policyDates(contract("y2", [doc("y2")]), [cover("y2", "Plan", "29/02/2028", "01/03/2027")], [], TODAY);
  assert.equal(leap.periodTerm, true);
  const trip = policyDates(contract("y3", [doc("y3")]), [cover("y3", "Travel", "15/08/2026", "08/08/2026")], [], TODAY);
  assert.equal(trip.periodTerm, true);
  for (const [start, end] of [["01/07/2025", "30/06/2027"], [null, "30/06/2027"]] as const)
    assert.equal(policyDates(contract("y4", [doc("y4")]), [cover("y4", "Life", end, start)], [], TODAY).periodTerm, undefined, `${start} - ${end}`);
  // A late rider's start is never the policy's (as for a short term).
  assert.equal(policyDates(contract("y5", [doc("y5")]), [cover("y5", "Main plan", "31/12/2040"), cover("y5", "Rider", "31/12/2040", "01/03/2040")], [], TODAY).periodTerm, undefined);
});
test("Home's line for a policy the insurer's letter ended: no empty printed end date when the policy prints none (TE2 on #1384)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { renderToStaticMarkup } = require("react-dom/server") as typeof import("react-dom/server");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof import("react");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DateLine } = require("@/components/home-policy-dates") as typeof import("@/components/home-policy-dates");
  const base = policyDates(contract("z1", [doc("z1")]), [cover("z1", "Savings plan", "01/06/2020")], [], TODAY);
  const text = (p: unknown) => renderToStaticMarkup(React.createElement(DateLine, { p: p as never, owner: true, role: "owner" })).replace(/<[^>]+>/g, "").replace(/&ldquo;|&rdquo;|&#x201C;|&#x201D;|\u201c|\u201d/g, '"').replace(/&rsquo;|&#x27;|\u2019/g, "'");
  const matured = { sentences: ["Your policy matured on 01/12/2026."], matured: true, maturedOn: "01/12/2026" };
  assert.equal(text({ ...base, state: "ended", endsText: null, endsOn: null, endedPrinted: matured }), `The insurer's letter says: "Your policy matured on 01/12/2026." So it isn't shown as current cover.`);
  // A trip still to start has no day count: it would run to its end and read as the days to its start (TE2 round 153 #2).
  assert.equal(text({ ...base, state: "ends_soon", startsText: "10 Jan 2027", endsText: "24 Jan 2027", daysLeft: 30 }), "Cover from 10 Jan 2027 until 24 Jan 2027");
  assert.equal(text({ ...base, state: "ends_soon", endsText: "24 Jan 2027", daysLeft: 30 }), "Cover until 24 Jan 2027 · in 30 days");
  // With a printed end date the line still says it.
  const dated = text({ ...base, state: "ended", endedPrinted: matured });
  assert.match(dated, /^Cover was until \S[^,]*, as printed\. The insurer's letter says: "Your policy matured on 01\/12\/2026\." So it isn't shown as current cover\.$/);
});
if (failures.length) { console.error(failures.join("\n")); console.error(`${failures.length} failed, ${passed} passed`); process.exit(1); }
console.log(`policy-dates: ${passed} passed`);
