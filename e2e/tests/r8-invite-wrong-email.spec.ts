/**
 * A refused invitation names the commonest cause (signed in with another address) without confirming it, and offers
 * a way to sign in with another email and come back to the same link (Critic, 14 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-invite-wrong-email
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const TOKEN = "Ab3_-defghijklmnopqrstuvwxyz0123456789ABCDEF";
const REFUSED = "This invitation link is invalid or has expired, or this account uses a different email address. Sign in with the address the invitation was sent to, or ask the person who invited you for a new link.";

test("A refused invitation says to sign in with the invited address, and switching account keeps the link", async ({ page }) => {
  let signedOut = false;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household/invitations/accept") return json(route, { error: REFUSED }, 400);
    if (p === "/api/auth/signout") { signedOut = true; return json(route, { ok: true }); }
    return json(route, {});
  });
  await page.goto(`/invite?token=${TOKEN}`);
  await expect(page.getByRole("button", { name: "Sign in with another email" })).toHaveCount(0);
  await page.getByRole("button", { name: "Join household" }).click();
  await expect(page.locator(".alert.error")).toHaveText(REFUSED);
  await page.getByRole("button", { name: "Sign in with another email" }).click();
  await page.waitForURL((u) => u.pathname === "/login");
  expect(signedOut).toBe(true);
  expect(new URL(page.url()).searchParams.get("next")).toBe(`/invite?token=${TOKEN}`);
});

test("A pasted code that is not a real invitation code goes to plain sign-in, never a changed return address", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household/invitations/accept") return json(route, { error: REFUSED }, 400);
    return json(route, {});
  });
  await page.goto("/invite");
  await page.getByLabel("Invitation code").fill("a&next=//evil.example");
  await page.getByRole("button", { name: "Join household" }).click();
  await page.getByRole("button", { name: "Sign in with another email" }).click();
  await page.waitForURL((u) => u.pathname === "/login");
  expect(new URL(page.url()).search).toBe("");
});
