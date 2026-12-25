/**
 * A dropped connection on a phone: Add person, Save, Create invitation link and Save name did nothing at all (the
 * request threw and nothing was shown; first-use walk, 24 Dec). Each now says the connection was lost, keeps what was
 * typed, and works on the next press. An answer that is not JSON (a gateway's error page) is not a silent failure
 * either. APIs mocked.
 *
 *   E2E_R8_BASE_URL=http://localhost:3200 npx playwright test -c e2e/playwright.r8.config.ts r8-no-connection-buttons
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const NO_CONNECTION = "DearPolicy couldn’t be reached. Check your connection and try again.";
const me = { notes: null, policy_count: 0, id: "m1", display_name: "Alex Tan", relationship: "self", date_of_birth: "1985-03-02", sex: "unspecified", preferred_name: "Alex" };

/** `down` decides, per request, whether the connection is lost ("drop"), a gateway answers with an error page ("page"),
 *  or something in between answers 200 with a page of its own ("wifi": a guest Wi-Fi's sign-in page). */
async function mock(page: Page, down: (method: string, path: string) => "drop" | "page" | "wifi" | null, opts: { pendingInvitation?: boolean } = {}) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let family: unknown[] = [me];
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname, m = req.method();
    const lost = down(m, p);
    if (lost === "drop") return route.abort("internetdisconnected");
    if (lost === "wifi") return route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Sign in to this Wi-Fi</body></html>" });
    if (lost === "page") return route.fulfill({ status: 502, contentType: "text/html", body: "<html><body>Bad gateway</body></html>" });
    if (p === "/api/household" && m === "GET") return json(route, { activeHouseholdId: "h1", activeHouseholdName: "The Tan family", activeHouseholdCurrency: "SGD", memberships: [{ householdId: "h1", userId: "u1", role: "owner" }], households: [] });
    if (p === "/api/household" && m === "PATCH") return json(route, { ok: true });
    if (p === "/api/household/members") return json(route, { members: [{ userId: "u1", role: "owner", createdAt: "2026-12-01T00:00:00Z", email: "alex@example.test", isSelf: true }] });
    if (p === "/api/household/invitations" && m === "GET") return json(route, { invitations: opts.pendingInvitation ? [{ id: "i1", email: "gran@example.test", role: "member", createdAt: "2026-12-20T00:00:00Z", expiresAt: "2026-12-31T00:00:00Z" }] : [] });
    if (p === "/api/household/invitations" && m === "POST") return json(route, { token: "t".repeat(43), expiresAt: "2026-12-31T00:00:00Z" }, 201);
    if (p === "/api/family" && m === "GET") return json(route, { family, profile: { sexField: true } });
    if (p === "/api/family" && m === "POST") { family = [...family, { ...me, id: "m2", display_name: "Ben Tan", preferred_name: "Ben" }]; return json(route, { member: { id: "m2" } }); }
    if (p.startsWith("/api/family/") && m === "PATCH") return json(route, { ok: true });
    return json(route, {});
  });
  return errors;
}

async function fillBen(page: Page) {
  await page.locator("#fm-new-name").fill("Ben Tan");
  await page.locator("#fm-new-relationship").selectOption("child");
  await page.locator("#fm-new-dob").fill("2015-03-02");
  await page.locator("#fm-new-sex").selectOption("unspecified");
  await page.locator("#fm-new-preferred").fill("Ben");
}

test("Family: Add person with no connection says so, keeps the form, and works on the next press", async ({ page }) => {
  let lost = true;
  const errors = await mock(page, (m, p) => (lost && m === "POST" && p === "/api/family" ? "drop" : null));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await fillBen(page);
  await page.getByRole("button", { name: "+ Add person" }).click();
  const status = page.locator(".profile-add-panel .upload-status");
  await expect(status).toHaveText(NO_CONNECTION);
  await expect(page.locator("#fm-new-name")).toHaveValue("Ben Tan");
  await expect(page.locator("#fm-new-dob")).toHaveValue("2015-03-02");
  lost = false;
  await page.getByRole("button", { name: "+ Add person" }).click();
  await expect(status).toHaveText("Family member added.");
  expect(errors).toEqual([]);
});

