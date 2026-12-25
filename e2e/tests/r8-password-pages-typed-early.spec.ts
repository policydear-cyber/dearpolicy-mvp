/**
 * The password pages on a slow phone, typed into before their scripts have loaded; and the old link's message on sign-in
 * once a new link is on its way (Test engineer, PR 1455). Mocked API.
 */
import { test, expect, type Page } from "@playwright/test";

/** Opens the page with its scripts (not its styles) held back; the returned function lets them through. */
async function openHeld(page: Page, url: string): Promise<() => void> {
  let release: () => void = () => {};
  const released = new Promise<void>((r) => { release = r; });
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => { await released; await route.continue(); });
  await page.goto(url, { waitUntil: "commit" });
  return release;
}
async function answer(page: Page, path: string, status: number, body: unknown): Promise<() => Record<string, unknown> | null> {
  let sent: Record<string, unknown> | null = null;
  await page.route(`**${path}`, (route) => { sent = route.request().postDataJSON(); return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }); });
  return () => sent;
}

test("Change password from settings: both boxes are there from the start, and the one being typed in keeps its text and the cursor", async ({ page }) => {
  const sent = await answer(page, "/api/auth/update-password", 400, { error: "Your current password isn't right." });
  const release = await openHeld(page, "/update-password?from=settings");
  await page.locator("#up-current").fill("Old-Harbour-1");
  await page.locator("#up-password").click();
  await page.keyboard.type("New-Harb");
  release();
  await expect(page.getByRole("button", { name: /password/i }).last()).toBeEnabled();
  await page.keyboard.type("our-2");
  await expect(page.locator("#up-password")).toHaveValue("New-Harbour-2");
  await expect(page.locator("#up-current")).toHaveValue("Old-Harbour-1");
  await page.keyboard.press("Enter");
  await expect.poll(sent).toEqual({ password: "New-Harbour-2", currentPassword: "Old-Harbour-1" });
});

test("Change password from settings opens in Current password; from an emailed link that box is not there", async ({ page }) => {
  await page.goto("/update-password?from=settings");
  await expect(page.locator("#up-current")).toBeFocused();
  await page.goto("/update-password");
  await expect(page.locator("#up-password")).toBeVisible();
  await expect(page.locator("#up-current")).toHaveCount(0);
});

test("Set a new password: what was typed early is sent", async ({ page }) => {
  const sent = await answer(page, "/api/auth/update-password", 400, { error: "Made-up refusal." });
  const release = await openHeld(page, "/update-password");
  await page.locator("#up-password").fill("New-Harbour-2");
  release();
  await expect(page.locator("form button[type=submit]")).toBeEnabled();
  await page.locator("form button[type=submit]").click();
  await expect.poll(sent).toEqual({ password: "New-Harbour-2" });
});

test("Sign-in: once a new link is sent, the old link's message stays away on later tries too", async ({ page }) => {
  let body: unknown = { error: "Your email isn’t confirmed yet.", reasonCode: "CONFIRM_EMAIL_SENT" };
  await page.route("**/api/auth/signin", (route) => route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify(body) }));
  await page.goto("/login?error=invalid_or_expired_link");
  await page.waitForLoadState("networkidle");
  const old = page.getByText("That link has expired or has already been used.");
  await expect(old).toBeVisible();
  await page.locator("#dp-email").fill("someone@example.test");
  await page.locator("#dp-password").fill("made-up-pass-1");
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  await signIn.click();
  const note = page.locator("form .alert[role=status]");
  await expect(note).toHaveText("Your email isn’t confirmed yet.");
  await expect(page.locator(".alert.error")).toHaveCount(0);
  body = { error: "Incorrect email or password." };
  await signIn.click();
  await expect(page.locator(".alert.error")).toHaveText("Incorrect email or password.");
  await expect(note).toHaveCount(0);
  await expect(old).toHaveCount(0);
});
