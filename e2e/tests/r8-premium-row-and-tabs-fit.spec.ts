/**
 * Two faults seen on the live site on 26 Dec: a premium paid once printed its dates over the policy's own name, and the
 * Account settings tabs had a stray scrollbar of their own. Made-up household; the server's answers are given here.
 */
import { expect, test, type Page } from "@playwright/test";

const TRIP = { id: "d1", policy_id: "d1", product_name: "Example Single Trip Cover for Business", insurer: "Example Insurance Company Pte Ltd", currency: "SGD", currencyStated: true, amount: 73.17, total: 73.17, annual: null, frequency: "single", source: null, period_start: "2026-09-29", period_end: "2026-10-04" };
const NOTHING = { monthly: null, annual: null, currency: null, totals: [], items: [], cashAnnual: null, medisaveAnnual: null, missing: [], countedElsewhere: [], complete: true, note: null, uploadCanHelp: false };

async function household(page: Page) {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body: Record<string, unknown> = {
      "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "Rivera", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] },
      "/api/premiums/summary": { people: [{ id: "m1", display_name: "Alex Rivera", relationship: "self", premiums: { ...NOTHING, oneOff: [TRIP] } }] },
      "/api/premiums": { records: [] },
    };
    return route.fulfill({ json: body[path] ?? {} });
  });
}

for (const width of [320, 390, 500, 768, 1280, 1900]) {
  test(`A premium paid once: its dates are never printed over the policy's name (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await household(page);
    await page.goto("/records");
    const once = page.getByTestId("premium-once");
    await expect(once).toContainText("paid once, for");
    const row = page.locator(".premium-breakdown-row", { has: once });
    const fit = await row.evaluate((el) => {
      // Where the words themselves are, not their boxes: text can run out of a box that is too narrow for it.
      const words = (node: Element) => { const range = document.createRange(); range.selectNodeContents(node); return [...range.getClientRects()].filter((r) => r.width > 0); };
      const [, about, figures] = [...el.children];
      const over = words(about).some((a) => words(figures).some((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      const card = el.getBoundingClientRect();
      const outside = [...words(about), ...words(figures)].some((r) => r.left < card.left || r.right > card.right);
      return { over, outside, nameLines: new Set(words(about.querySelector("strong")!).map((r) => Math.round(r.top))).size };
    });
    expect(fit.over).toBe(false);
    expect(fit.outside).toBe(false);
    expect(fit.nameLines).toBeLessThanOrEqual(3);
  });
}

for (const width of [390, 1280]) {
  test(`The Account settings tabs have no up-and-down scrollbar of their own (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await household(page);
    await page.goto("/household");
    const tabs = page.locator(".account-tabs");
    await expect(tabs).toBeVisible();
    expect(await tabs.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  });
}
