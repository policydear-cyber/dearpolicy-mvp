/**
 * Signing in, resetting and changing a password on a weak or shared connection. A guest Wi-Fi's sign-in page answers
 * 200 in the server's place: Reset password then said a link had been sent, Change password said it was changed, and
 * Sign in moved on as if signed in. A signal lost mid-request left the button busy for good. Each now says DearPolicy
 * couldn't be reached and works on the next press. APIs mocked. (Sign-up reads the database, so its cases are in
 * v11-signup-no-connection.spec.ts.)
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-signed-out-pages
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const NOT_REACHED = "DearPolicy couldn’t be reached. Check your connection and try again.";
const MAY_HAVE_CHANGED = "We didn’t hear back, so your password may already have changed. Try signing in with the new one.";
const CHECK_EMAIL = "We didn’t hear back. Check your email for a link before trying again.";
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
type How = "drop" | "wifi" | "never" | "ok";

async function mock(page: Page, path: string, state: { how: How }) {
  let sent = 0;
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname !== path) return json(route, {});
    sent += 1;
    if (state.how === "drop") return route.abort("internetdisconnected");
    if (state.how === "never") return;
    if (state.how === "wifi") return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Sign in to this Wi-Fi</body></html>" });
    return json(route, { ok: true, destination: "/learn" });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  return () => sent;
}

const PAGES = [
  { name: "Sign in", url: "/login", path: "/api/auth/signin", fill: async (p: Page) => { await p.locator("#dp-email").fill("alex@example.test"); await p.locator("#dp-password").fill("Harbour-2026-x"); },
    done: (p: Page) => expect(p).toHaveURL(/\/learn/) },
  { name: "Reset password", url: "/reset-password", path: "/api/auth/reset-password", fill: async (p: Page) => { await p.locator("#rp-email").fill("alex@example.test"); },
    done: (p: Page) => expect(p.getByRole("heading", { name: "Check your email" })).toBeVisible() },
  { name: "Change password", url: "/update-password", path: "/api/auth/update-password", fill: async (p: Page) => { for (const box of await p.locator('input[autocomplete$="password"]').all()) await box.fill("Harbour-2026-x"); },
    done: (p: Page) => expect(p).not.toHaveURL(/update-password/) },
];

for (const { name, url, path, fill, done } of PAGES) {
  for (const how of ["drop", "wifi", "never"] as const) {
    test(`${name}, ${how}: says DearPolicy couldn't be reached, keeps the page, and works on the next press`, async ({ page }) => {
      const state: { how: How } = { how };
      const sent = await mock(page, path, state);
      if (how === "never") await page.clock.install();
      await page.goto(url);
      await page.waitForFunction(() => Object.keys(document.querySelector("form") ?? {}).some((k) => k.startsWith("__react")));
      await fill(page);
      const submit = page.locator('form button[type="submit"]');
      await submit.focus();
      await page.keyboard.press("Enter");
      await expect.poll(sent).toBe(1);
      if (name === "Reset password") await expect(page.getByTestId("still-working")).toBeEmpty();
      if (how === "never" && name === "Reset password") {
        // Its answer can carry the cookie the emailed link needs, so it is not given up at 30 s like the others.
        await page.clock.fastForward(31_000);
        await expect(submit).toHaveText("Sending…");
        await expect(page.getByTestId("still-working")).toContainText("Still working.");
        await expect(page.locator(".alert.error")).toHaveCount(0);
        await page.clock.fastForward(90_000);
      } else if (how === "never") await page.clock.fastForward(31_000);
      await expect(page.locator(".alert.error")).toHaveText(how !== "never" || name === "Sign in" ? NOT_REACHED : name === "Change password" ? MAY_HAVE_CHANGED : CHECK_EMAIL);
      await expect(page).toHaveURL(new RegExp(url));
      await expect(submit).toBeEnabled();
      // The button was off while it worked, which drops keyboard focus to the page: it comes back.
      await expect(submit).toBeFocused();
      state.how = "ok";
      await submit.click();
      await done(page);
      expect(sent()).toBe(2);
    });
  }
}

for (const [first, hinted] of [["drop", true], ["wifi", false]] as const) {
  test(`Change password refused after an answer lost by ${first}: ${hinted ? "says it may already have changed" : "says only the refusal, since nothing reached the server"}`, async ({ page }) => {
    // The first press may have changed it, so the old password "isn't right" any more (Critic, PR 1437).
    const refusal = "Your current password isn't right. Check it and try again.";
    let presses = 0;
    await page.route("**/api/**", async (route) => {
      if (!route.request().url().endsWith("/api/auth/update-password")) return json(route, {});
      presses += 1;
      if (presses > 1) return json(route, { error: refusal }, 400);
      return first === "drop" ? route.abort("connectionreset") : route.fulfill({ status: 200, contentType: "text/html", body: "<html>Wi-Fi</html>" });
    });
    await page.goto("/update-password?from=settings");
    await expect(page.locator("#up-current")).toBeVisible();
    await page.locator("#up-current").fill("Old-pass-2026");
    await page.locator("#up-password").fill("New-pass-2026");
    const save = page.locator('form button[type="submit"]');
    await save.click();
    await expect(page.locator(".alert.error")).toHaveText(NOT_REACHED);
    await save.click();
    await expect(page.locator(".alert.error")).toHaveText(hinted ? `${refusal} If your last try went through, your password has already changed: try signing in with the new one.` : refusal);
  });
}

for (const width of [390, 320]) {
  test(`Sign in at ${width}px: the Show button is not squeezed, and the page does not scroll sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto("/login");
    const show = page.getByRole("button", { name: "Show password" });
    const right = await show.evaluate((e) => { const words = document.createRange(); words.selectNodeContents(e); return e.getBoundingClientRect().right - words.getBoundingClientRect().right; });
    expect(right).toBeGreaterThanOrEqual(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
