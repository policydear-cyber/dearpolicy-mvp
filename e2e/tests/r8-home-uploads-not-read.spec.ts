/**
 * A new household whose only uploads could not be read (a blank scan, a locked PDF, both "Not sure" whose) is still an
 * empty household, but Home says so and sends the owner to Documents instead of looking untouched (new-household score,
 * 15 Dec: Home scored 4/10 for staying silent). APIs mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-home-uploads-not-read
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const me = { id: "m1", display_name: "Wei Ming", relationship: "self", policy_count: 0 };
async function home(page: Page, uploadsNotRead: number | undefined, policies: unknown[] = [], uploadsBroken = false) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/dashboard") return json(route, { family: [me], activeMember: me, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 }, ...(uploadsNotRead === undefined ? {} : { uploadsNotRead }), ...(uploadsBroken ? { uploadsBroken } : {}) });
    if (p === "/api/policies") return json(route, { policies });
    return json(route, {});
  });
  await page.goto("/");
  await expect(page.getByTestId("empty-portfolio")).toBeVisible({ timeout: 15_000 });
}

test.use({ viewport: { width: 390, height: 844 } });

test("two unread uploads are named on the empty Home, with the way to Documents", async ({ page }) => {
  await home(page, 2);
  const note = page.getByTestId("home-uploads-not-read");
  await expect(note).toContainText("2 of your uploads haven’t been read yet.");
  await expect(note).not.toContainText("entering a PDF’s password");
  await expect(note.getByRole("link", { name: "Open Documents" })).toHaveAttribute("href", "/policies");
  // Step 2 says what will read, and its button uploads another document.
  const steps = page.getByTestId("empty-portfolio").locator("ol.getting-started");
  await expect(steps).toContainText("Upload a document DearPolicy can read");
  await expect(steps).not.toContainText("Upload a policy document");
  // The note above already points to Documents: step 2 doesn't say it again (TE2 round 33 #3).
  await expect(steps).not.toContainText("Or open Documents");
  await expect(steps.getByRole("link", { name: "Upload another document" })).toHaveAttribute("href", "/policies");
  // The hero doesn't ask for a third upload (new-household score round 6).
  await expect(page.getByTestId("home-hero-lead")).not.toContainText("Upload");
});

test("one unread upload reads in the singular", async ({ page }) => {
  await home(page, 1);
  await expect(page.getByTestId("home-uploads-not-read")).toHaveText("Your upload hasn’t been read yet. Open Documents");
});

test("a locked PDF's known cause is said on the first-run Home (TE2, PR 942)", async ({ page }) => {
  const lockedPdf = { id: "l1", processing_status: "failed", processing_error: "This PDF is password protected and was uploaded without its password." };
  await home(page, 1, [lockedPdf]);
  await expect(page.getByTestId("home-uploads-not-read")).toHaveText("Your upload hasn’t been read yet. It needs its password. Open Documents");
  await page.unroute("**/api/**");
  await home(page, 2, [lockedPdf, { id: "b1", processing_status: "failed", processing_error: null }]);
  await expect(page.getByTestId("home-uploads-not-read")).toHaveText("2 of your uploads haven’t been read yet. One needs its password. Open Documents");
});

test("uploads that are all files DearPolicy can't read as they are: 'couldn't be read', not 'hasn't been read yet'", async ({ page }) => {
  await home(page, 1, [{ id: "b1", processing_status: "failed", processing_error: null }], true);
  await expect(page.getByTestId("home-uploads-not-read")).toHaveText("Your upload couldn’t be read. Open Documents");
  await page.unroute("**/api/**");
  await home(page, 2, [{ id: "b1", processing_status: "failed", processing_error: null }, { id: "b2", processing_status: "failed", processing_error: null }], true);
  await expect(page.getByTestId("home-uploads-not-read")).toHaveText("2 of your uploads couldn’t be read. Open Documents");
});

test("nothing uploaded, or an older server without the count: no note", async ({ page }) => {
  for (const n of [0, undefined]) {
    await page.unroute("**/api/**");
    await home(page, n);
    await expect(page.getByTestId("home-uploads-not-read")).toHaveCount(0);
    await expect(page.locator("ol.getting-started")).toContainText("Upload a policy document");
    await expect(page.getByRole("link", { name: "Upload a document" })).toHaveAttribute("href", "/policies");
    await expect(page.getByTestId("home-hero-lead")).toContainText("Upload your family’s insurance documents.");
  }
});
