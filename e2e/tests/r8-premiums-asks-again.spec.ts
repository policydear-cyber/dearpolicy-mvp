import { test, expect, type Page } from "@playwright/test";

/** Premiums asks once more by itself when its first answer fails, waits for a slow one, and only then says it could not load
 * (live check, 26 Dec: the first answer after a new version went live took 25 seconds, and the page had given up at 20).
 * Every answer is made up here. Requests are counted from the second one on, since a development server runs effects twice. */
const item = { id: "p1", product_name: "Kestrel Life", insurer: "Kestrel Insurance", amount: 55, currency: "SGD", currencyStated: true, frequency: "monthly", shared: false, cash: null, medisave: null, total: 55, annual: 660, monthly: 55, cashAnnual: null, medisaveAnnual: null, oneOff: false, shortPeriod: false, source: "schedule" };
const premiums = { monthly: 55, annual: 660, currency: "SGD", totals: [{ currency: "SGD", monthly: 55, annual: 660 }], items: [item], oneOff: [], cashAnnual: null, medisaveAnnual: null, missing: [], countedElsewhere: [], complete: true, note: null, uploadCanHelp: false };
const person = { id: "m1", display_name: "Noor Aziz", relationship: "self", premiums };
type How = "ok" | "drop" | 500 | 403;
async function open(page: Page, how: (msSinceFirst: number) => How | Promise<How>) {
  const asked = { times: 0, first: 0 };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/premiums/summary") {
      asked.times++; asked.first ||= Date.now();
      const answer = await how(Date.now() - asked.first);
      if (answer === "drop") return route.abort("internetdisconnected");
      return answer === "ok" ? route.fulfill({ json: { people: [person], unownedLocked: 0 } }) : route.fulfill({ status: answer, json: { error: "x" } });
    }
    if (path === "/api/household") return route.fulfill({ json: { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] } });
    if (path === "/api/premiums") return route.fulfill({ json: { records: [] } });
    if (path === "/api/policies") return route.fulfill({ json: { policies: [] } });
    return route.fulfill({ json: {} });
  });
  await page.goto("/records");
  return asked;
}
const failed = (page: Page) => page.getByText("What your cover costs could not be loaded.");
const loading = (page: Page) => page.getByText(/^Loading what your cover costs/);
const noor = (page: Page) => page.getByRole("heading", { name: "Noor Aziz" });

for (const first of [500, "drop"] as const) test(`a first answer that fails (${first}) is asked for again, with nothing said to have failed`, async ({ page }) => {
  await open(page, (ms) => (ms < 1_000 ? first : "ok"));
  await expect(loading(page)).toBeVisible();
  await expect(noor(page)).toBeVisible();
  await expect(failed(page)).toHaveCount(0);
});

test("two failures say so, and it is not asked for ever", async ({ page }) => {
  const asked = await open(page, () => 500);
  await expect(failed(page)).toBeVisible();
  const times = asked.times; await page.waitForTimeout(3_000);
  expect(asked.times).toBe(times);
});

test("a refusal is said at once and not asked again", async ({ page }) => {
  const asked = await open(page, () => 403);
  await expect(failed(page)).toBeVisible();
  const times = asked.times; await page.waitForTimeout(3_000);
  expect(asked.times).toBe(times);
});

test("an answer that takes 25 seconds is waited for", async ({ page }) => {
  test.setTimeout(60_000);
  let release = () => {}; const held = new Promise<void>((done) => { release = done; });
  await open(page, async () => { await held; return "ok" as const; });
  await expect(loading(page)).toContainText("Still working");
  await page.waitForTimeout(21_000);
  await expect(failed(page)).toHaveCount(0);
  release();
  await expect(noor(page)).toBeVisible();
});
