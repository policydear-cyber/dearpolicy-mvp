/**
 * The owner's new invitation link: shown once, so it has a Copy link button that says whether it worked, and says which
 * email must sign in and when the link stops working (Critic, 14 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-invite-link-copy
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const owner = { householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-12-01", email: "owner@example.com" };

async function mock(page: Page, expiresAt: unknown = "2026-12-21T08:00:00Z") {
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [owner] });
    if (p === "/api/household/members") return json(route, { members: [owner] });
    if (p === "/api/household/invitations" && req.method() === "POST") return json(route, { token: "tok123", expiresAt }, 201);
    if (p === "/api/household/invitations") return json(route, { invitations: [] });
    if (p === "/api/family") return json(route, { family: [], profile: { sexField: true } });
    return json(route, {});
  });
}

async function invite(page: Page, email = "ben@example.com") {
  await page.goto("/family");
  await page.locator("#hh-invite-email").fill(email);
  await page.getByRole("button", { name: "Create invitation link" }).click();
  await expect(page.getByTestId("invite-link")).toContainText("/invite?token=tok123");
}

test("A new invitation link says who must sign in and when it stops working, and copies", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await mock(page);
  await invite(page);
  await expect(page.getByTestId("invite-link-terms")).toHaveText("They must sign in with ben@example.com to join. The link stops working on 21 Dec 2026.");
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/invite\?token=tok123$/);
});

test("When the browser refuses to copy, it says how to copy by hand", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) } }); });
  await mock(page);
  await invite(page);
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("This browser didn't allow copying. Select the link above and copy it.")).toBeVisible();
});

test("A long email wraps inside the box, a bad expiry prints no date, and a second copy is said again", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 320, height: 800 });
  await mock(page, "garbage");
  const email = `${"a".repeat(100)}@example.com`;
  await invite(page, email);
  const terms = page.getByTestId("invite-link-terms");
  await expect(terms).toHaveText(`They must sign in with ${email} to join.`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const copy = page.getByRole("button", { name: "Copy link" });
  await copy.click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  const said: string[] = [];
  await page.exposeFunction("noteStatus", (t: string) => { said.push(t); });
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("[role=status]")].find((n) => n.textContent === "Link copied.")!;
    new MutationObserver(() => (window as unknown as { noteStatus: (t: string) => void }).noteStatus(el.textContent ?? "")).observe(el, { childList: true, characterData: true, subtree: true });
  });
  await copy.click();
  await expect.poll(() => said).toEqual(["", "Link copied."]);
});
