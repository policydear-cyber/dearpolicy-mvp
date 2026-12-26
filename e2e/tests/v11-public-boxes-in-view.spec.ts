/**
 * Signed-out pages, whose top bar stays on screen. Going back a box on sign-up left it behind that bar; Learn's shelf
 * buttons put the shelf's heading behind it; and sign-up started at its third box, so on a phone held sideways, or by
 * keyboard, the household name and the compulsory currency were passed over. Signed out; no account is made.
 */
import { test, expect } from "@playwright/test";
import { coveredOnTheWay } from "../support/focus-in-view";

for (const [how, viewport] of [["a phone held sideways", { width: 740, height: 360 }], ["a phone with its keyboard open", { width: 390, height: 420 }], ["a small laptop", { width: 1280, height: 640 }]] as const) {
  test(`Sign-up starts at its first box and every box is in view when it is reached (${how})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/signup");
    await expect(page.locator("#su-household")).toBeFocused();
    await expect(page.locator("#su-household")).toBeInViewport({ ratio: 1 });
    for (const [key, times] of [["Tab", 7], ["Shift+Tab", 7]] as const) {
      const way = await coveredOnTheWay(page, key, times);
      expect(way.reached, key).toBeGreaterThan(4);
      expect(way.covered, key).toEqual([]);
    }
  });

  test(`A shelf button on Learn shows the shelf's heading (${how})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/learn");
    const shelf = page.locator(".learn-shelf-nav a").nth(1), id = (await shelf.getAttribute("href"))!;
    await shelf.click();
    await expect(page).toHaveURL(new RegExp(`${id}$`));
    const bar = (await page.locator(".public-header").boundingBox())!;
    await expect.poll(async () => { const y = (await page.locator(id).boundingBox())!.y; return y >= bar.height && y < bar.height + 120; }).toBe(true);
  });
}
