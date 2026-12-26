/**
 * Sign-up filled in before the page's scripts have loaded (a slow phone): everything typed counts. The household name was
 * dropped without a word, and the button stayed grey beside filled boxes. The sign-up call is answered here, so no
 * account is made. Runs with the V1.1 specs because the sign-up page reads the sign-up switch from the database.
 */
import { test, expect } from "@playwright/test";
import { outboxLink } from "../support/journey";

test("Sign-up typed before the page is ready: nothing is lost", async ({ page }) => {
  let release: () => void = () => {};
  const released = new Promise<void>((r) => { release = r; });
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => { await released; await route.continue(); });
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/auth/signup", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, needsEmailConfirmation: true }) });
  });
  await page.goto("/signup", { waitUntil: "commit" });
  await page.locator("#su-household").fill("The Lim family");
  await page.locator("#su-currency").selectOption("SGD");
  await page.locator("#su-email").fill("someone@example.test");
  await page.locator("#su-password").fill("made-up-pass-1");
  await expect(page.getByRole("button", { name: "Create account" })).toBeDisabled();
  release();
  await expect(page.getByRole("button", { name: "Create account" })).toBeEnabled();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
  expect(sent).toMatchObject({ householdName: "The Lim family", currency: "SGD", email: "someone@example.test", password: "made-up-pass-1" });
});

test("Join pressed before the page is ready: the invitation is still there, and joining works", async ({ page }) => {
  const email = `v11-early-join-${Date.now()}@example.test`, token = "a".repeat(43);
  await page.goto("/signup");
  await page.locator("#su-currency").selectOption("SGD");
  await page.locator("#su-email").fill(email);
  await page.locator("#su-password").fill("made-up-pass-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator("form .alert[role=status]")).toContainText("Check your email.");
  await page.goto(await outboxLink(email));
  await page.waitForURL((u) => u.pathname === "/");

  let release: () => void = () => {};
  const released = new Promise<void>((r) => { release = r; });
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => { await released; await route.continue(); });
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/household/invitations/accept", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  // The made-up invitation is one sent to this person (the page asks before anything is pressed).
  await page.route("**/api/household/invitations/look", (route) => route.fulfill({ json: { forYou: true, household: "The Lim family", joined: false } }));
  await page.goto(`/invite?token=${token}`, { waitUntil: "commit" });
  const join = page.getByRole("button", { name: "Join household" });
  await expect(join).toBeVisible();
  await join.click({ force: true, noWaitAfter: true }); // a real early tap: the page isn't listening yet
  await page.waitForTimeout(500);
  release();
  await expect(join).toBeEnabled();
  expect(new URL(page.url()).searchParams.get("token")).toBe(token);
  await expect(page.locator("#invite-code")).toHaveCount(0);
  await join.click();
  await page.waitForURL((u) => u.pathname === "/");
  expect(sent).toEqual({ token });
});
