/** Two policies named alike are each named with their own printed policy number (TE2 round 102 #1). Pure. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { namesToldApart } from "../../lib/policies/same-name";

test("two policies named alike, each with its own number, are told apart by it, as printed", () => {
  assert.deepEqual(namesToldApart([{ name: "Larkspur Shield", numbers: ["LS-1001"] }, { name: "Larkspur Shield", numbers: ["LT 2002", "LT-2002"] }, { name: "KidCare Plus", numbers: ["K1"] }]),
    ["Larkspur Shield, policy LS-1001", "Larkspur Shield, policy LT 2002", "KidCare Plus"]);
  // Case and spaces don't make names different.
  assert.deepEqual(namesToldApart([{ name: "Larkspur  Shield", numbers: ["A1"] }, { name: "larkspur shield", numbers: ["B2"] }]), ["Larkspur  Shield, policy A1", "larkspur shield, policy B2"]);
});

test("never told apart by a guess: a number missing, shared, or two on one policy leaves the names as they are", () => {
  assert.deepEqual(namesToldApart([{ name: "Shield", numbers: ["A1"] }, { name: "Shield", numbers: [null] }]), ["Shield", "Shield"]);
  assert.deepEqual(namesToldApart([{ name: "Shield", numbers: ["A-1"] }, { name: "Shield", numbers: ["a1"] }]), ["Shield", "Shield"]);
  assert.deepEqual(namesToldApart([{ name: "Shield", numbers: ["A1", "B2"] }, { name: "Shield", numbers: ["C3"] }]), ["Shield", "Shield"]);
  assert.deepEqual(namesToldApart([{ name: "Shield", numbers: ["A1"] }]), ["Shield"]);
});

test("Home's and Life stages' policy dates use it, after each policy is named", () => {
  const load = readFileSync("lib/policies/policy-dates-load.ts", "utf8");
  const at = load.indexOf("namesToldApart(contracts");
  assert.ok(at > load.indexOf("c.name = printed ??") && at < load.indexOf("householdPolicyDates(contracts"));
});
