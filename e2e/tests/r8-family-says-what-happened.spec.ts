/**
 * Family, when the change is saved but the list can't be read again (a phone losing signal). "Family member added."
 * showed with nobody new, so the person was easily added twice; a removed person stayed listed, and Save on them said
 * "Saved" for someone no longer on file; a saved edit still read as unsaved (Test engineer, PR 1420). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-family-says-what-happened
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const person = (id: string, name: string, relationship: string) => ({ notes: null, policy_count: 0, id, display_name: name, relationship, date_of_birth: "1985-03-02", sex: "unspecified", preferred_name: name.split(" ")[0] });

/** The first read of the list works; every later one is lost. `change` answers the add, save or remove. */
async function open(page: Page, change: (route: Route, method: string) => Promise<void>) {
  let reads = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, method = route.request().method();
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family" && method === "GET") return ++reads === 1 ? json(route, { family: [person("m1", "Alex Tan", "self"), person("m2", "Mei Tan", "spouse")], profile: { sexField: true } }) : route.abort("internetdisconnected");
    if (p.startsWith("/api/family")) return change(route, method);
    return json(route, {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await expect(page.getByTestId("profile-card")).toHaveCount(2);
}
const mei = (page: Page) => page.getByTestId("profile-card").filter({ hasText: "Mei Tan" });

test("someone added shows in the list even when it can't be read again", async ({ page }) => {
  await open(page, (route) => json(route, { member: person("m3", "Ravi Tan", "child") }, 201));
  await page.locator("#fm-new-name").fill("Ravi Tan");
  await page.locator("#fm-new-relationship").selectOption("child");
  await page.locator("#fm-new-dob").fill("2015-04-05");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Ravi");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.getByText("Family member added.")).toBeVisible();
  await expect(page.getByTestId("profile-card")).toHaveCount(3);
  await expect(page.getByTestId("profile-card").filter({ hasText: "Ravi Tan" })).toBeVisible();
});

test("someone removed leaves the list even when it can't be read again", async ({ page }) => {
  await open(page, (route) => json(route, { ok: true, status: "completed" }));
  await page.getByRole("button", { name: "Delete Mei Tan" }).click();
  await page.getByRole("button", { name: "Confirm delete Mei Tan" }).click();
  await expect(page.getByText("Removed Mei Tan.")).toBeVisible();
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
});

test("a saved edit shows as saved even when the list can't be read again", async ({ page }) => {
  await open(page, (route) => json(route, { member: person("m2", "Mei Ling Tan", "spouse") }));
  await mei(page).getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-m2-name").fill("Mei Ling Tan");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".profile-status", { hasText: "Saved Mei Ling Tan." })).toBeVisible();
  await expect(page.getByRole("link", { name: "See cover for Mei Ling Tan" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
});

for (const how of ["save", "delete"] as const) {
  test(`${how} on someone already removed says so and takes them off the list`, async ({ page }) => {
    await open(page, (route) => json(route, { error: "Family member not found" }, 404));
    if (how === "save") {
      await mei(page).getByRole("button", { name: "Edit details" }).click();
      await page.locator("#fm-m2-name").fill("Mei Ling Tan");
      await page.getByRole("button", { name: "Save", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "Delete Mei Tan" }).click();
      await page.getByRole("button", { name: "Confirm delete Mei Tan" }).click();
    }
    await expect(page.getByRole("alert").filter({ hasText: "Mei Tan is no longer in your family list." })).toBeVisible();
    await expect(page.getByTestId("profile-card")).toHaveCount(1);
  });
}

for (const [path, loading, failed] of [["/family", "family-loading", "Your family couldn’t be loaded."], ["/usage", "plan-loading", "Your plan couldn’t be loaded."]] as const) {
  test(`${path}: a read that never answers ends as "couldn't be loaded", not "Loading" for good`, async ({ page }) => {
    await page.clock.install();
    await page.route("**/api/**", async (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
      if (p === "/api/family" || p === "/api/usage") return; // never answered
      return json(route, {});
    });
    // The line is in the page before its script runs, so wait for the read itself: its time limit starts there.
    const asked = page.waitForRequest((r) => new URL(r.url()).pathname === (path === "/family" ? "/api/family" : "/api/usage"));
    await page.goto(path);
    await asked;
    await expect(page.getByTestId(loading)).toBeVisible();
    await page.clock.runFor(31_000);
    await expect(page.getByText(failed, { exact: true })).toBeVisible();
    await expect(page.getByTestId(loading)).toHaveCount(0);
    if (path === "/family") {
      await expect(page.getByRole("button", { name: "+ Add person" })).toBeDisabled();
      await expect(page.getByRole("button", { name: "+ Add person" })).toHaveAccessibleDescription(/You can add someone once your family has loaded/);
    }
  });
}
