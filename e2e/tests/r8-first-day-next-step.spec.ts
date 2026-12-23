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

async function mock(page: Page, opts: { family: unknown[]; role: "owner" | "member"; failAddAfter?: number; table?: boolean }) {
  let family = opts.family, adds = 0;
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname;
    if (p === "/api/household") return json(route, household(opts.role));
    if (p === "/api/family" && req.method() === "GET") return json(route, { family, profile: { sexField: true } });
    if (p === "/api/family" && req.method() === "POST" && opts.failAddAfter !== undefined && ++adds > opts.failAddAfter) return json(route, { error: "nope" }, 500);
    if (p.startsWith("/api/family/") && req.method() === "DELETE") { family = []; return json(route, { ok: true }); }
    if (p === "/api/ledger") return json(route, { rows: [], scheduleLines: [], family: [], reading: { pending: 0, inProgress: false } });
    if (p === "/api/family" && req.method() === "POST") { family = [...family, { ...me, id: `m${family.length + 1}` }]; return json(route, { member: { id: "m1" } }); }
    if (p === "/api/benefits") return json(route, { benefits: [], documents: [] });
    if (p.startsWith("/api/benefits/index")) return json(route, { documents: [] });
    if (p === "/api/benefit-table") return json(route, opts.table === false ? { enabled: false } : { enabled: true, people: [] });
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
  await expect(page.locator(".profile-add-panel .upload-status")).toHaveText("Family member added.");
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
  await expect(empty).toContainText("No benefits yet. Upload a policy schedule or certificate on Documents.");
  await expect(empty.getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/policies");
});

test("Benefits with nothing uploaded: an invited member is told who can upload, never to do it", async ({ page }) => {
  await mock(page, { family: [me], role: "member" });
  await page.goto("/schedule");
  const empty = page.locator(".empty-card");
  await expect(empty).toContainText("The household owner can upload a policy schedule or certificate");
  await expect(empty.getByRole("link")).toHaveCount(0);
  // Nothing listed for anyone: no person picker, search or "See by person" over the empty card (TE2 round 88 #3).
  await expect(page.getByLabel("Find a benefit")).toHaveCount(0);
  await expect(page.getByLabel("Person")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /See by person/ })).toHaveCount(0);
});

test("Family: the first-day step goes once its person is deleted", async ({ page }) => {
  await mock(page, { family: [], role: "owner" });
  await page.goto("/family");
  await addAlex(page);
  await expect(page.getByTestId("family-next-step")).toBeVisible();
  await page.getByRole("button", { name: "Delete Alex Tan" }).click();
  await page.getByRole("button", { name: "Confirm delete Alex Tan" }).click();
  await expect(page.getByTestId("family-start-note")).toBeVisible();
  await expect(page.getByTestId("family-next-step")).toHaveCount(0);
});

test("Family: a failed second add hides the first-day step", async ({ page }) => {
  await mock(page, { family: [], role: "owner", failAddAfter: 1 });
  await page.goto("/family");
  await addAlex(page);
  await expect(page.getByTestId("family-next-step")).toBeVisible();
  await page.locator("#fm-new-name").fill("Ben Tan");
  await page.locator("#fm-new-relationship").selectOption("child");
  await page.locator("#fm-new-dob").fill("2015-03-02");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Ben");
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(page.locator(".profile-add-panel .upload-status")).not.toHaveText("Family member added.");
  await expect(page.getByTestId("family-next-step")).toHaveCount(0);
});

test("Coverage with nothing uploaded: the owner gets the way to upload", async ({ page }) => {
  await mock(page, { family: [me], role: "owner", table: false });
  await page.goto("/ledger");
  await expect(page.getByTestId("coverage-upload-first")).toHaveAttribute("href", "/policies");
});

test("Coverage with nothing uploaded: an invited member is told who can upload, never to do it", async ({ page }) => {
  await mock(page, { family: [me], role: "member", table: false });
  await page.goto("/ledger");
  const empty = page.locator(".empty-card");
  await expect(empty).toContainText("The household owner can upload a policy schedule or certificate");
  await expect(empty.getByRole("link")).toHaveCount(0);
});

test("Family on a phone: the first person's next step sits above the next blank form and is brought into view (round 11)", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 640 });
  await mock(page, { family: [], role: "owner" });
  await page.goto("/family");
  await expect(page.getByTestId("family-start-note")).toBeVisible();
  await addAlex(page);
  await expect(page.getByTestId("family-next-step").getByRole("link", { name: "Upload a document" })).toBeInViewport();
  // It comes before the blank form for the next person, not after it.
  const step = await page.getByTestId("family-next-step").boundingBox(), form = await page.locator(".profile-add-grid").boundingBox();
  expect(step!.y).toBeLessThan(form!.y);
});
