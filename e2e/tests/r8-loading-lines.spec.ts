/**
 * A slow phone connection. Family showed no people and said nothing while its list loaded, so a household with people
 * on file saw an empty family for seconds; Plan usage was blank below its heading; and when Family's first read failed
 * the page stayed that way for good, with the Add button off (slow-connection walk, 25 Dec). Each now says it is
 * loading, as Home, Documents and Coverage do, and Family says when its list could not be loaded. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-loading-lines
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const me = { notes: null, policy_count: 0, id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02", sex: "unspecified", preferred_name: "Alex" };

async function mock(page: Page, slow: string, how: "slow" | "drop" | 500 | 401) {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === slow) {
      if (how === "drop") return route.abort("internetdisconnected");
      if (how === 500) return json(route, { error: "Something went wrong" }, 500);
      if (how === 401) return json(route, { error: "Not authenticated" }, 401);
      await held;
    }
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family: [me], profile: { sexField: true } });
    if (p === "/api/usage") return json(route, { subscription: null, error: "not used here" }, 500);
    return json(route, {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  return () => release();
}

test("Family says it is loading until the people arrive, then shows them", async ({ page }) => {
  const release = await mock(page, "/api/family", "slow");
  await page.goto("/family");
  const loading = page.getByTestId("family-loading");
  await expect(loading).toHaveText("Loading your family…");
  await expect(loading).toHaveAttribute("role", "status");
  await expect(page.getByTestId("profile-card")).toHaveCount(0);
  release();
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
  await expect(loading).toHaveCount(0);
  await expect(page.getByTestId("family-load-failed")).toHaveCount(0);
});

test("Family says so when its people could not be loaded, instead of sitting empty", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await mock(page, "/api/family", "drop");
  await page.goto("/family");
  const failed = page.getByTestId("family-load-failed");
  await expect(failed).toHaveText("Your family couldn’t be loaded. Refresh the page in a moment.");
  await expect(failed).toHaveAttribute("role", "alert");
  await expect(page.getByTestId("family-loading")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Plan usage says it is loading, and the line goes once the answer is in", async ({ page }) => {
  const release = await mock(page, "/api/usage", "slow");
  await page.goto("/usage");
  const loading = page.getByTestId("plan-loading");
  await expect(loading).toHaveText("Loading your plan…");
  release();
  await expect(loading).toHaveCount(0);
  await expect(page.getByText("Your plan couldn’t be loaded.")).toBeVisible();
});

for (const status of [500, 401] as const) {
  test(`Family: a ${status} answer in place of the list is a failed load, never an empty family with a live Add form`, async ({ page }) => {
    // Read as an empty list, a household with people on file saw nobody and was invited to add them all again (Critic, PR 1420).
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await mock(page, "/api/family", status);
    await page.goto("/family");
    await expect(page.getByTestId("family-load-failed")).toHaveText("Your family couldn’t be loaded. Refresh the page in a moment.");
    await expect(page.getByTestId("family-loading")).toHaveCount(0);
    await expect(page.getByTestId("family-start-note")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "+ Add person" })).toBeDisabled();
    expect(errors).toEqual([]);
  });
}
