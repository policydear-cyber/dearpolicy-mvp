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
async function open(page: Page, change: (route: Route, method: string) => Promise<void>, others: ReturnType<typeof person>[] = []) {
  let reads = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, method = route.request().method();
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family" && method === "GET") return ++reads === 1 ? json(route, { family: [person("m1", "Alex Tan", "self"), person("m2", "Mei Tan", "spouse"), ...others], profile: { sexField: true } }) : route.abort("internetdisconnected");
    if (p.startsWith("/api/family")) return change(route, method);
    return json(route, {});
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await expect(page.getByTestId("profile-card")).toHaveCount(2 + others.length);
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
  await expect(page.getByRole("status").filter({ hasText: "Saved Mei Ling Tan." })).toHaveCount(1); // announced, once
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

for (const [name, status, body] of [["a page that is not ours", 404, ""], ["a sign-in with no household", 404, JSON.stringify({ error: "No household" })]] as const) {
  test(`a 404 from ${name} never says the person is gone`, async ({ page }) => {
    await open(page, (route) => route.fulfill({ status, contentType: "application/json", body }));
    await page.getByRole("button", { name: "Delete Mei Tan" }).click();
    await page.getByRole("button", { name: "Confirm delete Mei Tan" }).click();
    await expect(mei(page).getByRole("alert")).toBeVisible();
    await expect(page.getByText("no longer in your family list")).toHaveCount(0);
    await expect(page.getByTestId("profile-card")).toHaveCount(2);
  });
}

test("an edit under way on one person survives saving another", async ({ page }) => {
  let alex = "Alex Tan";
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, method = route.request().method();
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family: [person("m1", alex, "self"), person("m2", "Mei Tan", "spouse")].map((m) => ({ ...m, preferred_name: "P" })), profile: { sexField: true } });
    if (method === "PATCH") { alex = route.request().postDataJSON().displayName; return json(route, { member: {} }); }
    return json(route, {});
  });
  await page.goto("/family");
  await mei(page).getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-m2-name").fill("Mei Ling Tan");
  await page.getByTestId("profile-card").first().getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-m1-name").fill("Alexander Tan");
  const reread = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/family");
  await page.getByTestId("profile-card").first().getByRole("button", { name: "Save", exact: true }).click();
  await reread;
  await expect(page.getByRole("link", { name: "See cover for Alexander Tan" })).toBeVisible();
  await expect(page.locator("#fm-m2-name")).toHaveValue("Mei Ling Tan");
  await expect(mei(page).getByRole("button", { name: "Save", exact: true })).toBeEnabled();
});

test("someone removed stays removed when an older, slower read of the list answers late", async ({ page }) => {
  let reads = 0, changes = 0, first = 99, late: () => void = () => {};
  const both = [person("m1", "Alex Tan", "self"), person("m2", "Mei Tan", "spouse")];
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname, method = route.request().method();
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] });
    if (p === "/api/family") {
      reads += 1;
      if (changes === 1) await new Promise<void>((r) => { late = r; }); // the re-read after the save, held back
      else if (changes === 2) return route.abort("internetdisconnected"); // the re-read after the removal, lost
      return json(route, { family: both, profile: { sexField: true } });
    }
    if (method === "DELETE") { changes = 2; return json(route, { ok: true, status: "completed" }); }
    if (method === "PATCH") { changes = 1; first = reads; return json(route, { member: {} }); }
    return json(route, {});
  });
  await page.goto("/family");
  await page.getByTestId("profile-card").first().getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-m1-name").fill("Alexander Tan");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => reads - first).toBe(1);
  await page.getByRole("button", { name: "Delete Mei Tan" }).click();
  await page.getByRole("button", { name: "Confirm delete Mei Tan" }).click();
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/family");
  late();
  await answered;
  await page.waitForTimeout(300);
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "See cover for Alexander Tan" })).toBeVisible();
});

for (const [answer, status, line] of [["removed", 200, "Removed Mei Tan."], ["already gone", 404, "Mei Tan is no longer in your family list."]] as const) {
  test(`what happened to someone ${answer} is said once, on the screen`, async ({ page }) => {
    await open(page, (route) => json(route, status === 200 ? { ok: true, status: "completed" } : { error: "Family member not found" }, status), ["Ravi Tan", "Sam Tan", "Kit Tan"].map((n, i) => person(`k${i}`, n, "child")));
    await page.setViewportSize({ width: 320, height: 568 }); // a small phone: under the Add form is off its screen
    await page.getByRole("button", { name: "Delete Mei Tan" }).click();
    await page.getByRole("button", { name: "Confirm delete Mei Tan" }).click();
    await expect(page.getByText(line)).toHaveCount(1);
    await expect(page.getByText(line)).toBeInViewport();
    const gap = await page.evaluate(() => document.querySelector('[data-testid="profile-card"]')!.getBoundingClientRect().top - document.querySelector('[data-testid="family-list-status"]')!.getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(8);
    // The next removal does not show this line on the next person while it is under way.
    await page.route("**/api/family/*", () => {});
    await page.getByRole("button", { name: "Delete Ravi Tan" }).click();
    await page.getByRole("button", { name: "Confirm delete Ravi Tan" }).click();
    await expect(page.getByRole("button", { name: "Delete Ravi Tan" })).toBeVisible();
    await expect(page.getByText(line)).toHaveCount(0);
  });
}

test("a wrong date of birth is said on the card it is about", async ({ page }) => {
  await open(page, (route) => json(route, {}));
  await mei(page).getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-m2-dob").fill("2099-01-01");
  await mei(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(mei(page).getByRole("alert")).toHaveText("A date of birth can't be in the future.");
  await expect(page.getByText("A date of birth can't be in the future.")).toHaveCount(1);
});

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
