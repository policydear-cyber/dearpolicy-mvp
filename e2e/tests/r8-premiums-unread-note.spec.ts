/**
 * Premiums with a premium on file and an upload that wasn't read: the page says once, under the totals, that a premium
 * in the unread upload isn't counted, so a total never looks complete when it may not be (new-household score round 10,
 * 15 Dec). Owner gets the way to Documents; a member is told the owner acts. No unread upload: no note. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-premiums-unread-note
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const failed = (id: string) => ({ id, original_filename: `${id}.pdf`, processing_status: "failed", processing_message: "Analysis stopped", quarantine_status: "scan_clean" });
const ready = (id: string) => ({ ...failed(id), processing_status: "ready" });
const SOME = { monthly: null, annual: null, currency: null, totals: [], items: [], oneOff: [], cashAnnual: null, medisaveAnnual: null, missing: ["Shield Plan"], countedElsewhere: [], complete: false, note: null, uploadCanHelp: false };
const person = { id: "m1", display_name: "Wei Ming", relationship: "self", premiums: SOME };

async function mock(page: Page, role: "owner" | "member", policies: unknown[]) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    if (p === "/api/premiums/summary") return json(route, { people: [person] });
    if (p === "/api/premiums") return json(route, { records: [] });
    if (p === "/api/policies") return json(route, { policies });
    return json(route, {});
  });
}

test("owner: one unread upload is named under the totals, with the way to Documents", async ({ page }) => {
  await mock(page, "owner", [ready("a"), failed("b")]);
  await page.goto("/records");
  const note = page.getByTestId("premiums-unread-note");
  await expect(note).toHaveText("One of your uploads couldn’t be read, so a premium in it isn’t counted here. Documents shows what to do for it. Open Documents");
  await expect(note.getByRole("link", { name: "Open Documents" })).toHaveAttribute("href", "/policies");
  await expect(page.getByTestId("no-premiums-yet")).toHaveCount(0);
});

test("member: two unread uploads, and the owner acts on them", async ({ page }) => {
  await mock(page, "member", [failed("a"), failed("b"), ready("c")]);
  await page.goto("/records");
  await expect(page.getByTestId("premiums-unread-note")).toHaveText("2 of the household’s uploads couldn’t be read, so a premium in them isn’t counted here. The household owner can see what to do on Documents.");
});

test("one waiting for its PDF password keeps 'hasn't been read yet': a password still lets it be read", async ({ page }) => {
  await mock(page, "owner", [ready("a"), { ...failed("b"), processing_error: "This PDF is password protected and was uploaded without its password." }]);
  await page.goto("/records");
  await expect(page.getByTestId("premiums-unread-note")).toContainText("One of your uploads hasn’t been read yet, so a premium in it isn’t counted here.");
});

test("nothing unread: no note, and the payment records line keeps its upload step", async ({ page }) => {
  await mock(page, "owner", [ready("a")]);
  await page.goto("/records");
  await expect(page.getByText("No payment records yet.")).toContainText("Upload the latest receipt");
  await expect(page.getByTestId("premiums-unread-note")).toHaveCount(0);
});
