/**
 * Which household opens when the browser remembers none (lib/household/default-household.ts). Scripted, pure: no
 * database, no model. Made-up households only.
 *
 * Reproduces the defect first: an invited member who signs in on another device was given their own empty household
 * (the oldest), and the family's documents were gone with no way back.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { defaultMembership } from "@/lib/household/default-household";

const own = { householdId: "own", role: "owner" as const };
const family = { householdId: "family", role: "member" as const };
const second = { householdId: "second", role: "member" as const };

test("no household: null", () => {
  assert.equal(defaultMembership([], new Set()), null);
});

test("one household opens, empty or not", () => {
  assert.equal(defaultMembership([own], new Set()), own);
  assert.equal(defaultMembership([family], new Set(["family"])), family);
});

test("an invited member with an empty household of their own opens the family's (the defect)", () => {
  assert.equal(defaultMembership([own, family], new Set(["family"])), family);
});

test("invited before the owner has added anything: still the household they were invited to", () => {
  assert.equal(defaultMembership([own, family], new Set()), family);
});

test("an owner with documents of their own who also joined another household keeps their own", () => {
  assert.equal(defaultMembership([own, family], new Set(["own", "family"])), own);
  assert.equal(defaultMembership([own, family], new Set(["own"])), own);
});

test("two invitations, nothing on file anywhere: the one joined most recently", () => {
  assert.equal(defaultMembership([own, family, second], new Set()), second);
});

test("two invitations: the oldest household with something on file", () => {
  assert.equal(defaultMembership([own, family, second], new Set(["family", "second"])), family);
  assert.equal(defaultMembership([own, family, second], new Set(["second"])), second);
});

test("owner of two empty households, member of none: the oldest, as before", () => {
  const other = { householdId: "other", role: "owner" as const };
  assert.equal(defaultMembership([own, other], new Set()), own);
});

test("a household id that is not one of the caller's memberships is never chosen", () => {
  assert.equal(defaultMembership([own, family], new Set(["someone-elses"])), family);
  assert.equal(defaultMembership([own], new Set(["someone-elses"])), own);
});
