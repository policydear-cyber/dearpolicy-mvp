/**
 * Creating an account on a weak or shared connection. A guest Wi-Fi's page answering 200 in the server's place read as
 * "account created" and moved on; a signal lost mid-request left the button busy for good. The page now says DearPolicy
 * couldn't be reached, keeps what was typed, and works on the next press. Signed out; the sign-up call is answered by
 * the test, so no account is made. Runs with the V1.1 specs because the sign-up page reads the database.
 */
import { test, expect } from "@playwright/test";

const NOT_REACHED = "DearPolicy couldn’t be reached. Check your connection and try again.";

for (const how of ["drop", "wifi", "never"] as const) {
  test(`Sign-up, ${how}: says DearPolicy couldn't be reached, keeps the form, and works on the next press`, async ({ page }) => {
    let lost = true, sent = 0;
    await page.route("**/api/auth/signup", async (route) => {
      sent += 1;
      if (!lost) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, needsEmailConfirmation: true }) });
      if (how === "drop") return route.abort("internetdisconnected");
      if (how === "never") return;
      return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Sign in to this Wi-Fi</body></html>" });
    });
    if (how === "never") await page.clock.install();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/signup");
    await page.waitForFunction(() => Object.keys(document.querySelector("form") ?? {}).some((k) => k.startsWith("__react")));
    await page.locator("#su-currency").selectOption("SGD");
    await page.locator("#su-email").fill("someone@example.test");
    await page.locator("#su-password").fill("made-up-pass-1");
    const create = page.getByRole("button", { name: /create account/i });
    await create.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => sent).toBe(1);
    if (how === "never") {
      // Its answer can carry the cookie the emailed link needs, so it is not given up at 30 s like other buttons.
      await page.clock.fastForward(31_000);
      await expect(page.getByTestId("still-working")).toContainText("Still working.");
      await expect(create).toHaveCount(0);
      await expect(page.locator(".alert.error")).toHaveCount(0);
      await page.clock.fastForward(90_000);
    }
    await expect(page.locator(".alert.error")).toHaveText(how === "never" ? "We didn’t hear back. Check your email for a link before trying again." : NOT_REACHED);
    await expect(create).toBeFocused();
    await expect(page).toHaveURL(/\/signup/);
    await expect(page.locator("#su-email")).toHaveValue("someone@example.test");
    await expect(page.locator("#su-currency")).toHaveValue("SGD");
    lost = false;
    await create.click();
    await expect(page.getByText(/Check your email/).first()).toBeVisible();
    await expect(page.locator(".alert.error")).toHaveCount(0);
    expect(sent).toBe(2);
  });
}
