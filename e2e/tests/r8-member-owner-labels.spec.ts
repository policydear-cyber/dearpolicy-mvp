/**
 * Relationships are the owner's: "self" is the household owner. An invited member reads "Household owner" for that
 * person on Family and on Home's person chip, never "Me"; the owner keeps "Me" on Family and their chip as before. A
 * member's Documents note keeps what happened but not the owner's "Reading it again…" step (new-household score
 * round 8, 15 Dec). APIs mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-member-owner-labels
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const owner = { id: "m1", display_name: "Lee Wei Ming", relationship: "self", policy_count: 1, date_of_birth: "1984-03-02" };
const BENEFIT = "DearPolicy could not finish reading this document's benefit rules, so its amounts are not on the Benefits page yet";
const doc = { id: "d1", product_name: "Shield Plan", original_filename: "d1.pdf", insurer: "Harbour Life", policy_number: "HL123", group_policy_number: null,
  policy_type: null, document_role: "policy_schedule", personal_coverage_confirmed: true, document_authority: 1, document_authority_label: null, needs_review: true, review_reason: BENEFIT,
  processing_status: "ready", processing_stage: "done", processing_progress: 100, processing_message: null, quarantine_status: "scan_clean", scan_result_detail: null,
  page_count: 2, processing_error: null, created_at: "2026-10-20T00:00:00Z", linked_people: [{ id: "m1", display_name: "Lee Wei Ming" }], detected_people: [], tier_options: [], named_tiers: [] };

async function mock(page: Page, role: "owner" | "member") {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", userId: "u1", role }] });
    if (p === "/api/household/members") return json(route, { members: [] });
    if (p === "/api/household/invitations") return json(route, { invitations: [] });
    if (p === "/api/family") return json(route, { family: [owner] });
    if (p === "/api/dashboard") return json(route, { family: [owner], activeMember: owner, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 1 } });
    if (p === "/api/policies") return json(route, { documentSafetyMode: "malware_scan", policies: [doc] });
    if (p === "/api/policies/folders") return json(route, { ready: true, canManage: role === "owner", auto: false, handled: [], folders: [] });
    return json(route, {});
  });
}

test("member: the owner's person reads 'Household owner' on Family and Home, never 'Me'", async ({ page }) => {
  await mock(page, "member");
  await page.goto("/family");
  await expect(page.locator("main")).toContainText("Household owner");
  await expect(page.locator("main")).not.toContainText(/\bMe ·/);
  await page.goto("/");
  await expect(page.locator(".member-pill").first()).toContainText("Household owner");
  // As written, in sentence case: the chip's capitalising of relationship labels never makes it "Household Owner" (round 12).
  expect(await page.locator(".member-pill small").first().evaluate((el) => (el as HTMLElement).innerText)).toBe("Household owner");
});

test("owner: Family keeps 'Me' and Home's chip keeps its relationship", async ({ page }) => {
  await mock(page, "owner");
  await page.goto("/family");
  await expect(page.locator("main")).toContainText("Me");
  await expect(page.locator("main")).not.toContainText("Household owner");
  await page.goto("/");
  // The same label as Family's ("Me"), never the stored word "self" (TE2 on #1273/#1276: one label everywhere).
  expect(await page.locator(".member-pill small").first().evaluate((el) => (el as HTMLElement).innerText)).toBe("Me");
});

test("Documents: a member's note says what happened and who can read it again; the owner keeps the step", async ({ page }) => {
  await mock(page, "member");
  await page.goto("/policies");
  const note = page.getByTestId("review-note-benefits");
  await expect(note).toContainText("Benefits not read yetOnly the household owner can read it again.");
  await expect(note).not.toContainText("Reading it again can try once more.");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mock(page, "owner");
  await page.goto("/policies");
  await expect(page.getByTestId("review-note-benefits")).toContainText("Benefits not read yetReading it again can try once more.");
});

test("Documents: a card says 'Personal policy', for a member and the owner alike, never 'Your own policy'; the filter pill says 'Personal policies' for both (rounds 9, 13)", async ({ page }) => {
  await mock(page, "member");
  await page.goto("/policies");
  const card = page.locator(".document-title").first();
  await expect(card).toContainText("Personal policy");
  await expect(card).not.toContainText("Your own policy");
  await expect(page.locator(".filter-pills")).toContainText("Personal policies");
  await expect(page.locator(".filter-pills")).not.toContainText("Your policies");
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mock(page, "owner");
  await page.goto("/policies");
  await expect(page.locator(".document-title").first()).toContainText("Personal policy");
  await expect(page.locator(".document-title").first()).not.toContainText("Your own policy");
  await expect(page.locator(".filter-pills")).toContainText("Personal policies");
  await expect(page.locator(".filter-pills")).not.toContainText("Your policies");
});

test("Family: an owner whose email is hidden from a member reads 'Household owner', never 'Household member' (round 9)", async ({ page }) => {
  await mock(page, "member");
  await page.route("**/api/household/members", (route) => json(route, { members: [
    { userId: "u0", email: null, role: "owner", createdAt: "2026-10-01T00:00:00Z" },
    { userId: "u1", email: "me@example.test", role: "member", createdAt: "2026-10-02T00:00:00Z" },
  ] }));
  await page.goto("/family");
  const access = page.getByTestId("household-access");
  await expect(access.locator(".profile-card").first()).toContainText("Household owner");
  await expect(access.locator(".profile-card").first()).not.toContainText("Household member");
});

test("Documents: while its benefits are being read again, an earlier 'couldn't finish' note is not shown beside 'Reading its benefits…' (round 11)", async ({ page }) => {
  await mock(page, "owner");
  await page.route("**/api/benefit-table", (route) => json(route, { enabled: true, people: [], documents: [{ id: "d1", name: "Shield Plan", state: "waiting" }] }));
  await page.goto("/policies");
  await expect(page.getByTestId("document-found")).toHaveText("Reading its benefits for Coverage…");
  await expect(page.getByTestId("review-note-benefits")).toHaveCount(0);
  // Nothing on it needs the household while it is read: no "Needs a look" (round 12).
  await expect(page.getByTestId("filter-needs-a-look")).toHaveCount(0);
  // Not being read: the note stays, as before.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mock(page, "owner");
  await page.goto("/policies");
  await expect(page.getByTestId("review-note-benefits")).toBeVisible();
  await expect(page.getByTestId("filter-needs-a-look")).toContainText("Needs a look 1");
});
