/**
 * Account settings, "Your households": which one is explained as the one that came with the account, and only when that
 * is plainly true. Also: the whole currency name fits its box on the narrowest phone (PR 1509 follow-ups). Mocked API.
 */
import { test, expect, devices, type Page } from "@playwright/test";

type Row = { role: "owner" | "member"; empty: boolean };
const NAMES = ["The Rivera home", "The Tan home", "The Lim home"];
async function open(page: Page, rows: Row[]) {
  const households = rows.map((row, i) => ({ householdId: `h${i}`, name: NAMES[i], ...row }));
  const answers: Record<string, unknown> = {
    "/api/household": { activeHouseholdId: "h0", activeHouseholdName: NAMES[0], activeHouseholdCurrency: "SGD", households, memberships: households.map((h) => ({ householdId: h.householdId, userId: "u1", role: h.role })) },
  };
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answers[new URL(route.request().url()).pathname] ?? {}) }));
  await page.goto("/household");
  await expect(page.getByTestId("your-households")).toContainText("more than one household");
}
const line = "The one you own came with your account.";

test("A member who owns one empty household is told where it came from", async ({ page }) => {
  await open(page, [{ role: "member", empty: false }, { role: "owner", empty: true }]);
  await expect(page.getByTestId("your-households")).toContainText(line);
  await expect(page.getByTestId("your-households").locator("li").nth(1)).toContainText("Nothing in it yet");
});

for (const [name, rows] of [
  ["the one they own is in use", [{ role: "member", empty: false }, { role: "owner", empty: false }]],
  ["they own two, so \"the one\" would be unclear", [{ role: "member", empty: false }, { role: "owner", empty: true }, { role: "owner", empty: true }]],
  ["they own none", [{ role: "member", empty: false }, { role: "member", empty: true }]],
] as [string, Row[]][]) {
  test(`Nothing is said about where a household came from when ${name}`, async ({ page }) => {
    await open(page, rows);
    await expect(page.getByTestId("your-households")).not.toContainText("came with your account");
  });
}

for (const width of [320, 343, 351]) test(`At ${width} px every currency name fits its box`, async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 5"], viewport: { width, height: 740 } });
  const page = await context.newPage();
  await open(page, [{ role: "owner", empty: false }, { role: "member", empty: false }]);
  const cut = await page.locator("#hh-currency").evaluate((el: HTMLSelectElement) => [...el.options].flatMap((o) => {
    const alone = el.cloneNode(false) as HTMLSelectElement;
    alone.append(new Option(o.text)); alone.style.width = "max-content"; alone.style.maxWidth = "none"; alone.style.position = "absolute";
    el.after(alone); const needs = alone.getBoundingClientRect().width, has = el.getBoundingClientRect().width; alone.remove();
    return needs > has + 0.5 ? [`${o.text}: needs ${Math.round(needs)}, has ${Math.round(has)}`] : [];
  }));
  expect(cut).toEqual([]);
  await context.close();
});
