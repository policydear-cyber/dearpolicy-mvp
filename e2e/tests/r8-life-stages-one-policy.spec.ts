/**
 * Life stages with one policy: no "At each stage" table that only repeats the card as "None" and "No change printed";
 * the card says when cover ends. With the cover's end printed and no premium end, the card has no "Premiums: End not
 * printed" line (TE2 round 48 #7); without a cover end it keeps it. Two policies keep the table (new-household score
 * round 3, 15 Dec), without a Premiums column when no stage prints a premium end. APIs mocked.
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
  await expect(card.locator("dt:text-is(\"Premiums\")")).toHaveCount(0);
});

test("cover that has not started says its first day, on the card and under its name in the timeline (TE2 round 149 #3)", async ({ page }) => {
  const trip = { ...policy("t", "Example Single Trip", "2027-01-24", "24 Jan 2027"), endAge: null, startsText: "10 Jan 2027" };
  const term = { ...policy("a", "Example Term Life", "2050-01-01", "1 Jan 2050"), endAge: 64 };
  await mock(page, [trip, term], [stage(["Example Term Life"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.locator(".life-policy", { hasText: "Example Single Trip" }).locator("dt:text-is(\"Cover\") + dd")).toHaveText("From 10 Jan 2027 until 24 Jan 2027");
  await expect(page.locator(".life-bar-name", { hasText: "Example Single Trip" }).locator("small")).toHaveText("From 10 Jan 2027 until 24 Jan 2027");
  await expect(page.locator(".life-policy", { hasText: "Example Term Life" }).locator("dt:text-is(\"Cover\") + dd")).toHaveText("Until 1 Jan 2050 (age 64)");
});

test("no cover end printed: the card still says premiums' end isn't printed", async ({ page }) => {
  await mock(page, [{ ...policy("c", "Example Whole Life", "", ""), endsOn: null, endsText: null }], [stage(["Example Whole Life"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.locator(".life-policy dt:text-is(\"Premiums\") + dd")).toHaveText("End not printed");
});

test("two policies: the stage table stays", async ({ page }) => {
  const two = [policy("a", "Example Group Term", "2027-01-01", "1 Jan 2027"), policy("b", "Example Shield", "2030-06-30", "30 Jun 2030")];
  await mock(page, two, [stage(["Example Group Term", "Example Shield"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByRole("heading", { name: "At each stage" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Each policy" })).toBeVisible();
  // No stage prints a premium end: no Premiums column repeating "None" (TE2 round 48 #7).
  await expect(page.getByRole("columnheader", { name: "Premiums" })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("None still being paid, by the end dates printed");
});

test("the timeline legend names only what is drawn: a lone cover bar gets only its own key", async ({ page }) => {
  await mock(page, [policy("a", "Example Group Term", "2032-01-01", "1 Jan 2032")], [stage(["Example Group Term"])]);
  await page.goto("/life-stages?member=m1");
  const legend = page.getByTestId("life-legend");
  await expect(legend).toHaveText("Cover period, as printed");
  // No dashed bar drawn: no sentence about one (TE2 round 81 #2).
  await expect(page.locator("main")).not.toContainText("dashed");
  await page.unroute("**/api/**");
  const paying = { ...policy("b", "Example Endowment", "2040-01-01", "1 Jan 2040"), premiumsEnd: at("2035-01-01", "1 Jan 2035", 48), matures: at("2040-01-01", "1 Jan 2040", 53) };
  await mock(page, [paying, { ...policy("c", "Example Whole Life", "", ""), endsOn: null, endsText: null }], [stage(["Example Endowment", "Example Whole Life"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByTestId("life-legend")).toHaveText("Premiums, as printedCover period, as printedEnd not printedMatures");
});

test("covers that all end within two years: no timeline of slivers, the cards give each date (TE2 round 81 #2)", async ({ page }) => {
  const two = [policy("a", "Example Group Term", "2027-01-01", "1 Jan 2027"), policy("b", "Example Shield", "2027-06-30", "30 Jun 2027")];
  await mock(page, two, [stage(["Example Group Term", "Example Shield"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByRole("heading", { name: "Each policy" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Timeline" })).toHaveCount(0);
  await expect(page.getByTestId("life-legend")).toHaveCount(0);
  await expect(page.locator(".life-policy").first()).toContainText("Until 1 Jan 2027");
});

test("whole life only: a bar to the edge, never \"None of these policies prints an end\" (TE2 on #1198)", async ({ page }) => {
  await mock(page, [{ ...policy("w", "Example Whole Life", "", ""), endsOn: null, endsText: null, endAge: null, lifeTerm: "Whole life" }], [stage(["Example Whole Life"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  await expect(page.getByTestId("life-legend")).toHaveText("Cover period, as printed");
  await expect(page.locator("main")).not.toContainText("prints an end, premium end or maturity date");
  await expect(page.locator("main")).not.toContainText("dashed");
});

test("the only cover has ended: named once, never followed by 'no end date could be confirmed' (TE2 on #1464)", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/policies/life-stages") return json(route, { member: { id: "m1", name: "Wei Ming" }, age: 40, policies: [], stages: [], renewalDue: [], notRenewed: [], noDates: [],
      ended: [{ name: "Example Hospital Plan", matured: false }], onFile: 1 });
    return json(route, {});
  });
  await page.goto("/life-stages?member=m1");
  await expect(page.getByTestId("life-ended")).toContainText("Not shown: Example Hospital Plan");
  await expect(page.locator("main")).toContainText("No other policies to show for Wei Ming.");
  await expect(page.getByTestId("life-read-no-dates")).toHaveCount(0);
});

test("a letter on file says this person has died: dates stay, with no ages, timeline or stages (TE2 round 158 #4)", async ({ page }) => {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/policies/life-stages") return json(route, { member: { id: "m1", name: "Wei Ming" }, age: null, saidDied: true, stages: [stage(["Example Group Term", "Example Shield"])], renewalDue: [], notRenewed: [], noDates: [],
      policies: [{ ...policy("a", "Example Group Term", "2040-01-01", "1 Jan 2040"), endAge: null }, { ...policy("b", "Example Shield", "2050-06-30", "30 Jun 2050"), endAge: null }] });
    return json(route, {});
  });
  await page.goto("/life-stages?member=m1");
  await expect(page.getByTestId("life-said-died")).toHaveText("A letter on file says Wei Ming has died, so no ages or timeline are shown.");
  await expect(page.locator(".life-policy")).toHaveCount(2);
  for (const h of ["Timeline", "At each stage"]) await expect(page.getByRole("heading", { name: h })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("date of birth");
});

test("the insurer's maturity notice is on the card of the policy it is about, in its own words (TE2 round 161 #1)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const saver = { ...policy("a", "Example Junior Saver", "2027-01-31", "31 Jan 2027"), matures: at("2027-01-31", "31 Jan 2027", 10), maturityNotice: ["The maturity amount is S$26,310.00, including bonuses of S$1,310.00."] };
  await mock(page, [saver], [stage(["Example Junior Saver"])]);
  await page.goto("/life-stages?member=m1");
  await expect(page.locator(".life-policy").getByTestId("life-maturity-notice")).toHaveText("The insurer’s maturity notice says:“The maturity amount is S$26,310.00, including bonuses of S$1,310.00.”");
  await expect(page.getByTestId("life-maturing")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
