/**
 * Something worked, then the page could not read the list again. A first upload was followed by "No documents yet.
 * Upload…", and a new invitation's link, shown only once, vanished with the whole "Who can sign in" block (Test
 * engineer, PR 1512). What worked now stays on screen, with one line that the list may be out of date. APIs mocked.
 */
import { test, expect, type Page, type Route } from "@playwright/test";

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const OWNER = { householdId: "h1", userId: "u1", role: "owner", createdAt: "2026-12-01", email: "alex@example.test", isSelf: true };
const MEMBER = { householdId: "h1", userId: "u2", role: "member", createdAt: "2026-12-02", email: "jo@example.test" };
const INVITED = { id: "i1", householdId: "h1", email: "sam@example.test", role: "member", invitedBy: "u1", createdAt: "2026-12-03", expiresAt: "2027-01-03T00:00:00Z" };
type Failure = null | "error" | "lost" | "wifi page" | "no household named";
const READS = ["/api/household", "/api/household/members", "/api/household/invitations", "/api/policies", "/api/family"];

async function mock(page: Page, state: { how: Failure; paths?: string[] }) {
  await page.route("**/api/**", async (route) => {
    const req = route.request(), p = new URL(req.url()).pathname;
    if (state.how && req.method() === "GET" && (state.paths ?? READS).includes(p)) {
      if (state.how === "no household named") return json(route, { activeHouseholdId: null, memberships: [OWNER] }); // the server's answer when it couldn't look up the household
      if (state.how === "lost") return route.abort("connectionfailed");
      if (state.how === "wifi page") return route.fulfill({ status: 200, contentType: "text/html", body: "<html>Sign in to Guest Wi-Fi</html>" });
      return json(route, { error: "Database error" }, 500);
    }
    if (p === "/api/policies/upload/start") return json(route, { token: "t", mode: "parts", partUrl: "/api/policies/upload/part", partBytes: 4_000_000 });
    if (p === "/api/policies/upload/part") return json(route, { ok: true });
    if (p === "/api/policies/upload/finalize") return json(route, { policyId: "d1", policy: { id: "d1" } }, 201);
    if (p === "/api/household") return json(route, { activeHouseholdId: "h1", memberships: [OWNER] });
    if (p === "/api/household/members") return json(route, { members: [OWNER, MEMBER] });
    if (p === "/api/household/invitations") return req.method() === "POST" ? json(route, { token: "tok123", expiresAt: "2027-01-05T08:00:00Z" }, 201) : json(route, { invitations: [INVITED] });
    if (p === "/api/family") return json(route, { family: [{ id: "p1", display_name: "Alex Rivera", relationship: "self", date_of_birth: "1984-06-01", preferred_name: "Alex", sex: "unspecified", policy_count: 0 }], profile: { sexField: true } });
    if (p === "/api/policies") return json(route, { householdId: "h1", policies: [] });
    return json(route, {});
  });
}

