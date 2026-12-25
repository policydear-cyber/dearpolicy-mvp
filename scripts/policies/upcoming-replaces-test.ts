/** Premiums: a premium starting after today replaces a counted one only when it is plainly the same policy (TE2 round 129 #2).
 *   npx tsx scripts/policies/upcoming-replaces-test.ts */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replacesCounted, upcomingKinds } from "@/lib/policies/upcoming-replaces";

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; };
const shield = { product_name: "CareFirst Shield", policy_number: "CF-123456", currency: "SGD" };
t("same product and number", () => assert.equal(replacesCounted({ ...shield }, [shield]), true));
t("same product, the notice prints no number", () => assert.equal(replacesCounted({ ...shield, policy_number: null }, [shield]), true));
t("same product, another number: another policy", () => assert.equal(replacesCounted({ ...shield, policy_number: "CF-999999" }, [shield]), false));
t("another product", () => assert.equal(replacesCounted({ ...shield, product_name: "CareFirst Rider" }, [shield]), false));
t("another currency", () => assert.equal(replacesCounted({ ...shield, currency: "USD" }, [shield]), false));
t("two counted of that product: unknown which", () => assert.equal(replacesCounted({ ...shield, policy_number: null }, [shield, { ...shield, policy_number: "CF-777777" }]), false));
t("no product name", () => assert.equal(replacesCounted({ product_name: null, policy_number: "CF-123456", currency: "SGD" }, [{ ...shield, product_name: null }]), false));
t("nothing counted", () => assert.equal(replacesCounted(shield, []), false));
t("case and spacing", () => assert.equal(replacesCounted({ ...shield, product_name: "careFirst  shield", policy_number: "cf 123456" }, [shield]), true));
// TE2 round 148 #1 and #2: each premium that starts later is said by what it is.
const nextShield = { ...shield }, home = { product_name: "Heron Home Contents", policy_number: "HC-551200", currency: "SGD" }, term = { product_name: "Kestrel Term", policy_number: null, currency: "SGD" };
t("a renewal, a joint plan counted under someone else, and a new premium are told apart, in order", () => {
  const k = upcomingKinds([home, nextShield, term], [shield], [{ name: "heron  home contents", owner: "Marcel Devlin" }]);
  assert.deepEqual(k.replacing, [nextShield]);
  assert.deepEqual(k.forOthers, [{ item: home, owner: "Marcel Devlin" }]);
  assert.deepEqual(k.starting, [term]);
});
t("a renewal of this person's own counted policy is theirs first", () =>
  assert.deepEqual(upcomingKinds([nextShield], [shield], [{ name: "CareFirst Shield", owner: "Marcel Devlin" }]), { replacing: [nextShield], forOthers: [], starting: [] }));
t("CONTROL counted under two other people: whose it replaces is not known", () =>
  assert.deepEqual(upcomingKinds([home], [], [{ name: "Heron Home Contents", owner: "Marcel Devlin" }, { name: "Heron Home Contents", owner: "Ana Devlin" }]).starting, [home]));
t("CONTROL another product counted elsewhere, or no name, is only a premium that starts later", () => {
  assert.deepEqual(upcomingKinds([term, { product_name: null, policy_number: null, currency: "SGD" }], [], [{ name: "Heron Home Contents", owner: "Marcel Devlin" }]).forOthers, []);
});
t("the note says each kind in its own sentence (source pin)", () => {
  const src = readFileSync("lib/policies/premium-summary.ts", "utf8");
  assert.ok(src.includes(`"The premium for " + w.name + " is " + w.at + ": it replaces the one counted in " + owner + "\\u2019s total."`));
  assert.ok(src.includes(`"it replaces the current premium from then" : "they replace the current premiums from then"`));
  assert.ok(src.includes(`(starting.length === 1 ? "that premium starts" : "those premiums start") + " after today."`));
});
console.log(`upcoming replaces: ${passed} passed`);
