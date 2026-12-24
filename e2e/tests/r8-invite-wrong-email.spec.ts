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

// Test engineer + Critic, PR 1371: the way out to an account of their own shows only when the invitation itself was
// refused, and it drops the invitation (plain /signup), so the person is asked for their own household's details.
test("Invited sign-up: 'Create an account without this invitation' shows only for a refused invitation, and leaves it behind", async ({ page }) => {
  let answer: { status: number; body: unknown } = { status: 400, body: { error: "Password must be at least 8 characters." } };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/signup") return json(route, answer.body, answer.status);
    return json(route, {});
  });
  await page.goto(`/signup?next=${encodeURIComponent(`/invite?token=${"a".repeat(43)}`)}`);
  await expect(page.getByTestId("signup-invited-lead")).toBeVisible();
  await page.locator("#su-email").fill("someone@example.test");
  await page.locator("#su-password").fill("made-up-pass-1");
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page.locator(".alert.error")).toContainText("Password must be at least 8 characters.");
  await expect(page.getByTestId("signup-without-invitation")).toHaveCount(0);

  answer = { status: 400, body: { error: "This invitation was sent to a different email address, or it has expired.", reasonCode: "INVITATION_NOT_FOR_EMAIL" } };
  await page.getByRole("button", { name: /create account/i }).click();
  const wayOut = page.getByTestId("signup-without-invitation").getByRole("link");
  await expect(wayOut).toHaveText("Create an account without this invitation");
  await expect(wayOut).toHaveAttribute("href", "/signup");

  // Trying again hides it until the server answers again.
  answer = { status: 500, body: { error: "Database error" } };
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page.getByTestId("signup-without-invitation")).toHaveCount(0);
});
