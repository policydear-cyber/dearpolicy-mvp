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
    done: (p: Page) => expect(p.getByText("we have sent it a link")).toBeVisible() },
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
      await submit.click();
      await expect.poll(sent).toBe(1);
      if (how === "never") await page.clock.fastForward(31_000);
      await expect(page.locator(".alert.error")).toHaveText(NOT_REACHED);
      await expect(page).toHaveURL(new RegExp(url));
      await expect(submit).toBeEnabled();
      state.how = "ok";
      await submit.click();
      await done(page);
      expect(sent()).toBe(2);
    });
  }
}
