/**
 * New-household score round 23: removing someone still on a document said "Untick them on it on the Documents page first"
 * and linked to the top of Documents, where there is no tick box in sight. The warning now names the document, links to
 * its card, and says the real step (Change beside their name, or the tick under who it covers). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-family-remove-linked
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const person = (id: string, name: string, rel: string, documents: { id: string; name: string; only?: boolean }[], count = documents.length) =>
  ({ id, display_name: name, relationship: rel, date_of_birth: "1985-03-02", sex: "female", preferred_name: name.split(" ")[0], notes: null, policy_count: count, documents });
const family = [
  person("m1", "Alex Tan", "self", []),
  person("m2", "Bee Lim", "spouse", [{ id: "doc-ci-1", name: "Critical Illness Certificate" }]),
  person("m3", "Sam Tan", "child", [{ id: "d2", name: "Shield" }, { id: "d3", name: "Term Life" }]),
  person("m4", "Wei Ming", "parent", [{ id: "d4", name: "Wei Schedule", only: true }]),
];

for (const width of [390, 320]) test(`Remove names the document and opens its card (${width}px, round 23)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family, profile: { sexField: true } });
    return json(route, {});
  });
  await page.goto("/family");
  const bee = page.getByTestId("profile-card").filter({ hasText: "Bee Lim" });
  await bee.getByRole("button", { name: "Delete Bee Lim" }).click();
  await expect(bee.getByRole("alert")).toContainText("Bee Lim is still on Critical Illness Certificate. To remove them, open it on Documents and take them off: tap Change beside their name");
  await expect(bee.getByRole("alert")).not.toContainText("Untick them on");
  const open = bee.getByTestId("remove-linked-open");
  await expect(open).toHaveText("Open Critical Illness Certificate");
  await expect(open).toHaveAttribute("href", "/policies#doc-doc-ci-1");
  await expect(bee.getByRole("button", { name: /Confirm delete/ })).toHaveCount(0);

  const sam = page.getByTestId("profile-card").filter({ hasText: "Sam Tan" });
  await sam.getByRole("button", { name: "Delete Sam Tan" }).click();
  await expect(sam.getByRole("alert")).toContainText("Sam Tan is still on Shield and Term Life. To remove them, open each one on Documents");
  await expect(sam.getByTestId("remove-linked-open")).toHaveText("Go to Documents");
  await expect(sam.getByTestId("remove-linked-open")).toHaveAttribute("href", "/policies#doc-d2");
  // The only person on a document: choose who it is for, or delete it (TE2 PR 910 D1).
  const wei = page.getByTestId("profile-card").filter({ hasText: "Wei Ming" });
  await wei.getByRole("button", { name: "Delete Wei Ming" }).click();
  await expect(wei.getByRole("alert")).toContainText("Wei Ming is the only person on Wei Schedule. If it isn’t theirs, open it on Documents and choose who it is for instead, or delete it");
  await expect(wei.getByRole("alert")).not.toContainText("Change beside");
  await expect(wei.getByTestId("remove-linked-open")).toHaveAttribute("href", "/policies#doc-d4");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