for (const how of ["error", "lost", "wifi page"] as const) {
  test(`A first upload that worked is not followed by "No documents yet" (${how})`, async ({ page }) => {
    const state = { how: null as Failure };
    await mock(page, state);
    await page.goto("/policies");
    await expect(page.getByText(/No documents yet\. Upload/)).toBeVisible();
    await page.locator(".upload-form input[type=file]").setInputFiles({ name: "care.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
    state.how = how;
    await page.getByRole("button", { name: "Upload and read" }).click();
    await expect(page.getByText(/^Uploaded\. DearPolicy is reading it now/)).toBeVisible();
    await expect(page.getByTestId("documents-load-failed")).toContainText("This list may be out of date.");
    await expect(page.getByText(/No documents yet/)).toHaveCount(0);
  });

  test(`A new invitation's link stays when the list can't be read again (${how})`, async ({ page }) => {
    const state = { how: null as Failure };
    await mock(page, state);
    await page.goto("/family");
    await page.locator("#hh-invite-email").fill("ben@example.test");
    state.how = how;
    await page.getByRole("button", { name: "Create invitation link" }).click();
    await expect(page.getByTestId("invite-link")).toContainText("/invite?token=tok123");
    await expect(page.getByTestId("household-access")).toContainText("jo@example.test");
    await expect(page.getByTestId("access-load-failed")).toHaveText("Who can sign in may be out of date. Copy the invitation link first, then refresh the page in a moment.");
  });
}

test("A new invitation's link stays when the server can't say which household is open", async ({ page }) => {
  const state = { how: null as Failure, paths: ["/api/household"] };
  await mock(page, state);
  await page.goto("/family");
  await page.locator("#hh-invite-email").fill("ben@example.test");
  state.how = "no household named";
  await page.getByRole("button", { name: "Create invitation link" }).click();
  await expect(page.getByTestId("access-load-failed")).toBeVisible();
  await expect(page.getByTestId("invite-link")).toContainText("/invite?token=tok123");
});

test("A removed member and a revoked invitation are gone even when the list can't be read again", async ({ page }) => {
  const state = { how: null as Failure };
  await mock(page, state);
  await page.goto("/family");
  const card = (email: string) => page.locator(".profile-card").filter({ hasText: email });
  await expect(card("jo@example.test")).toBeVisible();
  state.how = "error";
  await card("sam@example.test").getByRole("button", { name: "Revoke" }).click();
  await card("sam@example.test").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("access-status")).toHaveText("Invitation to sam@example.test revoked.");
  await expect(card("sam@example.test")).toHaveCount(0);
  await card("jo@example.test").getByRole("button", { name: "Remove" }).click();
  await card("jo@example.test").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("access-status")).toHaveText("Member removed.");
  await expect(card("jo@example.test")).toHaveCount(0);
  await expect(card("alex@example.test")).toBeVisible();
  await expect(page.getByTestId("access-load-failed")).toHaveText("Who can sign in may be out of date. Refresh the page in a moment.");
});

test("People says so when who can sign in can't be loaded, and a reload clears it", async ({ page }) => {
  const state = { how: "error" as Failure, paths: ["/api/household/members"] };
  await mock(page, state);
  await page.goto("/family");
  await expect(page.getByTestId("access-load-failed")).toHaveText("This list couldn\u2019t be loaded. Nothing in it has changed. Refresh the page in a moment.");
  state.how = null;
  await page.reload();
  await expect(page.getByTestId("household-access")).toBeVisible();
  await expect(page.getByTestId("access-load-failed")).toHaveCount(0);
});

test("Documents stops waiting for a server that never answers", async ({ page }) => {
  await page.clock.install();
  await mock(page, { how: null });
  await page.route("**/api/policies", () => undefined); // never answered
  const asked = page.waitForRequest("**/api/policies"); // the wait starts here, not when the page is painted
  await page.goto("/policies");
  await asked;
  await expect(page.getByText("Loading your documents…")).toBeVisible();
  await page.clock.fastForward(31_000);
  await expect(page.getByTestId("documents-load-failed")).toContainText("Your documents couldn\u2019t be loaded.");
  await expect(page.getByText("Loading your documents…")).toHaveCount(0);
});

test("Someone who left the household no longer sees its family or people, and is told they left", async ({ page }) => {
  await mock(page, { how: null });
  let left = false;
  const me = { ...MEMBER, isSelf: true }, own = { ...me, householdId: "h2", role: "owner" };
  await page.route("**/api/household", (route) => json(route, left ? { activeHouseholdId: "h2", memberships: [own] } : { activeHouseholdId: "h1", memberships: [me] }));
  await page.route("**/api/household/members", (route) => json(route, { members: left ? [own] : [{ ...OWNER, isSelf: false }, me] }));
  await page.route(/\/api\/household\/members\/u2\?household=h1$/, (route) => { left = true; return json(route, { ok: true }); });
  await page.route("**/api/family", (route) => left ? json(route, { family: [], profile: { sexField: true } }) : route.fallback());
  await page.goto("/family");
  await expect(page.getByText("Alex Rivera").first()).toBeVisible();
  await page.getByRole("button", { name: "Leave" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByTestId("left-household")).toHaveText("You left the household.");
  await expect(page.locator("#fm-new-name")).toBeVisible();
  await expect(page.getByText("Alex Rivera")).toHaveCount(0);
  await expect(page.getByText("alex@example.test")).toHaveCount(0);
  await page.reload();
  await expect(page.locator("#fm-new-name")).toBeVisible();
  await expect(page.getByTestId("left-household")).toHaveCount(0);
});
