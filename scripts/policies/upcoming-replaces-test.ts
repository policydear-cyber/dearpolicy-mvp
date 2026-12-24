/** Premiums: a premium starting after today replaces a counted one only when it is plainly the same policy (TE2 round 129 #2).
 *   npx tsx scripts/policies/upcoming-replaces-test.ts */
import assert from "node:assert/strict";
import { replacesCounted } from "@/lib/policies/upcoming-replaces";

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
console.log(`upcoming replaces: ${passed} passed`);
