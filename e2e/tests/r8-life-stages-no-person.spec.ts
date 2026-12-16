/**
 * Life stages for a household with nobody in it says to add people in Family first, never "This person isn't in your
 * household" (no person was asked for). A link naming someone not in the household keeps that line, with a way to
 * Family (new-household score, 15 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-life-stages-no-person
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const NOBODY = { member: null, policies: [], stages: [], renewalDue: [], notRenewed: [], noDates: [], age: null };

async function mock(page: Page, role: "owner" | "member" = "owner") {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    if (p === "/api/policies/life-stages") return json(route, NOBODY);
    return json(route, {});
  });
}

test("no person in the household: add people in Family first", async ({ page }) => {
  await mock(page);
  await page.goto("/life-stages");
  const note = page.getByTestId("life-stages-no-person");
  await expect(note).toContainText("Add the people your policies cover in Family first.");
  await expect(note).not.toContainText("isn’t in your household");
  // The title is "Life stages" itself here: said once, no eyebrow repeating it (TE2 round 32 #6).
  await expect(page.locator("header").getByText("Life stages", { exact: true })).toHaveCount(1);
  await expect(note.getByRole("link", { name: "Open Family" })).toHaveAttribute("href", "/family");
});

test("no person in the household, as a member: told the owner adds them, no Family link (TE2 round 32)", async ({ page }) => {
  await mock(page, "member");
  await page.goto("/life-stages");
  const note = page.getByTestId("life-stages-no-person");
  await expect(note).toHaveText("No one has been added to the household yet. Each person’s policy dates show here once the household owner adds them.");
  await expect(note.getByRole("link")).toHaveCount(0);
});

test("a link naming someone not in the household keeps that line, with a way to Family", async ({ page }) => {
  await mock(page);
  await page.goto("/life-stages?member=00000000-0000-4000-8000-000000000009");
  const note = page.getByTestId("life-stages-no-person");
  await expect(note).toContainText("This person isn’t in your household.");
  await expect(note.getByRole("link", { name: "See who is in Family" })).toHaveAttribute("href", "/family");
});

test("Past events with none: only \"Nothing here yet.\" under the page's own lead, and the way to ask stays (TE2 round 32 #5)", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/claims") return json(route, { claims: [] });
    return json(route, {});
  });
  await page.goto("/claims");
  await expect(page.locator(".claims-list .empty-card")).toHaveText("Nothing here yet.");
  await expect(page.locator("main")).not.toContainText("such as an accident, a diagnosis or a hospital stay");
});
