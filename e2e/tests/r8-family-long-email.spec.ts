/**
 * A long sign-in email in "Who can sign in" wraps inside its card: the Family page never scrolls sideways at phone width
 * (new-household score, 15 Dec: 422px wide at 390px). APIs mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-family-long-email
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const email = "te2score+1797297817622@example-household-domain.test";

for (const width of [320, 390]) test(`a long email wraps at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/household/members") return json(route, { members: [{ householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-12-15T00:00:00Z", email, isSelf: true }] });
    if (p === "/api/household/invitations") return json(route, { invitations: [] });
    if (p === "/api/family") return json(route, { family: [{ id: "m1", display_name: "Lee Wei Ming", relationship: "self", policy_count: 0 }] });
    return json(route, {});
  });
  await page.goto("/family");
  await expect(page.getByTestId("household-access")).toContainText(email);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(width);
});
