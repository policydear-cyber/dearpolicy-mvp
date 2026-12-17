/**
 * A cover filed under the plain life kind ("Life", "Life Assurance", "Term Assurance") is Death cover, so Home and
 * Coverage count it (TE2 round 49 #2: a whole life plan's S$150,000 stored as "Life" showed Death as not covered). Labels
 * that only contain the word stay as they were. Made-up labels; no database, no network, no model.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeCoverageCategory as n } from "@/lib/insurance";

test("a plain life label is Death cover", () => {
  for (const l of ["Life", "life", " Life ", "Life Assurance", "Life Insurance", "Life Cover", "Basic Life", "Group Life", "Term Life", "Life Benefit", "Life Sum Assured", "Term Assurance", "Term Insurance"])
    assert.equal(n(l), "Death", l);
});

test("labels that only contain the word keep their kind or stay as they are", () => {
  assert.equal(n("Living Care"), "Critical Illness");
  assert.equal(n("Life Care Plus"), "Life Care Plus");
  assert.equal(n("Lifetime Income"), "Lifetime Income");
  assert.equal(n("PRUlife Vantage"), "PRUlife Vantage");
  assert.equal(n("Life Savings"), "Savings");
  assert.equal(n("Life Accident Benefit"), "Personal Accident");
  assert.equal(n("Lifestyle Cover"), "Lifestyle Cover");
  assert.equal(n("Life Insurance Investment-linked"), "Investment");
  assert.equal(n("Other"), "Other");
});

test("only the word car (or a vehicle) is motor cover, never care", () => {
  for (const l of ["Motor", "Private Car", "Car Insurance", "Cars", "Commercial Vehicle", "Motorcar"]) assert.equal(n(l), "Motor", l);
  for (const l of ["ElderCare", "Health Care", "Day Care Benefit", "Care Plus", "Rental Vehicle", "Vehicle Rental Excess"]) assert.notEqual(n(l), "Motor", l);
  assert.equal(n(""), "Other");
});
