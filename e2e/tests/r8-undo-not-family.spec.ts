/**
 * New-household score round 24: once its notice was closed or the page reloaded, "Not in my family" could not be taken
 * back: the name left the card's Change panel, and Coverage told the household to add a person who was already in the
 * family. The card now lists the name with Undo (owner only), and Coverage sends a family name to the document. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-undo-not-family
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const family = [
  { id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02", preferred_name: "Alex", notes: null, policy_count: 1 },
  { id: "m2", display_name: "Bee Lim", relationship: "spouse", date_of_birth: "1986-03-02", preferred_name: "Bee", notes: null, policy_count: 0 },
];
const policy = (dismissed: string[]) => ({ id: "d1", product_name: "Two Names Certificate", original_filename: "x.pdf", insurer: "Example", policy_number: null, group_policy_number: null,
  policy_type: null, document_role: "certificate", personal_coverage_confirmed: true, document_authority: 1, document_authority_label: "Personal proof", needs_review: false,
  review_reason: null, processing_status: "ready", processing_stage: "done", processing_progress: 100, processing_message: null, quarantine_status: "clean", scan_result_detail: null,
  page_count: 2, processing_error: null, created_at: "2026-10-01T00:00:00Z", linked_people: [{ id: "m1", name: "Alex Tan", relationship: "self", source: "ai_name_match" }],
  detected_people: [{ name: "Alex Tan", matchedFamilyMemberId: "m1" }], dismissed_names: dismissed, tier_options: [], named_tiers: [] });

async function mock(page: Page, role: "owner" | "member", posts: unknown[]) {
  let dismissed = ["Bee Lim"];
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    if (p === "/api/family") return json(route, { family });
    if (p === "/api/policies/link-person") { const body = route.request().postDataJSON(); posts.push(body); if (body.notFamily === false) dismissed = []; return json(route, { ok: true, notFamily: false, remembered: true, refresh: true }); }
    if (p === "/api/policies") return json(route, { documentSafetyMode: "malware_scan", policies: [policy(dismissed)] });
    return json(route, {});
  });
}

for (const width of [390, 320]) test(`Owner: the dismissed name stays on the card with Undo, which takes it back (${width}px, round 24)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const posts: unknown[] = [];
  await mock(page, "owner", posts);
  await page.goto("/policies");
  const line = page.getByTestId("not-family-names");
  await expect(line).toContainText("Not in your family: Bee Lim");
  await line.getByRole("button", { name: "Undo: Bee Lim is not in my family" }).click();
  await expect(page.getByTestId("library-notice")).toContainText("Undone: Bee Lim is no longer marked as not in your family on this document.");
  expect(posts).toEqual([{ policyId: "d1", detectedName: "Bee Lim", notFamily: false }]);
  await expect(page.getByTestId("not-family-names")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Member: the name is listed, with no Undo", async ({ page }) => {
  await mock(page, "member", []);
  await page.goto("/policies");
  await expect(page.getByTestId("not-family-names")).toContainText("Not in your family: Bee Lim");
  await expect(page.getByTestId("not-family-names").getByRole("button")).toHaveCount(0);
});

test("Coverage: a family name marked not in the family is sent to its document; a stranger keeps the add step", async ({ page }) => {
  const src = (documentId: string) => ({ documentId, document: "Certificate", page: 1, excerpt: "printed line" });
  const cover = { personId: "m1", coverKey: "ci", product: "Critical Illness", cover: "Critical Illness", plan: null, riderOf: null, policyNumber: "SYN-1", sumInsured: 70000, premium: null, premiumFrequency: null, startDate: null, endDate: null, currency: "SGD", source: src("d1") };
  const table = { enabled: true,
    people: [{ id: "m1", name: "Alex Tan", scheduleLines: [], covers: [cover], rows: [] }, { id: "m2", name: "Bee Lim", scheduleLines: [], covers: [], rows: [] }],
    documents: [{ id: "d1", name: "Certificate", state: "read" }],
    unmatchedCovers: [{ person: "Bee  Lim", product: "Critical Illness", cover: "Critical Illness", plan: null, source: src("d1") }, { person: "Chris Stranger", product: "Critical Illness", cover: "Critical Illness", plan: null, source: src("d1") }],
    illustrationCovers: [], unlinkedSections: [] };
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/benefit-table") return json(route, table);
    if (p === "/api/ledger") return json(route, { rows: [], scheduleLines: [], family: [], reading: { pending: 0, inProgress: false } });
    return json(route, {});
  });
  await page.goto("/ledger");
  const also = page.getByTestId("table-also-found");
  const bee = also.locator("li").filter({ hasText: "Bee" });
  await expect(bee).toContainText("On this document, but not counted for anyone in your family. If this is Bee  Lim, change who it covers on Documents.");
  await expect(bee.getByRole("link", { name: "Documents" })).toHaveAttribute("href", "/policies#doc-d1");
  await expect(bee).not.toContainText("Account settings");
  // No one has chosen who Chris is yet: the same question Documents asks (TE2 round 44 #2).
  await expect(also.locator("li").filter({ hasText: "Chris Stranger" })).toContainText("Not linked to anyone in your family yet. Choose who this is on Documents.");
  await expect(also).not.toContainText("Account settings");
});
