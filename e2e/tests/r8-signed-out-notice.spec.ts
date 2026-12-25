/**
 * A sign-in that ends while a page is open: a button pressed afterwards got the server's "Not authenticated" back,
 * shown as-is beside the button with no way forward (first-use walk, 24 Dec). The app now says "You've been signed
 * out" at the top of the screen with the way back to the page the person was on. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-signed-out-notice
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const EMPTY_HOME = { family: [], activeMember: null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, documents: [], reading: 0 };

let releaseSlow: () => void = () => {};

async function home(page: import("@playwright/test").Page) {
  // As on the real site: once the sign-in has ended, EVERY household request is refused (the page's own background
  // requests too), until the person is signed in again.
  let ended = false;
  releaseSlow = () => {};
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/test/ended") { ended = true; return json(route, { error: "Not authenticated" }, 401); }
    if (p === "/api/test/signed-in-again") { ended = false; return json(route, { ok: true }); }
    // Sent while signed in, answered late: held until the test lets it go.
    if (p === "/api/test/slow") { await new Promise<void>((r) => { releaseSlow = r; }); return json(route, { ok: true }); }
    if (ended && !p.startsWith("/api/test/") && !p.startsWith("/api/auth/")) return json(route, { error: "Not authenticated" }, 401);
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") return json(route, EMPTY_HOME);
    if (p === "/api/test/confirm") return json(route, { error: "Please sign in again to confirm it's you before continuing." }, 401);
    if (p === "/api/auth/signin") return json(route, { error: "Incorrect email or password." }, 401);
    if (p === "/api/auth/update-password") return json(route, { error: "Not authenticated" }, 401);
    if (p === "/api/test/refused") return json(route, { error: "Not authenticated" }, 403);
    return json(route, {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family?tab=people");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The page has woken up (the watcher is in place) once its own requests have gone out.
  await page.waitForFunction(() => !/\[native code\]/.test(String(window.fetch)));
}
const ask = (page: import("@playwright/test").Page, path: string) => page.evaluate((p) => fetch(p, { method: "POST" }).then((r) => r.status), path);

test("An action pressed after the sign-in ended says so in plain words, with the way back to this page", async ({ page }) => {
  await home(page);
  const notice = page.getByTestId("signed-out-notice");
  await expect(notice).toHaveCount(0);
  expect(await ask(page, "/api/test/ended")).toBe(401);
  await expect(notice).toBeVisible();
  await expect(notice).toHaveAttribute("role", "alert");
  await expect(notice).toHaveText(/You’ve been signed out\. Sign in again to carry on\./);
  await expect(page.getByText("Not authenticated")).toHaveCount(0);
  const link = notice.getByRole("link", { name: "Sign in again" });
  // Back to the page as it was opened, with what it was showing.
  await expect(link).toHaveAttribute("href", "/login?next=%2Ffamily%3Ftab%3Dpeople");
  // The page's own code can still read the answer it was given.
  expect(await page.evaluate(() => fetch("/api/test/ended", { method: "POST" }).then((r) => r.json()))).toEqual({ error: "Not authenticated" });
  // It stays in view while the person scrolls, is tall enough to press, and does not push the page sideways.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(notice).toBeInViewport();
  const box = await link.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test("It is not shown for anything else: confirming it's you, a wrong password, or a refusal", async ({ page }) => {
  await home(page);
  expect(await ask(page, "/api/test/confirm")).toBe(401);
  expect(await ask(page, "/api/auth/signin")).toBe(401);
  expect(await ask(page, "/api/auth/update-password")).toBe(401);
  expect(await ask(page, "/api/test/refused")).toBe(403);
  // Checked before any good answer, which would take a wrongly shown notice away again.
  await page.waitForTimeout(500);
  await expect(page.getByTestId("signed-out-notice")).toHaveCount(0);
  expect(await ask(page, "/api/dashboard")).toBe(200);
  await expect(page.getByTestId("signed-out-notice")).toHaveCount(0);
});

test("Once the server answers this page as signed in again, the notice goes", async ({ page }) => {
  await home(page);
  expect(await ask(page, "/api/test/ended")).toBe(401);
  const notice = page.getByTestId("signed-out-notice");
  await expect(notice).toBeVisible();
  // A refusal or another site's answer does not clear it; a good answer from this site's own API does.
  expect(await ask(page, "/api/test/refused")).toBe(403);
  await page.waitForTimeout(300);
  await expect(notice).toBeVisible();
  // Signed out, the page's other requests are refused too, and the notice stays.
  expect(await ask(page, "/api/dashboard")).toBe(401);
  await expect(notice).toBeVisible();
  expect(await ask(page, "/api/test/signed-in-again")).toBe(200);
  await expect(notice).toHaveCount(0);
});

test("A request sent before the sign-in ended and answered late does not take the notice away", async ({ page }) => {
  await home(page);
  // Sent while signed in; no answer yet.
  await page.evaluate(() => { (window as unknown as { __slow: Promise<number> }).__slow = fetch("/api/test/slow", { method: "POST" }).then((r) => r.status); });
  await page.waitForTimeout(200);
  expect(await ask(page, "/api/test/ended")).toBe(401);
  const notice = page.getByTestId("signed-out-notice");
  await expect(notice).toBeVisible();
  // The old request is answered 200 now. The person is still signed out, so the notice stays.
  releaseSlow();
  expect(await page.evaluate(() => (window as unknown as { __slow: Promise<number> }).__slow)).toBe(200);
  await page.waitForTimeout(400);
  await expect(notice).toBeVisible();
  // A request made after it, answered as signed in, does clear it.
  expect(await ask(page, "/api/test/signed-in-again")).toBe(200);
  await expect(notice).toHaveCount(0);
});
