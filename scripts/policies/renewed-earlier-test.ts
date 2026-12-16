import assert from "node:assert/strict";
import { withoutEarlierSchedules } from "@/lib/policies/renewed-earlier";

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
if (failed) process.exit(1);
