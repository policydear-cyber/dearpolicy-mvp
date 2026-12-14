/**
 * First day for a new household: after the first person is added, Family says what to do next with a way to upload; an empty
 * Benefits page gives the owner the way to upload and tells an invited member who can (Critic, 14 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-first-day-next-step
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const me = { notes: null, policy_count: 0, id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02", sex: "unspecified", preferred_name: "Alex" };
const household = (role: "owner" | "member") => ({ activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });

async function mock(page: Page, opts: { family: unknown[]; role: "owner" | "member" }) {
  let family = opts.family;
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname;
    if (p === "/api/household") return json(route, household(opts.role));
    if (p === "/api/family" && req.method() === "GET") return json(route, { family, profile: { sexField: true } });
    if (p === "/api/family" && req.method() === "POST") { family = [...family, { ...me, id: `m${family.length + 1}` }]; return json(route, { member: { id: "m1" } }); }
    if (p === "/api/benefits") return json(route, { benefits: [], documents: [] });
    if (p.startsWith("/api/benefits/index")) return json(route, { documents: [] });
    if (p === "/api/benefit-table") return json(route, { enabled: true, people: [] });
    return json(route, {});
  });
}

async function addAlex(page: Page) {
  await page.locator("#fm-new-name").fill("Alex Tan");
  await page.locator("#fm-new-relationship").selectOption("self");
  await page.locator("#fm-new-dob").fill("1985-03-02");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Alex");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.locator(".profile-add-panel [role=status]")).toHaveText("Family member added.");
}

test("Family: the household's first person added says what to do next, with a way to upload", async ({ page }) => {
  await mock(page, { family: [], role: "owner" });
  await page.goto("/family");
  await expect(page.getByTestId("family-start-note")).toBeVisible();
  await expect(page.getByTestId("family-next-step")).toHaveCount(0);
  await addAlex(page);
  const next = page.getByTestId("family-next-step");
  await expect(next).toContainText("Next, upload a policy document.");
  await expect(next.getByRole("link", { name: "Upload a document" })).toHaveAttribute("href", "/policies");
});

test("Family: adding a second person shows no first-day step", async ({ page }) => {
  await mock(page, { family: [me], role: "owner" });
  await page.goto("/family");
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
  await addAlex(page);
  await expect(page.getByTestId("family-next-step")).toHaveCount(0);
});

test("Benefits with nothing uploaded: the owner gets the way to upload", async ({ page }) => {
  await mock(page, { family: [me], role: "owner" });
  await page.goto("/schedule");
  const empty = page.locator(".empty-card");
  await expect(empty).toContainText("No benefits yet. Upload a policy document or benefit summary");
  await expect(empty.getByRole("link", { name: "Upload documents →" })).toHaveAttribute("href", "/policies");
});

test("Benefits with nothing uploaded: an invited member is told who can upload, never to do it", async ({ page }) => {
  await mock(page, { family: [me], role: "member" });
  await page.goto("/schedule");
  const empty = page.locator(".empty-card");
  await expect(empty).toContainText("The household owner can upload a policy document or benefit summary");
  await expect(empty.getByRole("link")).toHaveCount(0);
});
