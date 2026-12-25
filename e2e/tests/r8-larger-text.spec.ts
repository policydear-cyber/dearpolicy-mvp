/**
 * A phone set to larger text (Safari's "aA", Android's font size) enlarges the page's words, not its boxes. The bottom
 * tabs ran into each other from 150%, and Home and Learn slid sideways. Emulated with text-size-adjust. Mocked API.
 */
import { test, expect, devices, type Page } from "@playwright/test";

const PERSON = { id: "m1", display_name: "Alexandra Rivera", relationship: "self", preferred_name: "Alexandra", date_of_birth: "1984-06-01", sex: "female", policy_count: 0 };
const ANSWERS: Record<string, unknown> = {
  "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "Rivera", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] },
  "/api/family": { family: [PERSON] },
  "/api/dashboard": { family: [PERSON], active: PERSON, coverage: [], policies: [] },
};
async function open(page: Page, path: string, percent: number) {
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ANSWERS[new URL(route.request().url()).pathname] ?? {}) }));
  await page.goto(path);
  await page.addStyleTag({ content: `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }` });
  await expect(page.locator("main h1").first()).toBeVisible();
}
/** Each tab's words against the tab itself, and the tabs against the screen. */
const tabs = (page: Page) => page.locator(".nav.nav-tabbed .nav-item:visible").evaluateAll((items) => items.map((item) => {
  const words = document.createRange(); words.selectNodeContents(item);
  const w = words.getBoundingClientRect(), box = item.getBoundingClientRect();
  return { name: item.textContent, outside: Math.round(Math.max(w.right - box.right, box.left - w.left, box.right - document.documentElement.clientWidth, 0)) };
}));
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [320, 360, 390, 430]) for (const percent of [100, 150, 200]) {
  test(`At ${width} px with text at ${percent}%, every tab keeps its own words and no page slides sideways`, async ({ browser }) => {
    const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 844 } });
    const page = await context.newPage();
    for (const path of ["/", "/learn"]) {
      await open(page, path, percent);
      const found = await tabs(page);
      expect(found).toHaveLength(5);
      expect(found.filter((t) => t.outside > 0), path).toEqual([]);
      expect(await sideways(page), path).toBeLessThanOrEqual(0);
    }
    await context.close();
  });
}

test("Where a browser enlarges the tabs anyway, each still has room for its words", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await open(page, "/learn", 150);
  await page.addStyleTag({ content: ".nav.nav-tabbed { -webkit-text-size-adjust: 150% !important; text-size-adjust: 150% !important; }" });
  expect((await tabs(page)).filter((t) => t.outside > 0)).toEqual([]);
  await context.close();
});
