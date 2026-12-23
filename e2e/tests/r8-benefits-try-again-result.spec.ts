/**
 * New-household score round 19: the Benefits page's "Try again" flashed "Reading your documents again…" and then showed
 * the very same "couldn't be read" message, so a person could not tell anything had happened. It now says so: "Tried
 * again, and it still couldn't be read." when the read ran, or that trying again didn't start when every
 * request was refused. Synthetic data, APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-benefits-try-again-result
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const stuck = { unread: ["p1"], all: ["p1"], documents: [{ policyId: "p1", name: "Example Certificate", state: "failed", reason: null }] };

async function mock(page: Page, post: (route: Route) => Promise<void> | void, after: unknown = stuck, role: "owner" | "member" = "owner") {
  let tried = false;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/benefits/index" && route.request().method() === "POST") { tried = true; return post(route); }
    if (p === "/api/benefits/index") return json(route, tried ? after : stuck);
    if (p === "/api/benefits") return json(route, { benefits: [], conditions: [] });
    if (p === "/api/family") return json(route, { family: [{ id: "m1", display_name: "Alex Tan", relationship: "self" }] });
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    return json(route, {});
  });
}

test("Try again that runs but leaves it unread says it tried (round 19)", async ({ page }) => {
  await mock(page, (route) => json(route, { done: false, remaining: 1 }));
  await page.goto("/schedule");
  await expect(page.getByTestId("retry-result")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("retry-result")).toHaveText("Tried again, and it still couldn’t be read.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("Try again refused by the server says it didn't start (round 19)", async ({ page }) => {
  await mock(page, (route) => json(route, { error: "x" }, 500));
  await page.goto("/schedule");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("retry-result")).toContainText("Trying again didn’t start this time");
});

test("Try again that reads it leaves no note (round 19)", async ({ page }) => {
  await mock(page, (route) => json(route, { done: true, remaining: 0 }), { unread: [], all: ["p1"], documents: [] });
  await page.goto("/schedule");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.getByTestId("retry-result")).toHaveCount(0);
});

test("a member gets no Try again, only who can (DC: members view and ask only; as on Documents)", async ({ page }) => {
  let posted = false;
  await mock(page, (route) => { posted = true; return json(route, { done: false, remaining: 1 }); }, stuck, "member");
  await page.goto("/schedule");
  await expect(page.getByTestId("retry-owner-only")).toHaveText("The household owner can try reading it again.");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect(posted).toBe(false);
});
