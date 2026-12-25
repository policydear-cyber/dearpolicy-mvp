/** Benefits says when a listed policy has ended or has yet to start, in the dates Home shows (TE2 round 157 #5). Pure. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupTermNote, termNote } from "@/lib/policies/term-note";
import { householdPolicyDates } from "@/lib/policies/policy-dates";
import { singaporeDay } from "@/lib/benefit-table/dates";

type P = Parameters<typeof termNote>[0];
const base: P = { state: "until", documentIds: ["a"], endsText: "30 Jun 2030" };
assert.equal(termNote(base), null, "a policy in force says nothing");
for (const state of ["ends_soon", "renewed", "no_date"] as const) assert.equal(termNote({ ...base, state }), null, state);
assert.equal(termNote({ ...base, state: "renewal_due", endsText: "30 Jun 2026" }), "Its printed end date, 30 Jun 2026, has passed.");
assert.equal(termNote({ ...base, state: "renewal_due", endsText: "30 Jun 2026", maturesOnEnd: true }), "Its printed maturity date, 30 Jun 2026, has passed.");
assert.equal(termNote({ ...base, startsText: "1 Feb 2027" }), null, "one later cover beside others that run now");
assert.equal(termNote({ ...base, state: "no_date", lapsed: "Lapsed on 3 Sep 2026" }), "Lapsed on 3 Sep 2026, as printed.");
assert.equal(termNote({ ...base, startsText: "1 Feb 2027", noneStarted: true }), "Cover starts on 1 Feb 2027.");
assert.equal(termNote({ ...base, state: "not_renewed" }), "Not renewed, so no longer in force.");
assert.equal(termNote({ ...base, state: "ended", endedPrinted: { sentences: ["x"], matured: false, cancelled: true, surrendered: true, documentId: "l" } }), "The insurer’s letter says this policy was surrendered.");
assert.equal(termNote({ ...base, state: "renewal_due", severalPolicies: true }), null, "a document printing several policies is not told apart");

const past: P = { ...base, state: "renewal_due", endsText: "30 Jun 2026" }, on = base;
assert.equal(groupTermNote(["a", "a"], [[past]]), termNote(past));
assert.equal(groupTermNote(["a"], [[past], [{ ...past }]]), termNote(past), "two people, one answer");
assert.equal(groupTermNote(["a"], [[past], [on]]), null, "two people, two answers");
assert.equal(groupTermNote(["a", "b"], [[past, { ...on, documentIds: ["b"] }]]), null, "one of the group's documents runs on");
assert.equal(groupTermNote(["a", "c"], [[past]]), null, "a document in no one's dates");
assert.equal(groupTermNote(["a"], []), null);
assert.equal(groupTermNote([], [[past]]), null);

// From the dates Home is given: a term that ended, one that starts later.
const today = singaporeDay(new Date()), iso = (n: number) => new Date((today + n) * 86_400_000).toISOString().slice(0, 10);
const contract = (id: string, from: string, to: string) => ({ id, name: id, insurer: "Example Life", ownerId: "m", documents: [{ id, policy_number: `EX-${id}-10001`, document_role: "personal_schedule", effective_date: from, renewal_or_expiry_date: to }] });
const dated = householdPolicyDates([contract("old", iso(-900), iso(-170)), contract("next", iso(40), iso(4000)), contract("now", iso(-90), iso(4000))] as never, [], [], today, new Set());
assert.match(groupTermNote(["old"], [dated])!, /^Its printed end date, .+, has passed\.$/);
assert.match(groupTermNote(["next"], [dated])!, /^Cover starts on .+\.$/);
assert.equal(groupTermNote(["now"], [dated]), null);

// Critic on #1477: the later start is one cover's, not the policy's.
const cover = (documentId: string, name: string, from: string | null, to: string | null) => ({ documentId, name, startDate: from, endDate: to, page: 1 });
const one = (covers: unknown[], doc: { from: string | null; to: string | null } = { from: null, to: null }, more: unknown[] = []) => groupTermNote(["p"], [householdPolicyDates([{ ...contract("p", iso(0), iso(0)), documents: [{ id: "p", policy_number: "EX-p-10001", document_role: "personal_schedule", effective_date: doc.from, renewal_or_expiry_date: doc.to }, ...more] }] as never, covers as never, [], today, new Set())]);
assert.equal(one([cover("p", "Death", iso(-300), iso(3000)), cover("p", "Critical illness", iso(40), iso(4000))]), null, "one cover starts later");
assert.match(one([cover("p", "Death", iso(40), iso(3000)), cover("p", "Critical illness", iso(60), iso(4000))])!, /^Cover starts on /, "all of it starts later");
assert.equal(one([cover("p", "Death", null, iso(3000)), cover("p", "Critical illness", iso(40), iso(4000))]), null, "one cover prints no start");
assert.equal(one([cover("p", "Critical illness", iso(40), iso(4000))], { from: iso(-300), to: null }), null, "its schedule has started");
assert.equal(one([cover("p", "Death", iso(-300), iso(60)), cover("q", "Death", iso(61), iso(425))], { from: iso(-300), to: iso(60) }, [{ id: "q", policy_number: "EX-p-10001", document_role: "personal_schedule", effective_date: iso(61), renewal_or_expiry_date: iso(425) }]), null, "this year's and next year's schedules");
assert.match(one([cover("p", "Death", iso(-900), iso(-10))])!, /has passed\.$/);
assert.equal(one([cover("p", "Death", iso(-900), null), cover("p", "Accident Rider", iso(-900), iso(-10))]), null, "a whole life plan's rider ended, not the plan");
assert.equal(termNote({ ...base, state: "renewal_due", endsText: "30 Jun 2026", nextTerm: { from: "2026-07-01", fromText: "1 Jul 2026", until: "2027-06-30", untilText: "30 Jun 2027", documentId: "n" } }), null, "its renewal is on file");

const page = readFileSync("app/schedule/page.tsx", "utf8");
assert.match(page, /data-testid="group-term"/);
console.log("term note: passed");
