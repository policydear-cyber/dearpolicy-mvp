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

for (const width of [390, 320]) {
  test(`The join page names the household before Join is pressed, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    let answer: unknown = { forYou: true, household: "The Rahman-Fernandopulle-Venkatasubramanian household", joined: false };
    await page.route("**/api/**", async (route) => {
      if (new URL(route.request().url()).pathname === "/api/household/invitations/look") {
        expect(route.request().postDataJSON()).toEqual({ token: TOKEN });
        return json(route, answer);
      }
      return json(route, {});
    });
    await page.goto(`/invite?token=${TOKEN}`);
    const title = page.getByRole("heading", { level: 1 });
    await expect(title).toHaveText("Join “The Rahman-Fernandopulle-Venkatasubramanian household”");
    await expect(page.getByRole("button", { name: "Join household" })).toBeEnabled();
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await fits()).toBe(true);

    // The wrong account is told at once, by its own address, and the one button is the way out.
    answer = { forYou: false, email: "a.very.long.made.up.address.for.checking@longdomainname.example" };
    await page.reload();
    await expect(title).toHaveText("This invitation doesn’t work for this account");
    await expect(page.getByTestId("invite-lead")).toContainText("You’re signed in as a.very.long.made.up.address.for.checking@longdomainname.example. The invitation may have been sent to another email address");
    await expect(page.getByRole("button", { name: "Join household" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign in with another email" })).toHaveCount(1);
    expect(await fits()).toBe(true);

    // Opened again after joining.
    answer = { forYou: true, household: "Rahman family", joined: true };
    await page.reload();
    await expect(title).toHaveText("You’re already in “Rahman family”");
    await expect(page.getByRole("button", { name: "Open household" })).toBeEnabled();

    // The name every household starts with says nothing about whose it is.
    answer = { forYou: true, household: "My household", joined: false };
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(title).toHaveText("Join the household");
  });
}

test("When the link can't be looked up, the page says nothing is wrong and Join still works", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household/invitations/look") return json(route, { error: "Database error" }, 500);
    if (p === "/api/household/invitations/accept") return json(route, { ok: true });
    return json(route, {});
  });
  await page.goto(`/invite?token=${TOKEN}`);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Join the household");
  await expect(page.locator(".alert.error")).toHaveCount(0);
  await page.getByRole("button", { name: "Join household" }).click();
  await page.waitForURL((u) => u.pathname === "/");
});
