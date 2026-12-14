/**
 * An invited member's first visit to a household with nothing uploaded: Home says the owner adds documents and offers
 * no owner steps or buttons; the owner keeps the getting-started steps (Critic, 14 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-member-first-visit
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const alex = { id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02" };
const empty = (family: unknown[]) => ({ family, activeMember: family[0] ?? null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } });

async function mock(page: Page, role: "owner" | "member", family: unknown[]) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    if (p === "/api/dashboard") return json(route, empty(family));
    return json(route, {});
  });
}

for (const family of [[], [alex]]) {
  test(`Home with nothing uploaded, ${family.length ? "people added" : "no people yet"}: a member gets no owner steps or buttons`, async ({ page }) => {
    await mock(page, "member", family);
    await page.goto("/");
    const note = page.getByTestId("member-nothing-yet");
    await expect(note).toContainText("Nothing has been uploaded yet.");
    await expect(note).toContainText("The household owner adds the insurance documents.");
    await expect(page.getByTestId("empty-portfolio")).toHaveCount(0);
    await expect(page.locator("main").getByRole("link", { name: /Add family members|Upload a document|Add person/ })).toHaveCount(0);
  });
}

test("Home with nothing uploaded: the owner keeps the getting-started steps", async ({ page }) => {
  await mock(page, "owner", []);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Let’s read your first policy." })).toBeVisible();
  await expect(page.getByTestId("empty-portfolio").getByRole("link", { name: "Add family members" })).toHaveAttribute("href", "/family");
  await expect(page.getByTestId("member-nothing-yet")).toHaveCount(0);
});

test("Joining a household lands the new member on Home, not the owner's settings", async ({ page }) => {
  await mock(page, "member", [alex]);
  await page.route("**/api/household/invitations/accept", (route) => json(route, { ok: true }));
  await page.goto("/invite?token=abc123");
  await page.getByRole("button", { name: "Join household" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByTestId("member-nothing-yet")).toBeVisible();
});
