/**
 * A failed document's card on Documents: the owner gets the next step ("Try reading it again…") with its buttons; a
 * member, who can neither read it again nor upload, gets the reason and who can act, never the owner's instruction
 * (new-household score round 7, 15 Dec). APIs mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-member-document-card-hint
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const family = [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 0 }];
const NO_TEXT = "DearPolicy could not find readable text in this document, so the insured people, benefits and amounts in it are not available. The original PDF or a clearer scan may work.";
const LIMIT = "Reading paused: the monthly reading limit was reached, so the insured people, benefits and amounts in this document are not available yet. Nothing is wrong with the file.";
const doc = (id: string, error: string) => ({ id, product_name: null, original_filename: `${id}.pdf`, insurer: null, policy_number: null, group_policy_number: null,
  policy_type: null, document_role: null, personal_coverage_confirmed: false, document_authority: 1, document_authority_label: null, needs_review: false, review_reason: null,
  processing_status: "failed", processing_stage: "failed", processing_progress: 0, processing_message: "Analysis stopped", quarantine_status: "scan_clean", scan_result_detail: null,
  page_count: 1, processing_error: error, created_at: "2026-10-20T00:00:00Z", linked_people: [], detected_people: [], tier_options: [], named_tiers: [] });

async function mock(page: Page, role: "owner" | "member") {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    if (p === "/api/family") return json(route, { family });
    if (p === "/api/policies") return json(route, { documentSafetyMode: "malware_scan", policies: [doc("blank", NO_TEXT), doc("locked", "This PDF is password protected and was uploaded without its password."), doc("paused", LIMIT)] });
    if (p === "/api/policies/folders") return json(route, { ready: true, canManage: role === "owner", auto: false, handled: [], folders: [] });
    return json(route, {});
  });
}

test("member: a failed card gives the reason and who can act, not the owner's next step", async ({ page }) => {
  await mock(page, "member");
  await page.goto("/policies");
  const card = page.locator('[data-policy-id="blank"]').getByTestId("document-unreadable");
  await expect(card).toContainText("Only the household owner can read it again or upload another copy.");
  await expect(card.locator("small")).toHaveCount(0);
  await expect(card).not.toContainText(/Try reading it again|If you have a clearer copy|upload that/);
  const lockedCard = page.locator('[data-policy-id="locked"]').getByTestId("document-unreadable");
  // A locked PDF waits for its password, which the owner enters: never "could not be read" (TE2 round 58 #2).
  await expect(lockedCard.locator("strong")).toHaveCount(0);
  await expect(lockedCard).toContainText("The household owner can enter its password to read it.");
  await expect(lockedCard).not.toContainText(/could not be read|read it again or upload/);
  await expect(lockedCard.locator("small")).toHaveCount(0);
  // When a paused reading resumes is information, not a step: a member keeps it, without "press Try reading it again".
  const paused = page.locator('[data-policy-id="paused"]').getByTestId("document-unreadable");
  await expect(paused.locator("small")).toHaveText("The limit resets at the start of next month.");
  await expect(paused).not.toContainText("press Try reading it again");
});

test("owner: the failed card keeps its next step and button", async ({ page }) => {
  await mock(page, "owner");
  await page.goto("/policies");
  const card = page.locator('[data-policy-id="blank"]').getByTestId("document-unreadable");
  await expect(card.locator("small")).toContainText(/upload|reading it again/i);
  await expect(card.locator(".row-error-actions button").first()).toBeVisible();
  await expect(card).not.toContainText("Only the household owner");
});

test("two locked PDFs read alike: each card says whom it was uploaded for, for the owner and a member (TE2 round 152 #1)", async ({ page }) => {
  const LOCKED = "This PDF is password protected and was uploaded without its password.";
  for (const role of ["owner", "member"] as const) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await mock(page, role);
    await page.route("**/api/family", (route) => json(route, { family: [...family, { id: "m2", display_name: "Bea Tan", relationship: "spouse", policy_count: 0 }] }));
    await page.route("**/api/policies", (route) => json(route, { documentSafetyMode: "malware_scan", policies: [{ ...doc("one", LOCKED), upload_choice: "m1" }, { ...doc("two", LOCKED), upload_choice: "m2" }, { ...doc("three", NO_TEXT), upload_choice: null }] }));
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto("/policies");
    await expect(page.locator('[data-policy-id="one"]').getByTestId("document-uploaded-for")).toHaveText("Uploaded for Alex Tan");
    await expect(page.locator('[data-policy-id="two"]').getByTestId("document-uploaded-for")).toHaveText("Uploaded for Bea Tan");
    await expect(page.locator('[data-policy-id="three"]').getByTestId("document-uploaded-for")).toHaveCount(0);
  }
});
