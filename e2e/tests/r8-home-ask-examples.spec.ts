/**
 * New-household score round 20: Home's example questions were always in the first person ("What can I claim for a
 * broken arm?"), so on another person's Home a tap asked about the owner. They are now worded for the person shown: "I"
 * only on the owner's own Home; by name for anyone else, and for a member on the owner's Home. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-home-ask-examples
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const owner = { id: "m1", display_name: "Lee Wei Ming", relationship: "self", policy_count: 1 };
const father = { id: "m2", display_name: "Tan Ah Kow", relationship: "parent", policy_count: 1 };

async function mock(page: Page, role: "owner" | "member", active: typeof owner) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role }] });
    if (p === "/api/dashboard") return json(route, { family: [owner, father], activeMember: active, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } });
    if (p === "/api/policies") return json(route, { policies: [] });
    if (p === "/api/claims") return json(route, { claims: [] });
    return json(route, {});
  });
}
const examples = (page: Page) => page.getByTestId("home-ask").getByRole("list", { name: "Example questions" });

test("owner's own Home: first person", async ({ page }) => {
  await mock(page, "owner", owner);
  await page.goto("/");
  await expect(examples(page)).toContainText("What does my cover pay for?");
});

test("another person's Home: by name, and a tap asks about them", async ({ page }) => {
  await mock(page, "owner", father);
  await page.goto("/");
  // No cover placed yet (coverages []): one question about their cover, never a broken arm or a car accident (TE2 round 69 #5).
  await expect(examples(page)).toContainText("What does Tan Ah Kow’s cover pay for?");
  await expect(examples(page)).not.toContainText(/car accident|broken arm/);
  await expect(examples(page)).not.toContainText(/\bI\b|\bI'm\b/);
  await examples(page).getByRole("button", { name: "What does Tan Ah Kow’s cover pay for?" }).click();
  await expect(page).toHaveURL(/\/chat\?ask=What\+does\+Tan\+Ah\+Kow.*member=m2/);
});

test("a member on the owner's Home: by name, never 'I' (the owner is not them)", async ({ page }) => {
  await mock(page, "member", owner);
  await page.goto("/");
  await expect(examples(page)).toContainText("What does Lee Wei Ming’s cover pay for?");
});
