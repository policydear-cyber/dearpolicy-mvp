/**
 * iPhones before iOS 16.4 can't read a pattern most of the app's code uses, so a page looked fine and nothing on it
 * worked, with no word why. They are now told. The old browser is imitated: its reader of patterns refuses that one.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-old-browser
 */
import { test, expect } from "@playwright/test";

for (const path of ["/login", "/family"]) {
  test(`${path}: a browser that can't run DearPolicy is told so, without any of the page's code`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
    await page.route("**/_next/static/**/*.js*", (route) => route.abort()); // the page's code never runs there
    await page.addInitScript(() => {
      const Real = RegExp;
      window.RegExp = new Proxy(Real, { construct(target, args) { if (String(args[0]).includes("(?<=")) throw new SyntaxError("Invalid regular expression: invalid group specifier name"); return new target(...(args as [string])); } });
    });
    await page.goto(path);
    const notice = page.getByTestId("old-browser");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("This browser is too old for DearPolicy");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test(`${path}: any other browser never sees it`, async ({ page }) => {
    await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("old-browser")).toBeHidden();
  });

  test(`${path}: nor when the page's style sheet never arrives`, async ({ page }) => {
    await page.route("**/api/**", (route) => route.fulfill({ json: {} }));
    let lost = 0;
    await page.route(/\.css(\?|$)/, (route) => { lost++; return route.abort(); });
    await page.goto(path);
    await expect(page.locator("main, form").first()).toBeVisible();
    expect(lost).toBeGreaterThan(0);
    await expect(page.getByTestId("old-browser")).toBeHidden();
  });
}
