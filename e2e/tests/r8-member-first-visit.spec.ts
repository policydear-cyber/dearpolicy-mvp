/**
 * An invited member's first visit to a household with nothing uploaded: Home says the owner adds documents and offers
 * no owner steps or buttons; the owner keeps the getting-started steps (Critic, 14 Dec). APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-member-first-visit
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
const alex = { id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02" };
const empty = (family: unknown[]) => ({ family, activeMember: family[0] ?? null, coverages: [], premiums: { monthly: null, annual: null, items: [] }, reminders: [], unclaimed: [], quality: { needsReview: 0, referenceDocs: 0, personalDocs: 0 } });

async function mock(page: Page, role: "owner" | "member" | "fail", family: unknown[], roleDelayMs = 0) {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/chat/guided" && route.request().method() === "GET") return json(route, { enabled: false });
    if (p === "/api/household") {
      if (roleDelayMs) await new Promise((r) => setTimeout(r, roleDelayMs));
      if (role === "fail") return route.fulfill({ status: 500, body: "" });
      return json(route, { activeHouseholdId: "h1", memberships: [{ householdId: "h1", role }] });
    }
    if (p === "/api/policies") return json(route, { policies: [] });
    if (p === "/api/family") return json(route, { family });
    if (p === "/api/chat/history") return json(route, { conversations: [], nextCursor: null });
    if (p === "/api/dashboard") return json(route, empty(family));
    return json(route, {});
  });
}

for (const family of [[], [alex]]) {
  test(`Home with nothing uploaded, ${family.length ? "people added" : "no people yet"}: a member gets no owner steps or buttons`, async ({ page }) => {
    await mock(page, "member", family);
    await page.goto("/");
    const note = page.getByTestId("member-nothing-yet");
    await expect(note).toContainText("Nothing has been uploaded yet.");
    await expect(note).toContainText("The household owner adds the insurance documents.");
    await expect(page.getByTestId("empty-portfolio")).toHaveCount(0);
    await expect(page.locator("main").getByRole("link", { name: /Add family members|Upload a document|Add person/ })).toHaveCount(0);
  });
}

test("Home with nothing uploaded: the owner keeps the getting-started steps", async ({ page }) => {
  await mock(page, "owner", []);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Let’s read your first policy." })).toBeVisible();
  await expect(page.getByTestId("empty-portfolio").getByRole("link", { name: "Add family members" })).toHaveAttribute("href", "/family");
  await expect(page.getByTestId("member-nothing-yet")).toHaveCount(0);
});

test("Joining a household lands the new member on Home, not the owner's settings", async ({ page }) => {
  await mock(page, "member", [alex]);
  await page.route("**/api/household/invitations/accept", (route) => json(route, { ok: true }));
  await page.goto("/invite?token=abc123");
  await page.getByRole("button", { name: "Join household" }).click();
  await page.waitForURL((u) => u.pathname === "/");
  await expect(page.getByTestId("member-nothing-yet")).toBeVisible();
});

test("Home with nothing uploaded: no owner steps while the role loads or when it can't be read", async ({ page }) => {
  await mock(page, "member", [], 2500);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Nothing has been read yet." })).toBeVisible();
  await expect(page.getByTestId("empty-portfolio")).toHaveCount(0);
  await expect(page.getByTestId("member-nothing-yet")).toBeVisible({ timeout: 10_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mock(page, "fail", []);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Nothing has been read yet." })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("empty-portfolio")).toHaveCount(0);
  await expect(page.locator("main").getByRole("link", { name: /Add family members|Upload a document/ })).toHaveCount(0);
});

test("Ask with nothing uploaded: a member is told who uploads, with no upload button", async ({ page }) => {
  await mock(page, "member", [alex]);
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome.getByTestId("chat-member-nothing-yet")).toContainText("The household owner adds them");
  await expect(welcome.getByRole("link", { name: "Upload a document" })).toHaveCount(0);
  // No box that can only be answered from nothing, and the welcome's "answers only from…" line is not repeated below it (TE2 round 88 #1).
  await expect(page.getByLabel("Message to DearPolicy")).toHaveCount(0);
  await expect(page.getByTestId("chat-disclaimer")).toHaveCount(0);
});

test("Ask with nothing uploaded: the owner keeps the upload button", async ({ page }) => {
  await mock(page, "owner", [alex]);
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome).toContainText("Upload a policy first");
  await expect(welcome.getByRole("link", { name: "Upload a document" })).toHaveAttribute("href", "/policies");
  await expect(page.getByLabel("Message to DearPolicy")).toHaveCount(0);
  await expect(page.getByTestId("chat-disclaimer")).toHaveCount(0);
});

test("Ask with nothing uploaded, role not known yet or not readable: no instruction to upload", async ({ page }) => {
  await mock(page, "fail", [alex]);
  await page.goto("/chat");
  const welcome = page.getByTestId("chat-welcome");
  await expect(welcome.getByTestId("chat-nothing-yet")).toContainText("Nothing has been uploaded yet.");
  await expect(welcome).not.toContainText("Upload a policy first");
  await expect(welcome.getByRole("link", { name: "Upload a document" })).toHaveCount(0);
});
