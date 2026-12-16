/**
 * Coverage for a household whose only documents set out terms (a policy wording, a product summary): it says the
 * documents explain the terms but not who is covered, and asks for the schedule or certificate. Never "Upload a …
 * policy wording" when one is on file (new-household score round 28). A read schedule, or a cover found for someone
 * not matched, keeps the usual lines. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-coverage-terms-only
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
type Doc = { id: string; name: string; state: string; terms?: true };

async function mock(page: Page, documents: Doc[], opts: { role?: "owner" | "member"; unmatched?: unknown[]; unlinked?: unknown[] } = {}) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: opts.role ?? "owner" }] });
    if (p === "/api/policies") return json(route, { policies: documents.map((d) => ({ id: d.id, product_name: d.name, processing_status: "ready", quarantine_status: "scan_clean" })) });
    if (p === "/api/benefit-table") return json(route, { enabled: true, people: [], documents, unmatchedCovers: opts.unmatched ?? [], illustrationCovers: [], unlinkedSections: opts.unlinked ?? [] });
    if (p === "/api/ledger") return json(route, { rows: [], lines: [], family: [], reading: { pending: 0, inProgress: false } });
    if (p === "/api/family") return json(route, { family: [] });
    return json(route, {});
  });
}

const WORDING: Doc = { id: "w1", name: "Thistle Mutual policy wording", state: "read", terms: true };

test("owner with only a policy wording is asked for the schedule or certificate, not told to upload a wording", async ({ page }) => {
  await mock(page, [WORDING]);
  await page.goto("/ledger");
  const line = page.getByTestId("table-empty-terms-only");
  await expect(line).toContainText("No covers yet. Your document doesn’t name who is covered. Upload the schedule or certificate on the Documents page.");
  await expect(line.getByRole("link", { name: "Documents page" })).toHaveAttribute("href", "/policies");
  await expect(page.locator("main")).not.toContainText("Upload a policy schedule or certificate");
});

test("a member is told the owner can upload the schedule or certificate; two terms documents are plural", async ({ page }) => {
  await mock(page, [WORDING, { id: "s1", name: "Thistle product summary", state: "read_in_part", terms: true }], { role: "member" });
  await page.goto("/ledger");
  const line = page.getByTestId("table-empty-terms-only");
  await expect(line).toContainText("The household’s documents don’t name who is covered");
  await expect(line).toContainText("The household owner can upload the schedule or certificate.");
});

test("a read schedule, or a cover found for someone not matched, keeps the usual lines", async ({ page }) => {
  await mock(page, [WORDING, { id: "c1", name: "Thistle certificate", state: "read" }]);
  await page.goto("/ledger");
  // Loaded first (the usual line), so the absence below is checked on the page as shown, not while it loads.
  await expect(page.getByText("No covers yet. Upload a policy schedule or certificate")).toBeVisible();
  await expect(page.getByTestId("table-empty-terms-only")).toHaveCount(0);
  // Nothing with a page or an amount on the page: no page-number hint, no amounts footer (TE2 round 30).
  await expect(page.locator("main")).not.toContainText("Tap a page number");
  await expect(page.locator(".cov-foot")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mock(page, [WORDING], { unmatched: [{ person: "Ada Brennan", product: "Thistle Life", cover: "Thistle Life", plan: null, sumInsured: null, currency: null, source: { documentId: "w1", document: "Thistle Mutual policy wording", page: 1, excerpt: "" } }] });
  await page.goto("/ledger");
  await expect(page.getByTestId("table-also-found")).toBeVisible();
  await expect(page.getByTestId("table-empty-terms-only")).toHaveCount(0);
  await expect(page.locator(".cov-foot")).toBeVisible();
  await expect(page.locator("main")).toContainText("Tap a page number");
});

test("a wording whose benefits are not placed under anyone: the line names no one, and the unplaced parts stay listed below", async ({ page }) => {
  await mock(page, [WORDING], { unlinked: [{ section: { key: "w1|benefits|", document: "Thistle Mutual policy wording", section: "Benefits", column: null }, source: { documentId: "w1", document: "Thistle Mutual policy wording", page: 3, excerpt: "" } }] });
  await page.goto("/ledger");
  await expect(page.getByTestId("table-unplaced")).toBeVisible();
  const line = page.getByTestId("table-empty-terms-only");
  await expect(line).toContainText("doesn’t name who is covered");
  await expect(line).not.toContainText("how much");
});

test("parts not placed in the summary keep their page links in their own list: no page-number hint above (TE2 round 33 #4)", async ({ page }) => {
  await mock(page, [WORDING], { unlinked: [{ section: { key: "k1", document: "Thistle Mutual policy wording", section: "Hospital benefits", column: null }, source: { documentId: "w1", document: "Thistle Mutual policy wording", page: 4, excerpt: "" } }] });
  await page.goto("/ledger");
  await expect(page.getByTestId("table-unplaced")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Tap a page number");
});
