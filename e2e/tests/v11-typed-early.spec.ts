/**
 * Sign-up filled in before the page's scripts have loaded (a slow phone): everything typed counts. The household name was
 * dropped without a word, and the button stayed grey beside filled boxes. The sign-up call is answered here, so no
 * account is made. Runs with the V1.1 specs because the sign-up page reads the sign-up switch from the database.
 */
import { test, expect } from "@playwright/test";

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
