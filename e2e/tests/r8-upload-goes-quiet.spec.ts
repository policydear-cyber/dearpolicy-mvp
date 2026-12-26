/**
 * On weak phone signal a request can go unanswered without failing. The file being sent, and every button on Documents
 * that saves something, then comes back by itself with what to do. APIs mocked, the browser's clock moved on.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-upload-goes-quiet
 */
import { test, expect } from "@playwright/test";

const HOUSEHOLD = "5b0c1111-1111-4111-8111-111111111111";

test("A file that stops half-way: after two silent minutes the page says so, keeps the file and lets it be sent again", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  let sends = 0;
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/family") return route.fulfill({ json: { family: [{ id: "m1", display_name: "Alex Tan", relationship: "self", policy_count: 0 }], householdId: HOUSEHOLD } });
    if (p === "/api/policies") return route.fulfill({ json: { policies: [], householdId: HOUSEHOLD } });
    if (p === "/api/household") return route.fulfill({ json: { activeHouseholdId: HOUSEHOLD, activeHouseholdName: "Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: HOUSEHOLD, role: "owner" }] } });
    if (p === "/api/policies/upload/start") return route.fulfill({ json: { token: "t", mode: "signed-url", uploadUrl: "/api/quiet-storage", method: "PUT" } });
    if (p === "/api/quiet-storage") { sends++; return; } // never answered
    return route.fulfill({ json: {} });
  });
  await page.goto("/policies");
  await page.waitForLoadState("networkidle"); // a file chosen before the page listens is not held
  await page.locator('input[type="file"]').first().setInputFiles({ name: "made-up.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 made up") });
  await page.getByRole("button", { name: "Upload and read" }).click();
  await expect.poll(() => sends).toBe(1);
  const button = page.locator('form button[type="submit"]', { hasText: /Upload/ });
  await page.clock.runFor(110_000);
  await expect(button).toBeDisabled();
  await page.clock.runFor(15_000);
  await expect(page.getByText("The upload took too long and stopped, so your file wasn't saved. Nothing is wrong with your file. Upload it again in a moment.")).toBeVisible();
  await expect(button).toBeEnabled();
  await button.click();
  await expect.poll(() => sends).toBe(2);
});
