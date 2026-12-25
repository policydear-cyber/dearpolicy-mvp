/**
 * Sign out pressed with no connection. The request could not reach the server, so the person was still signed in,
 * but the button stayed busy for good and the page said nothing: someone handing a shared phone back believed they had
 * signed out (first-use walk, offline, 24 Dec). The page now says "You're still signed in", the button works again,
 * and the next press with a connection signs out as before. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-sign-out-no-connection
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function open(page: Page, signOut: () => "drop" | "wifi" | "ok" | 401 | 500 | 429 | 403) {
  const errors: string[] = [];
  let sent = 0;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/auth/signout") {
      sent += 1;
      const how = signOut();
      if (how === "drop") return route.abort("internetdisconnected");
      if (how === "wifi") return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Sign in to this Wi-Fi</body></html>" });
      if (how === 401) return json(route, { error: "Not authenticated" }, 401);
      if (how === 500) return json(route, { error: "Something went wrong" }, 500);
      if (how === 429) return json(route, { error: "Too many requests" }, 429);
      if (how === 403) return json(route, { error: "Cross-origin request blocked" }, 403);
      return json(route, { ok: true });
    }
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family: [], profile: { sexField: true } });
    return json(route, {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return { errors, sent: () => sent };
}
const button = (page: Page) => page.locator("button.sign-out:visible").first();

for (const how of ["drop", "wifi"] as const) {
  test(`Sign out with ${how === "drop" ? "no connection" : "a guest Wi-Fi page answering"}: the person is told they are still signed in, and the button works again`, async ({ page }) => {
    let lost = true;
    const { errors, sent } = await open(page, () => (lost ? how : "ok"));
    await button(page).click();
    const notice = page.getByTestId("still-signed-in-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute("role", "alert");
    await expect(notice).toHaveText("You’re still signed in. DearPolicy couldn’t be reached. Check your connection and try again.");
    // Still on the page, and the button is itself again: not busy for good.
    await expect(page).toHaveURL(/\/family$/);
    await expect(button(page)).toBeEnabled();
    await expect(button(page)).toHaveAttribute("aria-label", "Sign out");
    // In view on a phone, and it does not push the page sideways.
    await expect(notice).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // With the connection back, the next press signs out and the notice goes.
    lost = false;
    await button(page).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(notice).toHaveCount(0);
    expect(sent()).toBe(2);
    expect(errors).toEqual([]);
  });
}

test("Sign out with a connection leaves for the sign-in page and shows no notice", async ({ page }) => {
  const { errors, sent } = await open(page, () => "ok");
  await button(page).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("still-signed-in-notice")).toHaveCount(0);
  expect(sent()).toBe(1);
  expect(errors).toEqual([]);
});

test("Sign out refused by the server (the sign-in had already ended) leaves for the sign-in page, with no \"still signed in\"", async ({ page }) => {
  // A page left open overnight answers 401: the person is not "still signed in", and the server was reached (Critic, PR 1412).
  const { errors, sent } = await open(page, () => 401);
  await button(page).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("still-signed-in-notice")).toHaveCount(0);
  expect(sent()).toBe(1);
  expect(errors).toEqual([]);
});

for (const status of [500, 429, 403] as const) {
  test(`Sign out answered ${status}: the server did not sign the person out, so they are told they are still signed in`, async ({ page }) => {
    // The session cookie is still there after a server error. Going on to the sign-in page told someone on a shared
    // computer they had signed out when they had not (Test engineer, PR 1412). This replaces the earlier expectation
    // that a 500 leaves for the sign-in page.
    let failing = true;
    const { errors, sent } = await open(page, () => (failing ? status : "ok"));
    await button(page).click();
    const notice = page.getByTestId("still-signed-in-notice");
    await expect(notice).toHaveText("You’re still signed in. Signing out didn’t work. Try again in a moment.");
    await expect(notice).toHaveAttribute("role", "alert");
    await expect(page).toHaveURL(/\/family$/);
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
    await expect(page.getByText("Too many requests")).toHaveCount(0);
    await expect(page.getByText("Cross-origin request blocked")).toHaveCount(0);
    failing = false;
    await button(page).click();
    await expect(page).toHaveURL(/\/login/);
    expect(sent()).toBe(2);
    expect(errors).toEqual([]);
  });
}

test("A Sign out that did not go through keeps this device's memory and gives keyboard focus back to the button", async ({ page }) => {
  const { errors } = await open(page, () => "drop");
  await page.evaluate(() => localStorage.setItem("dearpolicy.homeSeen", "1"));
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("still-signed-in-notice")).toBeVisible();
  // Still signed in, so what this device remembers about the household stays (it is cleared only on a real sign-out).
  expect(await page.evaluate(() => localStorage.getItem("dearpolicy.homeSeen"))).toBe("1");
  // The button was off while it worked; focus comes back to it, not to the page.
  await expect(button(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test("Keyboard focus comes back to Sign out on a slow device too", async ({ page }) => {
  // On a slow device the next frame can come before the button is shown on again, and a button that is off can't take
  // focus: the page lost it now and then (CI, PR 1433). Frames that come at once make that happen every time.
  await page.addInitScript(() => { window.requestAnimationFrame = (run) => { run(performance.now()); return 0; }; });
  await open(page, () => "drop");
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("still-signed-in-notice")).toBeVisible();
  await expect(button(page)).toBeFocused({ timeout: 5_000 });
});

test("Focus is never taken from someone who has started typing while Sign out was working", async ({ page }) => {
  // The next keys missed the box, and a space pressed Sign out again (Test engineer, PR 1433).
  let fail: () => void = () => {}, presses = 0;
  await open(page, () => "drop");
  await page.route("**/api/auth/signout", async (route) => { presses += 1; await new Promise<void>((r) => { fail = r; }); await route.abort("internetdisconnected"); });
  await page.goto("/family");
  const name = page.locator("#fm-new-name");
  await expect(name).toBeVisible();
  await button(page).click();
  await expect.poll(() => presses).toBe(1);
  await name.click();
  await page.keyboard.type("Mei");
  fail();
  await expect(page.getByTestId("still-signed-in-notice")).toBeVisible();
  await expect(name).toBeFocused();
  await page.keyboard.type(" Tan");
  await expect(name).toHaveValue("Mei Tan");
  expect(presses).toBe(1);
});

test("The notice is about the press just made: it does not follow the person to another page", async ({ page }) => {
  await open(page, () => "drop");
  await button(page).click();
  await expect(page.getByTestId("still-signed-in-notice")).toBeVisible();
  await page.getByRole("link", { name: "Documents" }).first().click();
  await expect(page).toHaveURL(/\/policies|\/documents/);
  await expect(page.getByTestId("still-signed-in-notice")).toHaveCount(0);
});

test("Focus is not pulled to Sign out on the page someone moved to while it was working", async ({ page }) => {
  let fail: () => void = () => {}, presses = 0;
  await open(page, () => "drop");
  await page.route("**/api/auth/signout", async (route) => { presses += 1; await new Promise<void>((r) => { fail = r; }); await route.abort("internetdisconnected"); });
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => presses).toBe(1);
  await page.getByRole("link", { name: "Documents" }).first().click();
  await expect(page).toHaveURL(/\/policies|\/documents/);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  fail();
  await expect(button(page)).toBeEnabled();
  await page.waitForTimeout(200);
  await expect(button(page)).not.toBeFocused();
});
