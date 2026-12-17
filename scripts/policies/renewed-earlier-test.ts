import assert from "node:assert/strict";
import { inForceForDates, withoutEarlierSchedules } from "@/lib/policies/renewed-earlier";
import { dayOf } from "@/lib/policies/policy-dates";

let failed = 0;
const t = (name: string, fn: () => void) => { try { fn(); console.log("ok - " + name); } catch (e) { failed++; console.error("FAIL - " + name + "\n" + (e as Error).message); } };
const cover = (doc: string, earlier: string[] = []) => ({ source: { documentId: doc }, earlierSchedules: earlier.map((documentId) => ({ documentId })) });
const policy = (name: string, ...documentIds: string[]) => ({ name, documentIds });

t("a renewal's earlier schedule is not listed as a second policy", () => {
  const out = withoutEarlierSchedules([policy("Shield 2025", "old"), policy("Shield 2026", "new")], [cover("new", ["old"])]);
  assert.deepEqual(out.map((p) => p.name), ["Shield 2026"]);
});
t("no fold: every policy stays", () => {
  const list = [policy("A", "a"), policy("B", "b")];
  assert.equal(withoutEarlierSchedules(list, [cover("a"), cover("b")]), list);
  assert.equal(withoutEarlierSchedules(list, null), list);
});
t("an earlier document that still carries a cover of its own stays (a pack's other policy)", () => {
  const out = withoutEarlierSchedules([policy("Pack", "old"), policy("Shield", "new")], [cover("new", ["old"]), cover("old")]);
  assert.deepEqual(out.map((p) => p.name), ["Pack", "Shield"]);
});
t("a policy with one earlier and one other document stays", () => {
  const out = withoutEarlierSchedules([policy("Shield", "old", "receipt"), policy("Shield new", "new")], [cover("new", ["old"])]);
  assert.equal(out.length, 2);
});
t("a policy with no documents stays", () => {
  assert.equal(withoutEarlierSchedules([policy("Bare")], [cover("new", ["old"])]).length, 1);
});
t("three schedules: both earlier ones go", () => {
  const out = withoutEarlierSchedules([policy("2024", "y24"), policy("2025", "y25"), policy("2026", "y26")], [cover("y26", ["y25", "y24"])]);
  assert.deepEqual(out.map((p) => p.name), ["2026"]);
});

// TE2 round 52 #1: a renewal notice for a period that starts after today does not date today's cover.
const today = dayOf("2026-12-17")!;
const renewed = (start: string, end: string, earlier: { documentId: string; from: string | null; to: string | null; amended?: boolean }[]) =>
  ({ source: { documentId: "renewal", page: 1 }, startDate: start, endDate: end, earlierSchedules: earlier });
t("a renewal not started yet: dated by the schedule in force, and the renewal is the one not listed", () => {
  const [c] = inForceForDates([renewed("2027-03-01", "2028-02-29", [{ documentId: "schedule", from: "2026-03-01", to: "2027-02-28" }])], today, dayOf);
  assert.equal(c.source.documentId, "schedule");
  assert.equal(c.endDate, "2027-02-28");
  assert.deepEqual(c.earlierSchedules!.map((e) => e.documentId), ["renewal"]);
  const out = withoutEarlierSchedules([policy("Plan (schedule)", "schedule"), policy("Plan (renewal)", "renewal")], [c]);
  assert.deepEqual(out.map((p) => p.name), ["Plan (schedule)"]);
});
t("a renewal already started is unchanged", () => {
  const c = renewed("2026-03-01", "2027-02-28", [{ documentId: "old", from: "2025-03-01", to: "2026-02-28" }]);
  assert.equal(inForceForDates([c], today, dayOf)[0], c);
});
t("a renewal not started with no earlier schedule started either is unchanged", () => {
  const c = renewed("2027-03-01", "2028-02-29", [{ documentId: "x", from: null, to: "2027-02-28" }]);
  assert.equal(inForceForDates([c], today, dayOf)[0], c);
});
t("an endorsement's amended schedule is never the one in force here", () => {
  const c = renewed("2027-01-01", "2046-12-31", [{ documentId: "orig", from: "2026-01-01", to: "2046-12-31", amended: true }]);
  assert.equal(inForceForDates([c], today, dayOf)[0], c);
});
t("of two started earlier schedules, the later one is in force", () => {
  const [c] = inForceForDates([renewed("2027-03-01", "2028-02-29", [{ documentId: "y25", from: "2025-03-01", to: "2026-02-28" }, { documentId: "y26", from: "2026-03-01", to: "2027-02-28" }])], today, dayOf);
  assert.equal(c.source.documentId, "y26");
  assert.deepEqual(c.earlierSchedules!.map((e) => e.documentId).sort(), ["renewal", "y25"]);
});
if (failed) process.exit(1);
