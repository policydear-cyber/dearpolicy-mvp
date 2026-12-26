/**
 * Moving to the next box (Tab, or the arrows on a phone keyboard) could leave it behind the bar at the bottom of a phone
 * or the top of a computer: Family's date of birth, the button that adds the person, the household's name. The person
 * then typed into a box they couldn't see. Made-up household; the server's answers are given by the test.
 */
import { test, expect, type Page, type Route } from "@playwright/test";
import { coveredOnTheWay } from "../support/focus-in-view";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const OWNER = { householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-12-01", email: "alex@example.test", isSelf: true };
const person = (id: string, name: string) => ({ id, display_name: name, relationship: id === "p1" ? "self" : "child", date_of_birth: "1984-06-01", preferred_name: name.split(" ")[0], sex: "unspecified", policy_count: 0 });

async function mock(page: Page) {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", activeHouseholdName: "Rivera", activeHouseholdCurrency: "SGD", households: [{ householdId: "h1", name: "Rivera", role: "owner", empty: false }], memberships: [OWNER] });
    if (p === "/api/household/members") return json(route, { members: [OWNER] });
    if (p === "/api/household/invitations") return json(route, { invitations: [] });
    if (p === "/api/family") return json(route, { family: [person("p1", "Alex Rivera"), person("p2", "Sam Rivera"), person("p3", "Jo Rivera")], profile: { sexField: true } });
    return json(route, {});
  });
}

for (const [how, viewport, phone] of [
  ["a phone held sideways", { width: 740, height: 360 }, true],
  ["a phone with its keyboard open", { width: 390, height: 420 }, true],
  ["a phone", { width: 390, height: 844 }, true],
  ["a small laptop", { width: 1280, height: 640 }, false],
] as const) {
  test(`Every box and button on Family and Account settings is in view when it is reached (${how})`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    await mock(page);
    for (const [path, ready, listed] of [["/family", "#fm-new-name", "Sam Rivera"], ["/household", "#hh-name", "Household"]] as const) {
      await page.goto(path);
      await expect(page.locator(ready)).toBeVisible();
      // The page has finished loading: people arriving above the form part-way through move the box just reached.
      await expect(page.locator("main").getByText(listed).filter({ visible: true }).first()).toBeVisible();
      for (const key of ["Tab", "Shift+Tab"] as const) {
        const way = await coveredOnTheWay(page, key, 32);
        expect(way.reached, `${path} ${key}`).toBeGreaterThan(12);
        expect(way.covered, `${path} ${key}`).toEqual([]);
      }
    }
    await context.close();
  });
}

test("Moving to a link in the top bar, part-way down a page, doesn't move the page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await mock(page);
  await page.goto("/learn");
  await expect(page.locator(".learn-shelf").first()).toBeVisible();
  await page.evaluate(() => scrollTo(0, 700));
  await page.locator(".sidebar a").nth(2).focus();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await page.evaluate(() => scrollY)).toBe(700);
});
