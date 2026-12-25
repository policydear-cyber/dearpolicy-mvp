/**
 * One certificate names two insured people and prints one premium. It is counted once, under one of them. The other is
 * told their cover shares that premium (never "another family member's policy"), and the total it is counted in says it
 * also covers them (TE2 new-household round 21, 15 Dec). Amounts are unchanged. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-premiums-shared-certificate
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const EMPTY = { monthly: null, annual: null, currency: null, totals: [], items: [], oneOff: [], cashAnnual: null, medisaveAnnual: null, missing: [], countedElsewhere: [], complete: false, note: null, uploadCanHelp: false };
const item = { id: "p1", product_name: "Critical Illness Cover", insurer: "Example Life", amount: 55, currency: "SGD", currencyStated: true, frequency: "monthly", shared: true, cash: null, medisave: null, total: 55, annual: 660, monthly: 55, cashAnnual: null, medisaveAnnual: null, oneOff: false, shortPeriod: false, source: "schedule" };
const payer = { id: "m1", display_name: "Tan Ah Kow", relationship: "self", premiums: { ...EMPTY, monthly: 55, annual: 660, currency: "SGD", totals: [{ currency: "SGD", monthly: 55, annual: 660 }], items: [item], complete: true } };
const other = { id: "m2", display_name: "Ong Bee Lian", relationship: "spouse", premiums: { ...EMPTY, countedElsewhere: [{ name: "Critical Illness Cover", owner: "Tan Ah Kow" }], note: "Critical Illness Cover: its premium is counted in Tan Ah Kow’s total." } };
const alone = { id: "m3", display_name: "Tan Mei", relationship: "child", premiums: { ...EMPTY, missing: ["Shield Plan"] } };

async function mock(page: Page, people: unknown[]) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/premiums/summary") return json(route, { people });
    if (p === "/api/premiums") return json(route, { records: [] });
    if (p === "/api/policies") return json(route, { policies: [] });
    return json(route, {});
  });
}

test("shared certificate: the other person shares the premium, and the total says who else it covers", async ({ page }) => {
  await mock(page, [payer, other, alone]);
  await page.goto("/records");
  const bee = page.locator("section.premium-breakdown-panel", { has: page.getByRole("heading", { name: "Ong Bee Lian" }) });
  await expect(bee.locator(".premium-cost-line")).toHaveText("No separate premium. Shares a premium counted in Tan Ah Kow’s total.");
  await expect(page.getByText("another family member’s policy")).toHaveCount(0);
  const ahKow = page.locator("section.premium-breakdown-panel", { has: page.getByRole("heading", { name: "Tan Ah Kow" }) });
  await expect(ahKow.getByText("S$55", { exact: true }).first()).toBeVisible();
  await expect(ahKow.getByTestId("premium-shared-with")).toHaveText("Includes a premium that also covers Ong Bee Lian.");
  await expect(page.getByTestId("premium-shared-with")).toHaveCount(1);
});

test("nothing shared: no shared line", async ({ page }) => {
  await mock(page, [payer, alone]);
  await page.goto("/records");
  await expect(page.getByText("S$55", { exact: true }).first()).toBeVisible();
  // One money style per row: two whole figures, neither shows ".00" (TE2 round 132 #3).
  await expect(page.locator(".premium-breakdown-value").first()).toHaveText("S$55/moS$660 / year");
  await expect(page.getByTestId("premium-shared-with")).toHaveCount(0);
});

test("a premium partly paid from MediSave says how much under its row; one without a split says nothing (TE2 round 81 #1)", async ({ page }) => {
  const shield = { ...item, id: "p2", product_name: "Example Shield Plan", amount: 1646.5, total: 1646.5, annual: 1646.5, monthly: 137.21, frequency: "yearly", shared: false, cash: 416.5, medisave: 1230, cashAnnual: 416.5, medisaveAnnual: 1230 };
  const withShield = { ...payer, premiums: { ...payer.premiums, items: [item, shield], medisaveAnnual: 1230, monthly: 192.21, annual: 2306.5, totals: [{ currency: "SGD", monthly: 192.21, annual: 2306.5 }] } };
  await mock(page, [withShield]);
  await page.goto("/records");
  await expect(page.getByTestId("premium-medisave")).toHaveCount(1);
  await expect(page.getByTestId("premium-medisave")).toHaveText("MediSave pays S$1,230.00 of the S$1,646.50 a year.");
  await expect(page.getByTestId("premium-total-medisave")).toHaveText("Includes S$1,230.00 a year paid from MediSave.");
  // The whole block in one money style: the whole-dollar row beside it shows cents too (TE2 round 149 #2).
  await expect(page.locator(".premium-breakdown-value").first()).toHaveText("S$55.00/moS$660.00 / year");
  await expect(page.locator(".premium-breakdown-value").nth(1)).toHaveText("S$137.21/moS$1,646.50 / year");
});

test("no MediSave part: no line beside the total", async ({ page }) => {
  await mock(page, [payer]);
  await page.goto("/records");
  await expect(page.getByText("S$55", { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("premium-total-medisave")).toHaveCount(0);
});

test("a counted premium whose policy's printed end has passed says so under its row, on a phone too; the other row does not (TE2 round 151 #2)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const car = { ...item, id: "p3", product_name: "Example Car", amount: 1340, total: 1340, annual: 1340, monthly: 111.67, frequency: "yearly", shared: false, endPassed: "19 Nov 2026" };
  await mock(page, [{ ...payer, premiums: { ...payer.premiums, items: [item, car], monthly: 166.67, annual: 2000, totals: [{ currency: "SGD", monthly: 166.67, annual: 2000 }] } }]);
  await page.goto("/records");
  await expect(page.getByTestId("premium-end-passed")).toHaveText(["Its printed end date, 19 Nov 2026, has passed. Still counted, as “Renewed?” on Home isn’t answered yet."]);
  await expect(page.locator(".premium-breakdown-row", { hasText: "Example Car" }).getByTestId("premium-end-passed")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("a policy's next premium is on its own row, on a phone too, and not again under the total (TE2 round 159 #2)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const pa = { ...item, id: "p4", product_name: "Example Accident", policy_number: "EA-556101", amount: 180, total: 180, annual: 180, monthly: 15, frequency: "yearly", shared: false };
  const next = { ...pa, id: "p5", amount: 236, total: 236, annual: 236, monthly: 19.67, period_start: "2027-01-15" };
  await mock(page, [{ ...payer, premiums: { ...payer.premiums, items: [item, pa], upcoming: [next], monthly: 70, annual: 840, totals: [{ currency: "SGD", monthly: 70, annual: 840 }],
    note: "The total leaves out Example Accident at S$236 a year from 15 January 2027: it replaces the current premium from then." } }]);
  await page.goto("/records");
  await expect(page.getByTestId("premium-next")).toHaveText(["From 15 January 2027: S$236 a year"]);
  await expect(page.locator(".premium-breakdown-row", { hasText: "Example Accident" }).getByTestId("premium-next")).toBeVisible();
  await expect(page.getByTestId("premium-left-out")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
