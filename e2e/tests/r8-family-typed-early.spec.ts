/**
 * Family, the first person typed in before the page's scripts have loaded (a slow phone): it all counts. The boxes were
 * emptied as the page woke up, so a new household had to type its first person again. Mocked API.
 */
import { test, expect } from "@playwright/test";

test("Family: the person typed before the page is ready is kept and sent", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release: () => void = () => {};
  const released = new Promise<void>((r) => { release = r; });
  // Scripts only: without its styles the page isn't drawn.
  await page.route(/\/_next\/static\/chunks\/.*\.js/, async (route) => { await released; await route.continue(); });
  let sent: Record<string, unknown> | null = null;
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/family" && route.request().method() === "POST") {
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ member: { id: "m1", policy_count: 0, notes: null, display_name: "Mei Tan", relationship: "self", date_of_birth: "1985-03-02", sex: null, preferred_name: "Mei" } }) });
    }
    const body = path === "/api/household" ? { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }] } : path === "/api/family" ? { family: [], profile: { sexField: false } } : {};
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/family", { waitUntil: "commit" });
  await page.locator("#fm-new-name").fill("Mei Tan");
  await page.locator("#fm-new-relationship").selectOption("self");
  await page.locator("#fm-new-dob").fill("1985-03-02");
  await page.locator("#fm-new-preferred").fill("Mei");
  release();
  const addPerson = page.getByRole("button", { name: "+ Add person" });
  await expect(addPerson).toBeEnabled();
  await expect(page.locator("#fm-new-name")).toHaveValue("Mei Tan");
  await expect(page.locator("#fm-new-dob")).toHaveValue("1985-03-02");
  await addPerson.click();
  await expect.poll(() => sent).not.toBeNull();
  expect(JSON.stringify(sent)).toContain("Mei Tan");
  expect(JSON.stringify(sent)).toContain("1985-03-02");
});
