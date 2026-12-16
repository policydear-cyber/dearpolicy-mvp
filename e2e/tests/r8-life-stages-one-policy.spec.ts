/**
 * Life stages with one policy: no "At each stage" table that only repeats the card as "None" and "No change printed";
 * the card says when cover ends and that when premiums stop isn't printed. Two policies keep the table (new-household
 * score round 3, 15 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-life-stages-one-policy
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const at = (on: string, onText: string, age: number) => ({ on, onText, age });
const policy = (key: string, name: string, endsOn: string, endsText: string) => ({ key, name, insurer: "Example Insurer", state: "current", endsOn, endsText, endAge: 41,
  premiumsEnd: null, premiumTerm: null, matures: null, values: [] });
const stage = (inPlace: string[]) => ({ from: at("2026-12-15", "15 Dec 2026", 40), to: at("2027-01-01", "1 Jan 2027", 41), inPlace, renewedNoEnd: [], endNotPrinted: [], paying: [], events: [] });

async function mock(page: Page, policies: unknown[], stages: unknown[]) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/policies/life-stages") return json(route, { member: { id: "m1", name: "Wei Ming" }, age: 40, policies, stages, renewalDue: [], notRenewed: [], noDates: [] });
    return json(route, {});
  });
}

test("one policy: no stage table, the card says it", async ({ page }) => {
  await mock(page, [policy("a", "Example Group Term", "2027-01-01", "1 Jan 2027")], [stage(["Example Group Term"]), { ...stage([]), from: at("2027-01-01", "1 Jan 2027", 41), to: null }]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByRole("heading", { name: "Policy dates" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "At each stage" })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("No change printed");
  const card = page.locator(".life-policy");
  await expect(card).toContainText("Until 1 Jan 2027");
  await expect(card.locator("dt:text-is(\"Premiums\") + dd")).toHaveText("End not printed");
});

test("two policies: the stage table stays", async ({ page }) => {
  const two = [policy("a", "Example Group Term", "2027-01-01", "1 Jan 2027"), policy("b", "Example Shield", "2030-06-30", "30 Jun 2030")];
  await mock(page, two, [stage(["Example Group Term", "Example Shield"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByRole("heading", { name: "At each stage" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Each policy" })).toBeVisible();
});

test("the timeline legend names only what is drawn: a lone cover bar gets only its own key", async ({ page }) => {
  await mock(page, [policy("a", "Example Group Term", "2027-01-01", "1 Jan 2027")], [stage(["Example Group Term"])]);
  await page.goto("/life-stages?member=m1");
  const legend = page.getByTestId("life-legend");
  await expect(legend).toHaveText("Cover period, as printed");
  await page.unroute("**/api/**");
  const paying = { ...policy("b", "Example Endowment", "2040-01-01", "1 Jan 2040"), premiumsEnd: at("2035-01-01", "1 Jan 2035", 48), matures: at("2040-01-01", "1 Jan 2040", 53) };
  await mock(page, [paying, { ...policy("c", "Example Whole Life", "", ""), endsOn: null, endsText: null }], [stage(["Example Endowment", "Example Whole Life"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByTestId("life-legend")).toHaveText("Premiums, as printedCover period, as printedEnd not printedMatures");
});
