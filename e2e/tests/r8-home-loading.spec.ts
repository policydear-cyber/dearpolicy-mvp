/**
 * Home's first load says what is loading and, after a few seconds, that it is still going (Live tester, 14 Dec: a cold
 * load sat on a bare "Loading…" for several seconds). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-home-loading
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });

test("A slow first load says what is loading, then that it is still loading", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") { await new Promise((r) => setTimeout(r, 8000)); return json(route, { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } }); }
    return json(route, {});
  });
  await page.goto("/");
  const loading = page.getByTestId("home-loading");
  await expect(loading).toHaveText("Loading your family’s cover…");
  await expect(loading).toHaveText("Still loading your family’s cover. On a slow connection this can take a few more seconds.", { timeout: 7000 });
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 10_000 });
  await expect(loading).toHaveCount(0);
});
