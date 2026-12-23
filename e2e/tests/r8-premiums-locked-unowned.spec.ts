/**
 * Premiums for a person with nothing of their own on file while a PDF uploaded for no one waits for its password: the
 * row says it may be theirs and how to open it, as Home does, never only "Upload a policy schedule…" (TE2 round 81 #4).
 * Without such a PDF, the upload row stays. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-premiums-locked-unowned
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const premiums = (missing: string[]) => ({ monthly: null, annual: null, currency: null, totals: [], items: [], oneOff: [], cashAnnual: null, medisaveAnnual: null, missing, countedElsewhere: [], complete: !missing.length, note: null, uploadCanHelp: missing.length > 0 });
const people = [
  { id: "m1", display_name: "Example Owner", relationship: "self", premiums: premiums(["Example Shield"]), notRead: { count: 0, locked: 0 }, read: 1 },
  { id: "m2", display_name: "Example Parent", relationship: "parent", premiums: premiums([]), notRead: { count: 0, locked: 0 }, read: 0 },
];

const parent = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Example Parent" }) });

async function mock(page: Page, role: "owner" | "member", unownedLocked: number) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    if (p === "/api/premiums/summary") return json(route, { people, unownedLocked });
    if (p === "/api/premiums") return json(route, { records: [] });
    if (p === "/api/policies") return json(route, { policies: [] });
    return json(route, {});
  });
}

test("owner: a locked PDF uploaded for no one may be the parent's, with the way to Documents", async ({ page }) => {
  await mock(page, "owner", 1);
  await page.goto("/records");
  const row = page.getByTestId("premium-locked-unowned");
  await expect(row).toHaveText("One PDF on file needs its password. It may be Example Parent’s. Enter it on Documents. Open Documents");
  await expect(row.getByRole("link", { name: "Open Documents" })).toHaveAttribute("href", "/policies");
  await expect(parent(page).getByTestId("no-premium-on-file")).toHaveCount(0);
});

test("member: the household owner enters it", async ({ page }) => {
  await mock(page, "member", 2);
  await page.goto("/records");
  await expect(page.getByTestId("premium-locked-unowned")).toHaveText("2 PDFs on file need their passwords. They may be Example Parent’s. The household owner can enter them on Documents.");
});

test("no such PDF: the upload row stays", async ({ page }) => {
  await mock(page, "owner", 0);
  await page.goto("/records");
  await expect(page.getByTestId("premium-locked-unowned")).toHaveCount(0);
  await expect(parent(page).getByTestId("no-premium-on-file")).toBeVisible();
});
