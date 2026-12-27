/**
 * Ask on a phone turned sideways and in a low window (first-use walk, 25 Dec): the decorative cards were drawn over the
 * question box, hiding its words and taking its taps. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-ask-sideways
 */
import { test, expect } from "@playwright/test";

for (const [width, height] of [[844, 390], [667, 375], [1024, 540], [1024, 600]]) test(`Nothing covers the question box at ${width}x${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await page.route("**/api/**", (route) => route.fulfill({ json: new URL(route.request().url()).pathname === "/api/chat/guided" && route.request().method() === "GET" ? { enabled: false } : new URL(route.request().url()).pathname === "/api/family" ? { family: [{ id: "p1", display_name: "Alex Rivera", relationship: "self" }] } : new URL(route.request().url()).pathname === "/api/chat/history" ? { conversations: [], nextCursor: null } : {} }));
  await page.goto("/chat");
  const box = page.locator(".chat-composer textarea");
  await expect(box).toBeVisible();
  await page.waitForTimeout(600); // the cards rise into place
  // Every point across the box, at every scroll position, is the box's own.
  const covered = await page.evaluate(async () => {
    const found: string[] = [], el = document.querySelector<HTMLElement>(".chat-composer textarea")!;
    for (let y = 0; y <= document.documentElement.scrollHeight - innerHeight; y += 40) {
      scrollTo(0, y); await new Promise((r) => requestAnimationFrame(r));
      const r = el.getBoundingClientRect();
      for (let i = 1; i < 12; i++) for (const f of [0.2, 0.5, 0.8]) {
        const px = r.left + (r.width * i) / 12, py = r.top + r.height * f;
        if (py < 0 || py > innerHeight) continue;
        const top = document.elementFromPoint(px, py);
        if (top?.closest(".chat-fan")) found.push(`${y}: ${top.className || top.tagName}`);
      }
    }
    return found;
  });
  expect(covered).toEqual([]);
});
