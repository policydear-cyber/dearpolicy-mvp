/**
 * Someone who owns two households could change one from a page left open on the other. Every change on Family and Account
 * settings now says which household the page shows, so the server can refuse it. Made-up household; the server's answers
 * are given by the test (the refusal itself: v11-member-settings).
 */
import { test, expect, type Page } from "@playwright/test";

const OWNER = { householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-12-01", email: "alex@example.test", isSelf: true };
const ALEX = { id: "p1", display_name: "Alex Rivera", relationship: "self", date_of_birth: "1984-06-01", preferred_name: "Alex", sex: "unspecified", policy_count: 0 };
const REFUSED = "Nothing was changed, because this page shows a household that isn’t the one open now. Refresh the page.";

async function mock(page: Page): Promise<string[]> {
  const sent: string[] = [];
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url()), method = route.request().method();
    if (method !== "GET") {
      sent.push(`${method} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: REFUSED, reasonCode: "ANOTHER_HOUSEHOLD_OPEN" }) });
    }
    const answers: Record<string, unknown> = {
      "/api/household": { activeHouseholdId: "h1", activeHouseholdName: "The Rivera home", activeHouseholdCurrency: "SGD", currencySettingAvailable: true, households: [], memberships: [OWNER] },
      "/api/household/members": { members: [OWNER] },
      "/api/household/invitations": { invitations: [] },
      "/api/policies": { documentSafetyMode: "malware_scan", policies: [] },
      "/api/family": { family: [ALEX], profile: { sexField: true }, householdId: "h1" },
    };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answers[url.pathname] ?? {}) });
  });
  return sent;
}

test("Changing or removing a person names the household shown, and a refusal keeps them on the list", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/family");
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.locator("#fm-p1-name").fill("Alex R Rivera");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByText(REFUSED).first()).toBeVisible();
  expect(sent).toEqual(["PATCH /api/family/p1?household=h1"]);
  await expect(page.getByTestId("profile-card")).toHaveCount(1);
});

test("The household's name and currency are saved to the household shown", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/household");
  await page.locator("#hh-name").fill("Another name");
  await page.locator("#hh-name").press("Enter");
  await expect(page.getByText(REFUSED).first()).toBeVisible();
  await page.locator("#hh-currency").selectOption("USD");
  await page.locator("form", { has: page.locator("#hh-currency") }).getByRole("button").click();
  await expect(page.getByText(REFUSED)).toHaveCount(2);
  expect(sent).toEqual(["PATCH /api/household?household=h1", "PATCH /api/household?household=h1"]);
});

test("A document is uploaded to the household shown, and one refused is never sent and stays chosen", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/policies");
  await page.setInputFiles("#up-file", { name: "travel-schedule.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
  await page.getByRole("button", { name: /Upload and read/ }).click();
  await expect(page.locator(".upload-status.error")).toContainText(REFUSED);
  expect(sent).toEqual(["POST /api/policies/upload/start?household=h1"]);
  await expect(page.getByTestId("upload-drop")).toContainText("travel-schedule.pdf");
});
