/**
 * Deleting one of a policy folder's two documents updates the other card's "In …" line straight away: the folders are
 * read again when a document leaves the library (Test engineer #772: the stale line stayed until a reload). APIs
 * mocked; DEV_AUTH_ENABLED=true.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-folder-line-after-delete
 */
import { test, expect, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const family = [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 2 }];
const doc = (id: string, product: string, role: string) => ({ id, product_name: product, original_filename: `${id}.pdf`, insurer: "Harbour Life", policy_number: "HL123", group_policy_number: null,
  policy_type: null, document_role: role, personal_coverage_confirmed: true, document_authority: 1, document_authority_label: null, needs_review: false, review_reason: null,
  processing_status: "ready", processing_stage: "done", processing_progress: 100, processing_message: null, quarantine_status: "scan_clean", scan_result_detail: null,
  page_count: 2, processing_error: null, created_at: "2026-10-20T00:00:00Z", linked_people: [{ id: "m1", display_name: "Alex Tan" }], detected_people: [], tier_options: [], named_tiers: [] });

test("the remaining card loses the folder line once the folder holds only it", async ({ page }) => {
  let deleted = false, folderReads = 0;
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family });
    if (p === "/api/policies") return json(route, { documentSafetyMode: "malware_scan", policies: deleted ? [doc("s1", "Shield Plan", "policy_schedule")] : [doc("s1", "Shield Plan", "policy_schedule"), doc("w1", "Shield Plan wording", "policy_wording")] });
    if (p === "/api/policies/w1" && req.method() === "DELETE") { deleted = true; return json(route, { ok: true }); }
    if (p === "/api/policies/folders") {
      folderReads++;
      const documents = deleted ? [{ policyId: "s1", slot: "schedule" }] : [{ policyId: "s1", slot: "schedule" }, { policyId: "w1", slot: "wording" }];
      return json(route, { ready: true, canManage: true, auto: false, handled: [], folders: [{ id: "f1", name: null, complete: false, people: [{ id: "m1", name: "Alex Tan" }], documents }] });
    }
    return json(route, {});
  });
  await page.goto("/policies");
  const lines = page.getByTestId("document-in-policy");
  await expect(lines).toHaveCount(2);
  const reads = folderReads;
  const wording = page.locator('[data-policy-id="w1"]');
  await wording.getByRole("button", { name: "Delete" }).click();
  await wording.getByRole("button", { name: "Confirm delete" }).click();
  await expect(wording).toHaveCount(0);
  await expect(lines).toHaveCount(0);
  expect(folderReads).toBeGreaterThan(reads);
});

test("two folders of one policy name carry their numbers, and fit a 320 px screen (TE2 round 153 #3)", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const plan = (id: string, number: string) => ({ ...doc(id, "Osprey Accident Plan", "personal_schedule"), insurer: "Osprey Life", policy_number: number });
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role: "owner" }] });
    if (p === "/api/family") return json(route, { family });
    if (p === "/api/policies") return json(route, { documentSafetyMode: "malware_scan", policies: [plan("s1", "OA-1001"), plan("s2", "OA-2002")] });
    if (p === "/api/policies/folders") return json(route, { ready: true, canManage: true, auto: false, handled: [], folders: ["1", "2"].map((n) => (
      { id: `f${n}`, name: null, complete: true, people: [{ id: "m1", name: "Alex Tan" }], documents: [{ policyId: `s${n}`, slot: "schedule" }] })) });
    return json(route, {});
  });
  await page.goto("/policies");
  const titles = page.getByTestId("policy-folder").locator(".document-title strong");
  await expect(titles).toHaveText([/Osprey Accident Plan, policy OA-1001$/, /Osprey Accident Plan, policy OA-2002$/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
