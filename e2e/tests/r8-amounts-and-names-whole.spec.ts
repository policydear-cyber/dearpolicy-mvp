/**
 * Small phones and larger phone text: an amount on Premiums is never split over two lines ("S$4,321.0" / "0"), and one
 * very long name on Home does not push the page sideways (Test engineer, PR 1528). APIs mocked.
 */
import { test, expect, devices, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const POLICY = { id: "d1", original_filename: "a.pdf", processing_status: "ready", quarantine_status: "scan_clean" };
async function open(page: Page, path: string, percent: number, { name = "Alex", totals = [] as { currency: string; monthly: number; annual: number }[] } = {}) {
  const person = { id: "m1", display_name: `${name} Rivera`, preferred_name: name, relationship: "self", policy_count: 1, cover_count: 0, date_of_birth: "1984-06-01", sex: "female" };
  const premiums = { monthly: null, annual: null, currency: null, totals, items: totals.map((t, i) => ({ id: `p${i}`, policy_id: "d1", product_name: "Care Plan", insurer: "Example Insurer", currency: t.currency, currencyStated: true, amount: t.annual, total: t.annual, annual: t.annual, frequency: "annual", source: null })), oneOff: [], cashAnnual: null, medisaveAnnual: null, missing: [], countedElsewhere: [], complete: true, note: null, uploadCanHelp: false };
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family: [person] });
    if (p === "/api/dashboard") return json(route, { family: [person], activeMember: person, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } });
    if (p === "/api/premiums/summary") return json(route, { people: [{ ...person, premiums }] });
    if (p === "/api/premiums") return json(route, { records: [] });
    if (p === "/api/policies") return json(route, { policies: [POLICY] });
    return json(route, {});
  });
  await page.goto(path);
  await page.addStyleTag({ content: `html { -webkit-text-size-adjust: ${percent}% !important; text-size-adjust: ${percent}% !important; }` });
}
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const phone = (width: number) => ({ ...devices["Pixel 5"], viewport: { width, height: 844 } });

for (const width of [320, 390]) for (const percent of [100, 150, 200]) {
  test(`At ${width} px with text at ${percent}%, each premium total is on one line inside its card`, async ({ browser }) => {
    const context = await browser.newContext(phone(width));
    const page = await context.newPage();
    await open(page, "/records", percent, { totals: [{ currency: "SGD", monthly: 360.08, annual: 4321 }, { currency: "HKD", monthly: 1234567.89, annual: 14814814.68 }, { currency: "IDR", monthly: 123456789.5, annual: 1481481474 }] });
    const figures = page.locator(".premium-person-figures strong");
    await expect(figures).toHaveCount(6);
    const found = await figures.evaluateAll((els) => els.map((el) => {
      const words = document.createRange(); words.selectNodeContents(el);
      const row = el.closest(".premium-person-figures")!.getBoundingClientRect();
      return { text: el.textContent, lines: new Set([...words.getClientRects()].map((r) => Math.round(r.top))).size, over: Math.max(0, Math.round(words.getBoundingClientRect().right - row.right)), size: parseFloat(getComputedStyle(el).fontSize) };
    }));
    expect(found.filter((f) => f.lines !== 1 || f.over > 0)).toEqual([]);
    expect(found[0].size, "an ordinary amount keeps its size").toBe(28);
    expect(Math.min(...found.map((f) => f.size)), "the longest is still easy to read").toBeGreaterThanOrEqual(16);
    await context.close();
  });
}

for (const width of [320, 390, 430]) for (const length of [30, 45]) {
  test(`At ${width} px a ${length}-letter name does not push Home sideways, and Upload stays on the page`, async ({ browser }) => {
    const context = await browser.newContext(phone(width));
    const page = await context.newPage();
    await open(page, "/", 100, { name: "Wolfeschlegelsteinhausenbergerdorffwelchevoralt".slice(0, length) });
    await expect(page.locator("#home-cards-title")).toContainText("Wolfe");
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const upload = await page.locator(".home-cards-head .text-link").boundingBox();
    expect(upload!.x + upload!.width).toBeLessThanOrEqual(width);
    await context.close();
  });
}