test("Family: saving a person's details and creating an invitation link with no connection both say so", async ({ page }) => {
  const errors = await mock(page, (m, p) => ((m === "PATCH" && p.startsWith("/api/family/")) || (m === "POST" && p === "/api/household/invitations") ? "drop" : null));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.getByRole("button", { name: "Edit details" }).first().click();
  await page.locator("#fm-m1-details input").first().fill("Alexander Tan");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".profile-status.error")).toHaveText(NO_CONNECTION);
  await page.locator("input[type=email]").last().fill("gran@example.test");
  await page.getByRole("button", { name: "Create invitation link" }).click();
  // Drawn and announced as a problem, never in the green "saved" box (Test engineer, PR 1397).
  await expect(page.getByTestId("invite-error")).toHaveText(NO_CONNECTION);
  await expect(page.getByTestId("invite-error")).toHaveClass(/\berror\b/);
  await expect(page.getByTestId("invite-error")).toHaveAttribute("role", "alert");
  await expect(page.getByTestId("invite-link")).toHaveCount(0);
  await expect(page.locator("input[type=email]").last()).toHaveValue("gran@example.test");
  expect(errors).toEqual([]);
});

test("Account settings: Save name with no connection says so; a gateway's error page gives the screen's own message", async ({ page }) => {
  let mode: "drop" | "page" = "drop";
  const errors = await mock(page, (m, p) => (m === "PATCH" && p === "/api/household" ? mode : null));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/household");
  const name = page.getByLabel("Name").first();
  await name.fill("The Tan-Lim family");
  await page.getByRole("button", { name: "Save name" }).click();
  const nameStatus = page.getByTestId("name-status");
  await expect(nameStatus).toHaveText(NO_CONNECTION);
  await expect(nameStatus).toHaveClass(/\berror\b/);
  await expect(nameStatus).toHaveAttribute("role", "alert");
  await expect(name).toHaveValue("The Tan-Lim family");
  mode = "page";
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Could not rename the household. Please try again in a moment.")).toBeVisible();
  await expect(nameStatus).toHaveClass(/\berror\b/);
  await expect(page.getByText(NO_CONNECTION)).toHaveCount(0);
  await expect(page.getByText("Bad gateway")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Family: a guest Wi-Fi's own page answering 200 is never shown as saved", async ({ page }) => {
  const errors = await mock(page, (m, p) => (m === "POST" && p === "/api/family" ? "wifi" : null));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await fillBen(page);
  await page.getByRole("button", { name: "+ Add person" }).click();
  const status = page.locator(".profile-add-panel .upload-status");
  await expect(status).toHaveText(NO_CONNECTION);
  await expect(page.getByText("Family member added.")).toHaveCount(0);
  await expect(page.locator("#fm-new-name")).toHaveValue("Ben Tan");
  await expect(page.getByText("Sign in to this Wi-Fi")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Account settings: a failed Save currency is drawn as a problem, and a save that works goes back to the saved look", async ({ page }) => {
  let lost = true;
  const errors = await mock(page, (m, p) => (lost && m === "PATCH" && p === "/api/household" ? "drop" : null));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/household");
  await page.getByLabel("Currency").first().selectOption({ index: 2 });
  await page.getByRole("button", { name: "Save currency" }).click();
  const status = page.getByTestId("currency-status");
  await expect(status).toHaveText(NO_CONNECTION);
  await expect(status).toHaveClass(/\berror\b/);
  await expect(status).toHaveAttribute("role", "alert");
  lost = false;
  await page.getByRole("button", { name: "Save currency" }).click();
  await expect(status).toHaveText(/^Saved\./);
  await expect(status).not.toHaveClass(/\berror\b/);
  await expect(status).toHaveAttribute("role", "status");
  expect(errors).toEqual([]);
});

test("Who can sign in: a failed Revoke is drawn as a problem", async ({ page }) => {
  const errors = await mock(page, (m, p) => (m === "DELETE" && p.startsWith("/api/household/invitations/") ? "drop" : null), { pendingInvitation: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/family");
  await page.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  const status = page.getByTestId("access-status");
  await expect(status).toHaveText(NO_CONNECTION);
  await expect(status).toHaveClass(/\berror\b/);
  await expect(status).toHaveAttribute("role", "alert");
  expect(errors).toEqual([]);
});
