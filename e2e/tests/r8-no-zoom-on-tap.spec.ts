/**
 * An iPhone zooms the page in when a text box under 16px is tapped, and leaves it zoomed. Every box in the app was 15px
 * or less (phone walk, 25 Dec). On a touch screen each is now at least 16px, with no sideways scroll at 320px; with a
 * mouse nothing changes. APIs mocked. (The zoom itself is Safari's; this checks the size that sets it off.)
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-no-zoom-on-tap
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const me = { notes: null, policy_count: 0, id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02", sex: "unspecified", preferred_name: "Alex" };
async function mock(page: Page) {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/chat/guided" && route.request().method() === "GET") return json(route, { enabled: false });
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", households: [], memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family: [me], profile: { sexField: true } });
    // Ask can't show a list of chats that isn't one: without this the page failed a moment after it opened, and the check raced it.
    if (p === "/api/chat/history") return json(route, { conversations: [], nextCursor: null });
    return json(route, {});
  });
}
const BOXES = "input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=hidden]), select, textarea";
const sizes = (page: Page) => page.locator(BOXES).evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => parseFloat(getComputedStyle(e).fontSize)));

const PAGES: [string, string][] = [["/login", "#dp-email"], ["/reset-password", "#rp-email"], ["/update-password", "#up-password"], ["/invite", "#invite-code"], ["/family", "#fm-new-name"], ["/chat", ".chat-composer textarea"]];

test.describe("touch screen", () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });
  for (const [path, box] of PAGES) {
    test(`${path}: tapping a box does not zoom the page`, async ({ page }) => {
      await mock(page);
      await page.goto(path);
      await expect(page.locator(box)).toBeVisible();
      const found = await sizes(page);
      expect(found.length).toBeGreaterThan(0);
      expect(Math.min(...found)).toBeGreaterThanOrEqual(16);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test("with a mouse, boxes keep the page's own size", async ({ page }) => {
  await mock(page);
  await page.goto("/login");
  await expect(page.locator("#dp-email")).toHaveCSS("font-size", "15px");
});
